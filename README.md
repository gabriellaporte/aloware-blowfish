<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="admin/public/blowfish-on-dark.png">
    <img src="admin/public/blowfish.png" alt="Blowfish logo" width="104">
  </picture>
</p>

<h1 align="center">Blowfish</h1>

<p align="center">
  Riley, a phone receptionist for a dental clinic, built on LiveKit Agents,<br>
  and the admin that shapes her voice, instructions and tools.
</p>

<p align="center">
  <img alt="Python 3.13" src="https://img.shields.io/badge/Python-3.13-1A4140?style=flat-square&logo=python&logoColor=D0F27A">
  <img alt="LiveKit Agents 1.8" src="https://img.shields.io/badge/LiveKit_Agents-1.8-1A4140?style=flat-square">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-1A4140?style=flat-square&logo=react&logoColor=D0F27A">
  <img alt="Docker Compose" src="https://img.shields.io/badge/Docker-Compose-1A4140?style=flat-square&logo=docker&logoColor=D0F27A">
</p>

<p align="center">
  <a href="#run-it"><b>Run it</b></a> ·
  <a href="#what-i-built"><b>What I built</b></a> ·
  <a href="#bonus-latency"><b>Latency</b></a> ·
  <a href="#with-more-time"><b>With more time</b></a>
</p>

<p align="center">
  <img src="docs/call.png" alt="A call with Riley in the admin: she reads three open Tuesday times while the live transcript fills in" width="100%">
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/agents.png" alt="The agents page: Riley's card with her voice, first message and tools, and a card to create a new agent"></td>
    <td width="50%"><img src="docs/editor.png" alt="Riley's editor: name, voice with a sample to play, first message and instructions"></td>
  </tr>
  <tr>
    <td align="center"><sub>Every agent, with a readiness check for each key in <code>.env</code></sub></td>
    <td align="center"><sub>Edits apply from the next call, with no restart</sub></td>
  </tr>
</table>

A phone receptionist for a small dental clinic, built with the LiveKit Agents SDK (Python). Riley answers the call, checks open times, books, finds, moves and cancels visits, hands the caller to a person when needed and hangs up after the goodbye. A small React admin lists the agents, creates new ones, edits each one's instructions, persona, voice and tools, and calls them from the browser. Every new call picks up the saved settings.

## Run it

### Option A: Docker, talk in the browser (about 3 minutes)

You need Docker and a LiveKit Cloud project (the free plan is enough; the keys are under Settings → API Keys). An OpenAI API key is optional here: the latency numbers below were measured with one, and without it the same model runs through LiveKit Inference.

1. Copy `.env.example` to `.env` and fill in the three LiveKit values, plus the OpenAI key if you have one.
2. Run `docker compose up`.
3. Open http://localhost:8340, press **Call** next to Riley, then **Call Riley**. Allow the microphone and say hi.

Edit an agent, press Save, and call again to hear the change. `docker compose logs -f agent` shows the transcript of each call.

### Option B: only an OpenAI key, talk in the terminal

