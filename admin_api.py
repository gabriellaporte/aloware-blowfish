"""The admin UI's backend: edits data/agents.json, which the agent reads at the start of each call."""

import os
import secrets
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import get_args

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from livekit import api
from pydantic import BaseModel

from agent import AGENT_NAME
from config import AgentConfig, LastAgent, NewAgent, Roster, ToolName, UnknownAgent, load_roster, save_roster
from providers import SPEECH_PROVIDERS, SpeechProviderName
from tools import TOOLS

load_dotenv()

ADMIN_BUILD = Path(__file__).parent / "admin" / "dist"
BROWSER_CALL_ENV = ("LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET")

app = FastAPI(title="Voice agents admin")
roster_lock = threading.Lock()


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


def require_configured(speech: SpeechProviderName) -> None:
    provider = SPEECH_PROVIDERS[speech]
    if not provider.is_configured():
        raise HTTPException(422, f"{provider.label} needs {', '.join(provider.required_keys)} in .env")


@contextmanager
def editing_roster() -> Iterator[Roster]:
    """Loads the roster and saves it back, one request at a time, so two edits never overwrite each other."""
    with roster_lock:
        roster = load_roster()
        yield roster
        save_roster(roster)


@app.exception_handler(UnknownAgent)
def unknown_agent(_: Request, error: UnknownAgent) -> JSONResponse:
    return JSONResponse({"detail": str(error)}, status_code=404)


@app.exception_handler(LastAgent)
def last_agent(_: Request, error: LastAgent) -> JSONResponse:
    return JSONResponse({"detail": str(error)}, status_code=409)


@app.get("/api/options")
def options() -> Options:
    speech = [
        SpeechOption(name=name, label=provider.label, voices=list(provider.voices), configured=provider.is_configured())
        for name, provider in SPEECH_PROVIDERS.items()
    ]
    tools = [ToolOption(name=name, description=TOOLS[name].info.description.strip()) for name in get_args(ToolName)]
    return Options(speech=speech, tools=tools, browser_calls=browser_calls_configured())


@app.get("/api/agents")
def list_agents() -> list[AgentConfig]:
    return load_roster().agents


@app.post("/api/agents", status_code=201)
def create_agent(new: NewAgent) -> AgentConfig:
    require_configured(new.speech)
    with editing_roster() as roster:
        return roster.add(new)


@app.get("/api/agents/{agent_id}")
def read_agent(agent_id: str) -> AgentConfig:
    return load_roster().find(agent_id)


@app.put("/api/agents/{agent_id}")
def update_agent(agent_id: str, agent: AgentConfig) -> AgentConfig:
    if agent.id != agent_id:
        raise HTTPException(422, "The agent's id cannot change.")
    require_configured(agent.speech)
    with editing_roster() as roster:
        roster.replace(agent)
    return agent


@app.delete("/api/agents/{agent_id}")
def delete_agent(agent_id: str) -> list[AgentConfig]:
    with editing_roster() as roster:
        roster.remove(agent_id)
    return roster.agents


@app.post("/api/agents/{agent_id}/calls")
def start_call(agent_id: str) -> CallAccess:
    """Opens a new room with the agent dispatched to it, and lets the browser join it."""
    if not browser_calls_configured():
        raise HTTPException(503, f"Calls from the browser need {', '.join(BROWSER_CALL_ENV)} in .env")
    agent = load_roster().find(agent_id)
    room = f"call-{agent.id}-{secrets.token_hex(4)}"
    dispatch = api.RoomAgentDispatch(agent_name=AGENT_NAME, metadata=agent.id)
    token = (
        api.AccessToken()
        .with_identity("caller")
        .with_grants(api.VideoGrants(room_join=True, room=room))
        .with_room_config(api.RoomConfiguration(agents=[dispatch]))
        .to_jwt()
    )
    return CallAccess(url=os.environ["LIVEKIT_URL"], token=token)


# Docker serves the built admin from here; in development Vite serves it and proxies /api.
if ADMIN_BUILD.is_dir():
    app.mount("/", StaticFiles(directory=ADMIN_BUILD, html=True))
