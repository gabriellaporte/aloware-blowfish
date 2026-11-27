from dotenv import load_dotenv
from livekit.agents import Agent, AgentServer, AgentSession, JobContext, cli
from livekit.plugins import openai, silero

load_dotenv()

server = AgentServer()


@server.rtc_session()
async def entrypoint(ctx: JobContext) -> None:
    session = AgentSession(
        stt=openai.STT(),
        llm=openai.LLM(model="gpt-4.1-mini"),
        tts=openai.TTS(),
        vad=silero.VAD.load(),
    )
    await session.start(room=ctx.room, agent=Agent(instructions="You are a friendly phone receptionist. Keep replies short."))
    session.say("Hi, thanks for calling. How can I help?")


if __name__ == "__main__":
    cli.run_app(server)
