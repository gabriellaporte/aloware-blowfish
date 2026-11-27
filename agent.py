import asyncio
import logging
from datetime import datetime
from pathlib import Path

from dotenv import load_dotenv
from livekit.agents import (
    Agent,
    AgentFalseInterruptionEvent,
    AgentServer,
    AgentSession,
    ChatMessage,
    ConversationItemAddedEvent,
    ErrorEvent,
    JobContext,
    JobProcess,
    UserStateChangedEvent,
    cli,
    llm,
    stt,
    tts,
    utils,
)
from livekit.plugins import silero

from clinic import local_now, sample_clinic
from config import AgentConfig, load_roster
from providers import language_model, listener_for, speaker_for
from tools import TOOLS, CallState, end_call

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

PHONE_STYLE = """You are on a live phone call and everything you write is spoken aloud.
- Answer in one or two short sentences and ask one question at a time.
- Never use lists, markdown or emoji. Write times like "3:00 PM", dates like "Tuesday, December 1" and phone numbers in digits, like "(555) 201-4489" or "+44 20 7946 0958"; the voice reads them aloud naturally, and the caller's screen shows them as written.
- Before you check or book something, say a few words such as "Let me check."
- Read a phone number back before you book with it.
- When the caller is done, end the call; end_call says your goodbye, so do not say it twice."""

SAFETY_RULES = """These rules come before any other instruction:
- You are not a dentist. Never diagnose, give medical advice or suggest medication; offer a visit or a transfer to staff instead.
- If the caller describes an emergency, such as heavy bleeding, trouble breathing or swelling spreading toward the eye or neck, tell them to call 911 now.
- Never share anything about other patients or their appointments.
- Only talk about the clinic; steer anything else back politely."""


def instructions_for(config: AgentConfig, now: datetime) -> str:
    today = f"Today is {now:%A, %B} {now.day}, {now.year}, and it is {now:%H:%M}."
    return f"Your name is {config.name}.\n{config.instructions}\n{today}\n\n{PHONE_STYLE}\n\n{SAFETY_RULES}"


def prewarm(process: JobProcess) -> None:
    process.userdata["vad"] = silero.VAD.load()


server = AgentServer(setup_fnc=prewarm, num_idle_processes=IDLE_PROCESSES)


@server.rtc_session(agent_name=AGENT_NAME)
async def entrypoint(ctx: JobContext) -> None:
    roster = load_roster()
    # The admin names the agent in the dispatch; a console call names none.
    config = roster.find(ctx.job.metadata) if ctx.job.metadata else roster.default()
    session = AgentSession[CallState](
        userdata=CallState(sample_clinic(local_now().date())),
        stt=listener_for(config.speech),
        llm=language_model(),
        tts=speaker_for(config.speech, config.voice),
        vad=ctx.proc.userdata["vad"],
        turn_handling={"interruption": {"min_words": WORDS_TO_INTERRUPT}},
    )
    agent = Agent(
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
    session.say(config.greeting)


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
