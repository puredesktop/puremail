/**
 * Canonical Cross-App Proposal Bus (@purescience/pure-primitives/proposalBus)
 *
 * Shared zero-dependency typed proposal envelope and dual-transport bus connecting:
 * PureMail <-> PureMeet <-> PureWhiteboard <-> PureTasks <-> PureCalendar <-> PureKnowledge
 *
 * Transports:
 * 1. Local same-origin / Desktop transport (zero server required):
 *    - BroadcastChannel('purescience-proposal-bus-v1') for instant cross-tab / cross-webview push
 *    - localStorage durable queue (with in-memory fallback if storage writes fail) + storage sync + CustomEvent
 *    - Optional PureDesktop IPC bridge (platform bridge, window.__TAURI_INTERNALS__, window.pureAppHost)
 * 2. Cloud PureServer relay transport (when signed in / configured):
 *    - POST /v1/proposals
 *    - GET  /v1/proposals?targetApp=...&status=all&cursor=...
 *    - POST /v1/proposals/:id/decide  ({ action: 'accept' | 'dismiss' | 'undo' | 'reopen', undoToken? })
 *    - Idempotency deduplication, account/relay-scoped durable offline retry outbox,
 *      publish-before-decide ordering, bounded request timeout, and automatic reconciliation.
 */

export const PROPOSAL_BUS_VERSION = 1 as const
export const PROPOSAL_BUS_CHANNEL = 'purescience-proposal-bus-v1'
export const PROPOSAL_BUS_STORAGE_KEY = 'purescience:proposal-bus:envelopes:v1'
export const PROPOSAL_BUS_OUTBOX_KEY = 'purescience:proposal-bus:cloud-outbox:v1'
export const PROPOSAL_BUS_CUSTOM_EVENT = 'purescience:proposal-bus:message'

export const PROPOSAL_BUS_MAX_STORED = 250
export const PROPOSAL_BUS_MAX_TITLE_LENGTH = 240
export const PROPOSAL_BUS_MAX_BODY_LENGTH = 16_000
export const PROPOSAL_BUS_MAX_METADATA_BYTES = 16_384
export const PROPOSAL_BUS_MAX_OUTBOX = 200
export const PROPOSAL_BUS_DEFAULT_CLOUD_TIMEOUT_MS = 8_000
export const PROPOSAL_BUS_DEFAULT_POLL_MS = 15_000

export const PROPOSAL_APP_IDS = [
  'puremail',
  'puremeet',
  'purewhiteboard',
  'puretasks',
  'purecalendar',
  'pureknowledge',
] as const

export type ProposalAppId = (typeof PROPOSAL_APP_IDS)[number]

export const PROPOSAL_KINDS = [
  'task',
  'calendar_block',
  'mail_draft',
  'knowledge_note',
] as const

export type ProposalKind = (typeof PROPOSAL_KINDS)[number]

export const PROPOSAL_STATUSES = [
  'pending',
  'accepted',
  'dismissed',
  'undone',
] as const

export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number]

export type ProposalDecisionAction = 'accept' | 'dismiss' | 'undo' | 'reopen'

export interface ProposalOrigin {
  app: ProposalAppId
  itemId: string
  label: string
  deepLink?: string
  senderOrSpeaker?: string
  timestamp?: string
}

export interface PureProposalEnvelope {
  id: string
  version: 1
  sourceApp: ProposalAppId
  targetApp: ProposalAppId
  kind: ProposalKind
  title: string
  body: string
  metadata: Record<string, unknown>
  origin: ProposalOrigin
  status: ProposalStatus
  createdAt: string
  updatedAt?: string
  idempotencyKey: string
  undoToken: string
}

export interface CreateProposalInput {
  id?: string
  sourceApp: ProposalAppId
  targetApp: ProposalAppId
  kind: ProposalKind
  title: string
  body?: string
  metadata?: Record<string, unknown>
  origin: ProposalOrigin
  status?: ProposalStatus
  createdAt?: string
  idempotencyKey?: string
  undoToken?: string
}

export interface ProposalBusFilter {
  targetApp?: ProposalAppId
  sourceApp?: ProposalAppId
  kind?: ProposalKind
  status?: ProposalStatus | 'all'
}

export interface ProposalBusEvent {
  type: 'publish' | 'decide' | 'sync'
  envelope: PureProposalEnvelope
  action?: ProposalDecisionAction
  transport: 'local' | 'broadcast' | 'storage' | 'desktop' | 'cloud'
}

export type ProposalBusListener = (event: ProposalBusEvent) => void

export interface ProposalBusStorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem?(key: string): void
}

export interface ProposalBroadcastChannelLike {
  postMessage(message: unknown): void
  addEventListener?(type: 'message', listener: (event: { data: unknown }) => void): void
  removeEventListener?(type: 'message', listener: (event: { data: unknown }) => void): void
  onmessage: ((event: { data: unknown }) => void) | null
  close(): void
}

export type ProposalTauriInvokeFn = (
  command: string,
  args?: Record<string, unknown>,
) => Promise<unknown>

export interface PureAppHostBridge {
  publishProposal?: (envelope: PureProposalEnvelope) => void | Promise<unknown>
  decideProposal?: (
    id: string,
    action: ProposalDecisionAction,
    undoToken?: string,
  ) => void | Promise<unknown>
  onProposal?: (handler: (message: unknown) => void) => (() => void) | void
  /** Generic Electron / PureDesktop platform bridge call/event surface (optional). */
  call?: (method: string, args?: unknown[]) => Promise<unknown>
  onEvent?: (event: string, handler: (payload: unknown) => void) => (() => void) | void
}

export interface ProposalBusCloudConfig {
  baseUrl: string
  getAuthToken?: () => string | null | undefined
  fetchImpl?: typeof fetch
  credentials?: RequestCredentials
  pollIntervalMs?: number
  pollFilter?: ProposalBusFilter
  timeoutMs?: number
  autoFlushOnStart?: boolean
}

export interface ProposalBusClientOptions {
  channelName?: string
  storageKey?: string
  outboxKey?: string
  storage?: ProposalBusStorageLike | null
  createBroadcastChannel?: (name: string) => ProposalBroadcastChannelLike | null
  tauriInvoke?: ProposalTauriInvokeFn | null
  appHost?: PureAppHostBridge | null
  cloud?: ProposalBusCloudConfig | null
  now?: () => number
}

export interface PublishResult {
  envelope: PureProposalEnvelope
  deduplicated: boolean
  deliveredCloud: boolean
  queuedOffline: boolean
  persistedDurable: boolean
}

export interface DecideResult {
  envelope: PureProposalEnvelope | null
  deliveredCloud: boolean
  queuedOffline: boolean
  persistedDurable: boolean
}

interface ProposalBusWireMessage {
  channel: string
  senderClientId: string
  type: 'publish' | 'decide'
  envelope: PureProposalEnvelope
  action?: ProposalDecisionAction
}

