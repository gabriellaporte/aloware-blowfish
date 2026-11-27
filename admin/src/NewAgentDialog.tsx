import { useState, type FormEvent } from 'react'
import { createAgent, type AgentConfig, type NewAgent, type Options } from './api'
import { Modal } from './Modal'
import { agentHref } from './route'
import { VoicePicker } from './VoicePicker'

interface Props {
  options: Options
  template: AgentConfig
  onClose: () => void
}

// Nothing is saved until the form is finished: closing the dialog leaves no half-made agent behind.
export function NewAgentDialog({ options, template, onClose }: Props) {
  const [draft, setDraft] = useState<NewAgent>({ name: '', greeting: '', speech: template.speech, voice: template.voice })
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string>()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setCreating(true)
    try {
      window.location.hash = agentHref((await createAgent(draft)).id)
    } catch (failure) {
      setError((failure as Error).message)
      setCreating(false)
    }
  }

  return (
    <Modal title="New agent" onClose={onClose}>
      <form onSubmit={submit} className="fields">
        <label>
          Name
          <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required maxLength={40} autoFocus />
        </label>
        <div className="field">
          <label htmlFor="new-agent-voice">Voice</label>
          <VoicePicker id="new-agent-voice" speech={options.speech} value={draft} onChange={(voice) => setDraft({ ...draft, ...voice })} />
        </div>
        <label>
          First message
          <textarea
            rows={2}
            value={draft.greeting}
            onChange={(event) => setDraft({ ...draft, greeting: event.target.value })}
            placeholder={`Hi, thanks for calling Bright Smile Dental, this is ${draft.name || 'Sam'}. How can I help you today?`}
            required
            maxLength={300}
          />
          <small>Said word for word the moment a call connects.</small>
        </label>
        <p className="help">
          It starts with {template.name}’s instructions and tools. You can change them on the next page.
        </p>
        {error && <p role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button disabled={creating}>{creating ? 'Creating…' : 'Create agent'}</button>
        </div>
      </form>
    </Modal>
  )
}
