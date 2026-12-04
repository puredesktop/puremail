import * as chrono from 'chrono-node'
import { buildSnoozePresets } from './timePresets'
import { draftComposeKind, replyComposeSubject, replyToContacts } from './replyCompose'
import {
  createProposalEnvelope,
  createProposalId,
  createUndoToken,
  getSharedProposalBus,
  type CreateProposalInput,
  type ProposalBusClient,
  type PureProposalEnvelope,
} from './proposalBus'
import {
  classifyThreadForSplitInbox,
  defaultSplitInboxConfig,
  splitCategoryLabel,
  type DefaultSplitTabId,
  type SplitClassification,
  type SplitInboxConfig,
} from './splitInbox'
import { unreadThreadIds } from './mailListFilters'
import type {
  Draft,
  MailContact,
  MailMessage,
  MailPriority,
  MailStore,
  MailThread,
} from '../types'

export type CrossAppProposalKind = 'puretasks' | 'purecalendar'

export interface PureTasksProposal {
  id: string
  kind: 'puretasks'
  source: 'puremail'
  sourceThreadId: string
  sourceMessageId?: string
  sourceSubject?: string
  linkedTaskId?: string
  busEnvelopeId?: string
  busUndoToken?: string
  title: string
  dueHint: string
  priority: MailPriority
  sender: MailContact
  snippet: string
  createdAt: string
}

export interface PureCalendarProposal {
  id: string
  kind: 'purecalendar'
  source: 'puremail'
  sourceThreadId: string
  sourceMessageId?: string
  sourceSubject?: string
  busEnvelopeId?: string
  busUndoToken?: string
  title: string
  proposedDurationMin: number
  timeHint: string
  participants: MailContact[]
  sender: MailContact
  snippet: string
  createdAt: string
}

export type CrossAppProposal = PureTasksProposal | PureCalendarProposal

export type MorningTriageRecommendation =
  | 'draft_reply'
  | 'send_task'
  | 'send_calendar'
  | 'defer'
  | 'archive'

export interface MorningTriageCard {
  thread: MailThread
  latestMessage: MailMessage | null
  sender: MailContact
  receivedAt: string
  isUnread: boolean
  score: number
  classification: SplitClassification
  primaryCategory: DefaultSplitTabId
  categoryLabel: string
  localSummary: string
  extractedAction: string | null
  proposedTimeHint: string | null
  proposedDurationMin: number
  recommendation: MorningTriageRecommendation
  recommendationReason: string
  estimatedSeconds: number
  existingDraft: Draft | null
}

export interface MorningDeferOption {
  id: string
  label: string
  sublabel: string
  iso: string
}

export const CROSS_APP_PROPOSALS_STORAGE_KEY = 'puremail.crossAppProposals.v1'
export const CROSS_APP_PROPOSAL_EVENT = 'puremail:cross-app-proposal'

const TASK_SIGNAL_PATTERN =
  /\b(?:task|action\s+item|to[- ]?do|deliverable|turn\s+.*?\s+into\s+tasks|follow\s+up|send\s+the\s+|prepare\s+|review\s+the\s+|draft\s+|sign\s+the\s+|approve\s+the\s+)\b/i

const CALENDAR_SIGNAL_PATTERN =
  /\b(?:invitation:|meeting|sync|call\b|catch\s+up|1:1|schedule|calendar|zoom|google\s+meet|coffee|lunch|walk\s+through|slot|availability|are\s+you\s+free|30\s*min|20\s*min|45\s*min|60\s*min|1\s*hour)\b/i

const DURATION_PATTERN =
  /\b(15|20|30|45|60|90)\s*(?:min(?:ute)?s?|m\b)|(\d+)\s*(?:hr|hour)s?\b/i

const DEADLINE_PHRASE_PATTERN =
  /\b(?:by\s+(?:eod|today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|end\s+of\s+(?:day|week))|today|tomorrow|this\s+(?:afternoon|week|friday|thursday)|next\s+(?:monday|tuesday|wednesday|thursday|friday|week))\b/i

