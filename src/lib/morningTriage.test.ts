// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ProposalBusClient, resetSharedProposalBusForTests } from './proposalBus'
import {
  CROSS_APP_PROPOSALS_STORAGE_KEY,
  CROSS_APP_PROPOSAL_EVENT,
  buildLocalReplyDraftSeed,
  buildMorningDeferOptions,
  buildMorningTriageDeck,
  buildPureCalendarProposal,
  buildPureTasksProposal,
  emitCrossAppProposal,
  formatEstimatedTriageTime,
  readCrossAppProposals,
  revokeCrossAppProposal,
} from './morningTriage'
import { demoMailStore } from '../test/mailFixtures'
import { addVipEntry, defaultSplitInboxConfig } from './splitInbox'
import type { MailStore } from '../types'

describe('morningTriage 2-Min Proposal Deck engine', () => {
  afterEach(() => {
    window.localStorage.removeItem(CROSS_APP_PROPOSALS_STORAGE_KEY)
  })

  it('prioritizes high-signal VIP & unread needs-reply threads ahead of newsletters and receipts', () => {
    const base = demoMailStore()
    const inboxId = base.mailboxes[0]!.id
    const accountId = base.accounts[0]!.id
    const store: MailStore = {
      ...base,
      vipSenders: ['mira@example.com'],
      threads: [
        ...base.threads,
        {
          id: 't_news',
          accountId,
          mailboxId: inboxId,
          subject: 'Weekly Digest #19',
          participants: [{ name: 'Digest', email: 'news@substack.com' }],
          labels: [],
          status: 'inbox',
          priority: 'none',
          summary: 'Weekly articles.',
          lastMessageAt: '2026-06-21T10:00:00.000Z',
          syncState: 'synced',
        },
        {
          id: 't_archived',
          accountId,
          mailboxId: inboxId,
          subject: 'Already archived',
          participants: [{ name: 'Someone', email: 'someone@example.com' }],
          labels: [],
          status: 'archived',
          priority: 'high',
          summary: '',
          lastMessageAt: '2026-06-21T11:00:00.000Z',
          syncState: 'synced',
        },
      ],
      messages: [
        ...base.messages,
        {
          id: 'm_news',
          threadId: 't_news',
          from: { name: 'Digest', email: 'news@substack.com' },
          to: [{ name: 'User', email: base.accounts[0]!.email }],
          subject: 'Weekly Digest #19',
          body: 'Top stories this week. Unsubscribe.',
          listUnsubscribe: '<https://substack.com/unsub>',
          receivedAt: '2026-06-21T10:00:00.000Z',
          attachments: [],
          read: false,
        },
      ],
    }

    const deck = buildMorningTriageDeck(
      store,
      accountId,
      addVipEntry(defaultSplitInboxConfig(), 'mira@example.com'),
      new Date('2026-06-21T12:00:00.000Z'),
    )

    // Excludes archived and sent-only threads
    expect(deck.some(c => c.thread.id === 't_archived')).toBe(false)
    expect(deck.some(c => c.thread.id === 'thread_sent_mira_launch')).toBe(false)

    // VIP + high priority + unread + needs reply is card #1
    expect(deck[0]!.thread.id).toBe('thread_launch')
    expect(deck[0]!.primaryCategory).toBe('vip_priority')
    expect(deck[0]!.recommendation).toBe('draft_reply')
    expect(deck[0]!.extractedAction).toContain('launch copy')
    expect(deck[0]!.proposedTimeHint).toBe('Today')

    // Newsletter is ranked at the bottom behind human/calendar mail
    const newsIndex = deck.findIndex(c => c.thread.id === 't_news')
    const designIndex = deck.findIndex(c => c.thread.id === 'thread_design')
    expect(newsIndex).toBeGreaterThan(designIndex)
    expect(formatEstimatedTriageTime(deck)).toMatch(/^~/)
  })

  it('builds structured PureTasks and PureCalendar proposals and supports emit + revoke with bus events', () => {
    const store = demoMailStore()
    const deck = buildMorningTriageDeck(
      store,
      store.accounts[0]!.id,
      defaultSplitInboxConfig(),
      new Date('2026-06-21T12:00:00.000Z'),
    )
    const designCard = deck.find(c => c.thread.id === 'thread_design')!
    const calCard = deck.find(c => c.thread.id === 'thread_calendar_invite')!

    const taskProposal = buildPureTasksProposal(
      designCard,
      new Date('2026-06-21T12:05:00.000Z'),
    )
    expect(taskProposal).toMatchObject({
      kind: 'puretasks',
      source: 'puremail',
      sourceThreadId: 'thread_design',
      sender: { name: 'Nadia', email: 'nadia@example.com' },
    })
    expect(taskProposal.title.length).toBeGreaterThan(5)
    expect(taskProposal.dueHint).toBeTruthy()
    expect(taskProposal.snippet).toBeTruthy()

    const calProposal = buildPureCalendarProposal(
      calCard,
      new Date('2026-06-21T12:06:00.000Z'),
    )
    expect(calProposal).toMatchObject({
      kind: 'purecalendar',
      source: 'puremail',
      sourceThreadId: 'thread_calendar_invite',
      title: 'Planning sync with Kim',
      proposedDurationMin: 30,
    })
    expect(calProposal.participants.length).toBeGreaterThan(0)

    const listener = vi.fn()
    window.addEventListener(CROSS_APP_PROPOSAL_EVENT, listener)

    emitCrossAppProposal(taskProposal)
    emitCrossAppProposal(calProposal)
    expect(readCrossAppProposals()).toHaveLength(2)
    expect(listener).toHaveBeenCalledTimes(2)

    revokeCrossAppProposal(taskProposal.id)
    const remaining = readCrossAppProposals()
    expect(remaining).toHaveLength(1)
    expect(remaining[0]!.id).toBe(calProposal.id)
    expect(listener).toHaveBeenCalledTimes(3)

    window.removeEventListener(CROSS_APP_PROPOSAL_EVENT, listener)
  })

  it('builds context-preserving local reply draft seeds and defer options without sending', () => {
    const store = demoMailStore()
    const deck = buildMorningTriageDeck(store, store.accounts[0]!.id)
    const launchCard = deck.find(c => c.thread.id === 'thread_launch')!
    const designCard = deck.find(c => c.thread.id === 'thread_design')!

    // Reuses existing draft body when present
    const launchSeed = buildLocalReplyDraftSeed(launchCard, store)
    expect(launchSeed.subject).toBe('Re: Launch copy and rollout notes')
    expect(launchSeed.to[0]?.email).toBe('mira@example.com')
    expect(launchSeed.body).toContain('reviewing the launch copy')

    // Builds fresh local reply seed when no draft exists yet
    const designSeed = buildLocalReplyDraftSeed(designCard, store)
    expect(designSeed.subject).toBe('Re: Design review attachments')
    expect(designSeed.to[0]?.email).toBe('nadia@example.com')
    expect(designSeed.body).toContain('Hi Nadia,')

    const deferOptions = buildMorningDeferOptions(new Date('2026-06-21T09:00:00'))
    expect(deferOptions.map(o => o.label)).toContain('Tomorrow 9am')
    expect(deferOptions.map(o => o.label)).toContain('Next Monday 9am')
  })

  it('publishes typed PureProposalEnvelope onto live Proposal Bus and revokes cleanly on Undo', async () => {
    resetSharedProposalBusForTests()
    const store = demoMailStore()
    const deck = buildMorningTriageDeck(store, store.accounts[0]!.id)
    const launchCard = deck.find(c => c.thread.id === 'thread_launch')!

    const bus = new ProposalBusClient({
      storageKey: 'test:puremail:bus:v1',
      createBroadcastChannel: () => null,
      tauriInvoke: null,
      cloud: null,
    })

    const taskProposal = buildPureTasksProposal(launchCard)
    const calProposal = buildPureCalendarProposal(launchCard)

    emitCrossAppProposal(taskProposal, bus)
    emitCrossAppProposal(calProposal, bus)
    await Promise.resolve()

    const pendingTasks = bus.list({ targetApp: 'puretasks', status: 'pending' })
    const pendingCal = bus.list({ targetApp: 'purecalendar', status: 'pending' })
    expect(pendingTasks).toHaveLength(1)
    expect(pendingTasks[0]!.sourceApp).toBe('puremail')
    expect(pendingTasks[0]!.origin.itemId).toBe('thread_launch')
    expect(pendingTasks[0]!.origin.label).toContain('Launch copy')
    expect(pendingCal).toHaveLength(1)
    expect(pendingCal[0]!.kind).toBe('calendar_block')

    revokeCrossAppProposal(taskProposal.id, bus)
    await Promise.resolve()

    expect(bus.list({ targetApp: 'puretasks', status: 'pending' })).toHaveLength(0)
    expect(bus.list({ targetApp: 'puretasks', status: 'undone' })).toHaveLength(1)
    bus.dispose()
  })
})
