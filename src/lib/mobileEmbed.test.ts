// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import {
  EMBED_ATTRIBUTE,
  applyMobileEmbedMarker,
  collapsesToMobileChrome,
  isMobileEmbed,
} from './mobileEmbed'

describe('isMobileEmbed — the ?embed=mobile contract', () => {
  it.each([
    '?embed=mobile',
    'embed=mobile',
    '?embed=MOBILE',
    '?embed=mobile=1',
    '?embed=1&mobile=1',
    '?mobile=1&embed=1',
    '?doc=a&embed=mobile&theme=dark',
  ])('accepts %s', search => {
    expect(isMobileEmbed(search)).toBe(true)
  })

  it.each([
    '',
    '?',
    '?embed=1',
    '?mobile=1',
    '?embed=desktop',
    '?embed=0&mobile=1',
    '?embed=1&mobile=0',
    '?embedded=mobile',
  ])('rejects %j', search => {
    expect(isMobileEmbed(search)).toBe(false)
  })

  it('reads window.location.search when no string is given', () => {
    window.history.replaceState(null, '', '/?embed=mobile')
    expect(isMobileEmbed()).toBe(true)
    window.history.replaceState(null, '', '/')
    expect(isMobileEmbed()).toBe(false)
  })
})

describe('applyMobileEmbedMarker', () => {
  afterEach(() => document.documentElement.removeAttribute(EMBED_ATTRIBUTE))

  it('stamps data-embed="mobile" on the root when embedded', () => {
    expect(applyMobileEmbedMarker(document.documentElement, true)).toBe(true)
    expect(document.documentElement.getAttribute('data-embed')).toBe('mobile')
  })

  it('removes its own mark, and only its own, when not embedded', () => {
    document.documentElement.setAttribute('data-embed', 'mobile')
    expect(applyMobileEmbedMarker(document.documentElement, false)).toBe(false)
    expect(document.documentElement.hasAttribute('data-embed')).toBe(false)

    document.documentElement.setAttribute('data-embed', 'other-host')
    applyMobileEmbedMarker(document.documentElement, false)
    expect(document.documentElement.getAttribute('data-embed')).toBe('other-host')
  })

  it('is a no-op without a root', () => {
    expect(applyMobileEmbedMarker(null, true)).toBe(false)
  })
})

describe('collapsesToMobileChrome', () => {
  it('collapses to one bar when embedded or phone-width, never on desktop', () => {
    expect(collapsesToMobileChrome(true, false)).toBe(true)
    expect(collapsesToMobileChrome(false, true)).toBe(true)
    expect(collapsesToMobileChrome(true, true)).toBe(true)
    expect(collapsesToMobileChrome(false, false)).toBe(false)
  })
})
