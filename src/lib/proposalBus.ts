/**
 * Canonical Cross-App Proposal Bus (@purescience/pure-primitives/proposalBus)
 *
 * Shared zero-dependency typed proposal envelope and dual-transport bus connecting:
 * PureMail <-> PureMeet <-> PureWhiteboard <-> PureTasks <-> PureCalendar <-> PureKnowledge
 *
 * Transports:
 * 1. Local same-origin / Desktop transport (zero server required):
 *    - BroadcastChannel('purescience-proposal-bus-v1') for instant cross-tab / cross-webview push
 *    - localStorage durable queue + storage event sync + same-tab CustomEvent fallback
 *    - Optional PureDesktop IPC bridge (window.__TAURI_INTERNALS__ / window.pureAppHost)
 * 2. Cloud PureServer relay transport (when signed in / configured):
 *    - POST /v1/proposals
 *    - GET  /v1/proposals?targetApp=...&status=pending
 *    - POST /v1/proposals/:id/decide  ({ action: 'accept' | 'dismiss' | 'undo', undoToken? })
 *    - Idempotency deduplication + durable offline retry outbox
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

export type ProposalDecisionAction = 'accept' | 'dismiss' | 'undo'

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
}

export interface ProposalBusCloudConfig {
  baseUrl: string
  getAuthToken?: () => string | null | undefined
  fetchImpl?: typeof fetch
  credentials?: RequestCredentials
  pollIntervalMs?: number
  pollFilter?: ProposalBusFilter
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
}

export interface DecideResult {
  envelope: PureProposalEnvelope | null
  deliveredCloud: boolean
  queuedOffline: boolean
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
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true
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
  const idempotencyKey = (
    input.idempotencyKey?.trim() ||
    `${input.sourceApp}:${input.targetApp}:${input.kind}:${input.origin.itemId}:${id}`
  ).slice(0, 200)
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
  return 'undone'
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
  const host = g.pureAppHost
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
    this.memoryOutbox = this.readOutbox()

    this.setupLocalTransports(options.createBroadcastChannel)
    this.setupCloudPolling()
  }

  setCloudConfig(cloud: ProposalBusCloudConfig | null): void {
    this.cloud = cloud
    this.clearCloudPolling()
    if (!this.disposed) {
      this.setupCloudPolling()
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
        const prevById = new Map(this.memoryStore.map(e => [e.id, e]))
        const loaded = this.readStoredEnvelopes()
        this.memoryStore = loaded
        for (const envelope of loaded) {
          const prev = prevById.get(envelope.id)
          if (!prev) {
            this.emit({ type: 'publish', envelope, transport: 'storage' })
          } else if (prev.status !== envelope.status || prev.updatedAt !== envelope.updatedAt) {
            const action: ProposalDecisionAction | undefined =
              envelope.status === 'accepted'
                ? 'accept'
                : envelope.status === 'dismissed'
                  ? 'dismiss'
                  : envelope.status === 'undone'
                    ? 'undo'
                    : undefined
            this.emit({ type: 'decide', envelope, action, transport: 'storage' })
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

    // 3. Optional PureDesktop pureAppHost listener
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
  }

  private clearCloudPolling(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
  }

  private setupCloudPolling(): void {
    this.clearCloudPolling()
    if (!this.cloud?.pollIntervalMs || this.cloud.pollIntervalMs < 1000) return
    this.pollTimer = setInterval(() => {
      if (this.disposed) return
      void this.syncFromCloud(this.cloud?.pollFilter)
    }, this.cloud.pollIntervalMs)
  }

  private readStoredEnvelopes(): PureProposalEnvelope[] {
    if (!this.storage) return [...this.memoryStore]
    try {
      const raw = this.storage.getItem(this.storageKey)
      if (!raw) return []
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
      return out.slice(0, PROPOSAL_BUS_MAX_STORED)
    } catch {
      return []
    }
  }

  private writeStoredEnvelopes(envelopes: PureProposalEnvelope[]): void {
    const capped = envelopes
      .slice()
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, PROPOSAL_BUS_MAX_STORED)
    this.memoryStore = capped
    if (!this.storage) return
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(capped))
    } catch {
      // Ignore storage quota errors in sandboxed iframes
    }
  }

  private readOutbox(): CloudOutboxItem[] {
    if (!this.storage) return [...this.memoryOutbox]
    try {
      const raw = this.storage.getItem(this.outboxKey)
      if (!raw) return []
      const parsed = JSON.parse(raw)
      if (!Array.isArray(parsed)) return []
      return parsed.filter(item => item && typeof item === 'object' && typeof item.opId === 'string') as CloudOutboxItem[]
    } catch {
      return []
    }
  }

  private writeOutbox(items: CloudOutboxItem[]): void {
    const capped = items.slice(-PROPOSAL_BUS_MAX_OUTBOX)
    this.memoryOutbox = capped
    if (!this.storage) return
    try {
      this.storage.setItem(this.outboxKey, JSON.stringify(capped))
    } catch {
      // Ignore storage quota errors
    }
  }

  private enqueueOutbox(item: Omit<CloudOutboxItem, 'opId' | 'attempts' | 'createdAt'>): void {
    const current = this.readOutbox()
    // Deduplicate identical pending outbox ops
    const duplicate = current.some(existing => {
      if (item.kind === 'publish' && existing.kind === 'publish') {
        return existing.envelope?.idempotencyKey === item.envelope?.idempotencyKey
      }
      if (item.kind === 'decide' && existing.kind === 'decide') {
        return existing.proposalId === item.proposalId && existing.action === item.action
      }
      return false
    })
    if (duplicate) return
    current.push({
      ...item,
      opId: createProposalId('outbox'),
      attempts: 0,
      createdAt: new Date(this.now()).toISOString(),
    })
    this.writeOutbox(current)
  }

  private handleWireMessage(
    raw: unknown,
    transport: 'local' | 'broadcast' | 'desktop',
  ): void {
    if (!isPlainRecord(raw)) return
    if (typeof raw.senderClientId === 'string' && raw.senderClientId === this.clientId) {
      return
    }
    const envelope = validateProposalEnvelope(raw.envelope ?? raw)
    if (!envelope) return

    const msgType = raw.type === 'decide' ? 'decide' : 'publish'
    const action =
      raw.action === 'accept' || raw.action === 'dismiss' || raw.action === 'undo'
        ? raw.action
        : undefined

    const merged = this.upsertLocalEnvelope(envelope)
    this.emit({ type: msgType, envelope: merged, action, transport })
  }

  private upsertLocalEnvelope(envelope: PureProposalEnvelope): PureProposalEnvelope {
    const current = this.readStoredEnvelopes()
    const idxById = current.findIndex(item => item.id === envelope.id)
    const idxByKey =
      idxById >= 0
        ? idxById
        : current.findIndex(item => item.idempotencyKey === envelope.idempotencyKey)

    if (idxByKey >= 0) {
      const existing = current[idxByKey]!
      const existingUpdated = Date.parse(existing.updatedAt ?? existing.createdAt)
      const incomingUpdated = Date.parse(envelope.updatedAt ?? envelope.createdAt)
      // Preserve terminal status if incoming is stale pending
      if (
        existing.status !== 'pending' &&
        envelope.status === 'pending' &&
        existingUpdated >= incomingUpdated
      ) {
        return existing
      }
      const next = [...current]
      next[idxByKey] = envelope
      this.writeStoredEnvelopes(next)
      return envelope
    }

    this.writeStoredEnvelopes([envelope, ...current])
    return envelope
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

  list(filter?: ProposalBusFilter): PureProposalEnvelope[] {
    const current = this.readStoredEnvelopes()
    this.memoryStore = current
    return current.filter(item => matchesProposalFilter(item, filter))
  }

  getById(id: string): PureProposalEnvelope | null {
    const current = this.readStoredEnvelopes()
    this.memoryStore = current
    return current.find(item => item.id === id) ?? null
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
      }
    }

    const stored = this.upsertLocalEnvelope(candidate)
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
      }
    }

    const cloudResult = await this.sendPublishToCloud(stored)
    if (cloudResult.delivered) {
      const synced = cloudResult.envelope ? this.upsertLocalEnvelope(cloudResult.envelope) : stored
      return {
        envelope: synced,
        deduplicated: cloudResult.deduplicated,
        deliveredCloud: true,
        queuedOffline: false,
      }
    }
    if (cloudResult.retryable) {
      this.enqueueOutbox({ kind: 'publish', envelope: stored })
      return {
        envelope: stored,
        deduplicated: false,
        deliveredCloud: false,
        queuedOffline: true,
      }
    }
    return {
      envelope: stored,
      deduplicated: false,
      deliveredCloud: false,
      queuedOffline: false,
    }
  }

  async decide(
    id: string,
    action: ProposalDecisionAction,
    options: { undoToken?: string } = {},
  ): Promise<DecideResult> {
    const existing = this.getById(id)
    if (!existing) {
      return { envelope: null, deliveredCloud: false, queuedOffline: false }
    }

    const tokenToUse = options.undoToken ?? existing.undoToken
    if (action === 'undo' && options.undoToken && options.undoToken !== existing.undoToken) {
      throw new Error('Undo token does not match proposal.')
    }
    if ((action === 'accept' || action === 'dismiss') && existing.status === 'undone') {
      return { envelope: existing, deliveredCloud: false, queuedOffline: false }
    }

    const nextStatus = statusForDecisionAction(action)
    const updated: PureProposalEnvelope = {
      ...existing,
      status: nextStatus,
      updatedAt: new Date(this.now()).toISOString(),
    }
    this.upsertLocalEnvelope(updated)
    this.broadcastWire({
      channel: this.channelName,
      senderClientId: this.clientId,
      type: 'decide',
      action,
      envelope: updated,
    })
    this.emit({ type: 'decide', action, envelope: updated, transport: 'local' })
    void this.notifyDesktopDecide(id, action, action === 'undo' ? tokenToUse : undefined)

    if (!this.cloud) {
      return { envelope: updated, deliveredCloud: false, queuedOffline: false }
    }

    const cloudResult = await this.sendDecideToCloud(
      id,
      action,
      action === 'undo' ? tokenToUse : undefined,
    )
    if (cloudResult.delivered) {
      const synced = cloudResult.envelope ? this.upsertLocalEnvelope(cloudResult.envelope) : updated
      return { envelope: synced, deliveredCloud: true, queuedOffline: false }
    }
    if (cloudResult.retryable) {
      this.enqueueOutbox({
        kind: 'decide',
        proposalId: id,
        action,
        undoToken: action === 'undo' ? tokenToUse : undefined,
      })
      return { envelope: updated, deliveredCloud: false, queuedOffline: true }
    }
    return { envelope: updated, deliveredCloud: false, queuedOffline: false }
  }

  async undo(id: string, undoToken?: string): Promise<DecideResult> {
    return this.decide(id, 'undo', { undoToken })
  }

  private async sendPublishToCloud(envelope: PureProposalEnvelope): Promise<{
    delivered: boolean
    retryable: boolean
    deduplicated: boolean
    envelope?: PureProposalEnvelope
  }> {
    const fetchFn = this.getFetch()
    if (!this.cloud || !fetchFn) {
      return { delivered: false, retryable: false, deduplicated: false }
    }
    try {
      const res = await fetchFn(`${this.cloud.baseUrl}/v1/proposals`, {
        method: 'POST',
        headers: this.buildCloudHeaders(true),
        credentials: this.cloud.credentials ?? 'include',
        body: JSON.stringify(envelope),
      })
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as {
          proposal?: unknown
          deduplicated?: boolean
        }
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
    const fetchFn = this.getFetch()
    if (!this.cloud || !fetchFn) {
      return { delivered: false, retryable: false }
    }
    try {
      const res = await fetchFn(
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
        const data = (await res.json().catch(() => ({}))) as { proposal?: unknown }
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
    if (!this.cloud) return { flushed: 0, remaining: this.readOutbox().length }
    const queue = this.readOutbox()
    if (queue.length === 0) return { flushed: 0, remaining: 0 }

    const remaining: CloudOutboxItem[] = []
    let flushed = 0
    for (const item of queue) {
      if (item.kind === 'publish' && item.envelope) {
        const result = await this.sendPublishToCloud(item.envelope)
        if (result.delivered) {
          flushed += 1
          if (result.envelope) this.upsertLocalEnvelope(result.envelope)
        } else if (result.retryable) {
          remaining.push({ ...item, attempts: item.attempts + 1 })
        }
      } else if (item.kind === 'decide' && item.proposalId && item.action) {
        const result = await this.sendDecideToCloud(item.proposalId, item.action, item.undoToken)
        if (result.delivered) {
          flushed += 1
          if (result.envelope) this.upsertLocalEnvelope(result.envelope)
        } else if (result.retryable) {
          remaining.push({ ...item, attempts: item.attempts + 1 })
        }
      }
    }
    this.writeOutbox(remaining)
    return { flushed, remaining: remaining.length }
  }

  async syncFromCloud(filter?: ProposalBusFilter): Promise<PureProposalEnvelope[]> {
    const fetchFn = this.getFetch()
    if (!this.cloud || !fetchFn) return []

    await this.flushOutbox()

    const params = new URLSearchParams()
    if (filter?.targetApp) params.set('targetApp', filter.targetApp)
    if (filter?.sourceApp) params.set('sourceApp', filter.sourceApp)
    if (filter?.kind) params.set('kind', filter.kind)
    if (filter?.status) params.set('status', filter.status)
    const qs = params.toString()

    try {
      const res = await fetchFn(
        `${this.cloud.baseUrl}/v1/proposals${qs ? `?${qs}` : ''}`,
        {
          method: 'GET',
          headers: this.buildCloudHeaders(false),
          credentials: this.cloud.credentials ?? 'include',
        },
      )
      if (!res.ok) return []
      const data = (await res.json().catch(() => ({}))) as { proposals?: unknown[] }
      const rawList = Array.isArray(data.proposals) ? data.proposals : []
      const synced: PureProposalEnvelope[] = []
      const prevById = new Map(this.readStoredEnvelopes().map(e => [e.id, e]))

      for (const raw of rawList) {
        const valid = validateProposalEnvelope(raw)
        if (!valid) continue
        const prev = prevById.get(valid.id)
        const merged = this.upsertLocalEnvelope(valid)
        synced.push(merged)
        if (!prev) {
          this.emit({ type: 'sync', envelope: merged, transport: 'cloud' })
        } else if (prev.status !== merged.status || prev.updatedAt !== merged.updatedAt) {
          const action: ProposalDecisionAction | undefined =
            merged.status === 'accepted'
              ? 'accept'
              : merged.status === 'dismissed'
                ? 'dismiss'
                : merged.status === 'undone'
                  ? 'undo'
                  : undefined
          this.emit({ type: 'decide', envelope: merged, action, transport: 'cloud' })
        }
      }
      return synced
    } catch {
      return []
    }
  }

  dispose(): void {
    this.disposed = true
    this.clearCloudPolling()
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
