import { useEffect, useRef } from 'react'
import { screen } from '../utils/media-query'

/** SSR exposes all content in a native disclosure. On client mount/breakpoint
 * changes, collapse below desktop so long filters/history do not bury results.
 * Manual toggles survive query updates. Move focus before hiding its controls.
 */
export default function useSearchDisclosure(enabled = true, forceOpen = false) {
  const ref = useRef(null)
  useEffect(() => {
    if (!enabled || typeof window.matchMedia !== 'function') return undefined
    const media = window.matchMedia(`(min-width: ${screen.desktop.minWidth}px)`)
    const synchronize = () => {
      const element = ref.current
      if (!element) return
      const open = forceOpen || media.matches
      if (!open && element.contains(element.ownerDocument.activeElement)) {
        element.querySelector('summary').focus()
      }
      element.open = open
    }
    synchronize()
    if (media.addEventListener) media.addEventListener('change', synchronize)
    else media.addListener(synchronize)
    return () => {
      if (media.removeEventListener)
        media.removeEventListener('change', synchronize)
      else media.removeListener(synchronize)
    }
  }, [enabled, forceOpen])
  return ref
}
