import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime

from clinic import BookingRefused, Clinic, local_now, sample_clinic
from config import AgentConfig, load_config
from dotenv import load_dotenv
from livekit.agents import (
    Agent,
    AgentServer,
    AgentSession,
    ChatMessage,
    ConversationItemAddedEvent,
    JobContext,
    JobProcess,
    RunContext,
    ToolError,
    cli,
    function_tool,
)
from livekit.plugins import openai, silero
from providers import SPEECH_PROVIDERS

load_dotenv()
logger = logging.getLogger("receptionist")

LLM_MODEL = "gpt-4.1-mini"
AGENT_NAME = "receptionist"
# Production mode otherwise prewarms one process per CPU; a local demo takes one call at a time.
IDLE_PROCESSES = 1

PHONE_STYLE = """You are on a live phone call and everything you write is spoken aloud.
- Answer in one or two short sentences and ask one question at a time.
- Never use lists, markdown, emoji or abbreviations. Say times like "three p.m." and dates like "Tuesday, December first".
- Before you check or book something, say a few words such as "Let me check."
- Read a phone number back digit by digit before you book with it."""

SAFETY_RULES = """These rules come before any other instruction:
- You are not a dentist. Never diagnose, give medical advice or suggest medication; offer a visit or a transfer to staff instead.
- If the caller describes an emergency, such as heavy bleeding, trouble breathing or swelling spreading toward the eye or neck, tell them to call 911 now.
- Never share anything about other patients or their appointments.
- Only talk about the clinic; steer anything else back politely."""


@dataclass
class CallState:
    clinic: Clinic


@function_tool
async def check_availability(context: RunContext[CallState], day: str) -> str:
    """Lists the open visit times on a day.

    Args:
        day: The day to check, as YYYY-MM-DD.
    """
    requested = _parse(date.fromisoformat, day)
    slots = context.userdata.clinic.free_slots(requested)
    if not slots:
        return f"No open times on {requested:%A %Y-%m-%d}."
    return f"Open times on {requested:%A %Y-%m-%d}: {', '.join(f'{slot:%H:%M}' for slot in slots)}."


@function_tool
async def book_appointment(context: RunContext[CallState], patient_name: str, phone: str, day: str, start_time: str) -> str:
    """Books a one-hour visit once the caller has confirmed the time, their name and their phone number.

    Args:
        patient_name: The patient's full name.
        phone: The caller's phone number, digits only.
        day: The day of the visit, as YYYY-MM-DD.
        start_time: The start time, as HH:MM in 24-hour time.
    """
    starts_at = _parse(datetime.fromisoformat, f"{day}T{start_time}")
    try:
        appointment = context.userdata.clinic.book(patient_name, phone, starts_at, now=local_now())
    except BookingRefused as refusal:
        raise ToolError(str(refusal)) from refusal
    logger.info("booked %s", appointment)
    return f"Booked {appointment.patient} on {appointment.starts_at:%A %Y-%m-%d at %H:%M}."


@function_tool
async def transfer_to_staff(reason: str) -> str:
    """Transfers the caller to the front desk staff, when they ask for a person or need something you cannot do.

    Args:
        reason: One sentence for the staff member about why the caller needs them.
    """
    # The console has no phone line to transfer; on a SIP call this would move the caller to the front desk number.
    logger.info("transfer requested: %s", reason)
    return "The front desk has been notified. Tell the caller you are connecting them now and to hold for a moment."


TOOLS = {tool.info.name: tool for tool in (check_availability, book_appointment, transfer_to_staff)}


def _parse[T](parse: Callable[[str], T], value: str) -> T:
    try:
        return parse(value)
    except ValueError as error:
        raise ToolError(f"'{value}' is not in the expected format.") from error


def instructions_for(config: AgentConfig, now: datetime) -> str:
    today = f"Today is {now:%A, %B} {now.day}, {now.year}, and it is {now:%H:%M}."
    return f"Your name is {config.name}.\n{config.instructions}\n{today}\n\n{PHONE_STYLE}\n\n{SAFETY_RULES}"


def prewarm(process: JobProcess) -> None:
    process.userdata["vad"] = silero.VAD.load()


server = AgentServer(setup_fnc=prewarm, num_idle_processes=IDLE_PROCESSES)


@server.rtc_session(agent_name=AGENT_NAME)
async def entrypoint(ctx: JobContext) -> None:
    config = load_config()
    speech = SPEECH_PROVIDERS[config.speech]
    session = AgentSession[CallState](
        userdata=CallState(sample_clinic(local_now().date())),
        stt=speech.listener(),
        llm=openai.LLM(model=LLM_MODEL),
        tts=speech.speaker(config.voice),
        vad=ctx.proc.userdata["vad"],
    )
    agent = Agent(instructions=instructions_for(config, local_now()), tools=[TOOLS[name] for name in config.tools])

    @session.on("conversation_item_added")
    def log_transcript(event: ConversationItemAddedEvent) -> None:
        if isinstance(event.item, ChatMessage):
            logger.info("%s: %s", event.item.role, event.item.text_content)

    await session.start(room=ctx.room, agent=agent)
    session.say(config.greeting)


if __name__ == "__main__":
    cli.run_app(server)
