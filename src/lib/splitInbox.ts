import { isNewsletterThread, isPaperTrailThread } from './mailScreener'
import { aiTriageCurrent } from './aiTriageState'
import { ownAddresses } from './mailReplyState'
import type { MailMessage, MailStore, MailThread } from '../types'

export type DefaultSplitTabId =
  | 'vip_priority'
  | 'needs_reply'
  | 'newsletters'
  | 'receipts_notifications'
  | 'all'

export type SplitTabId = DefaultSplitTabId | (string & {})

export interface CustomSplitRule {
  id: string
  label: string
  /** Exact sender emails (lowercase) to match. */
  senders: string[]
  /** Sender domains (lowercase, without leading @) to match. */
  domains: string[]
  /** Subject, summary, or body keywords (case-insensitive) to match. */
  keywords: string[]
  /** Thread labels (case-insensitive) to match. */
  labels: string[]
  createdAt: string
}

export interface SplitInboxConfig {
  /** User-customized VIP sender emails (merged with store.vipSenders). */
  vipSenders: string[]
  /** User-customized VIP sender domains (e.g. "acme.com"). */
  vipDomains: string[]
  /** User-created custom local split tabs. */
  customTabs: CustomSplitRule[]
}

export interface SplitTabDefinition {
  id: SplitTabId
  label: string
  shortLabel: string
  kind: 'default' | 'custom'
  description: string
  rule?: CustomSplitRule
}

export interface SplitClassification {
  primaryTab: DefaultSplitTabId
  matchedTabs: SplitTabId[]
  reasons: string[]
  isVip: boolean
  isPriority: boolean
  needsReply: boolean
  isNewsletter: boolean
  isReceiptOrNotification: boolean
}

export interface SplitTabCounts {
  total: number
  unread: number
}

export const SPLIT_INBOX_STORAGE_KEY = 'puremail.splitInbox.v1'

export const DEFAULT_SPLIT_TABS: readonly SplitTabDefinition[] = [
  {
    id: 'vip_priority',
    label: 'VIP / Priority',
    shortLabel: 'VIP / Priority',
    kind: 'default',
    description: 'VIP senders, VIP domains, and high-priority threads',
  },
  {
    id: 'needs_reply',
    label: 'Needs Reply',
    shortLabel: 'Needs Reply',
    kind: 'default',
    description: 'Direct inbound messages asking a question or requesting action',
  },
  {
    id: 'newsletters',
    label: 'Newsletters',
    shortLabel: 'Newsletters',
    kind: 'default',
    description: 'Subscriptions, digests, and List-Unsubscribe mailings',
  },
  {
    id: 'receipts_notifications',
    label: 'Receipts & Notifications',
    shortLabel: 'Receipts',
    kind: 'default',
    description: 'Invoices, orders, shipping updates, and automated alerts',
  },
  {
    id: 'all',
    label: 'All',
    shortLabel: 'All',
    kind: 'default',
    description: 'All messages in the current view',
  },
] as const

const AUTOMATED_SENDER_LOCAL_PATTERN =
  /^(?:no[-_.]?reply|do[-_.]?not[-_.]?reply|notifications?|alerts?|updates?|security|mailer[-_.]?daemon|postmaster|system|support[-_.]?bot|automated|receipts?|billing|invoices?|orders?|shipping|payments?|statements?|auto[-_.]?confirm|shipment[-_.]?tracking)(?:[+@._-]|$)/i