function stripQuotedLines(body: string): string {
  return body
    .split(/\r?\n/)
    .filter(line => {
      const trimmed = line.trim()
      if (!trimmed) return true
      if (trimmed.startsWith('>')) return false
      if (/^On .+ wrote:\s*$/i.test(trimmed)) return false
      return true
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function cleanSnippet(text: string, maxLength = 220): string {
  const flat = stripQuotedLines(text).replace(/\s+/g, ' ').trim()
  if (!flat) return ''
  return flat.length <= maxLength ? flat : `${flat.slice(0, maxLength - 1)}…`
}

function splitSentences(text: string): string[] {
  const cleaned = stripQuotedLines(text).replace(/\s+/g, ' ').trim()
  if (!cleaned) return []
  return cleaned
    .split(/(?<=[.!?])\s+/)
    .map(part => part.trim())
    .filter(Boolean)
}

function extractLocalSummary(
  thread: MailThread,
  latestMessage: MailMessage | null,
): string {
  const threadSummary = thread.summary.trim()
  if (threadSummary) return threadSummary
  const sentences = splitSentences(latestMessage?.body ?? '')
  if (sentences.length > 0) {
    return cleanSnippet(sentences.slice(0, 2).join(' '), 200)
  }
  return thread.subject.trim() || 'No preview available.'
}

function extractActionSentence(
  thread: MailThread,
  latestMessage: MailMessage | null,
): string | null {
  if (latestMessage?.calendarInvite) {
    const inv = latestMessage.calendarInvite
    if (inv.method === 'CANCEL' || inv.status === 'cancelled') {
      return `Cancelled event: ${inv.title}`
    }
    return `RSVP / confirm calendar invite: ${inv.title}`
  }
  const sentences = splitSentences(latestMessage?.body ?? '')
  for (const sentence of sentences) {
    if (
      sentence.includes('?') ||
      /\b(?:please|can you|could you|would you|approve|confirm|review|send|schedule|sign|turn .* into tasks)\b/i.test(
        sentence,
      )
    ) {
      return cleanSnippet(sentence, 140)
    }
  }
  if (thread.summary.trim() && /\b(?:needs?|asked|waiting|invited)\b/i.test(thread.summary)) {
    return cleanSnippet(thread.summary, 140)
  }
  return null
}

function formatCalendarInviteHint(
  invite: NonNullable<MailMessage['calendarInvite']>,
): string {
  const start = new Date(invite.startsAt)
  if (!Number.isFinite(start.getTime())) return 'Scheduled invite'
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][start.getDay()]
  const hours24 = start.getHours()
  const mins = start.getMinutes()
  const suffix = hours24 >= 12 ? 'PM' : 'AM'
  const hours12 = hours24 % 12 || 12
  const clock =
    mins === 0
      ? `${hours12}:00 ${suffix}`
      : `${hours12}:${String(mins).padStart(2, '0')} ${suffix}`
  return `${day} ${clock}`
}

function extractDurationMinutes(
  text: string,
  latestMessage: MailMessage | null,
): number {
  if (latestMessage?.calendarInvite) {
    const startMs = Date.parse(latestMessage.calendarInvite.startsAt)
    const endMs = Date.parse(latestMessage.calendarInvite.endsAt)
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
      const mins = Math.round((endMs - startMs) / 60_000)
      if (mins >= 10 && mins <= 240) return mins
    }
  }
  const match = DURATION_PATTERN.exec(text)
  if (match) {
    if (match[1]) return Number(match[1])
    if (match[2]) return Math.min(240, Number(match[2]) * 60)
  }
  return 30
}

function extractTimeHint(
  thread: MailThread,
  latestMessage: MailMessage | null,
  now: Date,
): string | null {
  if (latestMessage?.calendarInvite) {
    return formatCalendarInviteHint(latestMessage.calendarInvite)
  }
  const combined = `${thread.subject}\n${thread.summary}\n${stripQuotedLines(
    latestMessage?.body ?? '',
  )}`
  const phraseMatch = DEADLINE_PHRASE_PATTERN.exec(combined)
  if (phraseMatch) {
    const raw = phraseMatch[0].trim()
    return raw.charAt(0).toUpperCase() + raw.slice(1)
  }
  const parsed = chrono.parse(combined, now, { forwardDate: true })
  const first = parsed[0]
  if (first?.text) {
    const raw = first.text.trim()
    return raw.charAt(0).toUpperCase() + raw.slice(1)
  }
  return null
}

function pickRecommendation(
  classification: SplitClassification,
  thread: MailThread,
  latestMessage: MailMessage | null,
  hasCalendarSignal: boolean,
  hasTaskSignal: boolean,
): { recommendation: MorningTriageRecommendation; reason: string } {
  if (latestMessage?.calendarInvite) {
    if (
      latestMessage.calendarInvite.method === 'CANCEL' ||
      latestMessage.calendarInvite.status === 'cancelled'
    ) {
      return {
        recommendation: 'archive',
        reason: 'Cancelled calendar invite — safe to archive',
      }
    }
    return {
      recommendation: 'send_calendar',
      reason: 'Calendar invitation awaiting timeblock confirmation',
    }
  }
  if (classification.isNewsletter) {
    return {
      recommendation: 'archive',
      reason: 'Newsletter / digest — archive or defer for reading later',
    }
  }
  if (classification.isReceiptOrNotification) {
    return {
      recommendation: 'archive',
      reason: 'Automated receipt or notification — archive once verified',
    }
  }
  if (hasCalendarSignal && !classification.isNewsletter) {
    return {
      recommendation: 'send_calendar',
      reason: 'Scheduling request detected — propose a PureCalendar hold',
    }
  }
  if (classification.isVip && classification.needsReply) {
    return {
      recommendation: 'draft_reply',
      reason: 'Direct question or approval request from VIP sender',
    }
  }
  if (hasTaskSignal && !classification.isVip) {
    return {
      recommendation: 'send_task',
      reason: 'Actionable deliverable detected — send to PureTasks',
    }
  }
  if (classification.needsReply || thread.priority === 'high') {
    return {
      recommendation: 'draft_reply',
      reason: 'Direct inbound message expecting your reply',
    }
  }
  if (thread.status === 'waiting') {
    return {
      recommendation: 'defer',
      reason: 'Waiting thread — defer or follow up',
    }
  }
  return {
    recommendation: 'archive',
    reason: 'Low-urgency update — quick review or archive',
  }
}

export function buildMorningTriageDeck(
  store: MailStore,
  accountId?: string,
  splitConfig: SplitInboxConfig = defaultSplitInboxConfig(),
  now = new Date(),
): MorningTriageCard[] {
  const unread = unreadThreadIds(store)
  const inboxMailboxIds = new Set(
    store.mailboxes
      .filter(
        mailbox =>
          mailbox.role === 'inbox' && (!accountId || mailbox.accountId === accountId),
      )
      .map(mailbox => mailbox.id),
  )
  const messagesByThread = new Map<string, MailMessage[]>()
  for (const message of store.messages) {
    const existing = messagesByThread.get(message.threadId)
    if (existing) existing.push(message)
    else messagesByThread.set(message.threadId, [message])
  }
  const activeDraftByThread = new Map<string, Draft>()
  for (const draft of store.drafts) {
    if (draft.sentAt || draft.sendAttempt || draft.sendState === 'uncertain') continue
    const hasMessages = (messagesByThread.get(draft.threadId) ?? []).some(m => !m.isDraft)
    if (draftComposeKind(draft, hasMessages) === 'forward') continue
    if (!activeDraftByThread.has(draft.threadId)) {
      activeDraftByThread.set(draft.threadId, draft)
    }
  }

  const cards: MorningTriageCard[] = []

  for (const thread of store.threads) {
    if (accountId && thread.accountId !== accountId) continue
    // Only triage active inbox/waiting threads (never archived, snoozed, done, sent, or trash)
    if (
      thread.status === 'archived' ||
      thread.status === 'snoozed' ||
      thread.status === 'done'
    ) {
      continue
    }
    if (inboxMailboxIds.size > 0 && !inboxMailboxIds.has(thread.mailboxId)) {
      continue
    }

    const threadMessages = messagesByThread.get(thread.id) ?? []
    const nonDraftMessages = [...threadMessages]
      .filter(message => !message.isDraft)
      .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))
    const latestMessage = nonDraftMessages[nonDraftMessages.length - 1] ?? null

    const classification = classifyThreadForSplitInbox(
      thread,
      threadMessages,
      store,
      splitConfig,
    )
    const isUnread = unread.has(thread.id)

    const combinedText = `${thread.subject}\n${thread.summary}\n${stripQuotedLines(
      latestMessage?.body ?? '',
    )}`
    const hasCalendarSignal =
      Boolean(latestMessage?.calendarInvite) ||
      CALENDAR_SIGNAL_PATTERN.test(combinedText)
    const hasTaskSignal = TASK_SIGNAL_PATTERN.test(combinedText)

    let score = 0
    if (classification.isVip || classification.isPriority) score += isUnread ? 100 : 72
    if (classification.needsReply) score += isUnread ? 85 : 60
    if (hasCalendarSignal) score += 45
    if (hasTaskSignal) score += 35
    if (isUnread) score += 30
    if (classification.isReceiptOrNotification) score = Math.min(score, 22)
    if (classification.isNewsletter) score = Math.min(score, 15)
    if (latestMessage?.calendarInvite?.method === 'CANCEL') score = Math.min(score, 18)

    const { recommendation, reason } = pickRecommendation(
      classification,
      thread,
      latestMessage,
      hasCalendarSignal,
      hasTaskSignal,
    )

    const sender: MailContact = latestMessage?.from ??
      thread.participants[0] ?? { name: 'Unknown sender', email: '' }

    const estimatedSeconds =
      recommendation === 'draft_reply'
        ? 25
        : recommendation === 'send_task' || recommendation === 'send_calendar'
          ? 15
          : 10

    cards.push({
      thread,
      latestMessage,
      sender,
      receivedAt: latestMessage?.receivedAt ?? thread.lastMessageAt,
      isUnread,
      score,
      classification,
      primaryCategory: classification.primaryTab,
      categoryLabel: splitCategoryLabel(classification.primaryTab),
      localSummary: extractLocalSummary(thread, latestMessage),
      extractedAction: extractActionSentence(thread, latestMessage),
      proposedTimeHint: extractTimeHint(thread, latestMessage, now),
      proposedDurationMin: extractDurationMinutes(combinedText, latestMessage),
      recommendation,
      recommendationReason: reason,
      estimatedSeconds,
      existingDraft: activeDraftByThread.get(thread.id) ?? null,
    })
  }

  return cards.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return b.receivedAt.localeCompare(a.receivedAt)
  })
}

