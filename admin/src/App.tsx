import { Bot } from 'lucide-react'
import { useEffect, useState } from 'react'
import { fetchOptions, type Options } from './api'
import { AgentEditor } from './AgentEditor'
import { AgentList } from './AgentList'
import { CallRoom } from './CallRoom'
import { agentsHref, useRoute } from './route'

export default function App() {
  const route = useRoute()
  const [options, setOptions] = useState<Options>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    fetchOptions()
      .then(setOptions)
      .catch((failure: Error) => setError(failure.message))
  }, [])

  if (route.page === 'call') return <CallRoom agentId={route.id} />

  return (
    <div className="shell">
      <aside className="sidebar">
        <a href={agentsHref} className="brand">
          <img src="/blowfish-on-dark.png" alt="" width="36" height="36" />
          Blowfish
        </a>
        <nav>
          <a href={agentsHref} aria-current="page">
            <Bot aria-hidden="true" size={18} />
            Agents
          </a>
        </nav>
        {options && <Setup options={options} />}
      </aside>
      <main>
        {error && <p role="alert">{error}</p>}
        {options && route.page === 'agents' && <AgentList options={options} />}
        {options && route.page === 'agent' && <AgentEditor key={route.id} agentId={route.id} options={options} />}
      </main>
    </div>
  )
}

function Setup({ options }: { options: Options }) {
  const checks = [
    ...options.speech.map((provider) => ({ name: provider.label, ready: provider.configured })),
    { name: 'Calls from this page', ready: options.browser_calls },
  ]
  return (
    <section className="setup" aria-labelledby="setup-title">
      <h2 id="setup-title">Setup</h2>
      <ul>
        {checks.map((check) => (
          <li key={check.name} data-ready={check.ready}>
            {check.name}
            <small>{check.ready ? 'Ready' : 'Needs keys in .env'}</small>
          </li>
        ))}
      </ul>
    </section>
  )
}
