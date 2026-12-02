import { useEffect, useState } from 'react'

/** The width at and below which the rail becomes a drawer and panes never split. Mirrors the CSS breakpoint. */
export const NARROW_VIEWPORT_QUERY = '(max-width: 768px)'

function matches(query: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(query).matches
    : false
}

/**
 * True while the app's frame is phone-width. Read synchronously on first
 * render so a phone never paints a split layout first and then collapses it.
 */
export function useNarrowViewport(query: string = NARROW_VIEWPORT_QUERY): boolean {
  const [narrow, setNarrow] = useState(() => matches(query))
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const list = window.matchMedia(query)
    const update = (): void => setNarrow(list.matches)
    update()
    list.addEventListener?.('change', update)
    return () => list.removeEventListener?.('change', update)
  }, [query])
  return narrow
}
