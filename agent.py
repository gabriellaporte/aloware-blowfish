import asyncio
import logging
from collections.abc import AsyncIterable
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

from calls.agent_config import load_roster
from calls.prompt import instructions_for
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
DIARY_TOOL_NAMES = {tool.info.name for tool in DIARY_TOOLS}
TYPING_SOUND = AudioConfig(BuiltinAudioClip.KEYBOARD_TYPING, volume=0.3, fade_in=0.2, fade_out=0.3)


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
