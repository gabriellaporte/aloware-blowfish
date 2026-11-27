import { useEffect, useRef, useState } from 'react'
import { Room, RoomEvent, Track } from 'livekit-client'
import { startCall } from './api'

type CallStatus = { kind: 'idle' } | { kind: 'connecting' } | { kind: 'on-call'; room: Room } | { kind: 'failed'; message: string }

// LiveKit agents publish what they are doing (listening, thinking, speaking) as a participant attribute.
const AGENT_STATE_ATTRIBUTE = 'lk.agent.state'

export function CallPanel() {
  const [status, setStatus] = useState<CallStatus>({ kind: 'idle' })
  const [agentState, setAgentState] = useState('joining')
  const speaker = useRef<HTMLDivElement>(null)

  const room = status.kind === 'on-call' ? status.room : undefined
  useEffect(() => () => void room?.disconnect(), [room])

  const call = async () => {
    setStatus({ kind: 'connecting' })
    setAgentState('joining')
    const room = new Room()
    try {
      const access = await startCall()
      room.on(RoomEvent.TrackSubscribed, (track) => {
        if (track.kind === Track.Kind.Audio) speaker.current?.append(track.attach())
      })
      room.on(RoomEvent.ParticipantAttributesChanged, (changed) => {
        if (changed[AGENT_STATE_ATTRIBUTE]) setAgentState(changed[AGENT_STATE_ATTRIBUTE])
      })
      room.on(RoomEvent.Disconnected, () => setStatus({ kind: 'idle' }))
      await room.connect(access.url, access.token)
      await room.localParticipant.setMicrophoneEnabled(true)
      setStatus({ kind: 'on-call', room })
    } catch (error) {
      room.removeAllListeners()
      void room.disconnect()
      setStatus({ kind: 'failed', message: (error as Error).message })
    }
  }

  return (
    <section className="call">
      {status.kind === 'on-call' ? (
        <>
          <button onClick={() => void status.room.disconnect()}>Hang up</button>
          <span role="status">On a call. Receptionist: {agentState}</span>
        </>
      ) : (
        <>
          <button onClick={() => void call()} disabled={status.kind === 'connecting'}>
            Call the receptionist
          </button>
          {status.kind === 'connecting' && <span role="status">Connecting…</span>}
          {status.kind === 'failed' && <span role="alert">{status.message}</span>}
        </>
      )}
      <div ref={speaker} hidden />
    </section>
  )
}