export function formatEstimatedTriageTime(cards: readonly MorningTriageCard[]): string {
  const totalSec = cards.reduce((sum, card) => sum + card.estimatedSeconds, 0)
  if (totalSec <= 0) return '0s'
  if (totalSec < 60) return `~${totalSec}s`
  const mins = Math.floor(totalSec / 60)
  const rem = totalSec % 60
  return rem === 0 ? `~${mins}m` : `~${mins}m ${rem}s`
}

export function buildMorningDeferOptions(now = new Date()): MorningDeferOption[] {
  const presets = buildSnoozePresets(now)
  const tomorrow = presets.find(p => p.id === 'tomorrow_morning')
  const nextWeek = presets.find(p => p.id === 'next_week')
  const laterToday = presets.find(p => p.id === 'later_today')
  const options: MorningDeferOption[] = []
  if (tomorrow) {
    options.push({
      id: 'tomorrow_9am',
      label: 'Tomorrow 9am',
      sublabel: tomorrow.sublabel,
      iso: tomorrow.iso,
    })
  }
  if (nextWeek) {
    options.push({
      id: 'next_monday',
      label: 'Next Monday 9am',
      sublabel: nextWeek.sublabel,
      iso: nextWeek.iso,
    })
  } else {
    // On Sunday, tomorrow IS Monday 9am so buildSnoozePresets dedupes next_week;
    // advance one full week so "Next Monday 9am" always remains distinct.
    const nextMon = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 8,
      9,
      0,
      0,
      0,
    )
    const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][
      nextMon.getMonth()
    ]
    options.push({
      id: 'next_monday',
      label: 'Next Monday 9am',
      sublabel: `Mon, ${month} ${nextMon.getDate()}, 9:00 AM`,
      iso: nextMon.toISOString(),
    })
  }
  if (laterToday) {
    options.push({
      id: 'later_today',
      label: laterToday.label,
      sublabel: laterToday.sublabel,
      iso: laterToday.iso,
    })
  }
  return options
}

