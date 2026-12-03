import { useEffect, useState } from 'react'
import { collapsesToMobileChrome, isMobileEmbed } from '../lib/mobileEmbed'

/** The width at and below which the rail becomes a drawer and panes never split. Mirrors the CSS breakpoint. */
export const NARROW_VIEWPORT_QUERY = '(max-width: 768px)'

/** Phone width: one bar of chrome, single-column list, full-screen compose. Mirrors the CSS breakpoint. */
export const PHONE_VIEWPORT_QUERY = '(max-width: 640px)'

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

export interface MobileChrome {
  /** Hosted by PureMobile via `?embed=mobile`. */
  embedded: boolean
  /** At or below 640px. */
  phoneWidth: boolean
  /** Either of the above: collapse to one bar of chrome. */
  collapsed: boolean
}

/**
 * Whether Mail wears the single-bar phone chrome. The embed flag is read
 * once (the URL does not change under a mounted app); the width is live.
 */
export function useMobileChrome(): MobileChrome {
  const [embedded] = useState(() => isMobileEmbed())
  const phoneWidth = useNarrowViewport(PHONE_VIEWPORT_QUERY)
  return {
    embedded,
    phoneWidth,
    collapsed: collapsesToMobileChrome(embedded, phoneWidth),
  }
}
