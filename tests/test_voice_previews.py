from calls.providers import SPEECH_PROVIDERS
from scripts.record_voice_previews import PREVIEW_DIR


def test_every_voice_has_a_recorded_preview() -> None:
    voices = [f"{speech}-{voice}" for speech, provider in SPEECH_PROVIDERS.items() for voice in provider.voices]

    assert [voice for voice in voices if not (PREVIEW_DIR / f"{voice}.mp3").is_file()] == []
