import {
  BarVisualizer,
  RoomAudioRenderer,
  SessionProvider,
  useAgent,
  useIsSpeaking,
  useLocalParticipant,
  useSession,
  useSessionMessages,
  useTrackToggle,
  type UseSessionMessagesReturn,
  type UseSessionReturn,
} from '@livekit/components-react'
import { TokenSource, Track } from 'livekit-client'
import { ArrowLeft, Check, Copy, Mic, MicOff, Pencil, Phone, PhoneOff } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { fetchAgent, loadedAgent, startCall, type AgentConfig } from './api'
import { Avatar } from './Avatar'
import { agentHref, agentsHref, withTransition } from './route'

type Phase =
  | { kind: 'ready' }
  | { kind: 'on-call'; startedAt: number }
  | { kind: 'ended'; startedAt: number; seconds: number; hungUpBy: 'caller' | 'agent' }
  | { kind: 'failed'; problem: string }

type Message = UseSessionMessagesReturn['messages'][number]
type Turn = { id: string; fromCaller: boolean; text: string }

const COPIED_FOR_MS = 1500

const MICROPHONE_BLOCKED = 'The browser blocked the microphone. Allow it in the address bar and call again.'

const agentMissing = (name: string) => `${name} did not join the call. Check that the agent is running: docker compose logs agent shows why.`

const AGENT_STATE_LABELS: Record<string, string> = {
  connecting: 'Joining…',
  initializing: 'Joining…',
  'pre-connect-buffering': 'Joining…',
  idle: 'Joining…',
  listening: 'Listening',
  thinking: 'Thinking…',
  speaking: 'Speaking',
}

export function CallRoom({ agentId }: { agentId: string }) {
  const [agent, setAgent] = useState(() => loadedAgent(agentId))
  const [phase, setPhase] = useState<Phase>({ kind: 'ready' })
  const [callNumber, setCallNumber] = useState(0)
  const tokenSource = useMemo(
    () =>
      TokenSource.custom(async () => {
        const access = await startCall(agentId)
        return { serverUrl: access.url, participantToken: access.token }
      }),
    [agentId],
  )
  const session = useSession(tokenSource)

  useEffect(() => {
    fetchAgent(agentId)
      .then(setAgent)
      .catch((error: Error) => setPhase({ kind: 'failed', problem: error.message }))
  }, [agentId])

  const wasConnected = useRef(false)
  const end = (hungUpBy: 'caller' | 'agent') => {
    wasConnected.current = false
    withTransition(() =>
      setPhase((current) =>
        current.kind === 'on-call' ? { kind: 'ended', startedAt: current.startedAt, seconds: (Date.now() - current.startedAt) / 1000, hungUpBy } : current,
      ),
    )
    void session.end()
  }

  const fail = (problem: string) => {
    setPhase({ kind: 'failed', problem })
    void session.end()
  }

  // The agent hangs up by deleting the room, which disconnects the caller.
  useEffect(() => {
    if (session.isConnected) wasConnected.current = true
    else if (wasConnected.current) {
      wasConnected.current = false
      end('agent')
    }
  })

  const call = async () => {
    withTransition(() => {
      setCallNumber((number) => number + 1)
      setPhase({ kind: 'on-call', startedAt: Date.now() })
    })
    try {
      await session.start({ tracks: { microphone: { enabled: true } } })
    } catch (error) {
      fail(error instanceof DOMException && error.name === 'NotAllowedError' ? MICROPHONE_BLOCKED : (error as Error).message)
    }
  }

  return (
    <SessionProvider session={session}>
      <Room
        key={callNumber}
        session={session}
        agent={agent}
        phase={phase}
        onCall={call}
        onHangUp={() => end('caller')}
        onAgentMissing={() => fail(agentMissing(agent?.name ?? 'The agent'))}
      />
    </SessionProvider>
  )
}

interface RoomProps {
  session: UseSessionReturn
  agent?: AgentConfig
  phase: Phase
  onCall: () => void
  onHangUp: () => void
  onAgentMissing: () => void
}

