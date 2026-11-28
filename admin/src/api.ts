// The server lists the tools in /api/options, so a new tool needs no change here.
export type ToolName = string
export type SpeechProviderName = 'cartesia' | 'livekit' | 'openai'

export interface AgentConfig {
  id: string
  name: string
  greeting: string
  speech: SpeechProviderName
  voice: string
  instructions: string
  tools: ToolName[]
}

export type NewAgent = Pick<AgentConfig, 'name' | 'greeting' | 'speech' | 'voice'>

interface Choice<Name> {
  name: Name
  label: string
  configured: boolean
}

export interface SpeechOption extends Choice<SpeechProviderName> {
  voices: string[]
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
  if (!response.ok) throw new Error(await problem(response))
  return (await response.json()) as T
}

async function problem(response: Response): Promise<string> {
  const body = await response.json().catch(() => undefined)
  if (typeof body?.detail === 'string') return body.detail
  if (Array.isArray(body?.detail)) return body.detail.map((issue: { loc: string[]; msg: string }) => `${issue.loc.at(-1)}: ${issue.msg}`).join('; ')
  return `The server answered ${response.status}.`
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export const fetchOptions = () => request<Options>('/api/options')

// What the server last returned, so a page draws at once while it asks again and the page change animates between two whole pages.
const loaded = new Map<string, AgentConfig>()
let loadedWholeList = false

const remember = (agent: AgentConfig) => {
  loaded.set(agent.id, agent)
  return agent
}

const rememberAll = (agents: AgentConfig[]) => {
  loaded.clear()
  loadedWholeList = true
  return agents.map(remember)
}

export const loadedAgents = () => (loadedWholeList ? [...loaded.values()] : undefined)

export const loadedAgent = (id: string) => loaded.get(id)

export const fetchAgents = () => request<AgentConfig[]>('/api/agents').then(rememberAll)

export const fetchAgent = (id: string) => request<AgentConfig>(`/api/agents/${id}`).then(remember)

export const createAgent = (agent: NewAgent) => request<AgentConfig>('/api/agents', json('POST', agent)).then(remember)

export const saveAgent = (agent: AgentConfig) => request<AgentConfig>(`/api/agents/${agent.id}`, json('PUT', agent)).then(remember)

export const deleteAgent = (id: string) => request<AgentConfig[]>(`/api/agents/${id}`, { method: 'DELETE' }).then(rememberAll)

export const startCall = (id: string) => request<CallAccess>(`/api/agents/${id}/calls`, { method: 'POST' })

export const voicePreviewUrl = (speech: SpeechProviderName, voice: string) => `/voices/${speech}-${voice}.mp3`

export const voiceName = (voice: string) => voice[0].toUpperCase() + voice.slice(1)

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('')