export function buildPureTasksProposal(
  card: MorningTriageCard,
  now = new Date(),
): PureTasksProposal {
  const cleanSubject = card.thread.subject.replace(/^(?:re|fwd|fw)\s*:\s*/i, '').trim()
  const title = card.extractedAction
    ? card.extractedAction.replace(/\?+$/, '').trim()
    : cleanSubject || 'Follow up on email'
  const priority: MailPriority =
    card.classification.isVip || card.thread.priority === 'high'
      ? 'high'
      : card.classification.needsReply
        ? 'medium'
        : card.thread.priority === 'none'
          ? 'low'
          : card.thread.priority

  return {
    id: `prop_task_${card.thread.id}_${now.getTime()}`,
    kind: 'puretasks',
    source: 'puremail',
    sourceThreadId: card.thread.id,
    sourceMessageId: card.latestMessage?.id,
    sourceSubject: card.thread.subject || cleanSubject || 'Email thread',
    busUndoToken: createUndoToken(),
    title: title.length > 96 ? `${title.slice(0, 95)}…` : title,
    dueHint: card.proposedTimeHint ?? 'Tomorrow',
    priority,
    sender: card.sender,
    snippet: card.localSummary,
    createdAt: now.toISOString(),
  }
}

export function buildPureCalendarProposal(
  card: MorningTriageCard,
  now = new Date(),
): PureCalendarProposal {
  const cleanSubject = card.thread.subject
    .replace(/^(?:re|fwd|fw|invitation|updated invitation)\s*:\s*/i, '')
    .trim()
  const inviteTitle = card.latestMessage?.calendarInvite?.title?.trim()
  const title = inviteTitle || cleanSubject || `Timeblock: ${card.sender.name || card.sender.email}`
  const participants: MailContact[] = card.latestMessage?.calendarInvite?.attendees?.length
    ? card.latestMessage.calendarInvite.attendees.map(att => ({
        name: att.name,
        email: att.email,
      }))
    : card.thread.participants.length > 0
      ? card.thread.participants
      : [card.sender]

  return {
    id: `prop_cal_${card.thread.id}_${now.getTime()}`,
    kind: 'purecalendar',
    source: 'puremail',
    sourceThreadId: card.thread.id,
    sourceMessageId: card.latestMessage?.id,
    sourceSubject: card.thread.subject || cleanSubject || 'Email thread',
    busUndoToken: createUndoToken(),
    title,
    proposedDurationMin: card.proposedDurationMin || 30,
    timeHint: card.proposedTimeHint ?? 'Tomorrow 10:00 AM',
    participants,
    sender: card.sender,
    snippet: card.localSummary,
    createdAt: now.toISOString(),
  }
}

