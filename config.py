import os
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

CONFIG_FILE = Path(__file__).parent / "config.json"

ToolName = Literal["check_availability", "book_appointment", "transfer_to_staff"]
Voice = Literal["alloy", "ash", "ballad", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer", "verse"]


class AgentConfig(BaseModel):
    """What an operator can change from the admin UI. Read at the start of every call."""

    name: str = Field(min_length=1, max_length=40)
    greeting: str = Field(min_length=1, max_length=300)
    voice: Voice
    instructions: str = Field(min_length=1, max_length=4000)
    tools: list[ToolName]


def load_config() -> AgentConfig:
    return AgentConfig.model_validate_json(CONFIG_FILE.read_text())


def save_config(config: AgentConfig) -> None:
    # Written to a temporary file and renamed, so a call starting mid-save never reads half a file.
    partial = CONFIG_FILE.with_suffix(".partial")
    partial.write_text(config.model_dump_json(indent=2) + "\n")
    os.replace(partial, CONFIG_FILE)
