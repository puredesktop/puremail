// @vitest-environment happy-dom
import { act, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MailTopBar, type MailTopBarProps } from './MailTopBar'
import { emptyMailStore } from '../lib/mailStoreData'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const container = document.createElement('div')
let root = createRoot(container)
afterEach(async () => { await act(async () => root.unmount()); root = createRoot(container) })
const hit = { threadId: 'remote', subject: 'Older invoice', from: 'a@example.com', date: '2020-01-01', snippet: '', inLocalWindow: false }
function props(): MailTopBarProps {
  return { store: emptyMailStore(), selectedAccount: null, selectedAccountId: 'a', switchAccount: vi.fn(),
    searchInputRef: createRef(), searchPanelOpen: true, setSearchPanelOpen: vi.fn(), currentQuery: 'invoice',
    setCurrentQuery: vi.fn(), setStore: vi.fn(), runMailCommand: vi.fn(), openThread: vi.fn(), searchGmail: null,
    searchAllMail: vi.fn(async () => [hit]), importRemoteThread: vi.fn(async () => null), refreshMail: vi.fn(),
    mailFetching: false, mailFetchDisabled: false, density: 'compact', setDensity: vi.fn(), openSettings: vi.fn() }
}
async function click(text: string) {
  const button = [...container.querySelectorAll('button')].find(item => item.textContent?.includes(text))!
  expect(button).toBeTruthy()
  await act(async () => button.click())
}
describe('mobile mailbox drawer toggle', () => {
  it('is absent unless the shell can open the drawer', async () => {
    await act(async () => root.render(<MailTopBar {...props()} />))
    expect(container.querySelector('[data-nav-toggle]')).toBeNull()
  })
  it('says whether the drawer is open and asks the shell to toggle it', async () => {
    const onToggleNav = vi.fn()
    await act(async () => root.render(<MailTopBar {...props()} onToggleNav={onToggleNav} navOpen={false} />))
    const toggle = container.querySelector('[data-nav-toggle]') as HTMLButtonElement
    expect(toggle.getAttribute('aria-label')).toBe('Open mailboxes')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.getAttribute('aria-controls')).toBe('puremail-nav-rail')
    await act(async () => toggle.click())
    expect(onToggleNav).toHaveBeenCalledOnce()
    await act(async () => root.render(<MailTopBar {...props()} onToggleNav={onToggleNav} navOpen />))
    expect(container.querySelector('[data-nav-toggle]')?.getAttribute('aria-label')).toBe('Close mailboxes')
  })
})
describe('phone chrome (?embed=mobile or ≤640px)', () => {
  const settingsButtons = () => container.querySelectorAll('[aria-label="Mail settings"]')
  const refreshButtons = () =>
    [...container.querySelectorAll('button')].filter(button =>
      /^(Fetch mail now|Fetching mail|Refresh)$/.test(button.getAttribute('aria-label') ?? ''))

  it('adds no Settings gear on desktop, where the shell header carries one', async () => {
    await act(async () => root.render(<MailTopBar {...props()} />))
    expect(settingsButtons()).toHaveLength(0)
    expect(container.querySelector('header')?.hasAttribute('data-mobile-chrome')).toBe(false)
  })
  it('carries exactly one Settings and one Refresh control when the shell header is gone', async () => {
    const p = props()
    await act(async () => root.render(<MailTopBar {...p} mobileChrome />))
    expect(container.querySelector('header')?.hasAttribute('data-mobile-chrome')).toBe(true)
    expect(settingsButtons()).toHaveLength(1)
    expect(refreshButtons()).toHaveLength(1)
    await act(async () => (settingsButtons()[0] as HTMLButtonElement).click())
    expect(p.openSettings).toHaveBeenCalledOnce()
  })
})
describe('server search results', () => {
  it('opens Calendar beside Mail from the labeled toolbar icon', async () => {
    const openCalendar = vi.fn()
    await act(async () => root.render(<MailTopBar {...props()} openCalendar={openCalendar} />))
    const button = container.querySelector('[aria-label="Open PureCalendar beside Mail"]') as HTMLButtonElement
    expect(button).toBeTruthy()
    await act(async () => button.click())
    expect(openCalendar).toHaveBeenCalledOnce()
  })
  it('keeps recovery reachable from the account menu after a toast is dismissed', async () => {
    const p = props()
    const openRecovery = vi.fn()
    await act(async () => root.render(<MailTopBar {...p} openRecovery={openRecovery} />))
    const account = container.querySelector('[aria-label="Mail account menu"]') as HTMLButtonElement | null
    expect(account).toBeTruthy()
    await act(async () => account!.click())
    await click('Mail recovery')
    expect(openRecovery).toHaveBeenCalledOnce()
  })
  it('keeps the search open and shows an error when importing returns no message', async () => {
    const p = props()
    await act(async () => root.render(<MailTopBar {...p} />))
    await click('Search all mail')
    await click('Older invoice')
    expect(p.openThread).not.toHaveBeenCalled()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('could not be loaded')
  })
  it('ignores a response after the query changes', async () => {
    const p = props()
    let finish!: (value: typeof hit[]) => void
    p.searchAllMail = vi.fn(() => new Promise<typeof hit[]>(resolve => { finish = resolve }))
    await act(async () => root.render(<MailTopBar {...p} />))
    await click('Search all mail')
    await act(async () => root.render(<MailTopBar {...p} currentQuery="different" />))
    await act(async () => finish([hit]))
    expect(container.textContent).not.toContain('Older invoice')
    expect(container.textContent).not.toContain('Searching all mail…')
  })
  it('opens the returned thread only after its message has loaded', async () => {
    const p = props()
    p.importRemoteThread = vi.fn(async () => ({ threads: [{ id: 'loaded' } as never], messages: [{}] }))
    await act(async () => root.render(<MailTopBar {...p} />))
    await click('Search all mail')
    await click('Older invoice')
    expect(p.importRemoteThread).toHaveBeenCalledWith('remote')
    expect(p.openThread).toHaveBeenCalledWith('loaded')
  })
})
