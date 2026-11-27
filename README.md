# Bright Smile Dental receptionist

A phone receptionist for a small dental clinic, built with the LiveKit Agents SDK (Python). Riley answers the call, checks open times, books a visit and hands the caller to a person when needed. A small React admin edits her instructions, persona, voice and tools, and every new call picks up the saved settings.

## Run it

### Option A: Docker, talk in the browser (about 3 minutes)

You need Docker, an OpenAI API key and a LiveKit Cloud project (the free plan is enough; the keys are under Settings → API Keys).

1. Copy `.env.example` to `.env` and fill in the four values.
2. Run `docker compose up`.
3. Open http://localhost:8340 and press **Call the receptionist**. Allow the microphone and say hi.

Edit anything on the page, press Save, hang up and call again to hear the change. `docker compose logs -f agent` shows the transcript of each call.

### Option B: only an OpenAI key, talk in the terminal

You need [uv](https://docs.astral.sh/uv/getting-started/installation/), which installs the right Python by itself. On Linux, also install PortAudio (`sudo apt install libportaudio2`); Windows and macOS already have what the microphone needs.

1. Copy `.env.example` to `.env` and fill in `OPENAI_API_KEY`.
2. Run `uv sync`.
3. Run `uv run -m livekit.agents console agent.py` and talk.

To use the admin page with this option, run `docker compose up admin` next to it and open http://localhost:8340. Without Docker: `uv run uvicorn admin_api:app --port 8340` in one terminal and `npm install && npm run dev` inside `admin/` in another (needs Node 22), then open the address Vite prints.

## What I built

- **Scenario.** A caller wants a cleaning on Tuesday afternoon. Riley checks the diary, offers times, takes the name and phone number, reads the number back digit by digit and books.
- **Tools.** `check_availability`, `book_appointment` and `transfer_to_staff`. Each one can be switched off in the admin, and the model only sees the ones that are on. The diary is generated fresh for each call from today's date, with some slots already taken, so the demo works on any day.
- **Guardrails.** The clinic refuses bookings with no name, a short phone number, a past time or a taken slot, and Riley reads the refusal to the caller. The prompt keeps her from giving medical advice, sends emergencies to 911, never shares other patients' details and steers off-topic talk back to the clinic. These rules sit after the editable instructions and are not editable, so an operator cannot remove them by accident.
- **Sounding like a phone call.** Short answers, one question at a time, times said the way people say them ("two p.m."), a few words before each lookup so there is no dead air, and no lists or markdown that would sound odd when spoken.
- **Trying it without a microphone.** `uv run scripts/simulate_call.py` plays a scripted booking call, and `uv run scripts/simulate_call.py guardrails` asks for medication advice and another patient's visit, then for a person.
- **Config.** `data/config.json`, validated with Pydantic. The agent reads it at the start of every call, so a change needs no restart.

### Decisions

- **No database.** The admin API and the agent share one JSON file, as the brief allows. Saving writes a temporary file and renames it, so a call that starts mid-save never reads half a file.
- **OpenAI by default.** The STT, LLM and TTS all run on one OpenAI key, so anyone can try it. LiveKit Inference is an option in the admin and needs no extra key beyond the LiveKit project.
- **Speech providers in one table.** `providers.py` maps each provider to its STT, TTS and voices. A new one, such as Deepgram with its own key, is one entry.
- **The clinic keeps New York time.** The diary, the booking check and the date in the prompt use the clinic's clock, not the machine's, so a container on UTC or a reviewer in another zone gets the same answers.
- **`gpt-4.1-mini` for the LLM.** It made the right tool calls in every scripted run and starts answering in about 0.6 s.

## Bonus: latency

A phone call feels broken after about a second of silence, so I measured every stage before changing anything.

`uv run scripts/simulate_call.py` plays a scripted caller into the agent through the console's TCP protocol, in real time, with synthetic speech. It prints how long the caller waited after each line and the median of each stage, using the per-turn metrics LiveKit attaches to every message. LiveKit's own `e2eLatency` agrees with the script's measurement within about 0.1 s.

Median time from the end of the caller's speech to the first audio of the reply, 16 turns each (4 scripted calls), console mode:

| Speech (LLM is `gpt-4.1-mini` in all rows) | Caller waited |
|---|---|
| OpenAI STT and TTS, with TTS style instructions | 3.1 s |
| OpenAI STT and TTS, without them (the default now) | 2.8 s |
| Deepgram Nova-3 and Aura-2 through LiveKit Inference | 1.5 s |
| Deepgram Nova-3 and Aura-2 with a direct Deepgram key | 1.4 s |

What I learned:

- OpenAI's TTS was the slowest stage, at about 1 s to the first audio byte. Aura-2 through LiveKit Inference starts in about 0.2 s.
- LiveKit Inference is about as fast as a direct Deepgram key, so there is no reason to ask reviewers for another account.
- The TTS style instructions cost about 0.2 s per reply, so I removed them.
- About 0.6 s is the end-of-turn wait (silence detection plus the turn detector). That is the next stage to tune, but cutting it too far makes the agent talk over people who pause mid-sentence.

## With more time

- Keep bookings in a real calendar instead of a diary generated per call.
- A phone number through LiveKit SIP, so it can be tested from a real phone.
- Automated evals of whole conversations: right tool, right arguments, guardrails held.
- Tune the end-of-turn wait and interruptions with real callers, not synthetic ones.
- Show each turn's latency live in the admin page.
