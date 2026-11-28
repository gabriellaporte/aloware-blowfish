"""Records a short sample of each voice the admin offers that has none yet, so its voice picker plays them instantly and for free.

Usage: uv run -m scripts.record_voice_previews (needs both the OpenAI and the LiveKit keys)
"""

import asyncio
from pathlib import Path

import av
import numpy as np
from dotenv import load_dotenv
from livekit import rtc
from livekit.agents.utils import http_context

from calls.providers import SPEECH_PROVIDERS

PREVIEW_DIR = Path(__file__).parent.parent / "admin" / "public" / "voices"
SAMPLE = "Hi, thanks for calling. How can I help you today?"


async def record(speech: str, voice: str) -> None:
    file = PREVIEW_DIR / f"{speech}-{voice}.mp3"
    if file.exists():
        return
    speaker = SPEECH_PROVIDERS[speech].speaker(voice)
    audio = rtc.combine_audio_frames([event.frame async for event in speaker.synthesize(SAMPLE)])
    samples = np.frombuffer(audio.data, dtype=np.int16).reshape(1, -1)
    with av.open(str(file), "w") as container:
        stream = container.add_stream("libmp3lame", rate=audio.sample_rate, layout="mono")
        frame = av.AudioFrame.from_ndarray(samples, format="s16", layout="mono")
        frame.sample_rate = audio.sample_rate
        container.mux(stream.encode(frame))
        container.mux(stream.encode(None))
    print(f"recorded {speech} {voice}")


async def main() -> None:
    load_dotenv(".env")
    PREVIEW_DIR.mkdir(exist_ok=True)
    # Outside a call, LiveKit's plugins need an HTTP session opened for them.
    async with http_context.open():
        await asyncio.gather(*(record(speech, voice) for speech, provider in SPEECH_PROVIDERS.items() for voice in provider.voices))


if __name__ == "__main__":
    asyncio.run(main())
