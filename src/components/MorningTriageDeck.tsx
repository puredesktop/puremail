import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Archive,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  ListTodo,
  Reply,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react'
import styled, { css } from 'styled-components'
import {
  buildLocalReplyDraftSeed,
  buildMorningDeferOptions,
  formatEstimatedTriageTime,
  type CrossAppProposal,
  type MorningTriageCard,
  type MorningTriageRecommendation,
} from '../lib/morningTriage'
import type { DefaultSplitTabId } from '../lib/splitInbox'
import type { MailStore } from '../types'
import { formatThreadListTime, senderAvatar } from './mailShellHelpers'
import { useOutsideClose } from './useOutsideClose'

export interface MorningTriageUndoSummary {
  id: string
  label: string
  kind: 'archive' | 'defer' | 'draft_reply' | 'puretasks' | 'purecalendar'
  threadId?: string
}

export interface MorningTriageDeckProps {
  open: boolean
  store: MailStore
  cards: MorningTriageCard[]
  emittedProposals: readonly CrossAppProposal[]
  undoStack: readonly MorningTriageUndoSummary[]
  sessionStats: {
    archived: number
    deferred: number
    drafts: number
    tasks: number
    calendar: number
  }
  onClose: () => void
  onArchive: (card: MorningTriageCard) => void
  onDefer: (card: MorningTriageCard, iso: string, label: string) => void
  onSaveLocalDraft: (
    card: MorningTriageCard,
    draftBody: string,
    openInComposer: boolean,
  ) => boolean | void
  onSendToPureTasks: (card: MorningTriageCard) => void
  onSendToPureCalendar: (card: MorningTriageCard) => void
  onUndoLast: () => void
  onUndoProposal: (proposalId: string) => void
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  )
}

function recommendationLabel(rec: MorningTriageRecommendation): string {
  switch (rec) {
    case 'draft_reply':
      return 'Suggested: Draft Reply'
    case 'send_task':
      return 'Suggested: Send to PureTasks'
    case 'send_calendar':
      return 'Suggested: Send to PureCalendar'
    case 'defer':
      return 'Suggested: Defer'
    case 'archive':
      return 'Suggested: Archive'
  }
}

/**
 * A category is data, so it takes a system colour that keeps its word: amber
 * needs you (VIP), blue is working (awaiting your reply), grey for the bulk
 * that has nothing to say (newsletters, receipts). Never Mail's rust, which is
 * kept for what you can press.
 */
function categoryToneStyles(category: DefaultSplitTabId): {
  bg: string
  fg: string
  border: string
} {
  switch (category) {
    case 'vip_priority':
      return {
        bg: 'var(--p-needs-you-tint)',
        fg: 'var(--p-needs-you-on-tint)',
        border: 'var(--p-needs-you-line)',
      }
    case 'needs_reply':
      return {
        bg: 'var(--p-working-tint)',
        fg: 'var(--p-working-on-tint)',
        border: 'var(--p-working-line)',
      }
    case 'newsletters':
    case 'receipts_notifications':
      return {
        bg: 'var(--p-idle-tint)',
        fg: 'var(--p-idle-on-tint)',
        border: 'var(--p-idle-line)',
      }
    default:
      return {
        bg: 'var(--deck-panel)',
        fg: 'var(--n-soft)',
        border: 'var(--deck-line)',
      }
  }
}

/**
 * Phone rules: a ≤640px viewport, or the phone chrome PureMailShell stamps for
 * `?embed=mobile` (which can be a wider frame). Both get 44px targets.
 */
const onPhone = (rules: string) => css`
  @media (max-width: 640px) {
    ${rules}
  }
  [data-app='mail'][data-mobile-chrome] & {
    ${rules}
  }
`

/** Content type: the reading face, for what the sender wrote. */
const contentFont = css`
  font-family: var(
    --platform-typography-font-family-content,
    var(--platform-typography-font-serif, Georgia, serif)
  );
`

/** A hairline-square control in the platform sans. */
const squareControl = css`
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 28px;
  min-height: 0;
  padding: 0 10px;
  border: 1px solid var(--n-btn-line);
  border-radius: 0;
  background: var(--deck-sheet);
  color: var(--n-ink);
  font-family: var(--platform-typography-font-family, sans-serif);
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.1s ease, border-color 0.1s ease;

  &:hover:not(:disabled) {
    border-color: var(--n-btn-foot);
    background: var(--deck-hover);
  }

  &:focus-visible {
    outline: 2px solid var(--p-text);
    outline-offset: 1px;
  }

  &:disabled {
    border-color: var(--deck-fence);
    background: var(--deck-panel);
    color: var(--n-faint);
    cursor: default;
  }
`

const sectionLabel = css`
  font-family: var(--platform-typography-font-family, sans-serif);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--n-soft);
`

const Overlay = styled.div`
  /* Surfaces for the deck. Light and Dark read the neutral sheet and ground;
     Sepia takes the palette's warm paper and derives its hairlines, hover and
     ground from ink over it, so no cool grey interrupts the page. */
  --deck-ground: var(--n-ground);
  --deck-sheet: var(--n-sheet);
  --deck-panel: var(--n-panel);
  --deck-hover: var(--n-hover);
  --deck-line: var(--n-line);
  --deck-fence: var(--n-fence);

  [data-platform-surface-palette='sepia'] & {
    --deck-sheet: var(--ps-surface, var(--n-sheet));
    --deck-ground: color-mix(in srgb, var(--n-ink) 5%, var(--deck-sheet));
    --deck-panel: color-mix(in srgb, var(--n-ink) 3%, var(--deck-sheet));
    --deck-hover: color-mix(in srgb, var(--n-ink) 6%, var(--deck-sheet));
    --deck-line: color-mix(in srgb, var(--n-ink) 20%, var(--deck-sheet));
    --deck-fence: color-mix(in srgb, var(--n-ink) 10%, var(--deck-sheet));
  }

  position: fixed;
  inset: 0;
  z-index: var(--platform-z-index-zi-app-modal, 320);
  display: flex;
  flex-direction: column;
  max-width: 100vw;
  background: var(--deck-ground);
  color: var(--n-ink);
  font-family: var(--platform-typography-font-family, sans-serif);
  overflow-x: hidden;
`