function Room({ session, agent, phase, onCall, onHangUp, onAgentMissing }: RoomProps) {
  const agentSession = useAgent(session)
  const { messages } = useSessionMessages(session)
  const microphone = useTrackToggle({ source: Track.Source.Microphone })
  const { localParticipant, microphoneTrack } = useLocalParticipant()
  const callerSpeaking = useIsSpeaking(localParticipant)
  const name = agent?.name ?? ''
  const live = phase.kind === 'on-call'
  // The session gives up after 20 s without the agent: no worker running, or one that crashed on joining.
  useEffect(() => {
    if (live && agentSession.state === 'failed') onAgentMissing()
  }, [live, agentSession.state, onAgentMissing])
  // The session forgets its messages when the call ends, so the last call's stay on screen to read and copy.
  const [lastCall, setLastCall] = useState(messages)
  if (messages.length > 0 && messages !== lastCall) setLastCall(messages)
  const callerTrack = microphoneTrack && { participant: localParticipant, publication: microphoneTrack, source: Track.Source.Microphone }

  if (phase.kind === 'ended') return <CallSummary agent={agent} phase={phase} turns={turnsOf(lastCall)} onCall={onCall} />

  return (
    <div className="room" data-phase={phase.kind}>
      <RoomAudioRenderer />
      <header className="room-head">
        <a href={agentsHref} className="back">
          <ArrowLeft aria-hidden="true" size={16} />
          Agents
        </a>
        <h1>Call with {name}</h1>
        {phase.kind === 'on-call' ? (
          <Timer since={phase.startedAt} />
        ) : (
          agent && (
            <a href={agentHref(agent.id)} className="room-link">
              Edit {name}
            </a>
          )
        )}
      </header>

      <div className="room-body">
        <div className="tiles">
          <Tile name="You" status={live && !microphone.enabled ? 'Muted' : undefined} muted={live && !microphone.enabled} speaking={live && callerSpeaking && microphone.enabled}>
            <Avatar name="You" tone="caller" size="large" speaking={live && callerSpeaking && microphone.enabled} />
            {live && callerTrack && <BarVisualizer track={callerTrack} barCount={7} options={{ minHeight: 12 }} />}
          </Tile>
          <Tile name={name} status={live ? AGENT_STATE_LABELS[agentSession.state] : undefined} speaking={live && agentSession.state === 'speaking'}>
            <Avatar name={name} tone="agent" size="large" agentId={agent?.id} speaking={live && agentSession.state === 'speaking'} />
            {live && <BarVisualizer state={agentSession.state} track={agentSession.microphoneTrack} barCount={7} options={{ minHeight: 12 }} />}
          </Tile>
        </div>

        <Transcript
          turns={turnsOf(live ? messages : lastCall)}
          agentName={name}
          emptyText={live ? `${name} will greet you as soon as the call connects.` : `What you and ${name} say shows up here.`}
        />
      </div>

      <footer className="dock">
        {phase.kind === 'on-call' ? (
          <>
            <button
              className="round"
              onClick={() => void microphone.toggle()}
              aria-pressed={!microphone.enabled}
              aria-label={microphone.enabled ? 'Mute' : 'Unmute'}
              data-tooltip={microphone.enabled ? 'Mute' : 'Unmute'}
            >
              {microphone.enabled ? <Mic aria-hidden="true" /> : <MicOff aria-hidden="true" />}
            </button>
            <button className="hang-up" onClick={onHangUp}>
              <PhoneOff aria-hidden="true" size={20} />
              Hang up
            </button>
          </>
        ) : (
          <>
            {phase.kind === 'failed' && <p role="alert">{phase.problem}</p>}
            <button className="call-button" onClick={onCall} disabled={!agent}>
              <Phone aria-hidden="true" size={20} />
              {phase.kind === 'failed' ? 'Call again' : `Call ${name}`}
            </button>
          </>
        )}
      </footer>
    </div>
  )
}

interface SummaryProps {
  agent?: AgentConfig
  phase: Extract<Phase, { kind: 'ended' }>
  turns: Turn[]
  onCall: () => void
}

