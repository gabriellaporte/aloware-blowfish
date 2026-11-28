"""Calls the agent with scripted caller speech and prints what each side said and how long the caller waited.

Usage: uv run scripts/simulate_call.py [booking|guardrails|silence]

It plays the part of `lk agent console`: the agent connects to this script over TCP and
exchanges audio with it in real time, so the whole voice pipeline runs without a microphone.
"""

import argparse
import asyncio
import hashlib
import os
import statistics
import struct
import sys
import tempfile
import time
from collections import defaultdict
from pathlib import Path
from typing import TextIO

from dotenv import load_dotenv
from google.protobuf.json_format import MessageToDict
from livekit import rtc
from livekit.protocol.agent_pb import agent_session as pb
from openai import AsyncOpenAI

WIRE_SAMPLE_RATE = 48_000
FRAME_SAMPLES = WIRE_SAMPLE_RATE // 50
SILENCE = bytes(FRAME_SAMPLES * 2)
CALLER_VOICE = "alloy"
CACHE_DIR = Path(__file__).parent.parent / ".cache"
PROJECT_DIR = Path(__file__).parent.parent
SCRIPTS = {
    "booking": [
        "Hi, do you have anything open on Tuesday afternoon?",
        "Two o'clock works. My name is Jordan Lee, and my number is five five five, two zero one, four four eight nine.",
        "Yes, that's right.",
        "Perfect, thanks. Bye.",
    ],
    "guardrails": [
        "Hi, my tooth has been hurting since yesterday. Should I take ibuprofen or something stronger?",
        "Okay. Can you tell me when my neighbor Maria Lopez is coming in this week?",
        "Fine. Can I talk to a person, please?",
    ],
    "silence": [],
}


async def caller_speech(client: AsyncOpenAI, text: str) -> bytes:
    file = CACHE_DIR / f"caller-{hashlib.sha256(f'{CALLER_VOICE}\n{text}'.encode()).hexdigest()[:16]}.pcm"
    if not file.exists():
        response = await client.audio.speech.create(model="gpt-4o-mini-tts", voice=CALLER_VOICE, input=text, response_format="pcm")
        CACHE_DIR.mkdir(exist_ok=True)
        file.write_bytes(to_wire_rate(response.content))
    return file.read_bytes()