interface CloudOutboxItem {
  opId: string
  kind: 'publish' | 'decide'
  relayUrl: string
  authScope: string
  envelope?: PureProposalEnvelope
  proposalId?: string
  action?: ProposalDecisionAction
  undoToken?: string
  attempts: number
  createdAt: string
}

const APP_ID_SET = new Set<string>(PROPOSAL_APP_IDS)
const KIND_SET = new Set<string>(PROPOSAL_KINDS)
const STATUS_SET = new Set<string>(PROPOSAL_STATUSES)

const APP_DISPLAY_NAMES: Record<ProposalAppId, string> = {
  puremail: 'PureMail',
  puremeet: 'PureMeet',
  purewhiteboard: 'PureWhiteboard',
  puretasks: 'PureTasks',
  purecalendar: 'PureCalendar',
  pureknowledge: 'PureKnowledge',
}

export function proposalAppDisplayName(app: ProposalAppId): string {
  return APP_DISPLAY_NAMES[app]
}

export function normalizeProposalAppId(raw: string | undefined | null): ProposalAppId | null {
  if (!raw) return null
  const clean = raw.trim().toLowerCase().replace(/[\s_-]+/g, '')
  if (APP_ID_SET.has(clean)) return clean as ProposalAppId
  return null
}

export function isSafeProposalDeepLink(url: string | undefined | null): boolean {
  if (url === undefined || url === null || url === '') return true
  const trimmed = url.trim()
  if (trimmed.length > 2048) return false
  // Reject control characters and backslashes that browsers normalize into host separators.
  if (/[\u0000-\u001F\u007F\\]/.test(trimmed)) return false
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) return false
    try {
      const resolved = new URL(trimmed, 'https://purescience.invalid')
      return resolved.origin === 'https://purescience.invalid'
    } catch {
      return false
    }
  }
  try {
    const parsed = new URL(trimmed)
    return (
      parsed.protocol === 'purescience:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:'
    )
  } catch {
    return false
  }
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength)
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < byteLength; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0')
  }
  return out
}

/** Fast deterministic non-reversible 64-bit FNV-1a hex fingerprint for key scoping. */
function shortFingerprint(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i)
    h1 ^= c
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= c + i
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

export function createProposalId(prefix = 'prop'): string {
  return `${prefix}_${randomHex(12)}`
}

export function createUndoToken(): string {
  return `undo_${randomHex(16)}`
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function safeJsonByteLength(value: unknown): number {
  try {
    const text = JSON.stringify(value)
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(text).length
    }
    return text.length * 2
  } catch {
    return Number.POSITIVE_INFINITY
  }
}

function sanitizeMetadata(raw: unknown): Record<string, unknown> {
  if (!isPlainRecord(raw)) return {}
  if (safeJsonByteLength(raw) <= PROPOSAL_BUS_MAX_METADATA_BYTES) {
    return JSON.parse(JSON.stringify(raw)) as Record<string, unknown>
  }
  throw new Error(`Proposal metadata exceeds ${PROPOSAL_BUS_MAX_METADATA_BYTES} bytes.`)
}

export function validateProposalEnvelope(raw: unknown): PureProposalEnvelope | null {
  if (!isPlainRecord(raw)) return null
  if (raw.version !== PROPOSAL_BUS_VERSION) return null

  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  if (!id || id.length > 160) return null

  const sourceApp = typeof raw.sourceApp === 'string' ? normalizeProposalAppId(raw.sourceApp) : null
  const targetApp = typeof raw.targetApp === 'string' ? normalizeProposalAppId(raw.targetApp) : null
  if (!sourceApp || !targetApp) return null

  const kind = typeof raw.kind === 'string' ? raw.kind.trim() : ''
  if (!KIND_SET.has(kind)) return null

  const status = typeof raw.status === 'string' ? raw.status.trim() : ''
  if (!STATUS_SET.has(status)) return null

  const title = typeof raw.title === 'string' ? raw.title.trim() : ''
  if (!title || title.length > PROPOSAL_BUS_MAX_TITLE_LENGTH) return null

  const body = typeof raw.body === 'string' ? raw.body : ''
  if (body.length > PROPOSAL_BUS_MAX_BODY_LENGTH) return null

  const idempotencyKey = typeof raw.idempotencyKey === 'string' ? raw.idempotencyKey.trim() : ''
  if (!idempotencyKey || idempotencyKey.length > 200) return null

  const undoToken = typeof raw.undoToken === 'string' ? raw.undoToken.trim() : ''
  if (!undoToken || undoToken.length > 200) return null

  const createdAt = typeof raw.createdAt === 'string' ? raw.createdAt.trim() : ''
  if (!createdAt || Number.isNaN(Date.parse(createdAt))) return null

  const updatedAt =
    typeof raw.updatedAt === 'string' && !Number.isNaN(Date.parse(raw.updatedAt))
      ? raw.updatedAt.trim()
      : undefined

  if (!isPlainRecord(raw.origin)) return null
  const originApp = typeof raw.origin.app === 'string' ? normalizeProposalAppId(raw.origin.app) : null
  const originItemId = typeof raw.origin.itemId === 'string' ? raw.origin.itemId.trim() : ''
  const originLabel = typeof raw.origin.label === 'string' ? raw.origin.label.trim() : ''
  if (!originApp || !originItemId || originItemId.length > 240 || !originLabel || originLabel.length > 240) {
    return null
  }
  const deepLink =
    typeof raw.origin.deepLink === 'string' && raw.origin.deepLink.trim().length > 0
      ? raw.origin.deepLink.trim()
      : undefined
  if (!isSafeProposalDeepLink(deepLink)) return null

  const senderOrSpeaker =
    typeof raw.origin.senderOrSpeaker === 'string' && raw.origin.senderOrSpeaker.trim().length > 0
      ? raw.origin.senderOrSpeaker.trim().slice(0, 160)
      : undefined
  const timestamp =
    typeof raw.origin.timestamp === 'string' && raw.origin.timestamp.trim().length > 0
      ? raw.origin.timestamp.trim().slice(0, 80)
      : undefined

  let metadata: Record<string, unknown> = {}
  if (raw.metadata !== undefined) {
    if (!isPlainRecord(raw.metadata)) return null
    if (safeJsonByteLength(raw.metadata) > PROPOSAL_BUS_MAX_METADATA_BYTES) return null
    metadata = JSON.parse(JSON.stringify(raw.metadata)) as Record<string, unknown>
  }

  return {
    id,
    version: PROPOSAL_BUS_VERSION,
    sourceApp,
    targetApp,
    kind: kind as ProposalKind,
    title,
    body,
    metadata,
    origin: {
      app: originApp,
      itemId: originItemId,
      label: originLabel,
      ...(deepLink ? { deepLink } : {}),
      ...(senderOrSpeaker ? { senderOrSpeaker } : {}),
      ...(timestamp ? { timestamp } : {}),
    },
    status: status as ProposalStatus,
    createdAt,
    ...(updatedAt ? { updatedAt } : {}),
    idempotencyKey,
    undoToken,
  }
}

