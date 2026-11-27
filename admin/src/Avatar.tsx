import { initials } from './api'

interface Props {
  name: string
  tone: 'caller' | 'agent'
  size?: 'small' | 'large'
  speaking?: boolean
  agentId?: string
}

// Every page draws an agent's avatar under the same transition name, so moving between pages morphs it into place.
export function Avatar({ name, tone, size = 'small', speaking = false, agentId }: Props) {
  return (
    <span
      className={`avatar ${tone} ${size}`}
      data-speaking={speaking}
      aria-hidden="true"
      style={agentId ? { viewTransitionName: `agent-${agentId}` } : undefined}
    >
      {initials(name)}
    </span>
  )
}
