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
import { ArrowLeft, Check, Copy, Mic, MicOff, Phone, PhoneOff } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { fetchAgent, loadedAgent, startCall, type AgentConfig } from './api'
import { Avatar } from './Avatar'
import { agentHref, agentsHref } from './route'

type Phase = { kind: 'ready' } | { kind: 'on-call'; startedAt: number } | { kind: 'ended'; seconds: number; problem?: string }

const COPIED_FOR_MS = 1500

const MICROPHONE_BLOCKED = 'The browser blocked the microphone. Allow it in the address bar and call again.'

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
      .catch((error: Error) => setPhase({ kind: 'ended', seconds: 0, problem: error.message }))
  }, [agentId])

  const end = (problem?: string) => {
    setPhase((current) => (current.kind === 'on-call' ? { kind: 'ended', seconds: (Date.now() - current.startedAt) / 1000, problem } : current))
    void session.end()
  }

  // The agent hangs up by deleting the room, which disconnects the caller.
  const wasConnected = useRef(false)
  useEffect(() => {
    if (session.isConnected) wasConnected.current = true
    else if (wasConnected.current) {
      wasConnected.current = false
      end()
    }
  })

  const call = async () => {
    setPhase({ kind: 'on-call', startedAt: Date.now() })
    try {
      await session.start({ tracks: { microphone: { enabled: true } } })
    } catch (error) {
      end(error instanceof DOMException && error.name === 'NotAllowedError' ? MICROPHONE_BLOCKED : (error as Error).message)
    }
  }

  return (
    <SessionProvider session={session}>
      <Room session={session} agent={agent} phase={phase} onCall={call} onHangUp={() => end()} />
    </SessionProvider>
  )
}

interface RoomProps {
  session: UseSessionReturn
  agent?: AgentConfig
  phase: Phase
  onCall: () => void
  onHangUp: () => void
}

function Room({ session, agent, phase, onCall, onHangUp }: RoomProps) {
  const agentSession = useAgent(session)
  const { messages } = useSessionMessages(session)
  const microphone = useTrackToggle({ source: Track.Source.Microphone })
  const { localParticipant, microphoneTrack } = useLocalParticipant()
  const callerSpeaking = useIsSpeaking(localParticipant)
  const name = agent?.name ?? ''
  const live = phase.kind === 'on-call'
  // The session forgets its messages when the call ends, so the last call's stay on screen to read and copy.
  const [lastCall, setLastCall] = useState(messages)
  if (messages.length > 0 && messages !== lastCall) setLastCall(messages)
  const callerTrack = microphoneTrack && { participant: localParticipant, publication: microphoneTrack, source: Track.Source.Microphone }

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

        <Transcript messages={live ? messages : lastCall} agentName={name} live={live} />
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
            {phase.kind === 'ended' && (phase.problem ? <p role="alert">{phase.problem}</p> : <p>Call ended after {formatDuration(phase.seconds)}.</p>)}
            <button className="call-button" onClick={onCall} disabled={!agent}>
              <Phone aria-hidden="true" size={20} />
              {phase.kind === 'ended' ? 'Call again' : `Call ${name}`}
            </button>
          </>
        )}
      </footer>
    </div>
  )
}

interface TranscriptProps {
  messages: UseSessionMessagesReturn['messages']
  agentName: string
  live: boolean
}

function Transcript({ messages, agentName, live }: TranscriptProps) {
  const [copied, setCopied] = useState(false)
  const end = useRef<HTMLLIElement>(null)
  const speaker = (message: TranscriptProps['messages'][number]) => (message.type === 'userTranscript' ? 'Caller' : agentName)

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [messages])

  const copy = async () => {
    await navigator.clipboard.writeText(messages.map((message) => `${speaker(message)}: ${message.message}`).join('\n'))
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
          disabled={messages.length === 0}
          aria-label="Copy transcript"
          data-tooltip={copied ? 'Copied' : messages.length === 0 ? 'Nothing to copy yet' : 'Copy transcript'}
        >
          {copied ? <Check aria-hidden="true" size={16} /> : <Copy aria-hidden="true" size={16} />}
        </button>
      </header>
      <ol className="transcript" aria-live="polite">
        {messages.length === 0 && (
          <li className="transcript-empty">{live ? `${agentName} will greet you as soon as the call connects.` : `What you and ${agentName} say shows up here.`}</li>
        )}
        {messages.map((message) => (
          <li key={message.id} className={message.type === 'userTranscript' ? 'from-caller' : 'from-agent'}>
            {message.message}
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
