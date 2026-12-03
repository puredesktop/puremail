// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from 'styled-components'
import { SplitInboxBar } from './SplitInboxBar'
import { MorningTriageDeck } from './MorningTriageDeck'
import {
  computeSplitTabCounts,
  defaultSplitInboxConfig,
  getSplitTabs,
  type SplitInboxConfig,
} from '../lib/splitInbox'
import {
  buildMorningTriageDeck,
  buildPureCalendarProposal,
  buildPureTasksProposal,
} from '../lib/morningTriage'
import { unreadThreadIds } from '../lib/mailListFilters'
import { demoMailStore } from '../test/mailFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const roots: Root[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) {
    await act(async () => root.unmount())
  }
  document.body.innerHTML = ''
})

async function mount(element: React.ReactElement): Promise<HTMLDivElement> {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  roots.push(root)
  await act(async () => {
    root.render(<ThemeProvider theme={{}}>{element}</ThemeProvider>)
  })
  return host
}

function setInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto =
    input instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('SplitInboxBar UI', () => {
  it('renders default split tabs with counts, switches tabs, and creates custom split rules', async () => {
    const store = demoMailStore()
    let config: SplitInboxConfig = defaultSplitInboxConfig()
    const onSelectTab = vi.fn()
    const onOpenMorningTriage = vi.fn()
    const onUpdateConfig = vi.fn((next: SplitInboxConfig) => {
      config = next
    })
    const tabs = getSplitTabs(config)
    const counts = computeSplitTabCounts(
      store.threads,
      unreadThreadIds(store),
      store,
      config,
    )

    const host = await mount(
      <SplitInboxBar
        tabs={tabs}
        activeTabId="all"
        counts={counts}
        config={config}
        morningTriageCount={4}
        onSelectTab={onSelectTab}
        onUpdateConfig={onUpdateConfig}
        onOpenMorningTriage={onOpenMorningTriage}
      />,
    )

    expect(host.textContent).toContain('VIP / Priority')
    expect(host.textContent).toContain('Needs Reply')
    expect(host.textContent).toContain('Newsletters')
    expect(host.textContent).toContain('Receipts & Notifications')
    expect(host.textContent).toContain('All')

    // Click Needs Reply tab
    const needsReplyTab = host.querySelector<HTMLButtonElement>(
      '[data-split-tab="needs_reply"]',
    )!
    await act(async () => needsReplyTab.click())
    expect(onSelectTab).toHaveBeenCalledWith('needs_reply')

    // WAI-ARIA roving tabindex & ArrowRight/Home/End navigation
    const allTab = host.querySelector<HTMLButtonElement>('[data-split-tab="all"]')!
    expect(allTab.tabIndex).toBe(0)
    expect(needsReplyTab.tabIndex).toBe(-1)
    const tabList = host.querySelector<HTMLDivElement>('[role="tablist"]')!
    await act(async () => {
      tabList.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    })
    expect(onSelectTab).toHaveBeenCalledWith('vip_priority')

    // Launch Morning Triage from bar
    const launchBtn = host.querySelector<HTMLButtonElement>(
      '[data-morning-triage-launch]',
    )!
    await act(async () => launchBtn.click())
    expect(onOpenMorningTriage).toHaveBeenCalledOnce()

    // Open customization dialog and add a VIP domain + custom split tab
    const customizeBtn = host.querySelector<HTMLButtonElement>(
      '[aria-label="Customize local split inbox rules"]',
    )!
    await act(async () => customizeBtn.click())

    const vipInput = host.querySelector<HTMLInputElement>(
      'input[aria-label="Add VIP sender or domain"]',
    )!
    await act(async () => setInputValue(vipInput, '@board.org'))
    const addVipBtn = [...host.querySelectorAll('button')].find(
      b => b.textContent?.trim() === 'Add VIP',
    )!
    await act(async () => addVipBtn.click())
    expect(onUpdateConfig).toHaveBeenCalledTimes(1)
    expect(config.vipDomains).toContain('board.org')

    const tabNameInput = host.querySelector<HTMLInputElement>(
      'input[aria-label="Custom split tab name"]',
    )!
    const kwInput = host.querySelector<HTMLInputElement>(
      'input[aria-label="Custom split keywords"]',
    )!
    await act(async () => {
      setInputValue(tabNameInput, 'Legal')
      setInputValue(kwInput, 'contract, renewal')
    })
    const addTabBtn = [...host.querySelectorAll('button')].find(
      b => b.textContent?.trim() === 'Add Tab',
    )!
    await act(async () => addTabBtn.click())
    expect(onUpdateConfig).toHaveBeenCalledTimes(2)
    expect(config.customTabs[0]?.label).toBe('Legal')
  })
})

