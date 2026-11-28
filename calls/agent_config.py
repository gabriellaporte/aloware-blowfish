import os
import secrets
from pathlib import Path
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

from calls.providers import SPEECH_PROVIDERS, SpeechProviderName
from clinic.tools import TOOLS

ROSTER_FILE = Path(__file__).parent.parent / "data" / "agents.json"


def _known_tool(name: str) -> str:
    if name not in TOOLS:
        raise ValueError(f"No tool named {name!r}")
    return name


ToolName = Annotated[str, AfterValidator(_known_tool)]


class NewAgent(BaseModel):
    """What the admin asks for when it creates an agent."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=40)
    greeting: str = Field(min_length=1, max_length=300)
    speech: SpeechProviderName
    voice: str

    @model_validator(mode="after")
    def voice_belongs_to_speech_provider(self) -> "NewAgent":
        if self.voice not in SPEECH_PROVIDERS[self.speech].voices:
            raise ValueError(f"{self.speech} has no voice named {self.voice!r}")
        return self


class AgentConfig(NewAgent):
    """What an operator can change from the admin UI. Read at the start of every call."""

    id: str = Field(pattern=r"^[0-9a-f]{8}$")
    instructions: str = Field(min_length=1, max_length=4000)
    tools: list[ToolName]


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

    def add(self, new: NewAgent) -> AgentConfig:
        """A new agent starts with the first agent's instructions and tools, so it can take calls right away."""
        template = self.default()
        agent = AgentConfig(id=secrets.token_hex(4), instructions=template.instructions, tools=template.tools, **new.model_dump())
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
