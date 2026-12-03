/**
 * The shared `?embed=mobile` contract.
 *
 * PureMobile hosts Mail inside its own phone chrome (its own title bar, its
 * own back gesture). When it does, it asks with a URL parameter, and Mail
 * answers by collapsing everything it would otherwise stack on top: the
 * shell's identity header, the brand, and any control the host or the top
 * bar already carries. The result is ONE bar of at most 48px.
 *
 * Accepted spellings, all equivalent:
 *   ?embed=mobile
 *   ?embed=mobile=1        (a host that appended "=1" to a flag-style value)
 *   ?embed=1&mobile=1
 *
 * The answer is written to `data-embed="mobile"` on <html>, so CSS (and the
 * styles injected by the platform) can key on it from the first paint.
 */

export const MOBILE_EMBED_VALUE = 'mobile'
export const EMBED_ATTRIBUTE = 'data-embed'

/** True when the query string asks for the phone-embedded chrome. */
export function isMobileEmbed(search?: string): boolean {
  const source =
    search ?? (typeof window !== 'undefined' ? window.location.search : '')
  if (!source) return false
  let params: URLSearchParams
  try {
    params = new URLSearchParams(source)
  } catch {
    return false
  }
  const embed = params.get('embed')?.trim().toLowerCase() ?? null
  if (embed === MOBILE_EMBED_VALUE || embed === 'mobile=1') return true
  const mobile = params.get('mobile')?.trim().toLowerCase() ?? null
  return embed === '1' && mobile === '1'
}

/**
 * Marks (or unmarks) the root element. Idempotent; returns whether the mark
 * is now present so callers can log or branch on it.
 */
export function applyMobileEmbedMarker(
  root: HTMLElement | null = typeof document !== 'undefined'
    ? document.documentElement
    : null,
  active: boolean = isMobileEmbed(),
): boolean {
  if (!root) return false
  if (active) root.setAttribute(EMBED_ATTRIBUTE, MOBILE_EMBED_VALUE)
  else if (root.getAttribute(EMBED_ATTRIBUTE) === MOBILE_EMBED_VALUE) {
    root.removeAttribute(EMBED_ATTRIBUTE)
  }
  return active
}

/**
 * Whether Mail should wear the single-bar phone chrome: embedded in
 * PureMobile, or simply phone-width (at or below 640px).
 */
export function collapsesToMobileChrome(
  embedded: boolean,
  phoneWidth: boolean,
): boolean {
  return embedded || phoneWidth
}
