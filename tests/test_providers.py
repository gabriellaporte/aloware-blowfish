import pytest

from providers import speaker_for


def test_an_agent_speaks_through_another_provider_when_its_own_keys_are_missing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.delenv("LIVEKIT_API_KEY", raising=False)
    monkeypatch.delenv("LIVEKIT_API_SECRET", raising=False)

    speaker = speaker_for("livekit", "asteria")

    assert speaker.provider == "api.openai.com"
