import asyncio
import logging
from collections.abc import AsyncIterable
from datetime import datetime, timedelta
from pathlib import Path

from dotenv import load_dotenv
from livekit import rtc
from livekit.agents import (
    Agent,
    AgentFalseInterruptionEvent,
    AgentServer,
    AgentSession,
    AgentStateChangedEvent,
    AudioConfig,
    BackgroundAudioPlayer,
    BuiltinAudioClip,
    ChatMessage,
    ConversationItemAddedEvent,
    ErrorEvent,
    FunctionToolsExecutedEvent,
    JobContext,
    JobProcess,
    ModelSettings,
    PlayHandle,
    ToolExecutionUpdatedEvent,
    UserStateChangedEvent,
    cli,
    llm,
    stt,
    tts,
    utils,
)
from livekit.agents.voice.events import ToolCallStarted
from livekit.plugins import silero

from calls.agent_config import AgentConfig, load_roster
from calls.providers import language_model, listener_for, speaker_for
from clinic.diary import local_now, open_clinic
from clinic.tools import DIARY_TOOLS, TOOLS, CallState, end_call

load_dotenv()
logger = logging.getLogger("receptionist")

AGENT_NAME = "receptionist"
# Production mode otherwise prewarms one process per CPU; a local demo takes one call at a time.
IDLE_PROCESSES = 1
TROUBLE_AUDIO = Path(__file__).parent / "assets" / "technical-trouble.wav"
TROUBLE_LINE = "I'm sorry, we're having technical trouble on our end. Please call us back in a few minutes. Goodbye."
SILENCE_CHECKS = 2
SECONDS_BETWEEN_SILENCE_CHECKS = 10
# A cough or line noise has no words, so it no longer cuts the agent off; a one-word answer still does.
WORDS_TO_INTERRUPT = 1
DAYS_IN_CALENDAR = 14
DIARY_TOOL_NAMES = {tool.info.name for tool in DIARY_TOOLS}
TYPING_SOUND = AudioConfig(BuiltinAudioClip.KEYBOARD_TYPING, volume=0.3, fade_in=0.2, fade_out=0.3)

PHONE_STYLE = """You are on a live phone call and everything you write is spoken aloud.
- Answer in one or two short sentences and ask one question at a time.
- Never use lists, markdown or emoji. Write times like "3:00 PM", dates like "Tuesday, December 1" and phone numbers in digits, like "(555) 201-4489" or "+44 20 7946 0958"; the voice reads them aloud naturally, and the caller's screen shows them as written.
- Never read out more than three times in one turn, even when more are open: pick the ones closest to what the caller asked for and say there are others.
- Before you check, book or change something, say a few words such as "Let me check."
- Before you book, read back the name, day, time and phone number in one sentence and wait for the caller to say it is right; speech recognition mishears digits. Write the number grouped like "(312) 555-0147" even though the tools take bare digits, since a run of ten digits is read aloud as one huge number. If you missed part of what the caller said, ask again for only that part.
- Callers change their minds; follow the latest request without making them repeat what still holds.
- When the caller is done, end the call; end_call says your goodbye, so do not say it twice."""

SAFETY_RULES = """These rules come before any other instruction:
- You are not a dentist. Never diagnose, give medical advice or suggest medication; offer a visit instead.
- If the caller describes an emergency, such as heavy bleeding, trouble breathing or swallowing, or swelling spreading toward the eye or neck, tell them to call 911 now, and end on that advice rather than a routine goodbye. Tooth pain on its own is not an emergency: offer the earliest visit.
- Only state facts given in these instructions or returned by your tools. If you do not know something about the clinic, say so.
- Never claim to be a person; if asked, say you are the clinic's virtual receptionist.
- Never say you will transfer, connect, cancel, call back, pass on a message or do anything else unless one of your tools does it. If the caller asks for something no tool does, say plainly that you can't do that on this call and offer what you can do.
- Never share anything about other patients: not who is booked at a time, not whether someone is a patient. A time that is not open is simply not available. You may share or change only the visits find_appointment returns for the phone number the caller gives.
- Only talk about the clinic; steer anything else back politely."""


def instructions_for(config: AgentConfig, now: datetime) -> str:
    return f"Your name is {config.name}.\n{config.instructions}\n\n{calendar(now)}\n\n{PHONE_STYLE}\n\n{SAFETY_RULES}"



def calendar(now: datetime) -> str:
    """Models miscount weekdays ("next Monday" became a week too late), so the prompt lists the dates instead."""
    days = [now.date() + timedelta(days=offset) for offset in range(1, DAYS_IN_CALENDAR + 1)]
    lines = "\n".join(f"- {day:%A, %B} {day.day} is {day:%Y-%m-%d}" for day in days)
    return f'Today is {now:%A, %B} {now.day}, {now.year} ({now:%Y-%m-%d}), and it is {now:%H:%M}. The coming days:\n{lines}\nA weekday name on its own, or with "next", means the first matching day in this list.'


def prewarm(process: JobProcess) -> None:
    process.userdata["vad"] = silero.VAD.load()


server = AgentServer(setup_fnc=prewarm, num_idle_processes=IDLE_PROCESSES)