const TopBar = styled.header`
  box-sizing: border-box;
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  min-height: 48px;
  padding: max(8px, env(safe-area-inset-top, 0px)) 20px 8px;
  border-bottom: 1px solid var(--deck-line);
  background: var(--deck-sheet);

  ${onPhone(`
    padding: max(4px, env(safe-area-inset-top, 0px)) 8px 4px 12px;
    gap: 4px 12px;
  `)}
`

const TopLeft = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 16px;
  min-width: 0;
`

const BrandTitle = styled.h2`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0;
  color: var(--n-ink);
  white-space: nowrap;

  & > svg {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--p-text);
  }
`

const ProgressCluster = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
`

const ProgressCounter = styled.span`
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--n-ink);
  white-space: nowrap;
`

const ProgressTrack = styled.div`
  box-sizing: border-box;
  width: 120px;
  height: 6px;
  border: 1px solid var(--deck-line);
  border-radius: 0;
  background: var(--deck-sheet);
  overflow: hidden;

  ${onPhone(`
    width: 64px;
  `)}
`

const ProgressFill = styled.div<{ $percent: number }>`
  width: ${({ $percent }) => `${$percent}%`};
  height: 100%;
  background: var(--p-text);
  transition: width 180ms ease;

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`

const EstimateBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  color: var(--n-soft);
  white-space: nowrap;

  & > svg {
    flex: none;
  }
`

const TopActions = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;

  ${onPhone(`
    gap: 2px;
  `)}
`

const TopBtn = styled.button`
  ${squareControl}

  ${onPhone(`
    min-width: 44px;
    min-height: 44px;
    height: 44px;
    padding: 0 12px;
    font-size: 13px;
  `)}
`

const Stage = styled.main`
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  padding: 24px 20px 24px;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;

  ${onPhone(`
    padding: 10px 8px 16px;
  `)}
`

const DeckCard = styled.article`
  width: 100%;
  max-width: 760px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 20px 24px 16px;
  box-sizing: border-box;
  border: 1px solid var(--deck-line);
  border-radius: 0;
  background: var(--deck-sheet);

  ${onPhone(`
    padding: 14px 12px 12px;
    gap: 12px;
  `)}
`

const CardTopMeta = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
`

const SenderGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1 1 220px;
`

const AvatarBox = styled.div`
  box-sizing: border-box;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--deck-line);
  border-radius: 0;
  background: var(--deck-panel);
  color: var(--n-ink);
  font-size: 13px;
  font-weight: 700;
`

const SenderText = styled.div`
  min-width: 0;
  display: grid;
  gap: 2px;
`

const SenderNameRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--n-ink);
`

const SenderName = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const SenderTime = styled.span`
  flex: none;
  color: var(--n-faint);
  font-size: 12px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
`

const UnreadDot = styled.span`
  width: 7px;
  height: 7px;
  background: var(--p-text);
  display: inline-block;
  flex: none;
`

const SenderEmailLine = styled.div`
  font-size: 12px;
  font-weight: 400;
  color: var(--n-soft);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const BadgesGroup = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
`

const badgeBase = css`
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  height: 22px;
  padding: 0 8px;
  border-radius: 0;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`

const CategoryBadge = styled.span<{ $category: DefaultSplitTabId }>`
  ${badgeBase}
  border: 1px solid ${({ $category }) => categoryToneStyles($category).border};
  background: ${({ $category }) => categoryToneStyles($category).bg};
  color: ${({ $category }) => categoryToneStyles($category).fg};
`

/** The suggestion ties to the suggested action below by the same accent edge. */
const RecommendationBadge = styled.span`
  ${badgeBase}
  border: 1px solid var(--p-text);
  background: var(--deck-sheet);
  color: var(--n-ink);

  &::before {
    content: '';
    flex: none;
    width: 6px;
    height: 6px;
    background: var(--p-text);
  }
`

const SubjectHeading = styled.h3`
  margin: 0;
  ${contentFont}
  font-size: 20px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--n-ink);
  overflow-wrap: anywhere;

  ${onPhone(`
    font-size: 18px;
  `)}
`

const SummaryPanel = styled.div`
  display: grid;
  gap: 0;
  border: 1px solid var(--deck-fence);
  border-radius: 0;
  background: var(--deck-panel);
  min-width: 0;
`

const SummaryHeader = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px 12px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--deck-fence);
`

const SummaryKicker = styled.span`
  ${sectionLabel}
`

const SummaryReason = styled.span`
  font-size: 12px;
  font-weight: 400;
  color: var(--n-faint);
  min-width: 0;
  overflow-wrap: anywhere;
`

const SummaryContent = styled.div`
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  min-width: 0;
`

const SummaryText = styled.p`
  margin: 0;
  ${contentFont}
  font-size: 15px;
  line-height: 1.5;
  color: var(--n-ink);
  overflow-wrap: anywhere;
`

const SignalRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
`

const SignalPill = styled.span`
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  min-height: 24px;
  padding: 3px 8px;
  border: 1px solid var(--deck-line);
  border-radius: 0;
  background: var(--deck-sheet);
  color: var(--n-ink);
  font-size: 12px;
  font-weight: 400;
  line-height: 1.35;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;

  & > strong {
    font-weight: 600;
    color: var(--n-soft);
  }
  & > svg {
    flex: none;
    color: var(--n-soft);
  }
`

const BodySnippet = styled.div`
  box-sizing: border-box;
  padding: 12px 14px;
  border: 1px solid var(--deck-fence);
  border-radius: 0;
  background: var(--deck-sheet);
  color: var(--n-soft);
  ${contentFont}
  font-size: 14px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 180px;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