describe('MorningTriageDeck UI', () => {
  it('supports Archive (E), Defer (H), Draft Reply (R), Send to PureTasks (T), Send to PureCalendar (C), and Undo (Z)', async () => {
    const store = demoMailStore()
    const cards = buildMorningTriageDeck(store, store.accounts[0]!.id)
    const firstCard = cards[0]!
    const taskProp = buildPureTasksProposal(firstCard)
    const calProp = buildPureCalendarProposal(firstCard)

    const onArchive = vi.fn()
    const onDefer = vi.fn()
    const onSaveLocalDraft = vi.fn()
    const onSendToPureTasks = vi.fn()
    const onSendToPureCalendar = vi.fn()
    const onUndoLast = vi.fn()
    const onUndoProposal = vi.fn()
    const onClose = vi.fn()

    const host = await mount(
      <MorningTriageDeck
        open
        store={store}
        cards={cards}
        emittedProposals={[]}
        undoStack={[{ id: 'u1', kind: 'puretasks', label: 'PureTasks proposal' }]}
        sessionStats={{ archived: 1, deferred: 0, drafts: 0, tasks: 0, calendar: 0 }}
        onClose={onClose}
        onArchive={onArchive}
        onDefer={onDefer}
        onSaveLocalDraft={onSaveLocalDraft}
        onSendToPureTasks={onSendToPureTasks}
        onSendToPureCalendar={onSendToPureCalendar}
        onUndoLast={onUndoLast}
        onUndoProposal={onUndoProposal}
      />,
    )

    expect(host.querySelector('[data-testid="morning-triage-counter"]')?.textContent).toBe(
      `Card 1 of ${cards.length}`,
    )
    expect(host.textContent).toContain(firstCard.thread.subject)

    // Keyboard shortcuts
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }))
    })
    expect(onArchive).toHaveBeenCalledWith(firstCard)

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }))
    })
    expect(onDefer).toHaveBeenCalledTimes(1)

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true }))
    })
    expect(onSendToPureTasks).toHaveBeenCalledWith(firstCard)

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }))
    })
    expect(onSendToPureCalendar).toHaveBeenCalledWith(firstCard)

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', bubbles: true }))
    })
    expect(onUndoLast).toHaveBeenCalledOnce()

    // Draft Reply opens inline local draft editor (never auto-sends)
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }))
    })
    const draftBox = host.querySelector('[data-testid="morning-triage-draft-box"]')
    expect(draftBox).toBeTruthy()
    expect(draftBox?.textContent).toContain('never sent automatically')

    const textarea = host.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Local reply draft body"]',
    )!
    await act(async () => setInputValue(textarea, 'Looks great — approved!'))
    const saveDraftBtn = [...host.querySelectorAll('button')].find(b =>
      b.textContent?.includes('Save Local Draft'),
    )!
    await act(async () => saveDraftBtn.click())
    expect(onSaveLocalDraft).toHaveBeenCalledWith(
      firstCard,
      'Looks great — approved!',
      false,
    )

    // Duplicate proposal guard & outbox undo
    const hostWithProposals = await mount(
      <MorningTriageDeck
        open
        store={store}
        cards={[firstCard]}
        emittedProposals={[taskProp, calProp]}
        undoStack={[]}
        sessionStats={{ archived: 0, deferred: 0, drafts: 0, tasks: 1, calendar: 1 }}
        onClose={onClose}
        onArchive={onArchive}
        onDefer={onDefer}
        onSaveLocalDraft={onSaveLocalDraft}
        onSendToPureTasks={onSendToPureTasks}
        onSendToPureCalendar={onSendToPureCalendar}
        onUndoLast={onUndoLast}
        onUndoProposal={onUndoProposal}
      />,
    )
    expect(hostWithProposals.textContent).toContain('Proposed to PureTasks')
    expect(hostWithProposals.textContent).toContain('Proposed to PureCalendar')

    const prevTaskCalls = onSendToPureTasks.mock.calls.length
    const prevCalCalls = onSendToPureCalendar.mock.calls.length
    const sentTaskBtn = [...hostWithProposals.querySelectorAll('button')].find(b =>
      b.textContent?.includes('Proposed to PureTasks'),
    )!
    const sentCalBtn = [...hostWithProposals.querySelectorAll('button')].find(b =>
      b.textContent?.includes('Proposed to PureCalendar'),
    )!
    await act(async () => {
      sentTaskBtn.click()
      sentCalBtn.click()
    })
    expect(onSendToPureTasks.mock.calls.length).toBe(prevTaskCalls)
    expect(onSendToPureCalendar.mock.calls.length).toBe(prevCalCalls)

    // Undo individual emitted proposal
    const undoPropBtn = hostWithProposals.querySelector<HTMLButtonElement>(
      `[aria-label="Undo proposal ${taskProp.title}"]`,
    )!
    await act(async () => undoPropBtn.click())
    expect(onUndoProposal).toHaveBeenCalledWith(taskProp.id)

    // Skipping the only card reaches the Morning Triage Complete screen
    const skipBtn = hostWithProposals.querySelector<HTMLButtonElement>(
      '[aria-label="Skip to next card"]',
    )!
    await act(async () => skipBtn.click())
    expect(
      hostWithProposals.querySelector('[data-testid="morning-triage-complete"]'),
    ).toBeTruthy()
  })

  it('renders Morning Triage Complete state when the queue is empty', async () => {
    const store = demoMailStore()
    const onClose = vi.fn()
    const host = await mount(
      <MorningTriageDeck
        open
        store={store}
        cards={[]}
        emittedProposals={[]}
        undoStack={[]}
        sessionStats={{ archived: 3, deferred: 1, drafts: 2, tasks: 1, calendar: 1 }}
        onClose={onClose}
        onArchive={vi.fn()}
        onDefer={vi.fn()}
        onSaveLocalDraft={vi.fn()}
        onSendToPureTasks={vi.fn()}
        onSendToPureCalendar={vi.fn()}
        onUndoLast={vi.fn()}
        onUndoProposal={vi.fn()}
      />,
    )
    expect(host.querySelector('[data-testid="morning-triage-complete"]')).toBeTruthy()
    expect(host.textContent).toContain('Morning Triage Complete')
    expect(host.textContent).toContain('3 archived')
  })
})