function CallSummary({ agent, phase, turns, onCall }: SummaryProps) {
  const name = agent?.name ?? ''
  return (
    <div className="summary">
      <header className="room-head">
        <a href={agentsHref} className="back">
          <ArrowLeft aria-hidden="true" size={16} />
          Agents
        </a>
      </header>
      <div className="summary-body">
        <section className="summary-card" aria-labelledby="summary-title">
          <Avatar name={name} tone="agent" size="large" agentId={agent?.id} />
          <h1 id="summary-title">Thanks for calling {name}</h1>
          <p>{phase.hungUpBy === 'agent' ? `${name} said goodbye and hung up.` : 'You hung up.'}</p>
          <dl className="summary-stats">
            <div>
              <dt>Duration</dt>
              <dd>{formatDuration(phase.seconds)}</dd>
            </div>
            <div>
              <dt>Started</dt>
              <dd>{new Date(phase.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</dd>
            </div>
            <div>
              <dt>Turns</dt>
              <dd>{turns.length}</dd>
            </div>
          </dl>
          <div className="summary-actions">
            <button className="call-button" onClick={onCall} disabled={!agent}>
              <Phone aria-hidden="true" size={20} />
              Call again
            </button>
            {agent && (
              <a href={agentHref(agent.id)} className="button secondary">
                <Pencil aria-hidden="true" size={16} />
                Edit {name}
              </a>
            )}
          </div>
        </section>
        <Transcript turns={turns} agentName={name} emptyText="Nothing was said on this call." />
      </div>
    </div>
  )
}

// A caller who pauses mid-sentence arrives as several messages; one bubble per turn reads like the conversation it was.
function turnsOf(messages: Message[]): Turn[] {
  return messages.reduce<Turn[]>((turns, message) => {
    const fromCaller = message.type === 'userTranscript'
    const last = turns.at(-1)
    if (last?.fromCaller === fromCaller) return [...turns.slice(0, -1), { ...last, text: `${last.text} ${message.message}` }]
    return [...turns, { id: message.id, fromCaller, text: message.message }]
  }, [])
}

interface TranscriptProps {
  turns: Turn[]
  agentName: string
  emptyText: string
}

function Transcript({ turns, agentName, emptyText }: TranscriptProps) {
  const [copied, setCopied] = useState(false)
  const end = useRef<HTMLLIElement>(null)
  const latest = turns.at(-1)?.text

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [latest])

  const copy = async () => {
    await navigator.clipboard.writeText(turns.map((turn) => `${turn.fromCaller ? 'Caller' : agentName}: ${turn.text}`).join('\n'))
    setCopied(true)
    setTimeout(() => setCopied(false), COPIED_FOR_MS)
  }

  return (
    <section className="transcript-panel" aria-labelledby="transcript-title">
      <header>
        <h2 id="transcript-title">Transcript</h2>
        <button
          className="quiet icon-button"
          onClick={copy}
          disabled={turns.length === 0}
          aria-label="Copy transcript"
          data-tooltip={copied ? 'Copied' : turns.length === 0 ? 'Nothing to copy yet' : 'Copy transcript'}
        >
          {copied ? <Check aria-hidden="true" size={16} /> : <Copy aria-hidden="true" size={16} />}
        </button>
      </header>
      <ol className="transcript" aria-live="polite">
        {turns.length === 0 && <li className="transcript-empty">{emptyText}</li>}
        {turns.map((turn) => (
          <li key={turn.id} className={turn.fromCaller ? 'from-caller' : 'from-agent'}>
            {turn.text}
          </li>
        ))}
        <li ref={end} />
      </ol>
    </section>
  )
}

interface TileProps {
  name: string
  status?: string
  speaking: boolean
  muted?: boolean
  children: ReactNode
}

function Tile({ name, status, speaking, muted = false, children }: TileProps) {
  return (
    <figure className="tile" data-speaking={speaking}>
      <div className="tile-stage">{children}</div>
      <figcaption>
        {muted && <MicOff aria-hidden="true" size={14} />}
        <span>{name}</span>
        {status && <small>{status}</small>}
      </figcaption>
    </figure>
  )
}

function Timer({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(interval)
  }, [])

  return (
    <span className="timer">
      <span className="live-dot" aria-hidden="true" />
      {formatDuration((now - since) / 1000)}
    </span>
  )
}

const formatDuration = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