export function createProposalEnvelope(
  input: CreateProposalInput,
  nowMs = Date.now(),
): PureProposalEnvelope {
  const title = input.title.trim().slice(0, PROPOSAL_BUS_MAX_TITLE_LENGTH)
  if (!title) {
    throw new Error('Proposal title is required.')
  }
  const body = (input.body ?? '').slice(0, PROPOSAL_BUS_MAX_BODY_LENGTH)
  const createdAt = input.createdAt ?? new Date(nowMs).toISOString()
  const id = (input.id?.trim() || createProposalId()).slice(0, 160)

  // Always preserve uniqueness of generated idempotency keys even when origin.itemId is long.
  let idempotencyKey: string
  if (input.idempotencyKey?.trim()) {
    const rawKey = input.idempotencyKey.trim()
    idempotencyKey =
      rawKey.length <= 200
        ? rawKey
        : `${rawKey.slice(0, 180)}_${shortFingerprint(rawKey)}`
  } else {
    const itemTag =
      input.origin.itemId.length <= 48
        ? input.origin.itemId.trim()
        : `${input.origin.itemId.trim().slice(0, 32)}_${shortFingerprint(input.origin.itemId)}`
    const prefix = `${input.sourceApp}:${input.targetApp}:${input.kind}:${itemTag}:`
    const maxIdSlice = Math.max(24, 200 - prefix.length)
    idempotencyKey = `${prefix}${id.slice(0, maxIdSlice)}`.slice(0, 200)
  }

  const undoToken = (input.undoToken?.trim() || createUndoToken()).slice(0, 200)

  if (!isSafeProposalDeepLink(input.origin.deepLink)) {
    throw new Error('Proposal origin.deepLink must use purescience:, https:, http:, or a relative path.')
  }

  const envelope: PureProposalEnvelope = {
    id,
    version: PROPOSAL_BUS_VERSION,
    sourceApp: input.sourceApp,
    targetApp: input.targetApp,
    kind: input.kind,
    title,
    body,
    metadata: sanitizeMetadata(input.metadata ?? {}),
    origin: {
      app: input.origin.app,
      itemId: input.origin.itemId.trim().slice(0, 240),
      label: input.origin.label.trim().slice(0, 240),
      ...(input.origin.deepLink ? { deepLink: input.origin.deepLink.trim() } : {}),
      ...(input.origin.senderOrSpeaker
        ? { senderOrSpeaker: input.origin.senderOrSpeaker.trim().slice(0, 160) }
        : {}),
      ...(input.origin.timestamp
        ? { timestamp: input.origin.timestamp.trim().slice(0, 80) }
        : {}),
    },
    status: input.status ?? 'pending',
    createdAt,
    updatedAt: createdAt,
    idempotencyKey,
    undoToken,
  }

  const validated = validateProposalEnvelope(envelope)
  if (!validated) {
    throw new Error('Invalid proposal envelope.')
  }
  return validated
}

export function matchesProposalFilter(
  envelope: PureProposalEnvelope,
  filter?: ProposalBusFilter,
): boolean {
  if (!filter) return true
  if (filter.targetApp && envelope.targetApp !== filter.targetApp) return false
  if (filter.sourceApp && envelope.sourceApp !== filter.sourceApp) return false
  if (filter.kind && envelope.kind !== filter.kind) return false
  if (filter.status && filter.status !== 'all' && envelope.status !== filter.status) return false
  return true
}

function statusForDecisionAction(action: ProposalDecisionAction): ProposalStatus {
  if (action === 'accept') return 'accepted'
  if (action === 'dismiss') return 'dismissed'
  if (action === 'reopen') return 'pending'
  return 'undone'
}

function actionForStatus(status: ProposalStatus): ProposalDecisionAction | undefined {
  if (status === 'accepted') return 'accept'
  if (status === 'dismissed') return 'dismiss'
  if (status === 'undone') return 'undo'
  return undefined
}

function detectBrowserStorage(): ProposalBusStorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage
    }
  } catch {
    // Ignore restricted storage contexts
  }
  return null
}

function detectTauriInvoke(): ProposalTauriInvokeFn | null {
  const g = globalThis as Record<string, unknown>
  const internals = g.__TAURI_INTERNALS__ as { invoke?: unknown } | undefined
  if (internals && typeof internals.invoke === 'function') {
    return internals.invoke.bind(internals) as ProposalTauriInvokeFn
  }
  const tauri = g.__TAURI__ as { core?: { invoke?: unknown }; invoke?: unknown } | undefined
  if (tauri?.core && typeof tauri.core.invoke === 'function') {
    return tauri.core.invoke.bind(tauri.core) as ProposalTauriInvokeFn
  }
  if (tauri && typeof tauri.invoke === 'function') {
    return tauri.invoke.bind(tauri) as ProposalTauriInvokeFn
  }
  return null
}

function detectPureAppHost(): PureAppHostBridge | null {
  const g = globalThis as Record<string, unknown>
  const host = g.pureAppHost ?? g.__PURE_DESKTOP_BRIDGE__
  if (host && typeof host === 'object') {
    return host as PureAppHostBridge
  }
  return null
}

