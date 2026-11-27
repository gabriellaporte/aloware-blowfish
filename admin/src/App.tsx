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
    <>
      <header className="topbar">
        <a href={agentsHref} className="brand">
          <img src="/blowfish-on-dark.png" alt="" width="32" height="32" />
          <span>Blowfish</span>
        </a>
        <span className="topbar-note">Voice agents</span>
      </header>
      <main>
        {error && <p role="alert">{error}</p>}
        {options && route.page === 'agents' && <AgentList options={options} />}
        {options && route.page === 'agent' && <AgentEditor key={route.id} agentId={route.id} options={options} />}
      </main>
    </>
  )
}
