import {
  RoomAudioRenderer,
  SessionProvider,
  useAgent,
  useIsSpeaking,
  useSession,
  useSessionMessages,
  useTrackToggle,
  type UseSessionReturn,
} from '@livekit/components-react'
import { TokenSource, Track } from 'livekit-client'
import { ArrowLeft } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { fetchAgent, startCall, type AgentConfig } from './api'
import { Avatar } from './Avatar'
import { agentHref, agentsHref } from './route'

type Phase = { kind: 'ready' } | { kind: 'on-call'; startedAt: number } | { kind: 'ended'; seconds: number; problem?: string }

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
  const [agent, setAgent] = useState<AgentConfig>()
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

  const name = agent?.name ?? '…'

  return (
    <div className="room">
      <header className="room-head">
        <a href={agentsHref} className="back">
          <ArrowLeft aria-hidden="true" size={16} />
          Agents
        </a>
        <span>Call with {name}</span>
        {phase.kind === 'on-call' && <Timer since={phase.startedAt} />}
      </header>
      <SessionProvider session={session}>
        {phase.kind === 'on-call' ? (
          <ActiveCall session={session} agentName={name} onHangUp={() => end()} />
        ) : (
          <div className="stage">
            <figure>
              <Avatar name="You" tone="caller" size="large" />
              <figcaption>You</figcaption>
            </figure>
            <div className="stage-middle">
              {phase.kind === 'ended' && phase.problem && <p role="alert">{phase.problem}</p>}
              {phase.kind === 'ended' && !phase.problem && <p>Call ended after {formatDuration(phase.seconds)}.</p>}
              <button className="call-button" onClick={call} disabled={!agent}>
                {phase.kind === 'ended' ? 'Call again' : `Call ${name}`}
              </button>
              {agent && (
                <a href={agentHref(agent.id)} className="room-link">
                  Edit {name}
                </a>
              )}
            </div>
            <figure>
              <Avatar name={name} tone="agent" size="large" />
              <figcaption>{name}</figcaption>
            </figure>
          </div>
        )}
      </SessionProvider>
    </div>
  )
}

function ActiveCall({ session, agentName, onHangUp }: { session: UseSessionReturn; agentName: string; onHangUp: () => void }) {
  const agent = useAgent(session)
  const { messages } = useSessionMessages(session)
  const microphone = useTrackToggle({ source: Track.Source.Microphone })
  const callerSpeaking = useIsSpeaking(session.room.localParticipant)
  const transcriptEnd = useRef<HTMLLIElement>(null)

  useEffect(() => {
    transcriptEnd.current?.scrollIntoView({ block: 'end' })
  }, [messages])

  return (
    <>
      <RoomAudioRenderer />
      <div className="stage">
        <figure>
          <Avatar name="You" tone="caller" size="large" speaking={callerSpeaking && microphone.enabled} />
          <figcaption>{microphone.enabled ? 'You' : 'You · muted'}</figcaption>
        </figure>
        <ol className="transcript" aria-live="polite">
          {messages.length === 0 && <li className="transcript-empty">{agentName} will greet you as soon as the call connects.</li>}
          {messages.map((message) => (
            <li key={message.id} className={message.type === 'userTranscript' ? 'from-caller' : 'from-agent'}>
              {message.message}
            </li>
          ))}
          <li ref={transcriptEnd} />
        </ol>
        <figure>
          <Avatar name={agentName} tone="agent" size="large" speaking={agent.state === 'speaking'} />
          <figcaption>
            {agentName} · {AGENT_STATE_LABELS[agent.state] ?? agent.state}
          </figcaption>
        </figure>
      </div>
      <div className="controls">
        <button className="control" onClick={() => void microphone.toggle()} aria-pressed={!microphone.enabled}>
          {microphone.enabled ? 'Mute' : 'Unmute'}
        </button>
        <button className="control hang-up" onClick={onHangUp}>
          Hang up
        </button>
      </div>
    </>
  )
}

function Timer({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(interval)
  }, [])

  return <span className="timer">{formatDuration((now - since) / 1000)}</span>
}

const formatDuration = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