You need [uv](https://docs.astral.sh/uv/getting-started/installation/), which installs the right Python by itself. On Linux, also install PortAudio (`sudo apt install libportaudio2`); Windows and macOS already have what the microphone needs.

1. Copy `.env.example` to `.env` and fill in `OPENAI_API_KEY`.
2. Run `uv sync`.
3. Run `uv run agent.py console` and talk. The console always calls the first agent in the list, and without LiveKit keys it speaks with an OpenAI voice.

To use the admin page with this option, run `docker compose up admin` next to it and open http://localhost:8340. Without Docker: `uv run uvicorn admin_api:app --port 8340` in one terminal and `npm install && npm run dev` inside `admin/` in another (needs Node 22), then open the address Vite prints.

## What I built

- **Where things live.** `agent.py` runs the calls and `admin_api.py` serves the admin; both stay at the root because they are what you start. `clinic/` is the dental clinic: its diary and the tools that read and change it. `calls/` is what each call is made from: the agents' saved settings, the prompt and the speech and model providers. What an operator can edit (name, voice, greeting, instructions, tools) lives in `data/agents.json`; `calls/prompt.py` adds the dates, the phone style and the safety rules after it.
- **Scenario.** A caller wants a cleaning on Tuesday afternoon. Riley checks the diary, offers times, takes the name and phone number, reads the number back and books.
- **Tools.** `check_availability`, `book_appointment`, `find_appointment`, `move_appointment`, `cancel_appointment` and `transfer_to_staff`. Each one can be switched off in the admin, and the model only sees the ones that are on. `end_call` is always on: the agent says its goodbye, which the caller cannot cut short, and then hangs up. A caller's visits are found by phone number, so a family can share one; bookings are saved to `data/appointments.json`, so a visit booked on one call can be moved or cancelled on the next. Some hours of the next two weeks are taken by other patients, so the demo works on any day.
- **When things go wrong.** If a provider fails, the call switches to the other one (OpenAI or LiveKit Inference) without the caller noticing. If every provider of a stage fails, the caller hears a recorded apology and the call ends, instead of silence. A caller who goes quiet is asked twice whether they are still there, then the agent says goodbye and hangs up.
- **Guardrails.** The clinic refuses bookings with no name, a short phone number, a past time or a taken slot, and Riley reads the refusal to the caller. The prompt keeps her from giving medical advice, sends emergencies to 911, never says who holds a time or whether someone is a patient, and steers off-topic talk back to the clinic. A caller's visits are found only by the phone number they were booked with, so anyone who knows the number can see and change them; a real clinic would also ask for a date of birth. These rules sit after the editable instructions and are not editable, so an operator cannot remove them by accident.
- **Sounding like a phone call.** Short answers, one question at a time, times, dates and phone numbers written the usual way ("2:00 PM", "(555) 201-4489") so the voice reads them naturally and the transcript is easy to read, a few words before each lookup so there is no dead air, and no lists or markdown that would sound odd when spoken. Riley reads back the name, time and number and waits for a yes before booking, and offers at most three times; `check_availability` splits the open times into morning and afternoon and repeats that limit, because the prompt alone did not stop her from reading all five.
- **Dates the caller says.** The prompt lists the next 14 days with their dates. Without it, "next Monday" was booked a week late on a real call.
- **Trying it without a microphone.** `uv run scripts/simulate_call.py` plays a scripted booking call, `uv run scripts/simulate_call.py guardrails` asks for medication advice and another patient's visit, then for a person, and `uv run scripts/simulate_call.py silence` says nothing at all.
- **Confused callers.** `uv run -m scripts.roleplay_calls` runs 18 calls in text mode: a model plays a caller who changes their mind, cancels and then moves instead, gives a short or wrong number, asks for a Saturday or for another patient's visit, and another model grades each call against the diary it left. These calls found the week-late Monday, the five times read at once, the invented teeth whitening and the "nobody is booked at 9" answer. The grader sometimes flags a call that is fine, so a failure is a pointer to its transcript in `.cache/roleplay/`, not a verdict.
- **Several agents.** `data/agents.json` holds every agent, validated with Pydantic. A browser call names its agent in LiveKit's dispatch metadata, and the worker loads that agent when the call starts, so a change needs no restart.
- **The admin.** A sidebar with a setup panel that shows which providers have keys, a dialog that creates an agent only once its form is finished, a voice picker you can type into with a sample of every voice, and a confirmation before deleting. `uv run -m scripts.record_voice_previews` records the samples with the same TTS models the calls use.
- **The call room.** A page per call laid out like a video call: a tile for each side with live voice bars, the agent's state, the live transcript, mute and hang-up. It opens with a View Transition, so the agent's avatar moves from the list into its tile. When the call ends, a summary page shows how long it lasted, who hung up and the whole transcript, with one bubble per turn even when the caller paused mid-sentence. It uses LiveKit's React session hooks, so the connection, the agent's state and the transcript come from the SDK instead of hand-written event handling.

### Decisions

- **The first message is its own field.** It is spoken word for word as the call connects, with no model call, so the caller hears it at once and it always says the same thing.
- **No database.** The admin API and the agent share one JSON file, as the brief allows. Saving writes a temporary file and renames it, so a call that starts mid-save never reads half a file, and the API saves one edit at a time. Bookings live in `data/appointments.json` the same way. Each call reads the diary when it starts, so two calls at the same moment could overwrite each other's booking; a real calendar would fix that.
- **One worker, many agents.** A single worker serves every agent and reads the agent's settings when a call starts, instead of one worker per agent. That keeps "edit, then call again" instant.
- **Deepgram's Andromeda by default, OpenAI underneath.** Riley speaks with Deepgram's Aura-2 Andromeda through LiveKit Inference; Aura-2 was the fastest speech I measured. A call uses only providers whose keys are set, so with just an OpenAI key every stage runs on OpenAI. Cartesia sounds the most natural and comes first in the voice picker; OpenAI comes last.
- **Speech providers in one table.** `calls/providers.py` maps each provider to its STT, TTS and voices, and wraps them in LiveKit's fallback adapters. A new one, such as Deepgram with its own key, is one entry.
- **My own `end_call` tool.** LiveKit's `EndCallTool` lets the caller's next words cut its goodbye short, and in testing a trailing "Bye." ended the call in silence. Mine takes the goodbye as an argument and plays it without interruptions before closing the session.
- **The clinic keeps New York time.** The diary, the booking check and the date in the prompt use the clinic's clock, not the machine's, so a container on UTC or a reviewer in another zone gets the same answers.
- **A word to interrupt, and LiveKit's adaptive model on top.** The caller can cut Riley off with any word, but a cough or line noise, which has no words, no longer stops her mid-sentence. I tried two words first: a one-word "Yes." said over the end of her question was dropped, and she asked whether the caller was still there. One word still let an agreeing "uh-huh" cut her off, so I turned on LiveKit's adaptive interruption model, which the SDK leaves off outside LiveKit Cloud unless you ask for it. In browser calls with the same recorded caller, an "uh-huh" over her list of times stopped her 2 of 2 times without the model and 0 of 3 with it, and "Sorry, actually, can you make it four?" still cut her off within about half a second. On an earlier day its requests from Brazil timed out and it switched itself off, so the one-word rule stays underneath as the fallback.
- **The yes before a change is left to the prompt.** Riley reads the details back and waits for a yes, and in three runs of the confused-caller calls she never saved early; when I shortened her lines she started asking "Is that right?" and booking in the same breath, so I kept the longer lines. The `confirm-hold` branch makes it a rule in code: booking, moving and cancelling only hold the change, and a `confirm_change` tool saves it only once the caller has spoken after the hold. A forced test refused 3 of 3 early saves. It needs a second model reply on the read-back turn, so the caller either hears the details twice or waits about 0.9 s longer, and I have not merged it.
- **When to use a tool lives in the tool.** With `transfer_to_staff` switched off in the admin, Riley still promised to transfer callers, 5 of 5 times in text calls, because her instructions and the fixed rules both said "offer to transfer". Telling her in the prompt which tools were off changed nothing (0 of 10). What worked was moving each "when to do this" into the tool's own description, so it disappears with the tool, and one fixed rule: never say you will transfer, cancel, call back or pass on a message unless a tool does it, and never claim to be a person. After that she promised no transfer in 7 of 7 tries and in a voice call. The limit: with `cancel_appointment` off, a caller who asks to cancel is still asked "do you want to cancel this visit?" (3 of 3), because the request itself names the action.
- **`gpt-4.1-mini` for the LLM.** It made the right tool calls in every scripted run and starts answering in about 0.6 s.

## Bonus: latency

A phone call feels broken after about a second of silence, so I measured every stage before changing anything.

`uv run scripts/simulate_call.py` plays a scripted caller into the agent through the console's TCP protocol, in real time, with synthetic speech. It prints how long the caller waited after each line and the median of each stage, using the per-turn metrics LiveKit attaches to every message. LiveKit's own `e2eLatency` agrees with the script's measurement within about 0.1 s.

Median time from the end of the caller's speech to the first audio of the reply, 16 turns each (4 scripted calls), console mode:

| Speech (LLM is `gpt-4.1-mini` in all rows) | Caller waited |
|---|---|
| OpenAI STT and TTS, with TTS style instructions | 3.1 s |
| OpenAI STT and TTS, without them (used when only an OpenAI key is set) | 2.8 s |
| Deepgram Nova-3 and Aura-2 through LiveKit Inference | 1.5 s |
| Deepgram Nova-3 and Cartesia Sonic-3 through LiveKit Inference (12 turns) | 1.7 s |
| Deepgram Nova-3 and Aura-2 with a direct Deepgram key | 1.4 s |

What I learned:

- OpenAI's TTS was the slowest stage, at about 1 s to the first audio byte. Aura-2 through LiveKit Inference starts in about 0.2 s.
- LiveKit Inference is about as fast as a direct Deepgram key, so there is no reason to ask reviewers for another account.
- The TTS style instructions cost about 0.2 s per reply, so I removed them.
- In one run the OpenAI request stalled and the caller waited 9 s before the fallback answered. The model normally starts in about 0.6 s, so the agent now gives up on a request after 2 s and asks the other provider. The fallbacks themselves add nothing: 2.91 s median with them, 2.92 s without, over 12 turns.
- Booking is the slowest turn. After "Yes, that's right" the agent has to book before it can answer, so the caller waited 2.7 to 3.7 s, against 1.3 to 2.1 s for the other turns (4 scripted calls). On lookups Riley says "Let me check" while the tool runs; asking her to do the same before booking made her skip the words on lookups too. A soft typing sound from LiveKit's `BackgroundAudioPlayer` now plays while she uses the diary: it starts with a diary tool, runs under any "Let me check" and stops just before the answer. LiveKit keeps 400 ms of that sound buffered, so the agent stops it when the answer's first words reach the voice, not when her voice starts playing. Plain pauses, where she is only working out what to say, stay silent, as a person's would. It does not shorten the wait; it tells the caller someone is working.
- Starting the voice early (`preemptive_tts`) made things slower: 1.88 s median against 1.67 s over the same 16 turns, so it stays off. LiveKit already starts the model early by default.
- About 0.6 s is the end-of-turn wait: LiveKit's turn detector listens to how the caller's sentence ended and waits 0.3 to 2.5 s of silence before the agent answers. That is the next stage to tune, but a caller reading out a phone number pauses between groups of digits, and a shorter wait would answer in the middle of it.

## What I like about LiveKit

I had worked with LiveKit before at SalesCloser, where our sales agent joined LiveKit rooms as a video avatar. Building Riley, what I liked most was how little code the human parts of a call took.

The typing sound is a good example. `BackgroundAudioPlayer` ships a keyboard clip, and the session tells me when a tool starts and finishes, so Riley types only while she looks something up or books a visit. Overriding `tts_node` lets me stop the typing as soon as her answer starts. Interruptions were similar: LiveKit's adaptive interruption model tells an "uh-huh" apart from someone actually cutting in, with a one-word minimum as the fallback, and if a noise does pause her, the session picks her sentence back up.

LiveKit Inference gave me Deepgram Nova-3, Aura-2 and Cartesia Sonic-3 with the project keys I already had, so there was no other account to open. Changing the voice means swapping one object, which is why the admin can offer three providers in one picker. Aura-2 starts speaking in about 0.2 s, and going through Inference was as fast as using a Deepgram key directly.

`FallbackAdapter` covers the speech-to-text, the voice and the model. The only thing I added was a 2 s limit on the model, after one OpenAI request hung for 9 s.

For the latency work, every message already carries its turn's metrics (end of speech, first token, first audio), so I wrote no timers of my own. LiveKit's end-to-end number matched my script's within 0.1 s.

Testing without a microphone was simple. The console mode talks plain TCP, so a script can play a whole call with synthetic speech, and `AgentSession.run` takes text and returns every tool call, which is what the confused-caller tests use. On the admin side, the agent publishes whether it is listening, thinking or speaking, and LiveKit's React hooks hand the page that state, the voice levels and the live transcript.

## With more time

- Keep bookings in a real calendar instead of a JSON file.
- A phone number through LiveKit SIP, so it can be tested from a real phone.
- Run the confused-caller calls on every change, several times each, since one run of a model is a sample, and with spoken audio instead of text.
- Tune the end-of-turn wait and interruptions with real callers, not synthetic ones.
- Show each turn's latency live in the admin page.
