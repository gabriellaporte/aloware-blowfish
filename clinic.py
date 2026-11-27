from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

OPENING_HOUR = 9
CLOSING_HOUR = 17
LUNCH_HOUR = 12
# A US number with its area code; longer ones carry a country code, up to the E.164 limit.
MIN_PHONE_DIGITS = 10
MAX_PHONE_DIGITS = 15
# The diary keeps the clinic's wall-clock times, wherever the agent runs; Docker containers run on UTC.
TIMEZONE = ZoneInfo("America/New_York")


class BookingRefused(Exception):
    """A booking the clinic does not accept; the message is safe to read to the caller."""


@dataclass(frozen=True)
class Appointment:
    patient: str
    phone: str
    starts_at: datetime


class Clinic:
    """A dental clinic's diary: hour-long visits on weekdays, closed for lunch."""

    def __init__(self, booked: list[Appointment] | None = None) -> None:
        self._appointments = {appointment.starts_at: appointment for appointment in booked or []}

    def free_slots(self, day: date, now: datetime) -> list[time]:
        if day.weekday() >= 5:
            return []
        return [slot for slot in _visit_hours() if self._is_free(datetime.combine(day, slot), now)]

    def book(self, patient: str, phone: str, starts_at: datetime, now: datetime) -> Appointment:
        if not patient.strip():
            raise BookingRefused("I need the patient's name to book.")
        digits = _digits(phone)
        if not MIN_PHONE_DIGITS <= len(digits) <= MAX_PHONE_DIGITS:
            raise BookingRefused(f"I need a full phone number with the area code; I heard {len(digits)} digits.")
        if starts_at <= now:
            raise BookingRefused("That time has already passed.")
        if starts_at.time() not in self.free_slots(starts_at.date(), now):
            raise BookingRefused("That time isn't available.")

        appointment = Appointment(patient.strip(), digits, starts_at)
        self._appointments[starts_at] = appointment
        return appointment

    def _is_free(self, starts_at: datetime, now: datetime) -> bool:
        return starts_at > now and starts_at not in self._appointments


def _visit_hours() -> list[time]:
    return [time(hour) for hour in range(OPENING_HOUR, CLOSING_HOUR) if hour != LUNCH_HOUR]


def _digits(phone: str) -> str:
    return "".join(character for character in phone if character.isdigit())


def sample_clinic(today: date) -> Clinic:
    """A clinic with some of the next two weeks already booked, so not every slot is free."""
    booked = [
        Appointment("Existing patient", "5550000000", datetime.combine(today + timedelta(days=offset), time(hour)))
        for offset in range(14)
        for hour in (10, 14, 15)
        if (offset + hour) % 2
    ]
    return Clinic(booked)


def local_now() -> datetime:
    return datetime.now(TIMEZONE).replace(tzinfo=None)