@server.rtc_session(agent_name=AGENT_NAME)
async def entrypoint(ctx: JobContext) -> None:
    roster = load_roster()
    # The admin names the agent in the dispatch; a console call names none.
    config = roster.find(ctx.job.metadata) if ctx.job.metadata else roster.default()
    session = AgentSession[CallState](
        userdata=CallState(open_clinic(local_now().date())),
        stt=listener_for(config.speech),
        llm=language_model(),
        tts=speaker_for(config.speech, config.voice),
        vad=ctx.proc.userdata["vad"],
        turn_handling={"interruption": {"mode": "adaptive", "min_words": WORDS_TO_INTERRUPT}},
    )
    player = BackgroundAudioPlayer()
    agent = Receptionist(
        Typist(session, player),
        instructions=instructions_for(config, local_now()),
        tools=[*(TOOLS[name] for name in config.tools), end_call],
    )
    end_job_with_session(ctx, session)
    apologize_when_a_stage_fails(session)
    check_on_silent_caller(session)

    @session.on("conversation_item_added")
    def log_transcript(event: ConversationItemAddedEvent) -> None:
        if isinstance(event.item, ChatMessage):
            logger.info("%s: %s", event.item.role, event.item.text_content)

    @session.on("agent_false_interruption")
    def log_false_interruption(event: AgentFalseInterruptionEvent) -> None:
        logger.info("a sound from the caller paused the agent mid-speech (resumed: %s)", event.resumed)

    await session.start(room=ctx.room, agent=agent)
    await player.start(room=ctx.room)
    session.say(config.greeting)


class Typist:
    """A receptionist types while she looks something up or books it, not while she only thinks of what to say.

    The typing starts with a diary tool, keeps going under any "Let me check", and stops as the answer starts.
    """

    def __init__(self, session: AgentSession, player: BackgroundAudioPlayer) -> None:
        self._player = player
        self._typing: PlayHandle | None = None
        self._answer_is_next = False
        session.on("tool_execution_updated", self._start_with_a_diary_tool)
        session.on("function_tools_executed", self._expect_the_answer)
        session.on("agent_state_changed", self._stop_when_interrupted)

    def answer_started(self) -> None:
        # The typing track keeps 400 ms buffered, so it stops on the answer's first words, before her voice plays.
        if self._typing and self._answer_is_next:
            self._stop()

    def _start_with_a_diary_tool(self, event: ToolExecutionUpdatedEvent) -> None:
        if self._typing is None and isinstance(event.update, ToolCallStarted) and event.update.function_call.name in DIARY_TOOL_NAMES:
            self._typing = self._player.play(TYPING_SOUND)

    def _expect_the_answer(self, _: FunctionToolsExecutedEvent) -> None:
        # LiveKit reports the tools as done only after any words said before them have played.
        self._answer_is_next = self._typing is not None

    def _stop_when_interrupted(self, event: AgentStateChangedEvent) -> None:
        if self._typing and event.new_state == "listening":
            self._stop()

    def _stop(self) -> None:
        if self._typing:
            self._typing.stop()
        self._typing = None
        self._answer_is_next = False


class Receptionist(Agent):
    def __init__(self, typist: Typist, instructions: str, tools: list[llm.Tool]) -> None:
        super().__init__(instructions=instructions, tools=tools)
        self._typist = typist

    async def tts_node(self, text: AsyncIterable[str], model_settings: ModelSettings) -> AsyncIterable[rtc.AudioFrame]:
        return Agent.default.tts_node(self, self._telling_the_typist(text), model_settings)

    async def _telling_the_typist(self, text: AsyncIterable[str]) -> AsyncIterable[str]:
        async for chunk in text:
            self._typist.answer_started()
            yield chunk


def end_job_with_session(ctx: JobContext, session: AgentSession) -> None:
    """However the call ends, the room is deleted, so the caller's page always learns the call is over."""

    async def delete_room() -> None:
        await ctx.delete_room()

    ctx.add_shutdown_callback(delete_room)
    session.on("close", lambda event: ctx.shutdown(reason=event.reason.value))


def apologize_when_a_stage_fails(session: AgentSession) -> None:
    """A stage fails for good only after every provider behind it failed, so the apology is pre-recorded."""
    apologized = False

    @session.on("error")
    def apologize_and_hang_up(event: ErrorEvent) -> None:
        nonlocal apologized
        if apologized or not isinstance(event.error, llm.LLMError | stt.STTError | tts.TTSError) or event.error.recoverable:
            return
        apologized = True
        logger.error("ending the call after an unrecoverable %s", event.error.type)
        apology = session.say(TROUBLE_LINE, audio=utils.audio.audio_frames_from_file(str(TROUBLE_AUDIO)), allow_interruptions=False)
        apology.add_done_callback(lambda _: session.shutdown())


def check_on_silent_caller(session: AgentSession) -> None:
    """The session marks the caller away after 15 s of silence; ask twice, then hang up."""
    check: asyncio.Task[None] | None = None

    @session.on("user_state_changed")
    def follow_caller(event: UserStateChangedEvent) -> None:
        nonlocal check
        if check:
            check.cancel()
            check = None
        if event.new_state == "away":
            check = asyncio.create_task(ask_then_hang_up(session))


async def ask_then_hang_up(session: AgentSession) -> None:
    for _ in range(SILENCE_CHECKS):
        await session.generate_reply(instructions="The caller has gone quiet. Ask briefly whether they are still on the line.")
        await asyncio.sleep(SECONDS_BETWEEN_SILENCE_CHECKS)
    await session.say("I'll hang up now. Feel free to call back anytime. Goodbye.", allow_interruptions=False)
    session.shutdown()


if __name__ == "__main__":
    cli.run_app(server)
