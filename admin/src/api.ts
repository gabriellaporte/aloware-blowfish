export type ToolName = 'check_availability' | 'book_appointment' | 'transfer_to_staff'
export type SpeechProviderName = 'openai' | 'livekit'

export interface AgentConfig {
  name: string
  greeting: string
  speech: SpeechProviderName
  voice: string
  instructions: string
  tools: ToolName[]
}

export interface SpeechOption {
  name: SpeechProviderName
  label: string
  voices: string[]
  configured: boolean
}

export interface Options {
  speech: SpeechOption[]
  tools: { name: ToolName; description: string }[]
  browser_calls: boolean
}

export interface CallAccess {
  url: string
  token: string
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init)
  if (!response.ok) throw new Error(`${init?.method ?? 'GET'} ${path} answered ${response.status}: ${await response.text()}`)
  return (await response.json()) as T
}

export const fetchOptions = () => request<Options>('/api/options')

export const fetchConfig = () => request<AgentConfig>('/api/config')

export const saveConfig = (config: AgentConfig) =>
  request<AgentConfig>('/api/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  })

export const startCall = () => request<CallAccess>('/api/calls', { method: 'POST' })