export interface LocalReplyDraftSeed {
  to: MailContact[]
  cc: MailContact[]
  subject: string
  body: string
  sourceMessageId?: string
}

export function buildLocalReplyDraftSeed(
  card: MorningTriageCard,
  store: MailStore,
): LocalReplyDraftSeed {
  if (card.existingDraft) {
    return {
      to: card.existingDraft.to.length > 0 ? card.existingDraft.to : [card.sender],
      cc: card.existingDraft.cc ?? [],
      subject:
        card.existingDraft.subject.trim() ||
        replyComposeSubject(card.thread.subject, 'reply'),
      body: card.existingDraft.body,
      sourceMessageId: card.existingDraft.sourceMessageId ?? card.latestMessage?.id,
    }
  }
  const account = store.accounts.find(a => a.id === card.thread.accountId) ?? store.accounts[0] ?? null
  const ownerEmails = [
    ...(account?.email ? [account.email] : []),
    ...(store.settings.ownerIdentities?.emails ?? []),
  ]
  const to = card.latestMessage
    ? replyToContacts(card.latestMessage, ownerEmails)
    : [card.sender]
  const resolvedTo = to.length > 0 ? to : [card.sender]
  const subject = replyComposeSubject(card.thread.subject, 'reply')
  const recipientFirstName = (
    resolvedTo[0]?.name ||
    card.sender.name ||
    resolvedTo[0]?.email.split('@')[0] ||
    'there'
  )
    .trim()
    .split(/\s+/)[0]
  const signoff = store.settings.signature?.trim() || `Best,\n${account?.name || 'Me'}`
  const greeting = `Hi ${recipientFirstName},`
  const opener = card.extractedAction
    ? `${greeting}\n\nThanks for reaching out — regarding "${card.thread.subject}", here is my quick response:\n\n\n\n${signoff}`
    : `${greeting}\n\nThanks for the note.\n\n\n${signoff}`

  return {
    to: resolvedTo,
    cc: [],
    subject: subject || `Re: ${card.thread.subject}`,
    body: opener,
    sourceMessageId: card.latestMessage?.id,
  }
}

