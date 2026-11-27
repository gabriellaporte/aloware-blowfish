import { Pencil, Phone, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { fetchAgents, loadedAgents, voiceName, type AgentConfig, type Options } from './api'
import { Avatar } from './Avatar'
import { DeleteAgentDialog } from './DeleteAgentDialog'
import { NewAgentDialog } from './NewAgentDialog'
import { agentHref, callHref } from './route'

const CONSOLE_COMMAND = 'uv run -m livekit.agents console agent.py'

type Dialog = { kind: 'none' } | { kind: 'create' } | { kind: 'delete'; agent: AgentConfig }

export function AgentList({ options }: { options: Options }) {
  const [agents, setAgents] = useState(loadedAgents)
  const [error, setError] = useState<string>()
  const [dialog, setDialog] = useState<Dialog>({ kind: 'none' })
  const close = () => setDialog({ kind: 'none' })

  useEffect(() => {
    fetchAgents()
      .then(setAgents)
      .catch((failure: Error) => setError(failure.message))
  }, [])

  const providerLabel = (agent: AgentConfig) => options.speech.find((provider) => provider.name === agent.speech)?.label

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Agents</h1>
          <p className="lede">
            {options.browser_calls ? (
              'Call an agent to talk to it through your microphone. Edits apply from the next call.'
            ) : (
              <>
                Talk to the first agent in a terminal with <code>{CONSOLE_COMMAND}</code>. Add LiveKit keys to .env to call from this page.
              </>
            )}
          </p>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <ul className="agents">
        {!agents && !error && <li className="agent-card skeleton" />}
        {agents?.map((agent) => (
          <li key={agent.id} className="agent-card">
            <div className="agent-card-head">
              <Avatar name={agent.name} tone="agent" agentId={agent.id} />
              <div>
                <a href={agentHref(agent.id)} className="agent-name">
                  {agent.name}
                </a>
                <p>
                  {voiceName(agent.voice)} · {providerLabel(agent)}
                </p>
              </div>
              <button
                className="quiet icon-button"
                aria-label={`Delete ${agent.name}`}
                data-tooltip={agents.length === 1 ? 'Keep at least one agent' : `Delete ${agent.name}`}
                disabled={agents.length === 1}
                onClick={() => setDialog({ kind: 'delete', agent })}
              >
                <Trash2 aria-hidden="true" size={18} />
              </button>
            </div>
            <p className="agent-greeting">“{agent.greeting}”</p>
            <ul className="facts" aria-label="Tools">
              {agent.tools.length === 0 && <li>No tools</li>}
              {agent.tools.map((tool) => (
                <li key={tool}>{tool.replaceAll('_', ' ')}</li>
              ))}
            </ul>
            <div className="agent-actions">
              {options.browser_calls && (
                <a href={callHref(agent.id)} className="button">
                  <Phone aria-hidden="true" size={16} />
                  Call
                </a>
              )}
              <a href={agentHref(agent.id)} className="button secondary">
                <Pencil aria-hidden="true" size={16} />
                Edit
              </a>
            </div>
          </li>
        ))}
        {agents && (
          <li>
            <button className="new-agent" onClick={() => setDialog({ kind: 'create' })}>
              <Plus aria-hidden="true" size={22} />
              New agent
              <small>Starts with {agents[0].name}’s instructions and tools</small>
            </button>
          </li>
        )}
      </ul>
      {dialog.kind === 'create' && agents && <NewAgentDialog options={options} template={agents[0]} onClose={close} />}
      {dialog.kind === 'delete' && (
        <DeleteAgentDialog
          agent={dialog.agent}
          onClose={close}
          onDeleted={(remaining) => {
            setAgents(remaining)
            close()
          }}
        />
      )}
    </>
  )
}
