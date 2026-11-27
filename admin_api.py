"""The admin UI's backend: edits data/config.json, which the agent reads at the start of each call."""

from typing import get_args

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from agent import TOOLS
from config import AgentConfig, ToolName, load_config, save_config
from speech import SPEECH_PROVIDERS, SpeechProviderName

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


@app.get("/api/options")
def options() -> Options:
    speech = [
        SpeechOption(name=name, label=provider.label, voices=list(provider.voices), configured=provider.is_configured())
        for name, provider in SPEECH_PROVIDERS.items()
    ]
    tools = [ToolOption(name=name, description=TOOLS[name].info.description.strip()) for name in get_args(ToolName)]
    return Options(speech=speech, tools=tools)


@app.get("/api/config")
def read_config() -> AgentConfig:
    return load_config()


@app.put("/api/config")
def update_config(config: AgentConfig) -> AgentConfig:
    provider = SPEECH_PROVIDERS[config.speech]
    if not provider.is_configured():
        raise HTTPException(422, f"{provider.label} needs {', '.join(provider.required_env)} in .env")
    save_config(config)
    return config

