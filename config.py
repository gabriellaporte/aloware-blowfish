import os
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from providers import SPEECH_PROVIDERS, SpeechProviderName

CONFIG_FILE = Path(__file__).parent / "data" / "config.json"

ToolName = Literal["check_availability", "book_appointment", "transfer_to_staff"]


class AgentConfig(BaseModel):
    """What an operator can change from the admin UI. Read at the start of every call."""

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


def load_config() -> AgentConfig:
    return AgentConfig.model_validate_json(CONFIG_FILE.read_text())


def save_config(config: AgentConfig) -> None:
    # Written to a temporary file and renamed, so a call starting mid-save never reads half a file.
    partial = CONFIG_FILE.with_suffix(".partial")
    partial.write_text(config.model_dump_json(indent=2) + "\n")
    os.replace(partial, CONFIG_FILE)
