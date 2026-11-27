import { ArrowLeft, Phone, Trash2 } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { fetchAgent, loadedAgent, saveAgent, type AgentConfig, type Options, type ToolName } from './api'
import { Avatar } from './Avatar'
import { DeleteAgentDialog } from './DeleteAgentDialog'
import { agentsHref, callHref } from './route'
import { VoicePicker } from './VoicePicker'

type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'failed'; message: string }

export function AgentEditor({ agentId, options }: { agentId: string; options: Options }) {
  const [saved, setSaved] = useState(() => loadedAgent(agentId))
  const [agent, setAgent] = useState(() => loadedAgent(agentId))
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    fetchAgent(agentId)
      .then((loaded) => {
        setSaved(loaded)
        setAgent(loaded)
      })
      .catch((error: Error) => setStatus({ kind: 'failed', message: error.message }))
  }, [agentId])

  if (!agent || !saved) return status.kind === 'failed' ? <p role="alert">{status.message}</p> : <div className="agent-card skeleton" />

  const changed = JSON.stringify(agent) !== JSON.stringify(saved)

  const edit = (changes: Partial<AgentConfig>) => {
    setAgent({ ...agent, ...changes })
    setStatus({ kind: 'idle' })
  }

  const toggleTool = (tool: ToolName, enabled: boolean) =>
    edit({ tools: enabled ? [...agent.tools, tool] : agent.tools.filter((name) => name !== tool) })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setStatus({ kind: 'saving' })
    try {
      const stored = await saveAgent(agent)
      setSaved(stored)
      setAgent(stored)
      setStatus({ kind: 'saved' })
    } catch (error) {
      setStatus({ kind: 'failed', message: (error as Error).message })
    }
  }

  return (
    <form onSubmit={submit} className="editor">
      <a href={agentsHref} className="back">
        <ArrowLeft aria-hidden="true" size={16} />
        Agents
      </a>
      <div className="page-head">
        <Avatar name={saved.name} tone="agent" size="large" agentId={saved.id} />
        <h1>{saved.name}</h1>
        <button type="button" className="quiet" onClick={() => setDeleting(true)}>
          <Trash2 aria-hidden="true" size={16} />
          Delete
        </button>
        {options.browser_calls && (
          <a href={callHref(agent.id)} className="button">
            <Phone aria-hidden="true" size={16} />
            Call
          </a>
        )}
      </div>

      <section>
        <h2>Identity</h2>
        <div className="fields">
          <label>
            Name
            <input value={agent.name} onChange={(event) => edit({ name: event.target.value })} required maxLength={40} />
          </label>
          <div className="field">
            <label htmlFor="agent-voice">Voice</label>
            <VoicePicker id="agent-voice" speech={options.speech} value={agent} onChange={(voice) => edit(voice)} />
          </div>
        </div>
      </section>

      <section>
        <h2>Conversation</h2>
        <div className="fields">
          <label>
            First message
            <textarea rows={2} value={agent.greeting} onChange={(event) => edit({ greeting: event.target.value })} required maxLength={300} />
            <small>Said word for word the moment a call connects, so the caller hears it without waiting for the AI.</small>
          </label>
          <label>
            Instructions
            <textarea rows={12} value={agent.instructions} onChange={(event) => edit({ instructions: event.target.value })} required maxLength={4000} />
            <small>What the agent knows and how it behaves. Phone manners and the safety rules are added after these and cannot be edited.</small>
          </label>
        </div>
      </section>

      <section>
        <h2>Tools</h2>
        <div className="tools">
          {options.tools.map((tool) => (
            <label key={tool.name} className="tool">
              <span>
                <code>{tool.name}</code>
                <small>{tool.description}</small>
              </span>
              <input type="checkbox" role="switch" checked={agent.tools.includes(tool.name)} onChange={(event) => toggleTool(tool.name, event.target.checked)} />
            </label>
          ))}
        </div>
        <p className="help">The agent can always end the call once the caller says goodbye.</p>
      </section>

      {(changed || status.kind !== 'idle') && (
        <footer className="savebar">
          {status.kind === 'failed' && <span role="alert">{status.message}</span>}
          {status.kind === 'saved' && !changed && <span role="status">Saved. The next call uses it.</span>}
          {changed && status.kind !== 'failed' && <span>Unsaved changes</span>}
          {changed && (
            <>
              <button type="button" className="secondary" onClick={() => edit(saved)}>
                Discard
              </button>
              <button disabled={status.kind === 'saving'}>{status.kind === 'saving' ? 'Saving…' : 'Save changes'}</button>
            </>
          )}
        </footer>
      )}

      {deleting && (
        <DeleteAgentDialog
          agent={saved}
          onClose={() => setDeleting(false)}
          onDeleted={() => {
            window.location.hash = agentsHref
          }}
        />
      )}
    </form>
  )
}
