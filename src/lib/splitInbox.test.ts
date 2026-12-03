// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_SPLIT_TABS,
  SPLIT_INBOX_STORAGE_KEY,
  addCustomSplitTab,
  addVipEntry,
  classifyThreadForSplitInbox,
  computeSplitTabCounts,
  defaultSplitInboxConfig,
  filterThreadsBySplitTab,
  getSplitTabs,
  nextSplitTabId,
  readSplitInboxConfig,
  removeCustomSplitTab,
  removeVipEntry,
  saveSplitInboxConfig,
} from './splitInbox'
import { unreadThreadIds } from './mailListFilters'
import { emptyMailStore } from './mailStoreData'
import type { MailMessage, MailStore, MailThread } from '../types'

function makeStoreFixture(): MailStore {
  const base = emptyMailStore()
  const account = {
    id: 'acct_1',
    provider: 'demo' as const,
    name: 'Alex',
    email: 'alex@pure.science',
    syncState: 'online' as const,
  }
  const inbox = {
    id: 'box_inbox',
    accountId: account.id,
    name: 'Inbox',
    role: 'inbox' as const,
    unreadCount: 4,
  }
  const threads: MailThread[] = [
    {
      id: 't_vip',
      accountId: account.id,
      mailboxId: inbox.id,
      subject: 'Board update ahead of Friday',
      participants: [{ name: 'Elena', email: 'elena@board.org' }],
      labels: [],
      status: 'inbox',
      priority: 'high',
      summary: 'Elena asked for Q3 numbers.',
      lastMessageAt: '2026-12-03T08:00:00Z',
      syncState: 'synced',
    },
    {
      id: 't_needs_reply',
      accountId: account.id,
      mailboxId: inbox.id,
      subject: 'Grant budget review',
      participants: [{ name: 'Sam', email: 'sam@lab.edu' }],
      labels: [],
      status: 'inbox',
      priority: 'medium',
      summary: '',
      lastMessageAt: '2026-12-03T07:30:00Z',
      syncState: 'synced',
    },
    {
      id: 't_newsletter',
      accountId: account.id,
      mailboxId: inbox.id,
      subject: 'Weekly Systems Digest #42',
      participants: [{ name: 'Systems Weekly', email: 'digest@systems.substack.com' }],
      labels: [],
      status: 'inbox',
      priority: 'none',
      summary: '',
      lastMessageAt: '2026-12-03T07:00:00Z',
      syncState: 'synced',
    },
    {
      id: 't_receipt',
      accountId: account.id,
      mailboxId: inbox.id,
      subject: 'Your receipt #4092 from Figma',
      participants: [{ name: 'Figma Billing', email: 'receipts@figma.com' }],
      labels: [],
      status: 'inbox',
      priority: 'none',
      summary: '',
      lastMessageAt: '2026-12-03T06:30:00Z',
      syncState: 'synced',
    },
    {
      id: 't_noreply_alert',
      accountId: account.id,
      mailboxId: inbox.id,
      subject: 'Security alert: new sign-in detected',
      participants: [{ name: 'Security', email: 'no-reply@github.com' }],
      labels: [],
      status: 'inbox',
      priority: 'none',
      summary: '',
      lastMessageAt: '2026-12-03T06:00:00Z',
      syncState: 'synced',
    },
    {
      id: 't_outbound_last',
      accountId: account.id,
      mailboxId: inbox.id,
      subject: 'Quick check-in',
      participants: [{ name: 'Jo', email: 'jo@partner.io' }],
      labels: [],
      status: 'waiting',
      priority: 'none',
      summary: '',
      lastMessageAt: '2026-12-03T05:00:00Z',
      syncState: 'synced',
    },
  ]

  const messages: MailMessage[] = [
    {
      id: 'm_vip',
      threadId: 't_vip',
      from: { name: 'Elena', email: 'elena@board.org' },
      to: [{ name: 'Alex', email: account.email }],
      subject: 'Board update ahead of Friday',
      body: 'Can you share the updated deck before Friday morning?',
      receivedAt: '2026-12-03T08:00:00Z',
      attachments: [],
      read: false,
    },
    {
      id: 'm_needs_reply',
      threadId: 't_needs_reply',
      from: { name: 'Sam', email: 'sam@lab.edu' },
      to: [{ name: 'Alex', email: account.email }],
      subject: 'Grant budget review',
      body: 'Could you confirm whether the revised grant budget looks accurate?',
      receivedAt: '2026-12-03T07:30:00Z',
      attachments: [],
      read: false,
    },
    {
      id: 'm_newsletter',
      threadId: 't_newsletter',
      from: { name: 'Systems Weekly', email: 'digest@systems.substack.com' },
      to: [{ name: 'Alex', email: account.email }],
      subject: 'Weekly Systems Digest #42',
      body: 'Issue #42: Why local-first software wins. Can you imagine? Unsubscribe.',
      listUnsubscribe: '<https://systems.substack.com/unsubscribe>',
      receivedAt: '2026-12-03T07:00:00Z',
      attachments: [],
      read: false,
    },
    {
      id: 'm_receipt',
      threadId: 't_receipt',
      from: { name: 'Figma Billing', email: 'receipts@figma.com' },
      to: [{ name: 'Alex', email: account.email }],
      subject: 'Your receipt #4092 from Figma',
      body: 'Payment received: $45.00. Unsubscribe from billing alerts.',
      listUnsubscribe: '<https://figma.com/unsub>',
      receivedAt: '2026-12-03T06:30:00Z',
      attachments: [],
      read: true,
    },
    {
      id: 'm_noreply_alert',
      threadId: 't_noreply_alert',
      from: { name: 'Security', email: 'no-reply@github.com' },
      to: [{ name: 'Alex', email: account.email }],
      subject: 'Security alert: new sign-in detected',
      body: 'Was this you? Review account activity immediately.',
      receivedAt: '2026-12-03T06:00:00Z',
      attachments: [],
      read: false,
    },
    {
      id: 'm_outbound_last',
      threadId: 't_outbound_last',
      from: { name: 'Alex', email: account.email },
      to: [{ name: 'Jo', email: 'jo@partner.io' }],
      subject: 'Quick check-in',
      body: 'Any updates on your side?',
      receivedAt: '2026-12-03T05:00:00Z',
      attachments: [],
      read: true,
    },
  ]

  return {
    ...base,
    accounts: [account],
    mailboxes: [inbox],
    threads,
    messages,
    vipSenders: [],
  }
}

