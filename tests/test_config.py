import pytest
from pydantic import ValidationError

from calls.agent_config import AgentConfig, LastAgent, NewAgent, Roster, UnknownAgent


def riley(agent_id: str = "0000000a") -> AgentConfig:
    return AgentConfig(
        id=agent_id,
        name="Riley",
        greeting="Hi, this is Riley.",
        speech="openai",
        voice="coral",
        instructions="You answer calls for a dental clinic.",
        tools=["check_availability"],
    )


def test_finds_an_agent_by_id() -> None:
    roster = Roster(agents=[riley("0000000a"), riley("0000000b")])

    assert roster.find("0000000b").id == "0000000b"


def test_refuses_an_unknown_id() -> None:
    with pytest.raises(UnknownAgent):
        Roster(agents=[riley()]).find("ffffffff")


def test_a_new_agent_starts_with_the_first_agents_instructions_and_tools() -> None:
    roster = Roster(agents=[riley()])

    agent = roster.add(NewAgent(name="Sam", greeting="Hello, Sam speaking.", speech="livekit", voice="thalia"))

    assert agent.id != "0000000a"
    assert (agent.name, agent.voice) == ("Sam", "thalia")
    assert (agent.instructions, agent.tools) == (riley().instructions, riley().tools)
    assert roster.agents[-1] == agent


def test_replaces_an_agent_in_place() -> None:
    roster = Roster(agents=[riley("0000000a"), riley("0000000b")])

    roster.replace(riley("0000000a").model_copy(update={"name": "Sam"}))

    assert [agent.name for agent in roster.agents] == ["Sam", "Riley"]


def test_keeps_the_last_agent() -> None:
    roster = Roster(agents=[riley()])

    with pytest.raises(LastAgent):
        roster.remove("0000000a")


def test_rejects_a_voice_from_another_provider() -> None:
    with pytest.raises(ValueError, match="openai has no voice named 'thalia'"):
        AgentConfig.model_validate(riley().model_dump() | {"voice": "thalia"})


def test_refuses_a_name_or_greeting_made_only_of_spaces() -> None:
    with pytest.raises(ValidationError, match="name"):
        NewAgent(name="   ", greeting="Hi.", speech="openai", voice="coral")
    with pytest.raises(ValidationError, match="greeting"):
        NewAgent(name="Sam", greeting="  ", speech="openai", voice="coral")
