"""The admin UI's backend: reads and writes config.json, which the agent reads at the start of each call."""

from typing import get_args

from fastapi import FastAPI
from pydantic import BaseModel

from agent import TOOLS
from config import AgentConfig, ToolName, Voice, load_config, save_config

app = FastAPI(title="Receptionist admin")


class ToolOption(BaseModel):
    name: ToolName
    description: str


class Options(BaseModel):
    voices: list[Voice]
    tools: list[ToolOption]


@app.get("/api/options")
def options() -> Options:
    tools = [ToolOption(name=name, description=TOOLS[name].info.description.strip()) for name in get_args(ToolName)]
    return Options(voices=list(get_args(Voice)), tools=tools)


@app.get("/api/config")
def read_config() -> AgentConfig:
    return load_config()


@app.put("/api/config")
def update_config(config: AgentConfig) -> AgentConfig:
    save_config(config)
    return config
