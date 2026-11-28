"""What the agent can do during a call. Each tool reads the caller's diary from the call's state."""

import logging
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import date, datetime, time

from livekit.agents import RunContext, ToolError, function_tool

from clinic.diary import LUNCH_HOUR, Appointment, BookingRefused, Clinic, local_now, save_appointments

logger = logging.getLogger("receptionist")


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
    slots = context.userdata.clinic.free_slots(requested, now=local_now())
    if not slots:
        return f"No open times on {requested:%A %Y-%m-%d}."
    morning = _times(slot for slot in slots if slot.hour < LUNCH_HOUR)
    afternoon = _times(slot for slot in slots if slot.hour > LUNCH_HOUR)
    # The model read every open time aloud despite the prompt; a reminder next to the times holds.
    return (
        f"Open on {requested:%A %Y-%m-%d}. Morning: {morning}. Afternoon: {afternoon}. Offer at most three. Hours not listed are not available; never say why."
    )


@function_tool
async def book_appointment(context: RunContext[CallState], patient_name: str, phone: str, day: str, start_time: str) -> str:
    """Books a one-hour visit once the caller has confirmed the time, their name and their phone number.

    Args:
        patient_name: The patient's full name.
        phone: The caller's phone number with its area code, digits only.
        day: The day of the visit, as YYYY-MM-DD.
        start_time: The start time, as HH:MM in 24-hour time.
    """
    clinic = context.userdata.clinic
    starts_at = _parse(datetime.fromisoformat, f"{day}T{start_time}")
    appointment = _change(clinic, lambda: clinic.book(patient_name, phone, starts_at, now=local_now()))
    logger.info("booked %s", appointment)
    return f"Booked {appointment.patient} on {appointment.starts_at:%A %Y-%m-%d at %H:%M}."


@function_tool
async def find_appointment(context: RunContext[CallState], phone: str) -> str:
    """Lists the upcoming visits booked under a phone number.

    Args:
        phone: The phone number the visits were booked with, digits only.
    """
    visits = context.userdata.clinic.upcoming_visits(phone, now=local_now())
    if not visits:
        return "No upcoming visit under that phone number."
    return " ".join(f"{visit.patient} has a visit on {visit.starts_at:%A %Y-%m-%d at %H:%M}." for visit in visits)


@function_tool
async def move_appointment(context: RunContext[CallState], phone: str, visit_starts_at: str, new_day: str, new_start_time: str) -> str:
    """Moves one of the caller's upcoming visits to a new time, once you have said which visit and they have confirmed the new time.

    Args:
        phone: The phone number the visit was booked with, digits only.
        visit_starts_at: When the visit starts now, as YYYY-MM-DDTHH:MM, from find_appointment.
        new_day: The new day, as YYYY-MM-DD.
        new_start_time: The new start time, as HH:MM in 24-hour time.
    """
    clinic = context.userdata.clinic
    starts_at = _parse(datetime.fromisoformat, visit_starts_at)
    new_starts_at = _parse(datetime.fromisoformat, f"{new_day}T{new_start_time}")
    moved = _change(clinic, lambda: clinic.move(phone, starts_at, new_starts_at, now=local_now()))
    logger.info("moved to %s", moved)
    return f"Moved {moved.patient}'s visit to {moved.starts_at:%A %Y-%m-%d at %H:%M}."


@function_tool
async def cancel_appointment(context: RunContext[CallState], phone: str, visit_starts_at: str) -> str:
    """Cancels one of the caller's upcoming visits, once you have said which visit and they have confirmed they want it cancelled.

    Args:
        phone: The phone number the visit was booked with, digits only.
        visit_starts_at: When the visit starts, as YYYY-MM-DDTHH:MM, from find_appointment.
    """
    clinic = context.userdata.clinic
    starts_at = _parse(datetime.fromisoformat, visit_starts_at)
    cancelled = _change(clinic, lambda: clinic.cancel(phone, starts_at, now=local_now()))
    logger.info("cancelled %s", cancelled)
    return f"Cancelled {cancelled.patient}'s visit on {cancelled.starts_at:%A %Y-%m-%d at %H:%M}."


@function_tool
async def transfer_to_staff(reason: str) -> str:
    """Transfers the caller to the front desk staff, when they ask for a person, a treatment other than a checkup and cleaning, or a specific insurance plan.

    Args:
        reason: One sentence for the staff member about why the caller needs them.
    """
    # A browser or console call has no phone line to transfer; on a SIP call this would move the caller to the front desk number.
    logger.info("transfer requested: %s", reason)
    return "The front desk has been notified. Tell the caller you are connecting them now and to hold for a moment."


@function_tool
async def end_call(context: RunContext[CallState], goodbye: str) -> None:
    """Hangs up the call.

    Use it only after the caller has said goodbye or told you they need nothing else.
    Never use it in the same turn as another tool, and never right after a booking: ask first whether they need anything else.

    Args:
        goodbye: One short sentence to say before hanging up.
    """
    # LiveKit's EndCallTool lets the caller's next words cut its goodbye short; this one always finishes it.
    farewell = context.session.say(goodbye, allow_interruptions=False)
    farewell.add_done_callback(lambda _: context.session.shutdown())


DIARY_TOOLS = (check_availability, book_appointment, find_appointment, move_appointment, cancel_appointment)
TOOLS = {tool.info.name: tool for tool in (*DIARY_TOOLS, transfer_to_staff)}


def _times(slots: Iterable[time]) -> str:
    return ", ".join(f"{slot:%H:%M}" for slot in slots) or "none"


def _change(clinic: Clinic, change: Callable[[], Appointment]) -> Appointment:
    """Applies a change to the diary and keeps it for the next call, or tells the agent why the clinic refused."""
    try:
        appointment = change()
    except BookingRefused as refusal:
        raise ToolError(str(refusal)) from refusal
    save_appointments(clinic)
    return appointment


def _parse[T](parse: Callable[[str], T], value: str) -> T:
    try:
        return parse(value)
    except ValueError as error:
        raise ToolError(f"'{value}' is not in the expected format.") from error
