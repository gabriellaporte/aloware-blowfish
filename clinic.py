from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

OPENING_HOUR = 9
CLOSING_HOUR = 17
LUNCH_HOUR = 12
MIN_PHONE_DIGITS = 7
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

    def free_slots(self, day: date) -> list[time]:
        if day.weekday() >= 5:
            return []
        return [slot for slot in _visit_hours() if datetime.combine(day, slot) not in self._appointments]

    def book(self, patient: str, phone: str, starts_at: datetime, now: datetime) -> Appointment:
        if not patient.strip():
            raise BookingRefused("I need the patient's name to book.")
        if sum(character.isdigit() for character in phone) < MIN_PHONE_DIGITS:
            raise BookingRefused("I need a full phone number to book.")
        if starts_at <= now:
            raise BookingRefused("That time has already passed.")
        if starts_at.time() not in self.free_slots(starts_at.date()):
            raise BookingRefused("That time isn't available.")

        appointment = Appointment(patient.strip(), phone, starts_at)
        self._appointments[starts_at] = appointment
        return appointment


def _visit_hours() -> list[time]:
    return [time(hour) for hour in range(OPENING_HOUR, CLOSING_HOUR) if hour != LUNCH_HOUR]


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
