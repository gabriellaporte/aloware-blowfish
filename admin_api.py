"""The admin UI's backend: edits data/config.json, which the agent reads at the start of each call."""

import os
import secrets
from pathlib import Path
from typing import get_args

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from livekit import api
from pydantic import BaseModel

from agent import AGENT_NAME, TOOLS
from config import AgentConfig, ToolName, load_config, save_config
from providers import SPEECH_PROVIDERS, SpeechProviderName

load_dotenv()

ADMIN_BUILD = Path(__file__).parent / "admin" / "dist"
BROWSER_CALL_ENV = ("LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET")

app = FastAPI(title="Receptionist admin")


class ToolOption(BaseModel):
    name: ToolName
    description: str


class SpeechOption(BaseModel):
    name: SpeechProviderName
    label: str
    voices: list[str]
    configured: bool


class Options(BaseModel):
    speech: list[SpeechOption]
    tools: list[ToolOption]
    browser_calls: bool


class CallAccess(BaseModel):
    url: str
    token: str


def browser_calls_configured() -> bool:
    return all(os.environ.get(name) for name in BROWSER_CALL_ENV)


@app.get("/api/options")
def options() -> Options:
    speech = [
        SpeechOption(name=name, label=provider.label, voices=list(provider.voices), configured=provider.is_configured())
        for name, provider in SPEECH_PROVIDERS.items()
    ]
    tools = [ToolOption(name=name, description=TOOLS[name].info.description.strip()) for name in get_args(ToolName)]
    return Options(speech=speech, tools=tools, browser_calls=browser_calls_configured())


@app.get("/api/config")
def read_config() -> AgentConfig:
    return load_config()


@app.put("/api/config")
def update_config(config: AgentConfig) -> AgentConfig:
    provider = SPEECH_PROVIDERS[config.speech]
    if not provider.is_configured():
        raise HTTPException(422, f"{provider.label} needs {', '.join(provider.required_keys)} in .env")
    save_config(config)
    return config


@app.post("/api/calls")
def start_call() -> CallAccess:
    """Opens a new room with the receptionist dispatched to it, and lets the browser join it."""
    if not browser_calls_configured():
        raise HTTPException(503, f"Calls from the browser need {', '.join(BROWSER_CALL_ENV)} in .env")
    room = f"call-{secrets.token_hex(4)}"
    token = (
        api.AccessToken()
        .with_identity("caller")
        .with_grants(api.VideoGrants(room_join=True, room=room))
        .with_room_config(api.RoomConfiguration(agents=[api.RoomAgentDispatch(agent_name=AGENT_NAME)]))
        .to_jwt()
    )
    return CallAccess(url=os.environ["LIVEKIT_URL"], token=token)


# Docker serves the built admin from here; in development Vite serves it and proxies /api.
if ADMIN_BUILD.is_dir():
    app.mount("/", StaticFiles(directory=ADMIN_BUILD, html=True))