const NOTIFICATION_SUBJECT_PATTERN =
  /\b(?:verification\s+code|one[- ]time\s+(?:code|passcode|password)|2fa|two[- ]factor|security\s+alert|new\s+sign[- ]?in|password\s+reset|login\s+attempt|confirm\s+your\s+email|account\s+activity|build\s+(?:failed|passed)|workflow\s+run|ci\s+failed|alert:|notification:|ticket\s*#\d+|incident\s*#\d+)\b/i

const NEEDS_REPLY_ACTION_PATTERN =
  /(?:\?|\b(?:can\s+you|could\s+you|would\s+you|will\s+you|please\s+(?:confirm|review|approve|send|share|let|advise|sign|check|reply|respond|take\s+a\s+look|update)|let\s+me\s+know|thoughts\b|feedback\b|approve\b|approval\b|rsvp\b|when\s+are\s+you|are\s+you\s+(?:free|available)|do\s+you\s+have\s+(?:time|a\s+moment)|by\s+(?:eod|today|tomorrow|friday|monday|tuesday|wednesday|thursday|end\s+of\s+(?:day|week))|action\s+required|waiting\s+(?:on|for)\s+your|turn\s+.*?\s+into\s+tasks|needs?\s+(?:confirmation|your\s+(?:sign[- ]?off|input|review|approval)))\b)/i

const EXTRA_NEWSLETTER_DOMAIN_PATTERN =
  /(?:^|\.)(?:substack\.com|beehiiv\.com|ghost\.io|convertkit\.com|buttondown\.email|mailchimp\.com|revue\.email|medium\.com|morningbrew\.com|stratechery\.com|mailgun\.org|sendgrid\.net|constantcontact\.com|hubspotmail\.com)$/i

function normalizeString(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase()
}

function normalizeDomain(value: string | undefined): string {
  return normalizeString(value).replace(/^@+/, '')
}

function extractDomain(email: string | undefined): string {
  const clean = normalizeString(email)
  const at = clean.lastIndexOf('@')
  return at >= 0 ? clean.slice(at + 1) : ''
}

function uniqueNormalized(values: readonly string[], normalizer = normalizeString): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of values) {
    const clean = normalizer(raw)
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
  }
  return out
}

export function defaultSplitInboxConfig(): SplitInboxConfig {
  return {
    vipSenders: [],
    vipDomains: [],
    customTabs: [],
  }
}

export function normalizeSplitInboxConfig(input: unknown): SplitInboxConfig {
  if (!input || typeof input !== 'object') return defaultSplitInboxConfig()
  const raw = input as Partial<SplitInboxConfig>
  const vipSenders = Array.isArray(raw.vipSenders)
    ? uniqueNormalized(raw.vipSenders.filter((v): v is string => typeof v === 'string'))
    : []
  const vipDomains = Array.isArray(raw.vipDomains)
    ? uniqueNormalized(
        raw.vipDomains.filter((v): v is string => typeof v === 'string'),
        normalizeDomain,
      )
    : []
  const customTabs: CustomSplitRule[] = []
  const seenIds = new Set<string>(DEFAULT_SPLIT_TABS.map(tab => tab.id))
  if (Array.isArray(raw.customTabs)) {
    for (const item of raw.customTabs) {
      if (!item || typeof item !== 'object') continue
      const candidate = item as Partial<CustomSplitRule>
      const id = typeof candidate.id === 'string' ? candidate.id.trim() : ''
      const label = typeof candidate.label === 'string' ? candidate.label.trim() : ''
      if (!id || !label || seenIds.has(id)) continue
      seenIds.add(id)
      customTabs.push({
        id,
        label,
        senders: Array.isArray(candidate.senders)
          ? uniqueNormalized(candidate.senders.filter((v): v is string => typeof v === 'string'))
          : [],
        domains: Array.isArray(candidate.domains)
          ? uniqueNormalized(
              candidate.domains.filter((v): v is string => typeof v === 'string'),
              normalizeDomain,
            )
          : [],
        keywords: Array.isArray(candidate.keywords)
          ? uniqueNormalized(candidate.keywords.filter((v): v is string => typeof v === 'string'))
          : [],
        labels: Array.isArray(candidate.labels)
          ? uniqueNormalized(candidate.labels.filter((v): v is string => typeof v === 'string'))
          : [],
        createdAt:
          typeof candidate.createdAt === 'string' && candidate.createdAt.trim()
            ? candidate.createdAt
            : new Date().toISOString(),
      })
    }
  }
  return { vipSenders, vipDomains, customTabs }
}

