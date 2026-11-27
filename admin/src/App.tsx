import { useEffect, useState, type FormEvent } from 'react'
import { fetchConfig, fetchOptions, saveConfig, type AgentConfig, type Options, type ToolName } from './api'
import { CallPanel } from './CallPanel'

type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'failed'; message: string }

export default function App() {
  const [options, setOptions] = useState<Options>()
  const [config, setConfig] = useState<AgentConfig>()
  const [status, setStatus] = useState<Status>({ kind: 'idle' })

  useEffect(() => {
    Promise.all([fetchOptions(), fetchConfig()])
      .then(([loadedOptions, loadedConfig]) => {
        setOptions(loadedOptions)
        setConfig(loadedConfig)
      })
      .catch((error: Error) => setStatus({ kind: 'failed', message: error.message }))
  }, [])

  if (!options || !config) {
    return <main>{status.kind === 'failed' ? <p role="alert">{status.message}</p> : <p>Loading…</p>}</main>
  }

  const edit = (changes: Partial<AgentConfig>) => {
    setConfig({ ...config, ...changes })
    setStatus({ kind: 'idle' })
  }

  const voices = options.speech.find((provider) => provider.name === config.speech)?.voices ?? []

  const chooseSpeech = (name: string) => {
    const provider = options.speech.find((candidate) => candidate.name === name)
    if (provider) edit({ speech: provider.name, voice: provider.voices[0] })
  }

  const toggleTool = (tool: ToolName, enabled: boolean) =>
    edit({ tools: enabled ? [...config.tools, tool] : config.tools.filter((name) => name !== tool) })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setStatus({ kind: 'saving' })
    try {
      setConfig(await saveConfig(config))
      setStatus({ kind: 'saved' })
    } catch (error) {
      setStatus({ kind: 'failed', message: (error as Error).message })
    }
  }

  return (
    <main>
      <h1>Receptionist</h1>
      <ol className="hint">
        <li>Edit the receptionist below and press Save.</li>
        <li>{options.browser_calls ? 'Press "Call the receptionist" and talk through your microphone.' : 'Start a call in a terminal: uv run -m livekit.agents console agent.py'}</li>
        <li>Each call reads the saved settings when it starts, so hang up and call again to hear a change.</li>
      </ol>
      {options.browser_calls && <CallPanel />}
      <form onSubmit={submit}>
        <label>
          Name
          <input value={config.name} onChange={(event) => edit({ name: event.target.value })} required />
        </label>
        <label>
          Greeting
          <textarea rows={2} value={config.greeting} onChange={(event) => edit({ greeting: event.target.value })} required />
        </label>
        <label>
          Speech
          <select value={config.speech} onChange={(event) => chooseSpeech(event.target.value)}>
            {options.speech.map((provider) => (
              <option key={provider.name} value={provider.name} disabled={!provider.configured}>
                {provider.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Voice
          <select value={config.voice} onChange={(event) => edit({ voice: event.target.value })}>
            {voices.map((voice) => (
              <option key={voice}>{voice}</option>
            ))}
          </select>
        </label>
        <label>
          Instructions
          <textarea rows={8} value={config.instructions} onChange={(event) => edit({ instructions: event.target.value })} required />
        </label>
        <fieldset>
          <legend>Tools</legend>
          {options.tools.map((tool) => (
            <label key={tool.name} className="tool">
              <input
                type="checkbox"
                checked={config.tools.includes(tool.name)}
                onChange={(event) => toggleTool(tool.name, event.target.checked)}
              />
              <span>
                <code>{tool.name}</code>
                <small>{tool.description}</small>
              </span>
            </label>
          ))}
        </fieldset>
        <footer>
          <button disabled={status.kind === 'saving'}>Save</button>
          {status.kind === 'saved' && <span role="status">Saved. The next call uses it.</span>}
          {status.kind === 'failed' && <span role="alert">{status.message}</span>}
        </footer>
      </form>
    </main>
  )
}
