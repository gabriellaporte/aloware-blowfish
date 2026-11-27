"""The services that hear the caller and speak the replies. The LLM is OpenAI either way."""

import os
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from livekit.agents import inference, stt, tts
from livekit.plugins import openai

SpeechProviderName = Literal["openai", "livekit"]


@dataclass(frozen=True)
class SpeechProvider:
    label: str
    voices: tuple[str, ...]
    required_env: tuple[str, ...]
    listener: Callable[[], stt.STT]
    speaker: Callable[[str], tts.TTS]

    def is_configured(self) -> bool:
        return all(os.environ.get(name) for name in self.required_env)


SPEECH_PROVIDERS: dict[SpeechProviderName, SpeechProvider] = {
    "openai": SpeechProvider(
        label="OpenAI (needs only the OpenAI key)",
        voices=("alloy", "ash", "ballad", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer", "verse"),
        required_env=("OPENAI_API_KEY",),
        listener=lambda: openai.STT(use_realtime=True),
        speaker=lambda voice: openai.TTS(voice=voice),
    ),
    "livekit": SpeechProvider(
        label="Deepgram through LiveKit Inference (faster, needs LiveKit Cloud keys)",
        voices=("thalia", "andromeda", "helena", "asteria", "apollo", "orion"),
        required_env=("LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"),
        listener=lambda: inference.STT("deepgram/nova-3"),
        speaker=lambda voice: inference.TTS("deepgram/aura-2", voice=voice),
    ),
}
