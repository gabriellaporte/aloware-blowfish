import { useState } from 'react'
import { deleteAgent, type AgentConfig } from './api'
import { Modal } from './Modal'

interface Props {
  agent: AgentConfig
  onClose: () => void
  onDeleted: (remaining: AgentConfig[]) => void
}

export function DeleteAgentDialog({ agent, onClose, onDeleted }: Props) {
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string>()

  const remove = async () => {
    setDeleting(true)
    try {
      onDeleted(await deleteAgent(agent.id))
    } catch (failure) {
      setError((failure as Error).message)
      setDeleting(false)
    }
  }

  return (
    <Modal title={`Delete ${agent.name}?`} onClose={onClose}>
      <p>Its instructions, voice and tools are deleted for good. This can’t be undone.</p>
      {error && <p role="alert">{error}</p>}
      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose} autoFocus>
          Cancel
        </button>
        <button type="button" className="danger" onClick={remove} disabled={deleting}>
          {deleting ? 'Deleting…' : 'Delete agent'}
        </button>
      </div>
    </Modal>
  )
}