export function readSplitInboxConfig(): SplitInboxConfig {
  if (typeof window === 'undefined') return defaultSplitInboxConfig()
  try {
    const raw = window.localStorage.getItem(SPLIT_INBOX_STORAGE_KEY)
    if (!raw) return defaultSplitInboxConfig()
    return normalizeSplitInboxConfig(JSON.parse(raw))
  } catch {
    return defaultSplitInboxConfig()
  }
}

export function saveSplitInboxConfig(config: SplitInboxConfig): SplitInboxConfig {
  const normalized = normalizeSplitInboxConfig(config)
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SPLIT_INBOX_STORAGE_KEY, JSON.stringify(normalized))
    } catch {
      // Ignore storage quota / private mode failures.
    }
  }
  return normalized
}

/**
 * Add either an exact VIP email (`ceo@acme.com`) or a VIP domain (`@acme.com` / `acme.com`).
 */
export function addVipEntry(config: SplitInboxConfig, rawEntry: string): SplitInboxConfig {
  const clean = normalizeString(rawEntry)
  if (!clean) return config
  if (clean.includes('@') && !clean.startsWith('@')) {
    return {
      ...config,
      vipSenders: uniqueNormalized([...config.vipSenders, clean]),
    }
  }
  const domain = normalizeDomain(clean)
  if (!domain || !domain.includes('.')) return config
  return {
    ...config,
    vipDomains: uniqueNormalized([...config.vipDomains, domain], normalizeDomain),
  }
}

export function removeVipEntry(config: SplitInboxConfig, rawEntry: string): SplitInboxConfig {
  const clean = normalizeString(rawEntry)
  const domain = normalizeDomain(rawEntry)
  return {
    ...config,
    vipSenders: config.vipSenders.filter(sender => normalizeString(sender) !== clean),
    vipDomains: config.vipDomains.filter(item => normalizeDomain(item) !== domain),
  }
}

export interface AddCustomSplitTabInput {
  label: string
  senders?: string[]
  domains?: string[]
  keywords?: string[]
  labels?: string[]
}

export function addCustomSplitTab(
  config: SplitInboxConfig,
  input: AddCustomSplitTabInput,
  now = new Date(),
): { config: SplitInboxConfig; tab: CustomSplitRule } | null {
  const label = input.label.trim()
  if (!label) return null
  const senders = uniqueNormalized(input.senders ?? [])
  const domains = uniqueNormalized(input.domains ?? [], normalizeDomain)
  const keywords = uniqueNormalized(input.keywords ?? [])
  const labels = uniqueNormalized(input.labels ?? [])
  if (
    senders.length === 0 &&
    domains.length === 0 &&
    keywords.length === 0 &&
    labels.length === 0
  ) {
    return null
  }
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'custom'
  let id = `custom_${slug}`
  const existingIds = new Set<string>([
    ...DEFAULT_SPLIT_TABS.map(tab => tab.id),
    ...config.customTabs.map(tab => tab.id),
  ])
  let counter = 2
  while (existingIds.has(id)) {
    id = `custom_${slug}_${counter}`
    counter += 1
  }
  const tab: CustomSplitRule = {
    id,
    label,
    senders,
    domains,
    keywords,
    labels,
    createdAt: now.toISOString(),
  }
  return {
    tab,
    config: {
      ...config,
      customTabs: [...config.customTabs, tab],
    },
  }
}

export function removeCustomSplitTab(
  config: SplitInboxConfig,
  tabId: string,
): SplitInboxConfig {
  return {
    ...config,
    customTabs: config.customTabs.filter(tab => tab.id !== tabId),
  }
}