`

const ConfirmedStrip = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
`

/**
 * What already happened on this card: green "done" on its tint with a square 3px accent bar at the left, the message taking
 * the room and its own Undo pinned to the right end. On a phone each chip takes the full row so long titles wrap, not overflow.
 */
const ConfirmedChip = styled.div`
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
  min-height: 28px;
  padding: 0 6px 0 8px;
  border: 1px solid var(--p-done-line);
  border-left: 3px solid var(--p-done-text);
  border-radius: 0;
  background: var(--p-done-tint);
  color: var(--p-done-on-tint);
  font-family: var(--platform-typography-font-family, sans-serif);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.35;

  & > button {
    margin-left: auto;
  }

  & > svg {
    flex: none;
    color: var(--p-done-text);
  }

  & > span {
    flex: 1 1 auto;
    min-width: 0;
    padding: 4px 0;
    overflow-wrap: anywhere;
    text-wrap: pretty;
  }

  ${onPhone(`
    flex: 1 1 100%;
    min-height: 44px;
  `)}
`

const InlineUndoLink = styled.button`
  box-sizing: border-box;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  height: 20px;
  min-height: 0;
  padding: 0 6px;
  border: 1px solid currentColor;
  border-radius: 0;
  background: transparent;
  color: inherit;
  font-family: var(--platform-typography-font-family, sans-serif);
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;

  &:hover {
    background: var(--deck-sheet);
  }

  &:focus-visible {
    outline: 2px solid var(--p-text);
    outline-offset: 1px;
  }

  ${onPhone(`
    min-width: 44px;
    height: 36px;
    padding: 0 10px;
    font-size: 12px;
  `)}
`

const DraftBox = styled.div`
  display: grid;
  gap: 10px;
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid var(--p-text);
  border-radius: 0;
  background: var(--deck-panel);

  ${onPhone(`
    padding: 10px;
  `)}
`

const DraftMetaLine = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  font-size: 12px;
  color: var(--n-soft);
`

const DraftMetaText = styled.span`
  min-width: 0;
  padding-top: 6px;
  line-height: 1.4;
  overflow-wrap: anywhere;

  & > strong {
    ${sectionLabel}
    margin-right: 2px;
  }
`

const DraftCloseBtn = styled.button`
  ${squareControl}
  flex: none;
  width: 28px;
  padding: 0;
  border-color: transparent;
  background: transparent;
  color: var(--n-soft);

  &:hover:not(:disabled) {
    border-color: transparent;
    color: var(--n-ink);
  }

  ${onPhone(`
    width: 44px;
    height: 44px;
    margin: -8px -8px 0 0;
  `)}
`

const DraftTextarea = styled.textarea`
  width: 100%;
  min-height: 120px;
  padding: 10px 12px;
  box-sizing: border-box;
  border: 1px solid var(--n-btn-line);
  border-radius: 0;
  background: var(--deck-sheet);
  color: var(--n-ink);
  ${contentFont}
  font-size: 14px;
  line-height: 1.55;
  resize: vertical;

  &:focus {
    outline: 1px solid var(--p-text);
    outline-offset: -1px;
    border-color: var(--p-text);
  }

  ${onPhone(`
    font-size: 16px;
  `)}
`

const DraftFooter = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
`

const DraftFooterActions = styled.div`
  display: inline-flex;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;

  ${onPhone(`
    display: grid;
    grid-template-columns: 1fr;
    width: 100%;
  `)}
`

const SafetyCaption = styled.span`
  font-size: 12px;
  font-weight: 400;
  color: var(--n-faint);
`

const ActionChipBar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding-top: 12px;
  border-top: 1px solid var(--deck-fence);

  ${onPhone(`
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    padding-top: 10px;

    & > [data-action-span-mobile] {
      grid-column: 1 / -1;
    }
  `)}
`

/**
 * Three states, one shape: plain (hairline), suggested (the shared chosen
 * ground and accent edge, matching the suggestion badge), done (green, with a
 * check). Weight never changes, so a state flip never reflows the bar.
 */
const ActionChipBtn = styled.button<{ $suggested?: boolean; $confirmed?: boolean }>`
  ${squareControl}
  height: 32px;
  padding: 0 10px;
  border-color: ${({ $confirmed, $suggested }) =>
    $confirmed ? 'var(--p-done-line)' : $suggested ? 'var(--p-text)' : 'var(--n-btn-line)'};
  background: ${({ $confirmed, $suggested }) =>
    $confirmed ? 'var(--p-done-tint)' : $suggested ? 'var(--p-chosen)' : 'var(--deck-sheet)'};
  box-shadow: ${({ $confirmed, $suggested }) =>
    !$confirmed && $suggested ? 'var(--p-chosen-edge)' : 'none'};
  color: ${({ $confirmed }) => ($confirmed ? 'var(--p-done-on-tint)' : 'var(--n-ink)')};

  &:hover:not(:disabled) {
    border-color: ${({ $confirmed, $suggested }) =>
      $confirmed ? 'var(--p-done-mark)' : $suggested ? 'var(--p-deep)' : 'var(--n-btn-foot)'};
    background: ${({ $confirmed, $suggested }) =>
      $confirmed ? 'var(--p-done-tint)' : $suggested ? 'var(--p-chosen)' : 'var(--deck-hover)'};
  }

  & > svg {
    width: 14px;
    height: 14px;
    flex: none;
    color: ${({ $confirmed, $suggested }) =>
      $confirmed ? 'var(--p-done-text)' : $suggested ? 'var(--p-text)' : 'var(--n-soft)'};
  }

  & > span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  ${onPhone(`
    width: 100%;
    min-width: 0;
    min-height: 44px;
    height: 44px;
    justify-content: flex-start;
    padding: 0 12px;
    font-size: 13px;
  `)}