export function detectAutoCloudConfig(): ProposalBusCloudConfig | null {
  try {
    const g = globalThis as Record<string, unknown>
    const storage = detectBrowserStorage()
    const baseUrlRaw =
      (typeof g.__PURE_SERVER_URL__ === 'string' && g.__PURE_SERVER_URL__) ||
      storage?.getItem('purescience:server-url') ||
      ''
    const baseUrl = baseUrlRaw.trim().replace(/\/+$/, '')
    if (!baseUrl) return null
    const parsed = new URL(baseUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return {
      baseUrl: parsed.origin + parsed.pathname.replace(/\/+$/, ''),
      getAuthToken: () =>
        storage?.getItem('purescience:mobile-token') ||
        storage?.getItem('purescience:session-token') ||
        null,
      credentials: 'include',
      pollIntervalMs: PROPOSAL_BUS_DEFAULT_POLL_MS,
      timeoutMs: PROPOSAL_BUS_DEFAULT_CLOUD_TIMEOUT_MS,
      autoFlushOnStart: true,
    }
  } catch {
    return null
  }
}

export class ProposalBusClient {
  private readonly channelName: string
  private readonly storageKey: string
  private readonly outboxKey: string
  private readonly storage: ProposalBusStorageLike | null
  private readonly tauriInvoke: ProposalTauriInvokeFn | null
  private readonly appHost: PureAppHostBridge | null
  private readonly now: () => number
  private readonly clientId: string
  private cloud: ProposalBusCloudConfig | null
  private channel: ProposalBroadcastChannelLike | null = null
  private memoryStore: PureProposalEnvelope[] = []
  private memoryOutbox: CloudOutboxItem[] = []
  private storageWriteFailed = false
  private outboxWriteFailed = false
  private idAliases = new Map<string, string>()
  private observedStateById = new Map<string, string>()
  private inFlightPublishes = new Map<string, Promise<void>>()
  private activeFlushPromise: Promise<{ flushed: number; remaining: number }> | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private listeners = new Set<{ listener: ProposalBusListener; filter?: ProposalBusFilter }>()
  private cleanupFns: Array<() => void> = []
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private disposed = false

  constructor(options: ProposalBusClientOptions = {}) {
    this.channelName = options.channelName ?? PROPOSAL_BUS_CHANNEL
    this.storageKey = options.storageKey ?? PROPOSAL_BUS_STORAGE_KEY
    this.outboxKey = options.outboxKey ?? PROPOSAL_BUS_OUTBOX_KEY
    this.storage = options.storage !== undefined ? options.storage : detectBrowserStorage()
    this.tauriInvoke = options.tauriInvoke !== undefined ? options.tauriInvoke : detectTauriInvoke()
    this.appHost = options.appHost !== undefined ? options.appHost : detectPureAppHost()
    this.cloud = options.cloud !== undefined ? options.cloud : null
    this.now = options.now ?? (() => Date.now())
    this.clientId = `bus_${randomHex(8)}`

    this.memoryStore = this.readStoredEnvelopes()
    for (const env of this.memoryStore) {
      this.observedStateById.set(env.id, this.stateSignature(env))
    }
    this.memoryOutbox = this.readOutbox()

    this.setupLocalTransports(options.createBroadcastChannel)
    this.setupCloudPolling()
    if (this.cloud?.autoFlushOnStart && this.memoryOutbox.length > 0) {
      void this.flushOutbox()
    }
  }

  private stateSignature(env: PureProposalEnvelope): string {
    return `${env.status}|${env.updatedAt ?? env.createdAt}|${env.id}`
  }

  private currentAuthScope(): string {
    if (!this.cloud) return 'none'
    const token = this.cloud.getAuthToken?.()?.trim() || ''
    return token ? `tok_${shortFingerprint(token)}` : 'cookie'
  }

  private currentRelayUrl(): string {
    return this.cloud?.baseUrl.replace(/\/+$/, '') ?? ''
  }

  private resolveCanonicalId(id: string): string {
    let cur = id
    const seen = new Set<string>()
    while (this.idAliases.has(cur) && !seen.has(cur)) {
      seen.add(cur)
      cur = this.idAliases.get(cur)!
    }
    return cur
  }

  setCloudConfig(cloud: ProposalBusCloudConfig | null): void {
    this.cloud = cloud
    this.clearCloudPolling()
    this.clearRetryTimer()
    if (!this.disposed) {
      this.setupCloudPolling()
      if (this.cloud?.autoFlushOnStart && this.readOutbox().length > 0) {
        void this.flushOutbox()
      }
    }
  }

  private setupLocalTransports(
    createChannel?: (name: string) => ProposalBroadcastChannelLike | null,
  ): void {
    // 1. BroadcastChannel transport
    try {
      if (createChannel) {
        this.channel = createChannel(this.channelName)
      } else if (typeof BroadcastChannel !== 'undefined') {
        this.channel = new BroadcastChannel(this.channelName) as unknown as ProposalBroadcastChannelLike
      }
      if (this.channel) {
        const onMsg = (event: { data: unknown }) => {
          this.handleWireMessage(event.data, 'broadcast')
        }
        if (typeof this.channel.addEventListener === 'function') {
          this.channel.addEventListener('message', onMsg)
          this.cleanupFns.push(() => {
            this.channel?.removeEventListener?.('message', onMsg)
          })
        } else {
          this.channel.onmessage = onMsg
        }
      }
    } catch {
      this.channel = null
    }

    // 2. Window storage + CustomEvent + online listeners
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      const onStorage = (event: StorageEvent) => {
        if (event.key !== this.storageKey) return
        const loaded = this.readStoredEnvelopes(true)
        this.memoryStore = loaded
        for (const envelope of loaded) {
          const sig = this.stateSignature(envelope)
          const prevSig = this.observedStateById.get(envelope.id)
          if (prevSig === sig) continue
          this.observedStateById.set(envelope.id, sig)
          if (!prevSig) {
            this.emit({ type: 'publish', envelope, transport: 'storage' })
          } else {
            this.emit({
              type: 'decide',
              envelope,
              action: actionForStatus(envelope.status),
              transport: 'storage',
            })
          }
        }
      }
      const onCustom = (event: Event) => {
        const detail = (event as CustomEvent<unknown>).detail
        this.handleWireMessage(detail, 'local')
      }
      const onOnline = () => {
        void this.flushOutbox()
      }
      window.addEventListener('storage', onStorage)
      window.addEventListener(PROPOSAL_BUS_CUSTOM_EVENT, onCustom)
      window.addEventListener('online', onOnline)
      this.cleanupFns.push(() => {
        window.removeEventListener('storage', onStorage)
        window.removeEventListener(PROPOSAL_BUS_CUSTOM_EVENT, onCustom)
        window.removeEventListener('online', onOnline)
      })
    }

    // 3. Optional PureDesktop pureAppHost / platform bridge listener
    if (this.appHost && typeof this.appHost.onProposal === 'function') {
      try {
        const unsub = this.appHost.onProposal(message => {
          this.handleWireMessage(message, 'desktop')
        })
        if (typeof unsub === 'function') {
          this.cleanupFns.push(unsub)
        }
      } catch {
        // Best-effort host bridge
      }
    }
    if (this.appHost && typeof this.appHost.onEvent === 'function') {
      try {
        const unsub = this.appHost.onEvent('proposalBus.message', message => {
          this.handleWireMessage(message, 'desktop')
        })
        if (typeof unsub === 'function') {
          this.cleanupFns.push(unsub)
        }
      } catch {
        // Best-effort bridge event listener
      }
    }
  }

  private clearCloudPolling(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
  }

  private scheduleOutboxRetry(): void {
    if (this.disposed || !this.cloud || this.retryTimer !== null) return
    const pending = this.readOutbox().filter(
      item =>
        item.relayUrl === this.currentRelayUrl() &&
        item.authScope === this.currentAuthScope(),
    )
    if (pending.length === 0) return
    const maxAttempts = pending.reduce((m, item) => Math.max(m, item.attempts), 0)
    const delayMs = Math.min(60_000, 2_000 * Math.pow(2, Math.min(maxAttempts, 5)))
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      if (!this.disposed) {
        void this.flushOutbox()
      }
    }, delayMs)
  }

  private setupCloudPolling(): void {
    this.clearCloudPolling()
    if (!this.cloud?.pollIntervalMs || this.cloud.pollIntervalMs < 1000) return
    this.pollTimer = setInterval(() => {
      if (this.disposed) return
      void this.syncFromCloud(this.cloud?.pollFilter)
    }, this.cloud.pollIntervalMs)
  }

  private readStoredEnvelopes(forceStorage = false): PureProposalEnvelope[] {
    if (!this.storage || (this.storageWriteFailed && !forceStorage)) {
      return [...this.memoryStore]
    }
    try {
      const raw = this.storage.getItem(this.storageKey)
      if (!raw) return this.storageWriteFailed ? [...this.memoryStore] : []
      const parsed = JSON.parse(raw)
      if (!Array.isArray(parsed)) return []
      const out: PureProposalEnvelope[] = []
      const seen = new Set<string>()
      for (const item of parsed) {
        const valid = validateProposalEnvelope(item)
        if (!valid || seen.has(valid.id)) continue
        seen.add(valid.id)
        out.push(valid)
      }
      return out
    } catch {
      return [...this.memoryStore]
    }
  }

  private writeStoredEnvelopes(envelopes: PureProposalEnvelope[]): boolean {
    // Keep all pending envelopes first when capping so large batches never evict active items.
    const sorted = envelopes
      .slice()
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    const pending = sorted.filter(e => e.status === 'pending')
    const resolved = sorted.filter(e => e.status !== 'pending')
    const resolvedCap = Math.max(0, PROPOSAL_BUS_MAX_STORED - pending.length)
    const capped = [...pending, ...resolved.slice(0, resolvedCap)]
    this.memoryStore = capped
    if (!this.storage) return false
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(capped))
      this.storageWriteFailed = false
      return true
    } catch {
      this.storageWriteFailed = true
      return false
    }
  }

  private readOutbox(): CloudOutboxItem[] {
    if (!this.storage || this.outboxWriteFailed) return [...this.memoryOutbox]
    try {
      const raw = this.storage.getItem(this.outboxKey)
      if (!raw) return []
      const parsed = JSON.parse(raw)
      if (!Array.isArray(parsed)) return []
      return parsed.filter(
        item => item && typeof item === 'object' && typeof item.opId === 'string',
      ) as CloudOutboxItem[]
    } catch {
      return [...this.memoryOutbox]
    }
  }

  private writeOutbox(items: CloudOutboxItem[]): boolean {
    const capped = items.slice(-PROPOSAL_BUS_MAX_OUTBOX)
    this.memoryOutbox = capped
    if (!this.storage) return false
    try {
      this.storage.setItem(this.outboxKey, JSON.stringify(capped))
      this.outboxWriteFailed = false
      return true
    } catch {
      this.outboxWriteFailed = true
      return false
    }
  }

  private enqueueOutbox(
    item: Omit<CloudOutboxItem, 'opId' | 'attempts' | 'createdAt' | 'relayUrl' | 'authScope'>,
  ): boolean {
    const relayUrl = this.currentRelayUrl()
    const authScope = this.currentAuthScope()
    const current = this.readOutbox()
    const duplicate =
      item.kind === 'publish'
        ? current.some(
            existing =>
              existing.relayUrl === relayUrl &&
              existing.authScope === authScope &&
              existing.kind === 'publish' &&
              existing.envelope?.idempotencyKey === item.envelope?.idempotencyKey,
          )
        : (() => {
            // Only deduplicate a decide against the MOST RECENT queued decision for this proposal
            // so accept -> reopen -> accept preserves the final accept cleanly.
            for (let i = current.length - 1; i >= 0; i -= 1) {
              const existing = current[i]!
              if (
                existing.relayUrl === relayUrl &&
                existing.authScope === authScope &&
                existing.kind === 'decide' &&
                existing.proposalId === item.proposalId
              ) {
                return existing.action === item.action
              }
            }
            return false
          })()
    if (duplicate) return !this.outboxWriteFailed
    current.push({
      ...item,
      relayUrl,
      authScope,
      opId: createProposalId('outbox'),
      attempts: 0,
      createdAt: new Date(this.now()).toISOString(),
    })
    const ok = this.writeOutbox(current)
    this.scheduleOutboxRetry()
    return ok
  }

  private handleWireMessage(
    raw: unknown,
    transport: 'local' | 'broadcast' | 'desktop',
  ): void {
    if (!isPlainRecord(raw)) return
    if (typeof raw.channel === 'string' && raw.channel !== this.channelName) {
      return
    }
    if (typeof raw.senderClientId === 'string' && raw.senderClientId === this.clientId) {
      return
    }
    const envelope = validateProposalEnvelope(raw.envelope ?? raw)
    if (!envelope) return

    const msgType = raw.type === 'decide' ? 'decide' : 'publish'
    const action =
      raw.action === 'accept' ||
      raw.action === 'dismiss' ||
      raw.action === 'undo' ||
      raw.action === 'reopen'
        ? raw.action
        : actionForStatus(envelope.status)

    const { envelope: merged, changed } = this.upsertLocalEnvelope(envelope)
    const sig = this.stateSignature(merged)
    if (!changed && this.observedStateById.get(merged.id) === sig) {
      return
    }
    this.observedStateById.set(merged.id, sig)
    this.emit({ type: msgType, envelope: merged, action, transport })
  }

  private upsertLocalEnvelope(
    envelope: PureProposalEnvelope,
  ): { envelope: PureProposalEnvelope; changed: boolean; persisted: boolean } {
    const current = this.readStoredEnvelopes()
    const canonicalId = this.resolveCanonicalId(envelope.id)
    const idxById = current.findIndex(item => item.id === canonicalId || item.id === envelope.id)
    const idxByKey =
      idxById >= 0
        ? idxById
        : current.findIndex(item => item.idempotencyKey === envelope.idempotencyKey)

    if (idxByKey >= 0) {
      const existing = current[idxByKey]!
      const existingUpdated = Date.parse(existing.updatedAt ?? existing.createdAt)
      const incomingUpdated = Date.parse(envelope.updatedAt ?? envelope.createdAt)

      // Never allow stale responses or stale pending messages to overwrite newer decisions.
      if (existing.status === 'undone' && envelope.status !== 'undone') {
        return { envelope: existing, changed: false, persisted: !this.storageWriteFailed }
      }
      if (incomingUpdated < existingUpdated) {
        return { envelope: existing, changed: false, persisted: !this.storageWriteFailed }
      }
      if (
        incomingUpdated === existingUpdated &&
        existing.status !== 'pending' &&
        envelope.status === 'pending'
      ) {
        return { envelope: existing, changed: false, persisted: !this.storageWriteFailed }
      }

      if (existing.id !== envelope.id) {
        this.idAliases.set(existing.id, envelope.id)
      }
      const next = [...current]
      next[idxByKey] = envelope
      const persisted = this.writeStoredEnvelopes(next)
      const changed =
        existing.status !== envelope.status ||
        existing.updatedAt !== envelope.updatedAt ||
        existing.id !== envelope.id
      return { envelope, changed, persisted }
    }

    const persisted = this.writeStoredEnvelopes([envelope, ...current])
    return { envelope, changed: true, persisted }
  }

  private broadcastWire(message: ProposalBusWireMessage): void {
    if (this.channel) {
      try {
        this.channel.postMessage(message)
      } catch {
        // Ignore closed channel
      }
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      try {
        window.dispatchEvent(
          new CustomEvent(PROPOSAL_BUS_CUSTOM_EVENT, { detail: message }),
        )
      } catch {
        // Ignore non-browser environments
      }
    }
  }

  private async notifyDesktopPublish(envelope: PureProposalEnvelope): Promise<void> {
    if (this.tauriInvoke) {
      try {
        await this.tauriInvoke('proposal_bus_publish', { envelope })
      } catch {
        // Graceful fallback when desktop host doesn't implement IPC command
      }
    }
    if (this.appHost?.publishProposal) {
      try {
        await this.appHost.publishProposal(envelope)
      } catch {
        // Best-effort host bridge
      }
    } else if (this.appHost?.call) {
      try {
        await this.appHost.call('proposalBus.publish', [envelope])
      } catch {
        // Best-effort bridge method
      }
    }
  }

  private async notifyDesktopDecide(
    id: string,
    action: ProposalDecisionAction,
    undoToken?: string,
  ): Promise<void> {
    if (this.tauriInvoke) {
      try {
        await this.tauriInvoke('proposal_bus_decide', { id, action, undoToken })
      } catch {
        // Graceful fallback
      }
    }
    if (this.appHost?.decideProposal) {
      try {
        await this.appHost.decideProposal(id, action, undoToken)
      } catch {
        // Best-effort host bridge
      }
    } else if (this.appHost?.call) {
      try {
        await this.appHost.call('proposalBus.decide', [{ id, action, undoToken }])
      } catch {
        // Best-effort bridge method
      }
    }
  }

  private emit(event: ProposalBusEvent): void {
    for (const entry of this.listeners) {
      if (!matchesProposalFilter(event.envelope, entry.filter)) continue
      try {
        entry.listener(event)
      } catch {
        // Never allow one subscriber error to break delivery to others
      }
    }
  }

  private buildCloudHeaders(contentType = false): Record<string, string> {
    const headers: Record<string, string> = {}
    if (contentType) headers['content-type'] = 'application/json'
    const token = this.cloud?.getAuthToken?.()
    if (token && token.trim()) {
      headers.authorization = `Bearer ${token.trim()}`
    }
    return headers
  }

  private getFetch(): typeof fetch | null {
    if (this.cloud?.fetchImpl) return this.cloud.fetchImpl
    if (typeof globalThis.fetch === 'function') return globalThis.fetch.bind(globalThis)
    return null
  }

  private async fetchJsonWithTimeout<T>(
    url: string,
    init: RequestInit,
  ): Promise<{ ok: boolean; status: number; data: T | null }> {
    const fetchFn = this.getFetch()
    if (!fetchFn) throw new Error('fetch unavailable')
    const timeoutMs = this.cloud?.timeoutMs ?? PROPOSAL_BUS_DEFAULT_CLOUD_TIMEOUT_MS
    const controller =
      typeof AbortController !== 'undefined' && timeoutMs > 0 ? new AbortController() : null
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
    try {
      const res = await fetchFn(url, controller ? { ...init, signal: controller.signal } : init)
      // Keep the timeout active through full body parsing so stalled bodies cannot hang!
      const data = res.ok ? ((await res.json().catch(() => null)) as T | null) : null
      return { ok: res.ok, status: res.status, data }
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  list(filter?: ProposalBusFilter): PureProposalEnvelope[] {
    const current = this.readStoredEnvelopes()
    this.memoryStore = current
    return current.filter(item => matchesProposalFilter(item, filter))
  }

  getById(id: string): PureProposalEnvelope | null {
    const resolved = this.resolveCanonicalId(id)
    const current = this.readStoredEnvelopes()
    this.memoryStore = current
    return current.find(item => item.id === resolved || item.id === id) ?? null
  }

  getOutboxCount(): number {
    return this.readOutbox().length
  }

  subscribe(listener: ProposalBusListener, filter?: ProposalBusFilter): () => void {
    const entry = { listener, filter }
    this.listeners.add(entry)
    return () => {
      this.listeners.delete(entry)
    }
  }

  async publish(input: CreateProposalInput): Promise<PublishResult> {
    const candidate = createProposalEnvelope(input, this.now())
    const current = this.readStoredEnvelopes()
    const existing = current.find(item => item.idempotencyKey === candidate.idempotencyKey)
    if (existing) {
      return {
        envelope: existing,
        deduplicated: true,
        deliveredCloud: false,
        queuedOffline: false,
        persistedDurable: !this.storageWriteFailed,
      }
    }

    // Register in-flight publish gate BEFORE notifying subscribers so an immediate subscriber decide() awaits it!
    const releaseRef: { fn: (() => void) | null } = { fn: null }
    if (this.cloud) {
      const inFlight = new Promise<void>(resolve => {
        releaseRef.fn = resolve
      })
      this.inFlightPublishes.set(candidate.id, inFlight)
    }

    const { envelope: stored, persisted } = this.upsertLocalEnvelope(candidate)
    this.observedStateById.set(stored.id, this.stateSignature(stored))
    this.broadcastWire({
      channel: this.channelName,
      senderClientId: this.clientId,
      type: 'publish',
      envelope: stored,
    })
    this.emit({ type: 'publish', envelope: stored, transport: 'local' })
    void this.notifyDesktopPublish(stored)

    if (!this.cloud) {
      return {
        envelope: stored,
        deduplicated: false,
        deliveredCloud: false,
        queuedOffline: false,
        persistedDurable: persisted,
      }
    }

    try {
      const cloudResult = await this.sendPublishToCloud(stored)
      if (cloudResult.delivered) {
        let synced = stored
        if (cloudResult.envelope) {
          if (cloudResult.envelope.id !== stored.id) {
            this.idAliases.set(stored.id, cloudResult.envelope.id)
          }
          const merged = this.upsertLocalEnvelope(cloudResult.envelope)
          synced = merged.envelope
          if (merged.changed) {
            this.observedStateById.set(synced.id, this.stateSignature(synced))
            this.broadcastWire({
              channel: this.channelName,
              senderClientId: this.clientId,
              type: 'publish',
              envelope: synced,
            })
            this.emit({ type: 'sync', envelope: synced, transport: 'cloud' })
          }
        }
        return {
          envelope: synced,
          deduplicated: cloudResult.deduplicated,
          deliveredCloud: true,
          queuedOffline: false,
          persistedDurable: persisted,
        }
      }
      if (cloudResult.retryable) {
        const queuedDurable = this.enqueueOutbox({ kind: 'publish', envelope: stored })
        return {
          envelope: stored,
          deduplicated: false,
          deliveredCloud: false,
          queuedOffline: true,
          persistedDurable: persisted && queuedDurable,
        }
      }
      return {
        envelope: stored,
        deduplicated: false,
        deliveredCloud: false,
        queuedOffline: false,
        persistedDurable: persisted,
      }
    } finally {
      this.inFlightPublishes.delete(stored.id)
      releaseRef.fn?.()
    }
  }

  async decide(
    id: string,
    action: ProposalDecisionAction,
    options: { undoToken?: string } = {},
  ): Promise<DecideResult> {
    // Wait for any in-flight publish of this exact proposal so remote /decide never races ahead of POST /v1/proposals.
    const pendingFlight = this.inFlightPublishes.get(id) ?? this.inFlightPublishes.get(this.resolveCanonicalId(id))
    if (pendingFlight) {
      await pendingFlight
    }

    const canonicalId = this.resolveCanonicalId(id)
    const existing = this.getById(canonicalId)

    // Allow token-backed Undo even if the envelope was evicted from local cache.
    if (!existing) {
      if (action === 'undo' && options.undoToken) {
        void this.notifyDesktopDecide(canonicalId, 'undo', options.undoToken)
        if (!this.cloud) {
          return { envelope: null, deliveredCloud: false, queuedOffline: false, persistedDurable: true }
        }
        const cloudResult = await this.sendDecideToCloud(canonicalId, 'undo', options.undoToken)
        if (cloudResult.delivered) {
          return {
            envelope: cloudResult.envelope ?? null,
            deliveredCloud: true,
            queuedOffline: false,
            persistedDurable: true,
          }
        }
        if (cloudResult.retryable) {
          const queuedDurable = this.enqueueOutbox({
            kind: 'decide',
            proposalId: canonicalId,
            action: 'undo',
            undoToken: options.undoToken,
          })
          return {
            envelope: null,
            deliveredCloud: false,
            queuedOffline: true,
            persistedDurable: queuedDurable,
          }
        }
      }
      return { envelope: null, deliveredCloud: false, queuedOffline: false, persistedDurable: true }
    }

    const tokenToUse = options.undoToken ?? existing.undoToken
    if (action === 'undo' && options.undoToken && options.undoToken !== existing.undoToken) {
      throw new Error('Undo token does not match proposal.')
    }
    if ((action === 'accept' || action === 'dismiss' || action === 'reopen') && existing.status === 'undone') {
      return { envelope: existing, deliveredCloud: false, queuedOffline: false, persistedDurable: !this.storageWriteFailed }
    }

    const nextStatus = statusForDecisionAction(action)
    const prevTs = Date.parse(existing.updatedAt ?? existing.createdAt)
    const nextTs = Math.max(this.now(), Number.isFinite(prevTs) ? prevTs + 1 : this.now())
    const updated: PureProposalEnvelope = {
      ...existing,
      status: nextStatus,
      updatedAt: new Date(nextTs).toISOString(),
    }
    const { persisted } = this.upsertLocalEnvelope(updated)
    this.observedStateById.set(updated.id, this.stateSignature(updated))
    this.broadcastWire({
      channel: this.channelName,
      senderClientId: this.clientId,
      type: 'decide',
      action,
      envelope: updated,
    })
    this.emit({ type: 'decide', action, envelope: updated, transport: 'local' })
    void this.notifyDesktopDecide(updated.id, action, action === 'undo' ? tokenToUse : undefined)

    if (!this.cloud) {
      return { envelope: updated, deliveredCloud: false, queuedOffline: false, persistedDurable: persisted }
    }

    // Check if an unsent publish for this proposal is sitting in the outbox for the current relay/account.
    const relayUrl = this.currentRelayUrl()
    const authScope = this.currentAuthScope()
    const outbox = this.readOutbox()
    const unsentPubIdx = outbox.findIndex(
      item =>
        item.kind === 'publish' &&
        item.relayUrl === relayUrl &&
        item.authScope === authScope &&
        (item.envelope?.id === updated.id || item.envelope?.id === id),
    )

    if (unsentPubIdx >= 0) {
      if (action === 'undo') {
        // Cancel unsent publish cleanly so a revoked proposal is never sent when connectivity returns.
        const filtered = outbox.filter((_, idx) => idx !== unsentPubIdx)
        const ok = this.writeOutbox(filtered)
        return { envelope: updated, deliveredCloud: true, queuedOffline: false, persistedDurable: persisted && ok }
      }
      // For accept/dismiss/reopen while publish is still queued, queue the decision behind the publish.
      const queuedDurable = this.enqueueOutbox({
        kind: 'decide',
        proposalId: updated.id,
        action,
      })
      return { envelope: updated, deliveredCloud: false, queuedOffline: true, persistedDurable: persisted && queuedDurable }
    }

    const cloudResult = await this.sendDecideToCloud(
      updated.id,
      action,
      action === 'undo' ? tokenToUse : undefined,
    )
    if (cloudResult.delivered) {
      const synced = cloudResult.envelope ? this.upsertLocalEnvelope(cloudResult.envelope).envelope : updated
      return { envelope: synced, deliveredCloud: true, queuedOffline: false, persistedDurable: persisted }
    }
    if (cloudResult.retryable) {
      const queuedDurable = this.enqueueOutbox({
        kind: 'decide',
        proposalId: updated.id,
        action,
        undoToken: action === 'undo' ? tokenToUse : undefined,
      })
      return { envelope: updated, deliveredCloud: false, queuedOffline: true, persistedDurable: persisted && queuedDurable }
    }
    return { envelope: updated, deliveredCloud: false, queuedOffline: false, persistedDurable: persisted }
  }

  async undo(id: string, undoToken?: string): Promise<DecideResult> {
    return this.decide(id, 'undo', { undoToken })
  }

  async reopen(id: string): Promise<DecideResult> {
    return this.decide(id, 'reopen')
  }

  private async sendPublishToCloud(envelope: PureProposalEnvelope): Promise<{
    delivered: boolean
    retryable: boolean
    deduplicated: boolean
    envelope?: PureProposalEnvelope
  }> {
    if (!this.cloud || !this.getFetch()) {
      return { delivered: false, retryable: false, deduplicated: false }
    }
    try {
      const res = await this.fetchJsonWithTimeout<{ proposal?: unknown; deduplicated?: boolean }>(
        `${this.cloud.baseUrl}/v1/proposals`,
        {
          method: 'POST',
          headers: this.buildCloudHeaders(true),
          credentials: this.cloud.credentials ?? 'include',
          body: JSON.stringify(envelope),
        },
      )
      if (res.ok) {
        const data = res.data ?? {}
        const validated = validateProposalEnvelope(data.proposal) ?? envelope
        return {
          delivered: true,
          retryable: false,
          deduplicated: Boolean(data.deduplicated),
          envelope: validated,
        }
      }
      const retryable = res.status >= 500 || res.status === 429 || res.status === 408
      return { delivered: false, retryable, deduplicated: false }
    } catch {
      return { delivered: false, retryable: true, deduplicated: false }
    }
  }

  private async sendDecideToCloud(
    proposalId: string,
    action: ProposalDecisionAction,
    undoToken?: string,
  ): Promise<{
    delivered: boolean
    retryable: boolean
    envelope?: PureProposalEnvelope
  }> {
    if (!this.cloud || !this.getFetch()) {
      return { delivered: false, retryable: false }
    }
    try {
      const res = await this.fetchJsonWithTimeout<{ proposal?: unknown }>(
        `${this.cloud.baseUrl}/v1/proposals/${encodeURIComponent(proposalId)}/decide`,
        {
          method: 'POST',
          headers: this.buildCloudHeaders(true),
          credentials: this.cloud.credentials ?? 'include',
          body: JSON.stringify({
            action,
            ...(undoToken ? { undoToken } : {}),
          }),
        },
      )
      if (res.ok) {
        const data = res.data ?? {}
        const validated = validateProposalEnvelope(data.proposal) ?? undefined
        return { delivered: true, retryable: false, envelope: validated }
      }
      const retryable = res.status >= 500 || res.status === 429 || res.status === 408
      return { delivered: false, retryable }
    } catch {
      return { delivered: false, retryable: true }
    }
  }

  async flushOutbox(): Promise<{ flushed: number; remaining: number }> {
    if (this.activeFlushPromise) {
      return this.activeFlushPromise
    }
    this.activeFlushPromise = this.runFlushOutbox().finally(() => {
      this.activeFlushPromise = null
    })
    return this.activeFlushPromise
  }

  private async runFlushOutbox(): Promise<{ flushed: number; remaining: number }> {
    if (!this.cloud) return { flushed: 0, remaining: this.readOutbox().length }
    const relayUrl = this.currentRelayUrl()
    const authScope = this.currentAuthScope()
    const snapshot = this.readOutbox()
    if (snapshot.length === 0) return { flushed: 0, remaining: 0 }

    const completedOpIds = new Set<string>()
    const retriedAttempts = new Map<string, number>()
    const blockedProposalIds = new Set<string>()
    let flushed = 0

    for (const item of snapshot) {
      // Strictly isolate outbox entries by the relay URL and account auth scope that queued them!
      if (item.relayUrl !== relayUrl || item.authScope !== authScope) {
        continue
      }

      if (item.kind === 'publish' && item.envelope) {
        const result = await this.sendPublishToCloud(item.envelope)
        if (result.delivered) {
          flushed += 1
          completedOpIds.add(item.opId)
          if (result.envelope) {
            if (result.envelope.id !== item.envelope.id) {
              this.idAliases.set(item.envelope.id, result.envelope.id)
            }
            this.upsertLocalEnvelope(result.envelope)
          }
        } else if (result.retryable) {
          retriedAttempts.set(item.opId, item.attempts + 1)
          blockedProposalIds.add(item.envelope.id)
        } else {
          // Permanent 4xx rejection
          completedOpIds.add(item.opId)
        }
      } else if (item.kind === 'decide' && item.proposalId && item.action) {
        const resolvedId = this.resolveCanonicalId(item.proposalId)
        if (blockedProposalIds.has(item.proposalId) || blockedProposalIds.has(resolvedId)) {
          // Hold decision until its prerequisite publish succeeds.
          continue
        }
        const result = await this.sendDecideToCloud(resolvedId, item.action, item.undoToken)
        if (result.delivered) {
          flushed += 1
          completedOpIds.add(item.opId)
          if (result.envelope) this.upsertLocalEnvelope(result.envelope)
        } else if (result.retryable) {
          retriedAttempts.set(item.opId, item.attempts + 1)
        } else {
          completedOpIds.add(item.opId)
        }
      }
    }

    // Reconcile against the LATEST outbox so operations enqueued while requests were in flight are NEVER lost!
    const latest = this.readOutbox()
    const next = latest
      .filter(item => !completedOpIds.has(item.opId))
      .map(item =>
        retriedAttempts.has(item.opId)
          ? { ...item, attempts: retriedAttempts.get(item.opId)! }
          : item,
      )
    this.writeOutbox(next)
    if (next.some(item => item.relayUrl === relayUrl && item.authScope === authScope)) {
      this.scheduleOutboxRetry()
    }
    return { flushed, remaining: next.length }
  }

  async syncFromCloud(filter?: ProposalBusFilter): Promise<PureProposalEnvelope[]> {
    if (!this.cloud || !this.getFetch()) return []

    await this.flushOutbox()

    // Always request status=all so proposals that transitioned out of 'pending' on another device are reconciled locally.
    const syncedAll: PureProposalEnvelope[] = []
    let cursor: string | null = null
    const maxPages = 10

    try {
      for (let page = 0; page < maxPages; page += 1) {
        const params = new URLSearchParams()
        if (filter?.targetApp) params.set('targetApp', filter.targetApp)
        if (filter?.sourceApp) params.set('sourceApp', filter.sourceApp)
        if (filter?.kind) params.set('kind', filter.kind)
        params.set('status', 'all')
        if (cursor) params.set('cursor', cursor)
        const qs = params.toString()

        const res = await this.fetchJsonWithTimeout<{
          proposals?: unknown[]
          hasMore?: boolean
          nextCursor?: string | null
        }>(`${this.cloud.baseUrl}/v1/proposals${qs ? `?${qs}` : ''}`, {
          method: 'GET',
          headers: this.buildCloudHeaders(false),
          credentials: this.cloud.credentials ?? 'include',
        })
        if (!res.ok) break
        const data = res.data ?? {}
        const rawList = Array.isArray(data.proposals) ? data.proposals : []

        for (const raw of rawList) {
          const valid = validateProposalEnvelope(raw)
          if (!valid) continue
          const prevSig = this.observedStateById.get(valid.id)
          const { envelope: merged, changed } = this.upsertLocalEnvelope(valid)
          syncedAll.push(merged)
          const nextSig = this.stateSignature(merged)
          if (!prevSig) {
            this.observedStateById.set(merged.id, nextSig)
            this.emit({ type: 'sync', envelope: merged, transport: 'cloud' })
          } else if (changed && prevSig !== nextSig) {
            this.observedStateById.set(merged.id, nextSig)
            this.emit({
              type: 'decide',
              envelope: merged,
              action: actionForStatus(merged.status),
              transport: 'cloud',
            })
          }
        }

        if (!data.hasMore || !data.nextCursor) break
        cursor = data.nextCursor
      }
      return syncedAll.filter(env => matchesProposalFilter(env, filter))
    } catch {
      return []
    }
  }

  dispose(): void {
    this.disposed = true
    this.clearCloudPolling()
    this.clearRetryTimer()
    for (const fn of this.cleanupFns) {
      try {
        fn()
      } catch {
        // ignore cleanup error
      }
    }
    this.cleanupFns = []
    if (this.channel) {
      try {
        this.channel.close()
      } catch {
        // ignore
      }
      this.channel = null
    }
    this.listeners.clear()
  }
}

let sharedBusInstance: ProposalBusClient | null = null

export function getSharedProposalBus(options?: ProposalBusClientOptions): ProposalBusClient {
  if (!sharedBusInstance) {
    sharedBusInstance = new ProposalBusClient({
      cloud: detectAutoCloudConfig(),
      ...options,
    })
  }
  return sharedBusInstance
}

export function resetSharedProposalBusForTests(): void {
  if (sharedBusInstance) {
    sharedBusInstance.dispose()
    sharedBusInstance = null
  }
}