export function getSplitTabs(config: SplitInboxConfig): SplitTabDefinition[] {
  const customDefs: SplitTabDefinition[] = config.customTabs.map(rule => {
    const parts: string[] = []
    if (rule.senders.length > 0) parts.push(`from ${rule.senders.join(', ')}`)
    if (rule.domains.length > 0) parts.push(`@${rule.domains.join(', @')}`)
    if (rule.keywords.length > 0) parts.push(`keywords: ${rule.keywords.join(', ')}`)
    if (rule.labels.length > 0) parts.push(`labels: ${rule.labels.join(', ')}`)
    return {
      id: rule.id,
      label: rule.label,
      shortLabel: rule.label,
      kind: 'custom',
      description: parts.join(' · ') || 'Custom local split rule',
      rule,
    }
  })
  return [...DEFAULT_SPLIT_TABS, ...customDefs]
}

function ownEmailSetForStore(store: MailStore): Set<string> {
  return ownAddresses({
    email: store.accounts[0]?.email ?? '',
    emails: [
      ...store.accounts.map(account => account.email),
      ...(store.settings.ownerIdentities?.emails ?? []),
    ],
  })
}

function domainMatchesList(domain: string, domains: ReadonlySet<string>): boolean {
  if (!domain || domains.size === 0) return false
  if (domains.has(domain)) return true
  for (const candidate of domains) {
    if (domain.endsWith(`.${candidate}`)) return true
  }
  return false
}

function isAutomatedOrNotificationThread(
  thread: MailThread,
  messages: MailMessage[],
  store: MailStore,
): boolean {
  if (isPaperTrailThread(thread, messages, store.screenerDecisions)) {
    return true
  }
  if (NOTIFICATION_SUBJECT_PATTERN.test(thread.subject)) {
    return true
  }
  for (const message of messages) {
    if (message.isDraft) continue
    const fromEmail = normalizeString(message.from.email)
    if (AUTOMATED_SENDER_LOCAL_PATTERN.test(fromEmail)) {
      return true
    }
    if (NOTIFICATION_SUBJECT_PATTERN.test(message.subject)) {
      return true
    }
    if (
      message.rawHeaders?.some(
        h =>
          h.name.toLowerCase() === 'auto-submitted' &&
          !/^no$/i.test(h.value.trim()),
      )
    ) {
      return true
    }
  }
  return false
}

function isNewsletterLikeThread(
  thread: MailThread,
  messages: MailMessage[],
  store: MailStore,
): boolean {
  if (isNewsletterThread(thread, messages, store.screenerDecisions)) {
    return true
  }
  for (const message of messages) {
    if (message.isDraft) continue
    const domain = extractDomain(message.from.email)
    if (EXTRA_NEWSLETTER_DOMAIN_PATTERN.test(domain)) {
      return true
    }
    if (/\b(?:unsubscribe|manage\s+preferences|view\s+in\s+browser)\b/i.test(message.body)) {
      const fromEmail = normalizeString(message.from.email)
      if (!/^\s*re:/i.test(message.subject) && !fromEmail.includes('calendar')) {
        return true
      }
    }
  }
  return false
}

function matchesCustomRule(
  rule: CustomSplitRule,
  thread: MailThread,
  messages: MailMessage[],
): boolean {
  const senderSet = new Set(rule.senders.map(normalizeString))
  const domainSet = new Set(rule.domains.map(normalizeDomain))
  const labelSet = new Set(rule.labels.map(normalizeString))

  const nonDraft = messages.filter(m => !m.isDraft)
  const senderAddresses: string[] = (
    nonDraft.length > 0
      ? nonDraft.map(m => normalizeString(m.from.email))
      : thread.participants.slice(0, 1).map(p => normalizeString(p.email))
  ).filter(Boolean)

  if (senderSet.size > 0 && senderAddresses.some(email => senderSet.has(email))) {
    return true
  }
  if (
    domainSet.size > 0 &&
    senderAddresses.some(email => domainMatchesList(extractDomain(email), domainSet))
  ) {
    return true
  }
  if (
    labelSet.size > 0 &&
    thread.labels.some(label => labelSet.has(normalizeString(label)))
  ) {
    return true
  }
  if (rule.keywords.length > 0) {
    const haystack = [
      thread.subject,
      thread.summary,
      ...messages.filter(m => !m.isDraft).map(m => `${m.subject} ${m.body}`),
    ]
      .join(' ')
      .toLowerCase()
    if (rule.keywords.some(keyword => haystack.includes(normalizeString(keyword)))) {
      return true
    }
  }
  return false
}

