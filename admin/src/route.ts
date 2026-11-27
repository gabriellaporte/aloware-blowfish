import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'

export type Route = { page: 'agents' } | { page: 'agent'; id: string } | { page: 'call'; id: string }

// Hash routes, so a reload on any page works with the plain static server in Docker.
export function useRoute(): Route {
  const hash = useSyncExternalStore(
    (onChange) => {
      const animate = () => withTransition(onChange)
      // The call room opens as a circle that grows from the button the caller pressed.
      const rememberPress = (event: PointerEvent) => {
        document.documentElement.style.setProperty('--pressed-x', `${event.clientX}px`)
        document.documentElement.style.setProperty('--pressed-y', `${event.clientY}px`)
      }
      window.addEventListener('hashchange', animate)
      window.addEventListener('pointerdown', rememberPress)
      return () => {
        window.removeEventListener('hashchange', animate)
        window.removeEventListener('pointerdown', rememberPress)
      }
    },
    () => window.location.hash,
  )
  const [, page, id] = hash.split('/')
  if (page === 'agents' && id) return { page: 'agent', id }
  if (page === 'call' && id) return { page: 'call', id }
  return { page: 'agents' }
}

// The browser snapshots the old page, React draws the new one synchronously, and the two are animated.
export const withTransition = (update: () => void) => (document.startViewTransition ? document.startViewTransition(() => flushSync(update)) : update())

export const agentsHref = '#/'
export const agentHref = (id: string) => `#/agents/${id}`
export const callHref = (id: string) => `#/call/${id}`
