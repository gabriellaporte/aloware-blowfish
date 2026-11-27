import { useSyncExternalStore } from 'react'

export type Route = { page: 'agents' } | { page: 'agent'; id: string } | { page: 'call'; id: string }

// Hash routes, so a reload on any page works with the plain static server in Docker.
export function useRoute(): Route {
  const hash = useSyncExternalStore(
    (onChange) => {
      window.addEventListener('hashchange', onChange)
      return () => window.removeEventListener('hashchange', onChange)
    },
    () => window.location.hash,
  )
  const [, page, id] = hash.split('/')
  if (page === 'agents' && id) return { page: 'agent', id }
  if (page === 'call' && id) return { page: 'call', id }
  return { page: 'agents' }
}

export const agentsHref = '#/'
export const agentHref = (id: string) => `#/agents/${id}`
export const callHref = (id: string) => `#/call/${id}`