export function classifyThreadForSplitInbox(
  thread: MailThread,
  threadMessages: MailMessage[],
  store: MailStore,
  config: SplitInboxConfig = defaultSplitInboxConfig(),
): SplitClassification {
  const nonDraftMessages = [...threadMessages]
    .filter(message => !message.isDraft)
    .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))
  const latestMessage = nonDraftMessages[nonDraftMessages.length - 1] ?? null
  const ownEmails = ownEmailSetForStore(store)

  const vipSenderSet = new Set<string>([
    ...(store.vipSenders ?? []).map(normalizeString),
    ...config.vipSenders.map(normalizeString),
  ].filter(Boolean))
  const vipDomainSet = new Set<string>(
    config.vipDomains.map(normalizeDomain).filter(Boolean),
  )

  const participantEmails = uniqueNormalized([
    ...thread.participants.map(p => p.email),
    ...nonDraftMessages.map(m => m.from.email),
  ])

  const reasons: string[] = []

  // 1. VIP / Priority
  const matchedVipSender = participantEmails.some(email => vipSenderSet.has(email))
  const matchedVipDomain = participantEmails.some(email =>
    domainMatchesList(extractDomain(email), vipDomainSet),
  )
  const isVip = matchedVipSender || matchedVipDomain
  const isPriority =
    thread.priority === 'high' ||
    nonDraftMessages.some(message => message.importance === 'high')

  if (matchedVipSender) reasons.push('VIP sender')
  else if (matchedVipDomain) reasons.push('VIP domain')
  if (isPriority) reasons.push('High priority')

  // 2. Receipts & Notifications (takes precedence over Newsletter when both match)
  const isReceiptOrNotification = isAutomatedOrNotificationThread(
    thread,
    nonDraftMessages,
    store,
  )
  if (isReceiptOrNotification) reasons.push('Receipt or automated notification')

  // 3. Newsletters
  const isNewsletter =
    !isReceiptOrNotification &&
    isNewsletterLikeThread(thread, nonDraftMessages, store)
  if (isNewsletter) reasons.push('Newsletter / mailing list')

  // 4. Needs Reply
  const latestFromEmail = normalizeString(
    latestMessage?.from.email ?? thread.participants[0]?.email,
  )
  const latestIsInbound =
    Boolean(latestFromEmail) && !ownEmails.has(latestFromEmail)
  const directToMe =
    ownEmails.size === 0
      ? true
      : latestMessage
        ? latestMessage.to.some(contact =>
            ownEmails.has(normalizeString(contact.email)),
          )
        : true
  const latestText = [
    thread.subject,
    thread.summary,
    latestMessage?.body ?? '',
  ].join('\n')
  const hasActionOrQuestion = NEEDS_REPLY_ACTION_PATTERN.test(latestText)
  const hasNeedsReplyLabel = thread.labels.some(
    label => normalizeString(label) === 'needs reply',
  )
  const aiVerdict = aiTriageCurrent(store, thread)?.verdict
  const needsReply =
    !isNewsletter &&
    !isReceiptOrNotification &&
    latestIsInbound &&
    directToMe &&
    (hasActionOrQuestion || hasNeedsReplyLabel || aiVerdict === 'needs_reply')

  if (needsReply) {
    if (hasNeedsReplyLabel) reasons.push('Tagged Needs Reply')
    else if (aiVerdict === 'needs_reply') reasons.push('Triaged as Needs Reply')
    else reasons.push('Direct message with question or action request')
  }

  // Build matched tabs set
  const matchedTabs: SplitTabId[] = []
  if (isVip || isPriority) matchedTabs.push('vip_priority')
  if (needsReply) matchedTabs.push('needs_reply')
  if (isNewsletter) matchedTabs.push('newsletters')
  if (isReceiptOrNotification) matchedTabs.push('receipts_notifications')

  for (const rule of config.customTabs) {
    if (matchesCustomRule(rule, thread, nonDraftMessages)) {
      matchedTabs.push(rule.id)
      reasons.push(`Custom split: ${rule.label}`)
    }
  }
  matchedTabs.push('all')

  let primaryTab: DefaultSplitTabId = 'all'
  if (isVip || isPriority) primaryTab = 'vip_priority'
  else if (needsReply) primaryTab = 'needs_reply'
  else if (isReceiptOrNotification) primaryTab = 'receipts_notifications'
  else if (isNewsletter) primaryTab = 'newsletters'

  return {
    primaryTab,
    matchedTabs,
    reasons,
    isVip,
    isPriority,
    needsReply,
    isNewsletter,
    isReceiptOrNotification,
  }
}

