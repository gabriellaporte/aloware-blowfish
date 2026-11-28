import json
import os
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

OPENING_HOUR = 9
CLOSING_HOUR = 17
LUNCH_HOUR = 12
# A US number with its area code; longer ones carry a country code, up to the E.164 limit.
MIN_PHONE_DIGITS = 10
MAX_PHONE_DIGITS = 15
# The same caller may say "+1 555..." on one call and "555..." on the next.
DIGITS_THAT_IDENTIFY_A_PHONE = 10
DAYS_ALREADY_PARTLY_BOOKED = 14
# The diary keeps the clinic's wall-clock times, wherever the agent runs; Docker containers run on UTC.
TIMEZONE = ZoneInfo("America/New_York")
# A scripted test call points this at a throwaway file, so it never books into the demo diary.
APPOINTMENTS_FILE = Path(os.environ.get("APPOINTMENTS_FILE", Path(__file__).parent.parent / "data" / "appointments.json"))


class BookingRefused(Exception):
    """A change the clinic does not accept; the message is safe to read to the caller."""


@dataclass(frozen=True)
class Appointment:
    patient: str
    phone: str
    starts_at: datetime

    def belongs_to(self, phone: str) -> bool:
        return self.phone[-DIGITS_THAT_IDENTIFY_A_PHONE:] == _digits(phone)[-DIGITS_THAT_IDENTIFY_A_PHONE:]


class Clinic:
    """A dental clinic's diary: hour-long visits on weekdays, closed for lunch. A family may book several visits under one phone number.

    `taken` holds hours other patients booked elsewhere; the agent sees only that they are not free.
    """

    def __init__(self, appointments: list[Appointment] | None = None, taken: set[datetime] | None = None) -> None:
        self._appointments = {appointment.starts_at: appointment for appointment in appointments or []}
        self._taken = taken or set()

    @property
    def appointments(self) -> list[Appointment]:
        return sorted(self._appointments.values(), key=lambda appointment: appointment.starts_at)

    def free_slots(self, day: date, now: datetime) -> list[time]:
        if day.weekday() >= 5:
            return []
        return [slot for slot in _visit_hours() if self._is_free(datetime.combine(day, slot), now)]

    def upcoming_visits(self, phone: str, now: datetime) -> list[Appointment]:
        return [visit for visit in self.appointments if visit.belongs_to(phone) and visit.starts_at > now]

    def book(self, patient: str, phone: str, starts_at: datetime, now: datetime) -> Appointment:
        if not patient.strip():
            raise BookingRefused("I need the patient's name to book.")
        digits = _digits(phone)
        if not MIN_PHONE_DIGITS <= len(digits) <= MAX_PHONE_DIGITS:
            raise BookingRefused(f"I need a full phone number with the area code; I heard {len(digits)} digits.")
        self._check_open(starts_at, now)

        appointment = Appointment(patient.strip(), digits, starts_at)
        self._appointments[starts_at] = appointment
        return appointment

    def cancel(self, phone: str, starts_at: datetime, now: datetime) -> Appointment:
        visit = self._visit_at(starts_at, phone, now)
        del self._appointments[starts_at]
        return visit

    def move(self, phone: str, starts_at: datetime, new_starts_at: datetime, now: datetime) -> Appointment:
        visit = self._visit_at(starts_at, phone, now)
        if new_starts_at == starts_at:
            raise BookingRefused("The visit is already at that time.")
        self._check_open(new_starts_at, now)

        moved = Appointment(visit.patient, visit.phone, new_starts_at)
        del self._appointments[starts_at]
        self._appointments[new_starts_at] = moved
        return moved

    def _visit_at(self, starts_at: datetime, phone: str, now: datetime) -> Appointment:
        visit = self._appointments.get(starts_at)
        if not visit or not visit.belongs_to(phone) or starts_at <= now:
            raise BookingRefused("I can't find an upcoming visit at that time under that phone number.")
        return visit

    def _check_open(self, starts_at: datetime, now: datetime) -> None:
        if starts_at <= now:
            raise BookingRefused("That time has already passed.")
        if starts_at.time() not in self.free_slots(starts_at.date(), now):
            raise BookingRefused("That time isn't available.")

    def _is_free(self, starts_at: datetime, now: datetime) -> bool:
        return starts_at > now and starts_at not in self._taken and starts_at not in self._appointments


def _visit_hours() -> list[time]:
    return [time(hour) for hour in range(OPENING_HOUR, CLOSING_HOUR) if hour != LUNCH_HOUR]


def _digits(phone: str) -> str:
    return "".join(character for character in phone if character.isdigit())


def open_clinic(today: date) -> Clinic:
    """The visits booked on earlier calls, plus some hours of the next two weeks taken by other patients."""
    return Clinic(load_appointments(), hours_taken_by_other_patients(today))


def hours_taken_by_other_patients(today: date) -> set[datetime]:
    return {
        datetime.combine(today + timedelta(days=offset), time(hour))
        for offset in range(DAYS_ALREADY_PARTLY_BOOKED)
        for hour in (10, 14, 15)
        if (offset + hour) % 2
    }


def load_appointments() -> list[Appointment]:
    if not APPOINTMENTS_FILE.exists():
        return []
    rows = json.loads(APPOINTMENTS_FILE.read_text())
    return [Appointment(row["patient"], row["phone"], datetime.fromisoformat(row["starts_at"])) for row in rows]


def save_appointments(clinic: Clinic) -> None:
    rows = [{"patient": visit.patient, "phone": visit.phone, "starts_at": visit.starts_at.isoformat()} for visit in clinic.appointments]
    # Written to a temporary file and renamed, so a call starting mid-save never reads half a file.
    partial = APPOINTMENTS_FILE.with_suffix(".partial")
    partial.write_text(json.dumps(rows, indent=2) + "\n")
    os.replace(partial, APPOINTMENTS_FILE)


def local_now() -> datetime:
    return datetime.now(TIMEZONE).replace(tzinfo=None)
