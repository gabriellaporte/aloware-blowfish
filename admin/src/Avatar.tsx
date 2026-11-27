import { initials } from './api'

interface Props {
  name: string
  tone: 'caller' | 'agent'
  size?: 'small' | 'large'
  speaking?: boolean
}

export function Avatar({ name, tone, size = 'small', speaking = false }: Props) {
  return (
    <span className={`avatar ${tone} ${size}`} data-speaking={speaking} aria-hidden="true">
      {initials(name)}
    </span>
  )
}