function messagesByThreadMap(store: MailStore): Map<string, MailMessage[]> {
  const map = new Map<string, MailMessage[]>()
  for (const message of store.messages) {
    const existing = map.get(message.threadId)
    if (existing) existing.push(message)
    else map.set(message.threadId, [message])
  }
  return map
}

export function classifyThreadsForSplitInbox(
  threads: MailThread[],
  store: MailStore,
  config: SplitInboxConfig = defaultSplitInboxConfig(),
): Map<string, SplitClassification> {
  const byThread = messagesByThreadMap(store)
  const out = new Map<string, SplitClassification>()
  for (const thread of threads) {
    out.set(
      thread.id,
      classifyThreadForSplitInbox(thread, byThread.get(thread.id) ?? [], store, config),
    )
  }
  return out
}

export function filterThreadsBySplitTab(
  threads: MailThread[],
  tabId: SplitTabId,
  store: MailStore,
  config: SplitInboxConfig = defaultSplitInboxConfig(),
  precomputed?: ReadonlyMap<string, SplitClassification>,
): MailThread[] {
  if (tabId === 'all') return threads
  const map = precomputed ?? classifyThreadsForSplitInbox(threads, store, config)
  return threads.filter(thread => {
    const cls = map.get(thread.id)
    return cls ? cls.matchedTabs.includes(tabId) : false
  })
}

export function computeSplitTabCounts(
  threads: MailThread[],
  unreadIds: ReadonlySet<string>,
  store: MailStore,
  config: SplitInboxConfig = defaultSplitInboxConfig(),
  precomputed?: ReadonlyMap<string, SplitClassification>,
): Record<string, SplitTabCounts> {
  const tabs = getSplitTabs(config)
  const counts: Record<string, SplitTabCounts> = {}
  for (const tab of tabs) {
    counts[tab.id] = { total: 0, unread: 0 }
  }
  const map = precomputed ?? classifyThreadsForSplitInbox(threads, store, config)
  for (const thread of threads) {
    const cls = map.get(thread.id)
    if (!cls) continue
    const isUnread = unreadIds.has(thread.id)
    for (const matchedId of cls.matchedTabs) {
      const bucket = counts[matchedId]
      if (!bucket) continue
      bucket.total += 1
      if (isUnread) bucket.unread += 1
    }
  }
  return counts
}

export function nextSplitTabId(
  tabs: readonly SplitTabDefinition[],
  currentId: SplitTabId,
  delta: -1 | 1,
): SplitTabId {
  if (tabs.length === 0) return 'all'
  const idx = tabs.findIndex(tab => tab.id === currentId)
  if (idx < 0) return tabs[0]!.id
  const nextIdx = (idx + delta + tabs.length) % tabs.length
  return tabs[nextIdx]!.id
}

export function splitCategoryLabel(tabId: DefaultSplitTabId): string {
  return DEFAULT_SPLIT_TABS.find(tab => tab.id === tabId)?.label ?? 'All'
}