`

const DeferSplitGroup = styled.div`
  position: relative;
  display: inline-flex;
  min-width: 0;

  ${onPhone(`
    display: flex;

    & > button:first-child {
      flex: 1 1 0;
    }
  `)}
`

const DeferCaretBtn = styled.button`
  ${squareControl}
  width: 26px;
  height: 32px;
  padding: 0;
  border-left: 0;
  color: var(--n-soft);

  &:hover:not(:disabled) {
    color: var(--n-ink);
  }

  &[aria-expanded='true'] {
    background: var(--p-chosen);
    color: var(--n-ink);
  }

  ${onPhone(`
    flex: none;
    min-width: 44px;
    width: 44px;
    min-height: 44px;
    height: 44px;
  `)}
`

const DeferMenu = styled.div`
  position: absolute;
  bottom: calc(100% + 4px);
  left: 0;
  z-index: 20;
  box-sizing: border-box;
  min-width: 220px;
  max-width: calc(100vw - 24px);
  border: 1px solid var(--deck-line);
  border-radius: 0;
  background: var(--deck-sheet);
  box-shadow: var(--platform-shadow-md, none);

  ${onPhone(`
    left: auto;
    right: 0;
    min-width: min(260px, calc(100vw - 24px));
  `)}
`

const DeferMenuItem = styled.button`
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-height: 32px;
  padding: 6px 10px;
  border: 0;
  border-bottom: 1px solid var(--deck-fence);
  border-radius: 0;
  background: transparent;
  color: var(--n-ink);
  font-family: var(--platform-typography-font-family, sans-serif);
  font-size: 13px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;

  &:last-child {
    border-bottom: 0;
  }

  &:hover,
  &:focus-visible {
    background: var(--p-chosen);
    box-shadow: var(--p-chosen-edge);
    outline: none;
  }

  ${onPhone(`
    min-height: 44px;
  `)}
`

const DeferMenuSublabel = styled.span`
  flex: none;
  color: var(--n-faint);
  font-size: 12px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
`

const KeyCap = styled.kbd`
  box-sizing: border-box;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 17px;
  padding: 0 4px;
  border: 1px solid var(--n-btn-line);
  border-radius: 0;
  background: var(--deck-panel);
  color: var(--n-soft);
  font-family: var(--platform-typography-font-family, sans-serif);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;

  /* A phone has no keyboard to hint at. */
  ${onPhone(`
    display: none;
  `)}
  @media (pointer: coarse) {
    display: none;
  }
`

const NavSpacer = styled.div`
  flex: 1 1 auto;

  ${onPhone(`
    display: none;
  `)}
`

const NavStepGroup = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 4px;

  ${onPhone(`
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: 44px 1fr;
    gap: 6px;
  `)}
`

const OutboxStrip = styled.footer`
  box-sizing: border-box;
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  padding: 8px 20px calc(8px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--deck-line);
  background: var(--deck-sheet);
  font-size: 12px;

  ${onPhone(`
    padding: 8px 8px calc(8px + env(safe-area-inset-bottom, 0px));
  `)}
`

const StatPills = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 0;

  ${OutboxStrip} & {
    justify-content: flex-start;
  }
`

const StatPill = styled.span`
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--deck-fence);
  border-radius: 0;
  background: var(--deck-panel);
  color: var(--n-soft);
  font-size: 12px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
`

const KeyLegend = styled.span`
  color: var(--n-faint);
  font-size: 12px;
  font-weight: 400;

  ${onPhone(`
    display: none;
  `)}
  @media (pointer: coarse) {
    display: none;
  }
`

const CompletionCard = styled.div`
  width: 100%;
  max-width: 540px;
  margin: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 36px 28px;
  box-sizing: border-box;
  border: 1px solid var(--deck-line);
  border-radius: 0;
  background: var(--deck-sheet);
  text-align: center;

  ${onPhone(`
    padding: 28px 16px;
  `)}
`

const DoneIconBox = styled.div`
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border: 1px solid var(--p-done-line);
  border-radius: 0;
  background: var(--p-done-tint);
  color: var(--p-done-text);
`

const DoneTitle = styled.h3`
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: var(--n-ink);
`

const DoneSubtitle = styled.p`
  margin: 0;
  max-width: 44ch;
  font-size: 13px;
  font-weight: 400;
  line-height: 1.5;
  color: var(--n-soft);
`

const ProposalOutboxList = styled.section`
  box-sizing: border-box;
  width: 100%;
  max-width: 760px;
  min-width: 0;
  margin-top: 16px;
  display: grid;
  gap: 0;
  border: 1px solid var(--deck-line);
  border-radius: 0;
  background: var(--deck-sheet);
`

const ProposalOutboxHeading = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 32px;
  padding: 0 12px;
  border-bottom: 1px solid var(--deck-line);
  background: var(--deck-panel);
  ${sectionLabel}
  font-variant-numeric: tabular-nums;
`

const ProposalOutboxRow = styled.div`
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
  min-height: 40px;
  padding: 6px 8px 6px 12px;
  border-bottom: 1px solid var(--deck-fence);
  font-size: 13px;

  &:last-child {
    border-bottom: 0;
  }

  & ${InlineUndoLink} {
    color: var(--n-soft);
    border-color: var(--n-btn-line);
  }
  & ${InlineUndoLink}:hover {
    color: var(--n-ink);
    background: var(--deck-hover);
  }
`

const ProposalText = styled.span`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  min-width: 0;
  overflow-wrap: anywhere;
`

/** Which app the proposal waits in: a quiet square tag, not a colour. */
const ProposalAppTag = styled.strong`
  box-sizing: border-box;
  display: inline-flex;
  flex: none;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border: 1px solid var(--deck-line);
  border-radius: 0;
  background: var(--deck-panel);
  color: var(--n-soft);
  font-size: 11px;
  font-weight: 600;
`

