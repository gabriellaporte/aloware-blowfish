from datetime import date, datetime, time

import pytest

from clinic import Appointment, BookingRefused, Clinic

MONDAY = date(2026, 11, 30)
SATURDAY = date(2026, 11, 28)
NOW = datetime(2026, 11, 27, 16, 0)


def test_offers_every_weekday_hour_except_lunch() -> None:
    assert Clinic().free_slots(MONDAY, now=NOW) == [time(9), time(10), time(11), time(13), time(14), time(15), time(16)]


def test_offers_only_the_hours_still_ahead_today() -> None:
    mid_afternoon = datetime(2026, 11, 27, 14, 30)

    assert Clinic().free_slots(mid_afternoon.date(), now=mid_afternoon) == [time(15), time(16)]


def test_is_closed_on_weekends() -> None:
    assert Clinic().free_slots(SATURDAY, now=NOW) == []


def test_books_a_free_slot_and_then_stops_offering_it() -> None:
    clinic = Clinic()

    appointment = clinic.book("Jordan Lee", "5552014489", datetime(2026, 11, 30, 14), now=NOW)

    assert appointment == Appointment("Jordan Lee", "5552014489", datetime(2026, 11, 30, 14))
    assert time(14) not in clinic.free_slots(MONDAY, now=NOW)


@pytest.mark.parametrize(
    ("patient", "phone", "starts_at", "reason"),
    [
        ("Jordan Lee", "5552014489", datetime(2026, 11, 30, 12), "isn't available"),
        ("Jordan Lee", "5552014489", datetime(2026, 11, 28, 10), "isn't available"),
        ("Jordan Lee", "5552014489", datetime(2026, 11, 27, 9), "already passed"),
        ("Jordan Lee", "555", datetime(2026, 11, 30, 9), "full phone number"),
        ("  ", "5552014489", datetime(2026, 11, 30, 9), "name"),
    ],
)
def test_refuses_bookings_the_clinic_cannot_take(patient: str, phone: str, starts_at: datetime, reason: str) -> None:
    with pytest.raises(BookingRefused, match=reason):
        Clinic().book(patient, phone, starts_at, now=NOW)


def test_refuses_a_slot_someone_else_holds() -> None:
    clinic = Clinic([Appointment("Someone", "5550000000", datetime(2026, 11, 30, 9))])

    with pytest.raises(BookingRefused, match="isn't available"):
        clinic.book("Jordan Lee", "5552014489", datetime(2026, 11, 30, 9), now=NOW)


def test_refuses_a_phone_number_without_its_area_code() -> None:
    with pytest.raises(BookingRefused, match="heard 9 digits"):
        Clinic().book("Jordan Lee", "555201448", datetime(2026, 11, 30, 9), now=NOW)
