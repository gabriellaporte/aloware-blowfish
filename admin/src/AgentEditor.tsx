import { useEffect, useState, type FormEvent } from 'react'
import { deleteAgent, fetchAgent, saveAgent, type AgentConfig, type Options, type ToolName } from './api'
import { Avatar } from './Avatar'
import { agentsHref, callHref } from './route'

type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'confirm-delete' } | { kind: 'failed'; message: string }

export function AgentEditor({ agentId, options }: { agentId: string; options: Options }) {
  const [agent, setAgent] = useState<AgentConfig>()
  const [status, setStatus] = useState<Status>({ kind: 'idle' })

  useEffect(() => {
    fetchAgent(agentId)
      .then(setAgent)
      .catch((error: Error) => setStatus({ kind: 'failed', message: error.message }))
  }, [agentId])

  if (!agent) return status.kind === 'failed' ? <p role="alert">{status.message}</p> : <div className="agent-row skeleton" />

  const edit = (changes: Partial<AgentConfig>) => {
    setAgent({ ...agent, ...changes })
    setStatus({ kind: 'idle' })
  }

  const voices = options.speech.find((provider) => provider.name === agent.speech)?.voices ?? []

  const chooseSpeech = (name: string) => {
    const provider = options.speech.find((candidate) => candidate.name === name)
    if (provider) edit({ speech: provider.name, voice: provider.voices[0] })
  }

  const toggleTool = (tool: ToolName, enabled: boolean) =>
    edit({ tools: enabled ? [...agent.tools, tool] : agent.tools.filter((name) => name !== tool) })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setStatus({ kind: 'saving' })
    try {
      setAgent(await saveAgent(agent))
      setStatus({ kind: 'saved' })
    } catch (error) {
      setStatus({ kind: 'failed', message: (error as Error).message })
    }
  }

  const remove = async () => {
    try {
      await deleteAgent(agent.id)
      window.location.hash = agentsHref
    } catch (error) {
      setStatus({ kind: 'failed', message: (error as Error).message })
    }
  }

  return (
    <form onSubmit={submit} className="editor">
      <div className="page-head">
        <a href={agentsHref} className="back">
          ← Agents
        </a>
      </div>
      <div className="page-head">
        <Avatar name={agent.name || '?'} tone="agent" size="large" />
        <h1>{agent.name || 'Unnamed agent'}</h1>
        {options.browser_calls && (
          <a href={callHref(agent.id)} className="button secondary">
            Call
          </a>
        )}
      </div>

      <section>
        <h2>Persona</h2>
        <label>
          Name
          <input value={agent.name} onChange={(event) => edit({ name: event.target.value })} required maxLength={40} />
        </label>
        <label>
          Greeting
          <textarea rows={2} value={agent.greeting} onChange={(event) => edit({ greeting: event.target.value })} required />
        </label>
        <div className="pair">
          <label>
            Speech
            <select value={agent.speech} onChange={(event) => chooseSpeech(event.target.value)}>
              {options.speech.map((provider) => (
                <option key={provider.name} value={provider.name} disabled={!provider.configured}>
                  {provider.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Voice
            <select value={agent.voice} onChange={(event) => edit({ voice: event.target.value })}>
              {voices.map((voice) => (
                <option key={voice}>{voice}</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section>
        <h2>Instructions</h2>
        <label>
          What the agent knows and how it behaves
          <textarea rows={10} value={agent.instructions} onChange={(event) => edit({ instructions: event.target.value })} required />
        </label>
        <p className="help">Phone manners and the safety rules are added after these instructions and cannot be edited here.</p>
      </section>

      <section>
        <h2>Tools</h2>
        <div className="tools">
          {options.tools.map((tool) => (
            <label key={tool.name} className="tool">
              <input type="checkbox" checked={agent.tools.includes(tool.name)} onChange={(event) => toggleTool(tool.name, event.target.checked)} />
              <span>
                <code>{tool.name}</code>
                <small>{tool.description}</small>
              </span>
            </label>
          ))}
        </div>
        <p className="help">The agent can always end the call once the caller says goodbye.</p>
      </section>

      <footer className="savebar">
        <button disabled={status.kind === 'saving'}>{status.kind === 'saving' ? 'Saving…' : 'Save'}</button>
        {status.kind === 'saved' && <span role="status">Saved. The next call uses it.</span>}
        {status.kind === 'failed' && <span role="alert">{status.message}</span>}
        {status.kind === 'confirm-delete' ? (
          <button type="button" className="danger" onClick={remove}>
            Delete {agent.name} for good
          </button>
        ) : (
          <button type="button" className="quiet" onClick={() => setStatus({ kind: 'confirm-delete' })}>
            Delete agent
          </button>
        )}
      </footer>
    </form>
  )
}