const ProposalTitle = styled.span`
  min-width: 0;
  color: var(--n-ink);
  font-weight: 500;
`

const ProposalMeta = styled.span`
  color: var(--n-faint);
  font-size: 12px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
`

const PrimaryActionBtn = styled.button`
  ${squareControl}
  height: 30px;
  padding: 0 12px;
  border-color: var(--p-text);
  background: var(--p-text);
  color: var(--p-on-text);

  &:hover:not(:disabled) {
    border-color: var(--p-deep);
    background: var(--p-deep);
  }

  ${onPhone(`
    min-height: 44px;
    height: 44px;
    padding: 0 16px;
    font-size: 13px;
  `)}
`

export function MorningTriageDeck({
  open,
  store,
  cards,
  emittedProposals,
  undoStack,
  sessionStats,
  onClose,
  onArchive,
  onDefer,
  onSaveLocalDraft,
  onSendToPureTasks,
  onSendToPureCalendar,
  onUndoLast,
  onUndoProposal,
}: MorningTriageDeckProps): React.ReactElement | null {
  const [index, setIndex] = useState(0)
  const [reviewedThreadIds, setReviewedThreadIds] = useState<string[]>([])
  const [deferMenuOpen, setDeferMenuOpen] = useState(false)
  const [draftOpenForThreadId, setDraftOpenForThreadId] = useState<string | null>(null)
  const [draftBody, setDraftBody] = useState('')
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const deferWrapRef = useRef<HTMLDivElement>(null)
  useOutsideClose(deferWrapRef, deferMenuOpen, () => setDeferMenuOpen(false))

  const deferOptions = useMemo(() => buildMorningDeferOptions(), [open])
  const reviewedSet = useMemo(() => new Set(reviewedThreadIds), [reviewedThreadIds])
  const visibleCards = useMemo(
    () => cards.filter(card => !reviewedSet.has(card.thread.id)),
    [cards, reviewedSet],
  )
  const clampedIndex =
    visibleCards.length === 0 ? 0 : Math.min(index, visibleCards.length - 1)
  const currentCard = visibleCards[clampedIndex] ?? null

  const totalHandled =
    sessionStats.archived + sessionStats.deferred + reviewedThreadIds.length
  const totalDeckCount = visibleCards.length + totalHandled
  const progressPercent =
    totalDeckCount === 0
      ? 100
      : Math.min(100, Math.round((totalHandled / totalDeckCount) * 100))

  const remainingCards = visibleCards.slice(clampedIndex)
  const remainingEstimate = formatEstimatedTriageTime(remainingCards)

  const currentThreadProposals = useMemo(
    () =>
      currentCard
        ? emittedProposals.filter(p => p.sourceThreadId === currentCard.thread.id)
        : [],
    [currentCard, emittedProposals],
  )
  const hasTaskProposal = currentThreadProposals.some(p => p.kind === 'puretasks')
  const hasCalendarProposal = currentThreadProposals.some(p => p.kind === 'purecalendar')
  const lastUndo = undoStack[undoStack.length - 1] ?? null

  useEffect(() => {
    if (open) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
      const frame = window.requestAnimationFrame(() => {
        const container = overlayRef.current
        if (!container) return
        const firstFocusable = container.querySelector<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
        )
        ;(firstFocusable ?? container).focus({ preventScroll: true })
      })
      return () => window.cancelAnimationFrame(frame)
    }
    setDeferMenuOpen(false)
    setDraftOpenForThreadId(null)
    setFeedbackNotice(null)
    setReviewedThreadIds([])
    setIndex(0)
    const prev = previousFocusRef.current
    previousFocusRef.current = null
    if (prev && prev.isConnected) {
      prev.focus({ preventScroll: true })
    }
  }, [open])

  useEffect(() => {
    setDeferMenuOpen(false)
    if (currentCard && draftOpenForThreadId !== currentCard.thread.id) {
      setDraftOpenForThreadId(null)
    }
  }, [currentCard?.thread.id])

  const markCardReviewed = (threadId: string): void => {
    setReviewedThreadIds(prev => (prev.includes(threadId) ? prev : [...prev, threadId]))
  }

  const openInlineDraft = (card: MorningTriageCard): void => {
    const seed = buildLocalReplyDraftSeed(card, store)
    setDraftBody(seed.body)
    setDraftOpenForThreadId(card.thread.id)
    setFeedbackNotice(null)
  }

  const triggerArchive = (card: MorningTriageCard): void => {
    setDraftOpenForThreadId(null)
    setDeferMenuOpen(false)
    onArchive(card)
    setFeedbackNotice(`Archived “${card.thread.subject}”.`)
  }

  const triggerDefer = (card: MorningTriageCard, opt = deferOptions[0]): void => {
    if (!opt) return
    setDraftOpenForThreadId(null)
    setDeferMenuOpen(false)
    onDefer(card, opt.iso, opt.label)
    setFeedbackNotice(`Deferred “${card.thread.subject}” to ${opt.label}.`)
  }

  const triggerTaskProposal = (card: MorningTriageCard): void => {
    if (hasTaskProposal) {
      setFeedbackNotice(
        `Already sent to PureTasks for “${card.thread.subject}” — click Undo to revert.`,
      )
      return
    }
    onSendToPureTasks(card)
    setFeedbackNotice(`Proposed task to PureTasks for “${card.thread.subject}”.`)
  }

  const triggerCalendarProposal = (card: MorningTriageCard): void => {
    if (hasCalendarProposal) {
      setFeedbackNotice(
        `Already sent to PureCalendar for “${card.thread.subject}” — click Undo to revert.`,
      )
      return
    }
    onSendToPureCalendar(card)
    setFeedbackNotice(`Proposed timeblock to PureCalendar for “${card.thread.subject}”.`)
  }

  const triggerUndoLast = (): void => {
    if (lastUndo?.threadId) {
      const targetId = lastUndo.threadId
      setReviewedThreadIds(prev => prev.filter(id => id !== targetId))
    }
    onUndoLast()
  }

  const handleSkipCurrent = (): void => {
    if (!currentCard) return
    setDraftOpenForThreadId(null)
    setDeferMenuOpen(false)
    markCardReviewed(currentCard.thread.id)
  }

  const handleStepBack = (): void => {
    setDraftOpenForThreadId(null)
    setDeferMenuOpen(false)
    if (reviewedThreadIds.length > 0) {
      const lastReviewedId = reviewedThreadIds[reviewedThreadIds.length - 1]!
      setReviewedThreadIds(prev => prev.slice(0, -1))
      const nextVisible = cards.filter(
        c => c.thread.id === lastReviewedId || !reviewedThreadIds.slice(0, -1).includes(c.thread.id),
      )
      const restoredIndex = nextVisible.findIndex(c => c.thread.id === lastReviewedId)
      if (restoredIndex >= 0) setIndex(restoredIndex)
      return
    }
    if (clampedIndex > 0) {
      setIndex(clampedIndex - 1)
    }
  }

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Tab') {
        const container = overlayRef.current
        if (!container) return
        const focusables = [
          ...container.querySelectorAll<HTMLElement>(
            'button:not(:disabled), [href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
          ),
        ]
        if (focusables.length === 0) {
          event.preventDefault()
          container.focus()
          return
        }
        const first = focusables[0]!
        const last = focusables[focusables.length - 1]!
        const active = document.activeElement
        if (event.shiftKey) {
          if (active === first || !container.contains(active)) {
            event.preventDefault()
            last.focus()
          }
        } else if (active === last || !container.contains(active)) {
          event.preventDefault()
          first.focus()
        }
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (deferMenuOpen) {
          setDeferMenuOpen(false)
          return
        }
        if (draftOpenForThreadId) {
          setDraftOpenForThreadId(null)
          return
        }
        onClose()
        return
      }
      if (isEditableTarget(event.target)) return
      const key = event.key.toLowerCase()
      if (key === 'z' && undoStack.length > 0) {
        event.preventDefault()
        triggerUndoLast()
        return
      }
      if (!currentCard) return
      if (key === 'e') {
        event.preventDefault()
        triggerArchive(currentCard)
      } else if (key === 'h') {
        event.preventDefault()
        triggerDefer(currentCard)
      } else if (key === 'r') {
        event.preventDefault()
        openInlineDraft(currentCard)
      } else if (key === 't') {
        event.preventDefault()
        triggerTaskProposal(currentCard)
      } else if (key === 'c') {
        event.preventDefault()
        triggerCalendarProposal(currentCard)
      } else if (event.key === 'ArrowRight' || key === 'j') {
        event.preventDefault()
        handleSkipCurrent()
      } else if (event.key === 'ArrowLeft' || key === 'k') {
        event.preventDefault()
        handleStepBack()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  if (!open) return null

  const draftOpen = Boolean(
    currentCard && draftOpenForThreadId === currentCard.thread.id,
  )
  const draftSeed = currentCard ? buildLocalReplyDraftSeed(currentCard, store) : null

  return (
    <Overlay
      ref={overlayRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="2-Min Morning Triage Proposal Deck"
      data-morning-triage=""
    >
      <TopBar>
        <TopLeft>
          <BrandTitle>
            <Sparkles aria-hidden="true" />
            2-Min Morning Triage
          </BrandTitle>
          <ProgressCluster>
            <ProgressCounter data-testid="morning-triage-counter">
              {visibleCards.length > 0
                ? `Card ${clampedIndex + 1} of ${visibleCards.length}`
                : 'Queue clear'}
            </ProgressCounter>
            <ProgressTrack aria-hidden="true">
              <ProgressFill $percent={progressPercent} />
            </ProgressTrack>
            <EstimateBadge>
              <Clock size={12} aria-hidden="true" />
              {visibleCards.length > 0 ? `${remainingEstimate} left` : 'Done'}
            </EstimateBadge>
          </ProgressCluster>
        </TopLeft>
        <TopActions>
          <TopBtn
            type="button"
            disabled={undoStack.length === 0}
            aria-label={lastUndo ? `Undo ${lastUndo.label}` : 'Undo last action'}
            title={lastUndo ? `Undo: ${lastUndo.label} (Z)` : 'Nothing to undo'}
            onClick={triggerUndoLast}
          >
            <Undo2 size={14} aria-hidden="true" />
            <span>Undo</span>
            <KeyCap>Z</KeyCap>
          </TopBtn>
          <TopBtn type="button" aria-label="Close Morning Triage" onClick={onClose}>
            <X size={14} aria-hidden="true" />
            <span>Done</span>
            <KeyCap>Esc</KeyCap>
          </TopBtn>
        </TopActions>
      </TopBar>

      <Stage>
        {!currentCard ? (
          <CompletionCard data-testid="morning-triage-complete">
            <DoneIconBox>
              <CheckCircle2 size={22} aria-hidden="true" />
            </DoneIconBox>
            <DoneTitle>Morning Triage Complete</DoneTitle>
            <DoneSubtitle>
              Every high-signal thread in your morning queue has been reviewed. All
              cross-app proposals and drafts stay local until you approve them.
            </DoneSubtitle>
            <StatPills>
              <StatPill>{sessionStats.archived} archived</StatPill>
              <StatPill>{sessionStats.deferred} deferred</StatPill>
              <StatPill>{sessionStats.drafts} local drafts</StatPill>
              <StatPill>{sessionStats.tasks} PureTasks</StatPill>
              <StatPill>{sessionStats.calendar} PureCalendar</StatPill>
            </StatPills>
            <DraftFooterActions>
              {reviewedThreadIds.length > 0 && (
                <TopBtn
                  type="button"
                  onClick={() => {
                    setReviewedThreadIds([])
                    setIndex(0)
                  }}
                >
                  Review Remaining ({reviewedThreadIds.length})
                </TopBtn>
              )}
              <PrimaryActionBtn type="button" onClick={onClose}>
                Return to Inbox
              </PrimaryActionBtn>
            </DraftFooterActions>
          </CompletionCard>
        ) : (
          <DeckCard data-testid="morning-triage-card">
            <CardTopMeta>
              <SenderGroup>
                <AvatarBox aria-hidden="true">
                  {senderAvatar(currentCard.sender.name || currentCard.sender.email).initial}
                </AvatarBox>
                <SenderText>
                  <SenderNameRow>
                    {currentCard.isUnread && (
                      <UnreadDot aria-label="Unread message" title="Unread" />
                    )}
                    <SenderName>{currentCard.sender.name || currentCard.sender.email}</SenderName>
                    <SenderTime>· {formatThreadListTime(currentCard.receivedAt)}</SenderTime>
                  </SenderNameRow>
                  <SenderEmailLine>{currentCard.sender.email}</SenderEmailLine>
                </SenderText>
              </SenderGroup>

              <BadgesGroup>
                <CategoryBadge $category={currentCard.primaryCategory}>
                  {currentCard.categoryLabel}
                </CategoryBadge>
                <RecommendationBadge title={currentCard.recommendationReason}>
                  {recommendationLabel(currentCard.recommendation)}
                </RecommendationBadge>
              </BadgesGroup>
            </CardTopMeta>

            <SubjectHeading>{currentCard.thread.subject || '(No subject)'}</SubjectHeading>

            <SummaryPanel>
              <SummaryHeader>
                <SummaryKicker>Local Deterministic Summary</SummaryKicker>
                <SummaryReason>{currentCard.recommendationReason}</SummaryReason>
              </SummaryHeader>
              <SummaryContent>
                <SummaryText>{currentCard.localSummary}</SummaryText>
                {(currentCard.extractedAction || currentCard.proposedTimeHint) && (
                  <SignalRow>
                    {currentCard.extractedAction && (
                      <SignalPill>
                        <strong>Action:</strong> {currentCard.extractedAction}
                      </SignalPill>
                    )}
                    {currentCard.proposedTimeHint && (
                      <SignalPill>
                        <Clock size={12} aria-hidden="true" />
                        <strong>Time / Due:</strong> {currentCard.proposedTimeHint} (
                        {currentCard.proposedDurationMin}m)
                      </SignalPill>
                    )}
                  </SignalRow>
                )}
              </SummaryContent>
            </SummaryPanel>

            {currentCard.latestMessage?.body && (
              <BodySnippet>
                {currentCard.latestMessage.body.slice(0, 900)}
              </BodySnippet>
            )}

            {(currentThreadProposals.length > 0 || feedbackNotice) && (
              <ConfirmedStrip role="status" aria-live="polite">
                {currentThreadProposals.map(prop => (
                  <ConfirmedChip key={prop.id} data-proposal-chip={prop.kind}>
                    <Check size={13} aria-hidden="true" />
                    <span>
                      {prop.busEnvelopeId
                        ? prop.kind === 'puretasks'
                          ? `Sent live to PureTasks (Proposal Bus): ${prop.title}`
                          : `Sent live to PureCalendar (Proposal Bus): ${prop.title} (${prop.proposedDurationMin}m · ${prop.timeHint})`
                        : prop.kind === 'puretasks'
                          ? `Queued locally for PureTasks: ${prop.title}`
                          : `Queued locally for PureCalendar: ${prop.title} (${prop.proposedDurationMin}m · ${prop.timeHint})`}
                    </span>
                    <InlineUndoLink
                      type="button"
                      onClick={() => onUndoProposal(prop.id)}
                    >
                      Undo
                    </InlineUndoLink>
                  </ConfirmedChip>
                ))}
                {feedbackNotice && currentThreadProposals.length === 0 && (
                  <ConfirmedChip>
                    <Check size={13} aria-hidden="true" />
                    <span>{feedbackNotice}</span>
                  </ConfirmedChip>
                )}
              </ConfirmedStrip>
            )}

            {draftOpen && draftSeed && (
              <DraftBox data-testid="morning-triage-draft-box">
                <DraftMetaLine>
                  <DraftMetaText>
                    <strong>Local Reply Draft</strong> · To:{' '}
                    {draftSeed.to.map(c => c.email).join(', ')} · {draftSeed.subject}
                  </DraftMetaText>
                  <DraftCloseBtn
                    type="button"
                    aria-label="Close inline draft"
                    onClick={() => setDraftOpenForThreadId(null)}
                  >
                    <X size={14} aria-hidden="true" />
                  </DraftCloseBtn>
                </DraftMetaLine>
                <DraftTextarea
                  aria-label="Local reply draft body"
                  value={draftBody}
                  onChange={e => setDraftBody(e.currentTarget.value)}
                />
                <DraftFooter>
                  <SafetyCaption>
                    Saved locally as a draft only — never sent automatically.
                  </SafetyCaption>
                  <DraftFooterActions>
                    <TopBtn
                      type="button"
                      onClick={() => {
                        const saved = onSaveLocalDraft(currentCard, draftBody, true)
                        if (saved !== false) {
                          setDraftOpenForThreadId(null)
                        }
                      }}
                    >
                      <ExternalLink size={13} aria-hidden="true" />
                      Open in Composer
                    </TopBtn>
                    <PrimaryActionBtn
                      type="button"
                      onClick={() => {
                        const saved = onSaveLocalDraft(currentCard, draftBody, false)
                        if (saved === false) return
                        setDraftOpenForThreadId(null)
                        setFeedbackNotice(
                          `Saved local reply draft for “${currentCard.thread.subject}”.`,
                        )
                        markCardReviewed(currentCard.thread.id)
                      }}
                    >
                      <Check size={14} aria-hidden="true" />
                      Save Local Draft &amp; Next
                    </PrimaryActionBtn>
                  </DraftFooterActions>
                </DraftFooter>
              </DraftBox>
            )}

            <ActionChipBar role="toolbar" aria-label="Morning triage actions">
              <ActionChipBtn
                type="button"
                $suggested={currentCard.recommendation === 'archive'}
                onClick={() => triggerArchive(currentCard)}
              >
                <Archive aria-hidden="true" />
                <span>Archive</span>
                <KeyCap>E</KeyCap>
              </ActionChipBtn>

              <DeferSplitGroup ref={deferWrapRef}>
                <ActionChipBtn
                  type="button"
                  $suggested={currentCard.recommendation === 'defer'}
                  onClick={() => triggerDefer(currentCard)}
                >
                  <Clock aria-hidden="true" />
                  <span>Defer</span>
                  <KeyCap>H</KeyCap>
                </ActionChipBtn>
                <DeferCaretBtn
                  type="button"
                  aria-label="Choose defer time"
                  aria-expanded={deferMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setDeferMenuOpen(prev => !prev)}
                >
                  <ChevronDown size={14} aria-hidden="true" />
                </DeferCaretBtn>
                {deferMenuOpen && (
                  <DeferMenu role="menu" aria-label="Defer presets">
                    {deferOptions.map(opt => (
                      <DeferMenuItem
                        key={opt.id}
                        type="button"
                        role="menuitem"
                        onClick={() => triggerDefer(currentCard, opt)}
                      >
                        <span>{opt.label}</span>
                        <DeferMenuSublabel>{opt.sublabel}</DeferMenuSublabel>
                      </DeferMenuItem>
                    ))}
                  </DeferMenu>
                )}
              </DeferSplitGroup>

              <ActionChipBtn
                type="button"
                $suggested={currentCard.recommendation === 'draft_reply'}
                onClick={() => openInlineDraft(currentCard)}
              >
                <Reply aria-hidden="true" />
                <span>{currentCard.existingDraft ? 'Review Draft' : 'Draft Reply'}</span>
                <KeyCap>R</KeyCap>
              </ActionChipBtn>

              <ActionChipBtn
                type="button"
                $suggested={currentCard.recommendation === 'send_task'}
                $confirmed={hasTaskProposal}
                onClick={() => triggerTaskProposal(currentCard)}
              >
                {hasTaskProposal ? <Check aria-hidden="true" /> : <ListTodo aria-hidden="true" />}
                <span>{hasTaskProposal ? 'Proposed to PureTasks' : 'Send to PureTasks'}</span>
                <KeyCap>T</KeyCap>
              </ActionChipBtn>

              <ActionChipBtn
                type="button"
                data-action-span-mobile=""
                $suggested={currentCard.recommendation === 'send_calendar'}
                $confirmed={hasCalendarProposal}
                onClick={() => triggerCalendarProposal(currentCard)}
              >
                {hasCalendarProposal ? (
                  <Check aria-hidden="true" />
                ) : (
                  <CalendarPlus aria-hidden="true" />
                )}
                <span>
                  {hasCalendarProposal ? 'Proposed to PureCalendar' : 'Send to PureCalendar'}
                </span>
                <KeyCap>C</KeyCap>
              </ActionChipBtn>

              <NavSpacer />

              <NavStepGroup>
                <TopBtn
                  type="button"
                  disabled={clampedIndex === 0 && reviewedThreadIds.length === 0}
                  aria-label="Previous card"
                  onClick={handleStepBack}
                >
                  <ChevronLeft size={15} aria-hidden="true" />
                </TopBtn>
                <TopBtn
                  type="button"
                  disabled={!currentCard}
                  aria-label="Skip to next card"
                  onClick={handleSkipCurrent}
                >
                  <span>Skip</span>
                  <ChevronRight size={15} aria-hidden="true" />
                </TopBtn>
              </NavStepGroup>
            </ActionChipBar>
          </DeckCard>
        )}

        {emittedProposals.length > 0 && (
          <ProposalOutboxList aria-label="Local cross-app proposal outbox">
            <ProposalOutboxHeading>
              Local Cross-App Proposal Outbox ({emittedProposals.length})
            </ProposalOutboxHeading>
            {emittedProposals.slice(0, 4).map(prop => (
              <ProposalOutboxRow key={prop.id}>
                <ProposalText>
                  <ProposalAppTag>
                    {prop.kind === 'puretasks' ? 'PureTasks' : 'PureCalendar'}
                  </ProposalAppTag>
                  <ProposalTitle>{prop.title}</ProposalTitle>
                  <ProposalMeta>
                    {prop.kind === 'puretasks'
                      ? `Due: ${prop.dueHint} · ${prop.priority}`
                      : `${prop.proposedDurationMin}m · ${prop.timeHint}`}
                  </ProposalMeta>
                </ProposalText>
                <InlineUndoLink
                  type="button"
                  aria-label={`Undo proposal ${prop.title}`}
                  onClick={() => onUndoProposal(prop.id)}
                >
                  Undo
                </InlineUndoLink>
              </ProposalOutboxRow>
            ))}
          </ProposalOutboxList>
        )}
      </Stage>

      <OutboxStrip>
        <StatPills>
          <StatPill>{sessionStats.archived} archived</StatPill>
          <StatPill>{sessionStats.deferred} deferred</StatPill>
          <StatPill>{sessionStats.drafts} drafts</StatPill>
          <StatPill>{sessionStats.tasks} PureTasks</StatPill>
          <StatPill>{sessionStats.calendar} PureCalendar</StatPill>
        </StatPills>
        <KeyLegend>
          Keys: E Archive · H Defer · R Draft · T PureTasks · C PureCalendar · Z Undo
        </KeyLegend>
      </OutboxStrip>
    </Overlay>
  )
}
