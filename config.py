import os
import secrets
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from providers import SPEECH_PROVIDERS, SpeechProviderName

ROSTER_FILE = Path(__file__).parent / "data" / "agents.json"

ToolName = Literal["check_availability", "book_appointment", "transfer_to_staff"]


class AgentConfig(BaseModel):
    """What an operator can change from the admin UI. Read at the start of every call."""

    id: str = Field(pattern=r"^[0-9a-f]{8}$")
    name: str = Field(min_length=1, max_length=40)
    greeting: str = Field(min_length=1, max_length=300)
    speech: SpeechProviderName
    voice: str
    instructions: str = Field(min_length=1, max_length=4000)
    tools: list[ToolName]

    @model_validator(mode="after")
    def voice_belongs_to_speech_provider(self) -> "AgentConfig":
        if self.voice not in SPEECH_PROVIDERS[self.speech].voices:
            raise ValueError(f"{self.speech} has no voice named {self.voice!r}")
        return self


class UnknownAgent(LookupError):
    pass


class LastAgent(ValueError):
    pass


class Roster(BaseModel):
    """Every agent the admin manages. The first one answers console calls, which name no agent."""

    agents: list[AgentConfig] = Field(min_length=1)

    def find(self, agent_id: str) -> AgentConfig:
        for agent in self.agents:
            if agent.id == agent_id:
                return agent
        raise UnknownAgent(f"No agent with id {agent_id!r}")

    def default(self) -> AgentConfig:
        return self.agents[0]

    def add_copy_of_default(self) -> AgentConfig:
        agent = self.default().model_copy(update={"id": secrets.token_hex(4), "name": "New agent"})
        self.agents.append(agent)
        return agent

    def replace(self, agent: AgentConfig) -> None:
        position = self.agents.index(self.find(agent.id))
        self.agents[position] = agent

    def remove(self, agent_id: str) -> None:
        if len(self.agents) == 1:
            raise LastAgent("Keep at least one agent; console calls need one to answer.")
        self.agents.remove(self.find(agent_id))


def load_roster() -> Roster:
    return Roster.model_validate_json(ROSTER_FILE.read_text())


def save_roster(roster: Roster) -> None:
    # Written to a temporary file and renamed, so a call starting mid-save never reads half a file.
    partial = ROSTER_FILE.with_suffix(".partial")
    partial.write_text(roster.model_dump_json(indent=2) + "\n")
    os.replace(partial, ROSTER_FILE)