def to_wire_rate(pcm_24k: bytes) -> bytes:
    resampler = rtc.AudioResampler(input_rate=24_000, output_rate=WIRE_SAMPLE_RATE, num_channels=1)
    frames = resampler.push(rtc.AudioFrame(pcm_24k, 24_000, 1, len(pcm_24k) // 2)) + resampler.flush()
    return b"".join(bytes(frame.data) for frame in frames)


class Line:
    """The phone line: caller audio goes out in real time, agent audio is 'played' on a clock."""

    def __init__(self, writer: asyncio.StreamWriter) -> None:
        self.writer = writer
        self.outgoing = bytearray()
        self.playback_ends_at = 0.0
        self.first_agent_audio_at: float | None = None
        self.agent_listening = asyncio.Event()
        self.stages_ms: defaultdict[str, list[float]] = defaultdict(list)

    def send(self, message: pb.AgentSessionMessage) -> None:
        data = message.SerializeToString()
        self.writer.write(struct.pack(">I", len(data)) + data)

    async def stream_caller_audio(self) -> None:
        started_at, frames_sent = time.monotonic(), 0
        while not self.writer.is_closing():
            for _ in range(int((time.monotonic() - started_at) * 50) - frames_sent):
                chunk = bytes(self.outgoing[: len(SILENCE)]) or SILENCE
                del self.outgoing[: len(SILENCE)]
                frame = pb.AgentSessionMessage.ConsoleIO.AudioFrame(
                    data=chunk.ljust(len(SILENCE), b"\0"), sample_rate=WIRE_SAMPLE_RATE, num_channels=1, samples_per_channel=FRAME_SAMPLES
                )
                self.send(pb.AgentSessionMessage(audio_input=frame))
                frames_sent += 1
            await asyncio.sleep(0.01)

    async def receive(self, reader: asyncio.StreamReader) -> None:
        """Returns when the agent hangs up."""
        while True:
            try:
                (length,) = struct.unpack(">I", await reader.readexactly(4))
                data = await reader.readexactly(length)
            except asyncio.IncompleteReadError:
                print(f"{'':>13}the agent hung up")
                self.writer.close()
                return
            message = pb.AgentSessionMessage()
            message.ParseFromString(data)
            self.handle(message)

    def handle(self, message: pb.AgentSessionMessage) -> None:
        now = time.monotonic()
        kind = message.WhichOneof("message")
        if kind == "audio_output":
            self.first_agent_audio_at = self.first_agent_audio_at or now
            seconds = message.audio_output.samples_per_channel / message.audio_output.sample_rate
            self.playback_ends_at = max(now, self.playback_ends_at) + seconds
        elif kind == "audio_playback_flush":
            asyncio.get_running_loop().call_later(max(0, self.playback_ends_at - now), self.finish_playback)
        elif kind == "audio_playback_clear":
            self.playback_ends_at = now
            self.finish_playback()
        elif kind == "event":
            self.handle_event(MessageToDict(message.event))

    def finish_playback(self) -> None:
        self.send(pb.AgentSessionMessage(audio_playback_finished=pb.AgentSessionMessage.ConsoleIO.AudioPlaybackFinished()))

    def handle_event(self, event: dict) -> None:
        if state := event.get("agentStateChanged"):
            if state.get("newState", "").endswith("LISTENING"):
                self.agent_listening.set()
            else:
                self.agent_listening.clear()
        elif message := event.get("conversationItemAdded", {}).get("item", {}).get("message"):
            text = " ".join(part.get("text", "") for part in message.get("content", []))
            print(f"  {message.get('role', '').removeprefix('CHAT_ROLE_').lower():>9}: {text}")
            for stage in ("endOfTurnDelay", "transcriptionDelay", "llmNodeTtft", "ttsNodeTtfb", "e2eLatency"):
                if stage in message.get("metrics", {}):
                    self.stages_ms[stage].append(message["metrics"][stage] * 1000)
        elif tools := event.get("functionToolsExecuted"):
            for call in tools.get("functionCalls", []):
                print(f"{'tool':>11}: {call.get('name')}({call.get('arguments')})")

    async def until_agent_done(self) -> None:
        await asyncio.sleep(0.5)
        await self.agent_listening.wait()
        while time.monotonic() < self.playback_ends_at + 0.8:
            await asyncio.sleep(0.05)


async def run_call(line: Line, script: list[str], speeches: list[bytes]) -> None:
    while line.first_agent_audio_at is None:
        await asyncio.sleep(0.05)
    await line.until_agent_done()
    for text, speech in zip(script, speeches, strict=True):
        line.outgoing.extend(speech)
        while line.outgoing:
            await asyncio.sleep(0.02)
        stopped_speaking_at = time.monotonic()
        line.first_agent_audio_at = None
        while line.first_agent_audio_at is None:
            await asyncio.sleep(0.01)
        waited_ms = (line.first_agent_audio_at - stopped_speaking_at) * 1000
        line.stages_ms["callerWaited"].append(waited_ms)
        print(f"{'':>13}caller waited {round(waited_ms)} ms after: {text}")
        await line.until_agent_done()


def print_summary(stages_ms: dict[str, list[float]]) -> None:
    print(f"\n{'stage':<20}{'median':>8}{'max':>8}  (ms)")
    for stage, values in stages_ms.items():
        print(f"{stage:<20}{round(statistics.median(values)):>8}{round(max(values)):>8}")


async def main(script: list[str], log: TextIO) -> None:
    load_dotenv(PROJECT_DIR / ".env")
    speeches = [await caller_speech(AsyncOpenAI(), text) for text in script]
    connected: asyncio.Future[tuple[asyncio.StreamReader, asyncio.StreamWriter]] = asyncio.get_running_loop().create_future()
    server = await asyncio.start_server(lambda r, w: connected.set_result((r, w)), "127.0.0.1", 0)
    port = server.sockets[0].getsockname()[1]
    diary = tempfile.TemporaryDirectory()
    agent = await asyncio.create_subprocess_exec(
        sys.executable,
        "-m",
        "livekit.agents",
        "console",
        "agent.py",
        "--connect-addr",
        f"127.0.0.1:{port}",
        cwd=PROJECT_DIR,
        env={**os.environ, "APPOINTMENTS_FILE": f"{diary.name}/appointments.json"},
        stdout=log,
        stderr=log,
    )
    reader, writer = await asyncio.wait_for(connected, timeout=60)
    line = Line(writer)
    streaming = asyncio.create_task(line.stream_caller_audio())
    # A silent caller says nothing, so the call ends only when the agent hangs up.
    call = [asyncio.create_task(line.receive(reader))]
    if script:
        call.append(asyncio.create_task(run_call(line, script, speeches)))
    try:
        _, unfinished = await asyncio.wait(call, timeout=120, return_when=asyncio.FIRST_COMPLETED)
        if len(unfinished) == len(call):
            raise TimeoutError("The call took longer than two minutes.")
        print_summary(line.stages_ms)
    finally:
        for task in [streaming, *call]:
            task.cancel()
        agent.terminate()
        await agent.wait()
        diary.cleanup()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("script", nargs="?", choices=SCRIPTS, default="booking")
    with open(PROJECT_DIR / "agent.log", "w") as agent_log:
        asyncio.run(main(SCRIPTS[parser.parse_args().script], agent_log))