export function readCrossAppProposals(): CrossAppProposal[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(CROSS_APP_PROPOSALS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is CrossAppProposal =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as CrossAppProposal).id === 'string' &&
        ((item as CrossAppProposal).kind === 'puretasks' ||
          (item as CrossAppProposal).kind === 'purecalendar'),
    )
  } catch {
    return []
  }
}

export function saveCrossAppProposals(proposals: CrossAppProposal[]): CrossAppProposal[] {
  const capped = proposals.slice(0, 100)
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        CROSS_APP_PROPOSALS_STORAGE_KEY,
        JSON.stringify(capped),
      )
    } catch {
      // Ignore storage errors in sandboxed/private frames.
    }
  }
  return capped
}

export function toProposalBusInput(proposal: CrossAppProposal): CreateProposalInput {
  const senderLabel = (proposal.sender.name || proposal.sender.email || 'Sender').slice(0, 160)
  const originLabel = (proposal.sourceSubject?.trim() || proposal.title).slice(0, 240)
  const safeThreadId = proposal.sourceThreadId.slice(0, 200)
  const deepLink = `purescience://puremail/thread/${encodeURIComponent(safeThreadId)}`
  const undoToken = proposal.busUndoToken || createUndoToken()
  // Always use a bounded bus envelope ID so long IMAP Message-IDs never truncate out of sync with Undo.
  const busId =
    proposal.busEnvelopeId && proposal.busEnvelopeId.length <= 160
      ? proposal.busEnvelopeId
      : createProposalId(proposal.kind === 'puretasks' ? 'pm_task' : 'pm_cal')

  if (proposal.kind === 'puretasks') {
    return {
      id: busId,
      sourceApp: 'puremail',
      targetApp: 'puretasks',
      kind: 'task',
      title: proposal.title.slice(0, 240),
      body: proposal.snippet.slice(0, 4000),
      metadata: {
        priority: proposal.priority === 'none' ? 'medium' : proposal.priority,
        dueHint: proposal.dueHint.slice(0, 120),
        senderName: proposal.sender.name.slice(0, 120),
        senderEmail: proposal.sender.email.slice(0, 160),
        sourceThreadId: safeThreadId,
        ...(proposal.sourceMessageId ? { sourceMessageId: proposal.sourceMessageId.slice(0, 200) } : {}),
      },
      origin: {
        app: 'puremail',
        itemId: safeThreadId,
        label: originLabel,
        deepLink,
        senderOrSpeaker: senderLabel,
        timestamp: proposal.createdAt,
      },
      createdAt: proposal.createdAt,
      idempotencyKey: `puremail:task:${busId}`,
      undoToken,
    }
  }

  // Bound participants metadata so large calendar invites never exceed the 16 KiB bus metadata limit.
  const boundedParticipants = proposal.participants.slice(0, 25).map(p => ({
    name: p.name.slice(0, 80),
    email: p.email.slice(0, 120),
  }))

  return {
    id: busId,
    sourceApp: 'puremail',
    targetApp: 'purecalendar',
    kind: 'calendar_block',
    title: proposal.title.slice(0, 240),
    body: proposal.snippet.slice(0, 4000),
    metadata: {
      durationMinutes: proposal.proposedDurationMin,
      timeHint: proposal.timeHint.slice(0, 120),
      priority: 'medium',
      participants: boundedParticipants,
      participantCount: proposal.participants.length,
      senderName: proposal.sender.name.slice(0, 120),
      senderEmail: proposal.sender.email.slice(0, 160),
      sourceThreadId: safeThreadId,
      ...(proposal.sourceMessageId ? { sourceMessageId: proposal.sourceMessageId.slice(0, 200) } : {}),
    },
    origin: {
      app: 'puremail',
      itemId: safeThreadId,
      label: originLabel,
      deepLink,
      senderOrSpeaker: senderLabel,
      timestamp: proposal.createdAt,
    },
    createdAt: proposal.createdAt,
    idempotencyKey: `puremail:calendar:${busId}`,
    undoToken,
  }
}

