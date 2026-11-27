import { Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createAgent, fetchAgents, type AgentConfig, type Options } from './api'
import { Avatar } from './Avatar'
import { DeleteAgentDialog } from './DeleteAgentDialog'
import { agentHref, callHref } from './route'

const CONSOLE_COMMAND = 'uv run -m livekit.agents console agent.py'

export function AgentList({ options }: { options: Options }) {
  const [agents, setAgents] = useState<AgentConfig[]>()
  const [error, setError] = useState<string>()
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<AgentConfig>()

  useEffect(() => {
    fetchAgents()
      .then(setAgents)
      .catch((failure: Error) => setError(failure.message))
  }, [])

  const create = async () => {
    setCreating(true)
    try {
      window.location.hash = agentHref((await createAgent()).id)
    } catch (failure) {
      setError((failure as Error).message)
      setCreating(false)
    }
  }

  return (
    <>
      <div className="page-head">
        <h1>Agents</h1>
        <button className="secondary" onClick={create} disabled={creating}>
          {creating ? 'Creating…' : 'New agent'}
        </button>
      </div>
      <p className="lede">
        {options.browser_calls
          ? 'Call an agent to talk to it through your microphone. Edits apply from the next call.'
          : `Talk to the first agent in a terminal with ${CONSOLE_COMMAND}. Add LiveKit keys to .env to call from this page.`}
      </p>
      {error && <p role="alert">{error}</p>}
      {!agents && !error && <div className="agent-row skeleton" />}
      <ul className="agents">
        {agents?.map((agent) => (
          <li key={agent.id} className="agent-row">
            <Avatar name={agent.name} tone="agent" />
            <div className="agent-summary">
              <a href={agentHref(agent.id)} className="agent-name">
                {agent.name}
              </a>
              <p>“{agent.greeting}”</p>
              <small>
                {agent.voice} voice · {agent.tools.length} tools
              </small>
            </div>
            <div className="agent-actions">
              <a href={agentHref(agent.id)} className="button secondary">
                Edit
              </a>
              {options.browser_calls && (
                <a href={callHref(agent.id)} className="button">
                  Call
                </a>
              )}
              <button
                className="quiet icon-button"
                aria-label={`Delete ${agent.name}`}
                title={agents.length === 1 ? 'Keep at least one agent' : `Delete ${agent.name}`}
                disabled={agents.length === 1}
                onClick={() => setDeleting(agent)}
              >
                <Trash2 aria-hidden="true" size={18} />
              </button>
            </div>
          </li>
        ))}
      </ul>
      {deleting && (
        <DeleteAgentDialog
          agent={deleting}
          onClose={() => setDeleting(undefined)}
          onDeleted={(remaining) => {
            setAgents(remaining)
            setDeleting(undefined)
          }}
        />
      )}
    </>
  )
}

