"""The AI services behind a call. Each one falls back to the other provider when its keys are set."""

import os
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from livekit.agents import inference, llm, stt, tts
from livekit.plugins import openai

LLM_MODEL = "gpt-4.1-mini"
OPENAI_KEYS = ("OPENAI_API_KEY",)
LIVEKIT_KEYS = ("LIVEKIT_API_KEY", "LIVEKIT_API_SECRET")
# The model starts answering in about 0.6 s; a request still silent after 2 s has stalled, so try the next one.
LLM_ATTEMPT_SECONDS = 2.0

SpeechProviderName = Literal["cartesia", "livekit", "openai"]
# LiveKit Inference takes Cartesia voices by id; these are the English ones its docs list.
CARTESIA_VOICES = {
    "jacqueline": "9626c31c-bec5-4cca-baa8-f8ba9e84c8bc",
    "blake": "a167e0f3-df7e-4d52-a9c3-f949145efdab",
    "robyn": "f31cc6a7-c1e8-4764-980c-60a361443dd1",
}


class MissingKeys(RuntimeError):
    def __init__(self) -> None:
        super().__init__("Set OPENAI_API_KEY, or LIVEKIT_API_KEY and LIVEKIT_API_SECRET, in .env")


def has_keys(names: tuple[str, ...]) -> bool:
    return all(os.environ.get(name) for name in names)


@dataclass(frozen=True)
class SpeechProvider:
    label: str
    voices: tuple[str, ...]
    required_keys: tuple[str, ...]
    listener: Callable[[], stt.STT]
    speaker: Callable[[str], tts.TTS]

    def is_configured(self) -> bool:
        return has_keys(self.required_keys)


SPEECH_PROVIDERS: dict[SpeechProviderName, SpeechProvider] = {
    "cartesia": SpeechProvider(
        label="Cartesia via LiveKit Inference",
        voices=tuple(CARTESIA_VOICES),
        required_keys=LIVEKIT_KEYS,
        listener=lambda: inference.STT("deepgram/nova-3"),
        speaker=lambda voice: inference.TTS("cartesia/sonic-3", voice=CARTESIA_VOICES[voice], language="en"),
    ),
    "livekit": SpeechProvider(
        label="Deepgram via LiveKit Inference",
        voices=("andromeda", "thalia", "helena", "asteria", "apollo", "orion"),
        required_keys=LIVEKIT_KEYS,
        listener=lambda: inference.STT("deepgram/nova-3"),
        speaker=lambda voice: inference.TTS("deepgram/aura-2", voice=voice),
    ),
    "openai": SpeechProvider(
        label="OpenAI",
        voices=("alloy", "ash", "ballad", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer", "verse"),
        required_keys=OPENAI_KEYS,
        # Without a setting, the model once heard a caller's "Bye." as Chinese.
        listener=lambda: openai.STT(use_realtime=True, prompt="A caller speaking English to a dental clinic's front desk."),
        speaker=lambda voice: openai.TTS(voice=voice),
    ),
}


def listener_for(speech: SpeechProviderName) -> stt.STT:
    return stt.FallbackAdapter([provider.listener() for provider in _chosen_then_backups(speech)])


def speaker_for(speech: SpeechProviderName, voice: str) -> tts.TTS:
    chosen = SPEECH_PROVIDERS[speech]
    return tts.FallbackAdapter([provider.speaker(voice if provider is chosen else provider.voices[0]) for provider in _chosen_then_backups(speech)])


def language_model() -> llm.LLM:
    models: list[llm.LLM] = []
    if has_keys(OPENAI_KEYS):
        models.append(openai.LLM(model=LLM_MODEL))
    if has_keys(LIVEKIT_KEYS):
        models.append(inference.LLM(f"openai/{LLM_MODEL}"))
    if not models:
        raise MissingKeys
    return llm.FallbackAdapter(models, attempt_timeout=LLM_ATTEMPT_SECONDS)


def _chosen_then_backups(speech: SpeechProviderName) -> list[SpeechProvider]:
    """Only providers with keys, so an agent set to a provider whose keys are missing still talks through another."""
    chosen = SPEECH_PROVIDERS[speech]
    in_order = [chosen, *(provider for provider in SPEECH_PROVIDERS.values() if provider is not chosen)]
    configured = [provider for provider in in_order if provider.is_configured()]
    if not configured:
        raise MissingKeys
    return configured