export function emitCrossAppProposal(
  proposal: CrossAppProposal,
  bus: ProposalBusClient = getSharedProposalBus(),
): CrossAppProposal[] {
  const undoToken = proposal.busUndoToken || createUndoToken()
  const busId =
    proposal.busEnvelopeId && proposal.busEnvelopeId.length <= 160
      ? proposal.busEnvelopeId
      : proposal.id.length <= 160
        ? proposal.id
        : createProposalId(proposal.kind === 'puretasks' ? 'pm_task' : 'pm_cal')
  const enriched: CrossAppProposal = {
    ...proposal,
    busEnvelopeId: busId,
    busUndoToken: undoToken,
  }
  // Validate the envelope synchronously BEFORE persisting so invalid/oversized metadata never confirms a failed handoff.
  const busInput = toProposalBusInput(enriched)
  createProposalEnvelope(busInput)

  const existing = readCrossAppProposals().filter(item => item.id !== enriched.id)
  const next = saveCrossAppProposals([enriched, ...existing])
  void bus.publish(busInput)
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(CROSS_APP_PROPOSAL_EVENT, {
        detail: { action: 'emit', proposal: enriched },
      }),
    )
  }
  return next
}

export function revokeCrossAppProposal(
  proposalId: string,
  bus: ProposalBusClient = getSharedProposalBus(),
): CrossAppProposal[] {
  const existing = readCrossAppProposals()
  const removed = existing.find(item => item.id === proposalId) ?? null
  const busId = removed?.busEnvelopeId ?? proposalId
  // Only revoke on the bus if still pending (never silently revoke an already-accepted card).
  const currentBusEnv = bus.getById(busId)
  if (!currentBusEnv || currentBusEnv.status === 'pending') {
    void bus.undo(busId, removed?.busUndoToken)
  }
  const next = saveCrossAppProposals(existing.filter(item => item.id !== proposalId))
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined' && removed) {
    window.dispatchEvent(
      new CustomEvent(CROSS_APP_PROPOSAL_EVENT, {
        detail: { action: 'revoke', proposal: removed },
      }),
    )
  }
  return next
}

export function listLivePureMailBusProposals(
  bus: ProposalBusClient = getSharedProposalBus(),
): PureProposalEnvelope[] {
  return bus.list({ sourceApp: 'puremail', status: 'all' })
}