describe('splitInbox local classifier & customizable rules engine', () => {
  afterEach(() => {
    window.localStorage.removeItem(SPLIT_INBOX_STORAGE_KEY)
  })

  it('exposes the five default tabs in canonical order', () => {
    expect(DEFAULT_SPLIT_TABS.map(t => t.label)).toEqual([
      'VIP / Priority',
      'Needs Reply',
      'Newsletters',
      'Receipts & Notifications',
      'All',
    ])
  })

  it('classifies VIP/Priority, Needs Reply, Newsletters, and Receipts & Notifications deterministically', () => {
    const store = makeStoreFixture()
    const config = addVipEntry(defaultSplitInboxConfig(), '@board.org')
    const msgsFor = (id: string) => store.messages.filter(m => m.threadId === id)

    const vipCls = classifyThreadForSplitInbox(store.threads[0]!, msgsFor('t_vip'), store, config)
    expect(vipCls.isVip).toBe(true)
    expect(vipCls.isPriority).toBe(true)
    expect(vipCls.needsReply).toBe(true)
    expect(vipCls.primaryTab).toBe('vip_priority')
    expect(vipCls.matchedTabs).toEqual(
      expect.arrayContaining(['vip_priority', 'needs_reply', 'all']),
    )

    const replyCls = classifyThreadForSplitInbox(
      store.threads[1]!,
      msgsFor('t_needs_reply'),
      store,
      config,
    )
    expect(replyCls.needsReply).toBe(true)
    expect(replyCls.primaryTab).toBe('needs_reply')

    const newsCls = classifyThreadForSplitInbox(
      store.threads[2]!,
      msgsFor('t_newsletter'),
      store,
      config,
    )
    expect(newsCls.isNewsletter).toBe(true)
    expect(newsCls.needsReply).toBe(false)
    expect(newsCls.primaryTab).toBe('newsletters')

    // Receipt with List-Unsubscribe stays in Receipts & Notifications, not Newsletters
    const receiptCls = classifyThreadForSplitInbox(
      store.threads[3]!,
      msgsFor('t_receipt'),
      store,
      config,
    )
    expect(receiptCls.isReceiptOrNotification).toBe(true)
    expect(receiptCls.isNewsletter).toBe(false)
    expect(receiptCls.primaryTab).toBe('receipts_notifications')

    // Automated noreply security alert with a "?" does not pollute Needs Reply
    const alertCls = classifyThreadForSplitInbox(
      store.threads[4]!,
      msgsFor('t_noreply_alert'),
      store,
      config,
    )
    expect(alertCls.isReceiptOrNotification).toBe(true)
    expect(alertCls.needsReply).toBe(false)

    // Outbound-last thread does not appear in Needs Reply
    const outboundCls = classifyThreadForSplitInbox(
      store.threads[5]!,
      msgsFor('t_outbound_last'),
      store,
      config,
    )
    expect(outboundCls.needsReply).toBe(false)
  })

  it('computes accurate live unread and total counts per split tab', () => {
    const store = makeStoreFixture()
    const unread = unreadThreadIds(store)
    const counts = computeSplitTabCounts(store.threads, unread, store)

    expect(counts.vip_priority).toEqual({ total: 1, unread: 1 })
    expect(counts.needs_reply).toEqual({ total: 2, unread: 2 })
    expect(counts.newsletters).toEqual({ total: 1, unread: 1 })
    expect(counts.receipts_notifications).toEqual({ total: 2, unread: 1 })
    expect(counts.all).toEqual({ total: 6, unread: 4 })
  })

  it('supports adding/removing VIP senders, VIP domains, and custom split tabs with localStorage persistence', () => {
    const store = makeStoreFixture()
    let config = defaultSplitInboxConfig()
    config = addVipEntry(config, 'sam@lab.edu')
    config = addVipEntry(config, '@partner.io')
    const added = addCustomSplitTab(config, {
      label: 'Grants',
      keywords: ['grant', 'budget'],
    })
    expect(added).not.toBeNull()
    config = saveSplitInboxConfig(added!.config)

    const reloaded = readSplitInboxConfig()
    expect(reloaded.vipSenders).toEqual(['sam@lab.edu'])
    expect(reloaded.vipDomains).toEqual(['partner.io'])
    expect(reloaded.customTabs).toHaveLength(1)
    expect(reloaded.customTabs[0]!.label).toBe('Grants')

    const grantsThreads = filterThreadsBySplitTab(
      store.threads,
      added!.tab.id,
      store,
      reloaded,
    )
    expect(grantsThreads.map(t => t.id)).toEqual(['t_needs_reply'])

    const vipThreads = filterThreadsBySplitTab(
      store.threads,
      'vip_priority',
      store,
      reloaded,
    )
    expect(vipThreads.map(t => t.id)).toEqual(
      expect.arrayContaining(['t_vip', 't_needs_reply', 't_outbound_last']),
    )

    const afterRemove = removeCustomSplitTab(
      removeVipEntry(reloaded, 'sam@lab.edu'),
      added!.tab.id,
    )
    expect(afterRemove.vipSenders).toEqual([])
    expect(afterRemove.customTabs).toEqual([])
  })

  it('matches custom domain rules against senders rather than To recipients', () => {
    const store = makeStoreFixture()
    // Simulate IMAP putting recipient (owner) into thread.participants
    store.threads[1] = {
      ...store.threads[1]!,
      participants: [
        { name: 'Sam', email: 'sam@lab.edu' },
        { name: 'Alex', email: 'alex@pure.science' },
      ],
    }
    const ownDomainTab = addCustomSplitTab(defaultSplitInboxConfig(), {
      label: 'Internal',
      domains: ['pure.science'],
    })!
    const matched = filterThreadsBySplitTab(
      store.threads,
      ownDomainTab.tab.id,
      store,
      ownDomainTab.config,
    )
    // Should match only t_outbound_last (sent FROM alex@pure.science), NOT t_needs_reply (sent FROM sam@lab.edu TO alex@pure.science)
    expect(matched.map(t => t.id)).toEqual(['t_outbound_last'])
  })

  it('cycles split tabs cleanly with [ and ] wrap-around navigation', () => {
    const tabs = getSplitTabs(defaultSplitInboxConfig())
    expect(nextSplitTabId(tabs, 'vip_priority', 1)).toBe('needs_reply')
    expect(nextSplitTabId(tabs, 'vip_priority', -1)).toBe('all')
    expect(nextSplitTabId(tabs, 'all', 1)).toBe('vip_priority')
  })
})
