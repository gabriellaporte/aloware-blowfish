import pytest

from calls.providers import MissingKeys, language_model, speaker_for


def test_an_agent_speaks_through_another_provider_when_its_own_keys_are_missing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.delenv("LIVEKIT_API_KEY", raising=False)
    monkeypatch.delenv("LIVEKIT_API_SECRET", raising=False)

    speaker = speaker_for("livekit", "asteria")

    assert speaker.provider == "api.openai.com"


def test_the_model_runs_through_livekit_inference_without_an_openai_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.setenv("LIVEKIT_API_KEY", "key")
    monkeypatch.setenv("LIVEKIT_API_SECRET", "a-secret-long-enough-to-sign-a-token")

    assert language_model().provider == "livekit"


def test_a_call_without_any_keys_says_which_ones_to_set(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("OPENAI_API_KEY", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"):
        monkeypatch.delenv(name, raising=False)

    with pytest.raises(MissingKeys, match="OPENAI_API_KEY"):
        language_model()
    with pytest.raises(MissingKeys, match="OPENAI_API_KEY"):
        speaker_for("livekit", "asteria")
