import { useEffect, useRef, useState } from 'react'
import {
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import styled, { css } from 'styled-components'
import {
  addCustomSplitTab,
  addVipEntry,
  removeCustomSplitTab,
  removeVipEntry,
  type SplitInboxConfig,
  type SplitTabCounts,
  type SplitTabDefinition,
  type SplitTabId,
} from '../lib/splitInbox'
import { useOutsideClose } from './useOutsideClose'

export interface SplitInboxBarProps {
  tabs: readonly SplitTabDefinition[]
  activeTabId: SplitTabId
  counts: Readonly<Record<string, SplitTabCounts>>
  config: SplitInboxConfig
  storeVipSenders?: readonly string[]
  morningTriageCount: number
  onSelectTab: (tabId: SplitTabId) => void
  onUpdateConfig: (next: SplitInboxConfig) => void
  onOpenMorningTriage: () => void
}

/**
 * Phone rules apply at ≤768px and whenever PureMailShell stamps the phone chrome
 * (`?embed=mobile` in a frame wider than 768px), so both paths get 44px targets.
 */
const onPhone = (rules: string) => css`
  @media (max-width: 768px) {
    ${rules}
  }
  [data-app='mail'][data-mobile-chrome] & {
    ${rules}
  }
`

/** 12px/500 control type, the platform sans. */
const controlType = css`
  font-family: var(--platform-typography-font-family, sans-serif);
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0;
  line-height: 1;
`

const BarShell = styled.div`
  /* Surfaces the bar and its popover draw on. Light and Dark read the neutral
     sheet; Sepia takes the palette's warm paper and derives its hairlines and
     hover from ink over that paper, so no cool grey shows through. */
  --split-sheet: var(--n-sheet);
  --split-panel: var(--n-panel);
  --split-hover: var(--n-hover);
  --split-line: var(--n-line);
  --split-fence: var(--n-fence);

  [data-platform-surface-palette='sepia'] & {
    --split-sheet: var(--ps-surface, var(--n-sheet));
    --split-panel: color-mix(in srgb, var(--n-ink) 3%, var(--split-sheet));
    --split-hover: color-mix(in srgb, var(--n-ink) 6%, var(--split-sheet));
    --split-line: color-mix(in srgb, var(--n-ink) 20%, var(--split-sheet));
    --split-fence: color-mix(in srgb, var(--n-ink) 10%, var(--split-sheet));
  }

  position: relative;
  box-sizing: border-box;
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
  height: 36px;
  padding: 0 8px 0 4px;
  border-bottom: 1px solid var(--split-line);
  background: var(--split-sheet);
  color: var(--n-ink);
  font-family: var(--platform-typography-font-family, sans-serif);

  ${onPhone(`
    height: auto;
    min-height: 44px;
    padding: 0 4px;
    gap: 2px;
  `)}
`

const TabsScroller = styled.div`
  display: flex;
  flex: 1 1 0;
  min-width: 0;
  align-items: stretch;
  gap: 0;
  height: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  overscroll-behavior-x: contain;
  scroll-padding-inline: 4px;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;

  &::-webkit-scrollbar {
    display: none;
  }
`

/**
 * One weight for every tab, chosen or not: switching tabs changes ground and
 * colour only, so no label ever reflows its neighbours.
 */
const SplitTabButton = styled.button<{ $active: boolean }>`
  ${controlType}
  position: relative;
  box-sizing: border-box;
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
  height: 100%;
  min-height: 0;
  padding: 0 10px;
  border: 0;
  border-radius: 0;
  background: ${({ $active }) => ($active ? 'var(--p-chosen)' : 'transparent')};
  box-shadow: ${({ $active }) =>
    $active ? 'inset 0 -2px 0 0 var(--p-text), var(--p-chosen-edge)' : 'none'};
  color: ${({ $active }) => ($active ? 'var(--n-ink)' : 'var(--n-soft)')};
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.1s ease, color 0.1s ease;

  &:hover {
    background: ${({ $active }) => ($active ? 'var(--p-chosen)' : 'var(--split-hover)')};
    color: var(--n-ink);
  }

  &:focus-visible {
    outline: 2px solid var(--p-text);
    outline-offset: -2px;
  }

  ${onPhone(`
    min-height: 44px;
    padding: 0 12px;
    font-size: 13px;
  `)}
`

const TabLabel = styled.span`
  /* The label keeps its line-box whatever the count beside it does. */
  line-height: 16px;
`

const TabCountGroup = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  line-height: 1;
`

const UnreadPill = styled.span<{ $active: boolean }>`
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 16px;
  padding: 0 4px;
  border: 1px solid ${({ $active }) => ($active ? 'var(--p-text)' : 'var(--split-line)')};
  border-radius: 0;
  background: ${({ $active }) => ($active ? 'var(--p-text)' : 'var(--split-sheet)')};
  color: ${({ $active }) => ($active ? 'var(--p-on-text)' : 'var(--n-ink)')};
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
`

const TotalCount = styled.span`
  color: var(--n-faint);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
`

const ActionsCluster = styled.div`
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;

  ${onPhone(`
    gap: 2px;
  `)}
`

const ShortcutHint = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--n-faint);
  white-space: nowrap;

  @media (max-width: 1080px) {
    display: none;
  }
  [data-app='mail'][data-mobile-chrome] & {
    display: none;
  }
`

const KbdTag = styled.kbd`
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border: 1px solid var(--n-btn-line);
  border-radius: 0;
  background: var(--split-panel);
  color: var(--n-soft);
  font-family: var(--platform-typography-font-family, sans-serif);
  font-size: 10px;
  font-weight: 500;
  line-height: 1;
`

/** The bar's one way into the deck: an accent hairline, not a solid block, so it
    stays quieter than the list it sits over. Its count is the solid mark. */
const TriageLaunchBtn = styled.button`
  ${controlType}
  box-sizing: border-box;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 24px;
  min-height: 0;
  padding: 0 4px 0 8px;
  border: 1px solid var(--p-text);
  border-radius: 0;
  background: var(--split-sheet);
  color: var(--n-ink);
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.1s ease;

  &:hover {
    background: var(--p-chosen);
  }

  &:active {
    background: var(--p-chosen);
    box-shadow: var(--p-chosen-edge);
  }

  &:focus-visible {
    outline: 2px solid var(--p-text);
    outline-offset: 1px;
  }

  & > svg {
    width: 13px;
    height: 13px;
    flex: none;
    color: var(--p-text);
  }

  ${onPhone(`
    min-width: 44px;
    min-height: 44px;
    height: 44px;
    padding: 0 10px;
    border-color: transparent;
    background: transparent;
  `)}
`

const TriageCountBadge = styled.span`
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 16px;
  padding: 0 4px;
  border-radius: 0;
  background: var(--p-text);
  color: var(--p-on-text);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  line-height: 1;
`

const CustomizeBtn = styled.button<{ $open: boolean }>`
  ${controlType}
  box-sizing: border-box;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 24px;
  min-height: 0;
  padding: 0 8px;
  border: 1px solid ${({ $open }) => ($open ? 'var(--p-text)' : 'var(--n-btn-line)')};
  border-radius: 0;
  background: ${({ $open }) => ($open ? 'var(--p-chosen)' : 'var(--split-sheet)')};
  box-shadow: ${({ $open }) => ($open ? 'var(--p-chosen-edge)' : 'none')};
  color: ${({ $open }) => ($open ? 'var(--n-ink)' : 'var(--n-soft)')};
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.1s ease, color 0.1s ease;

  &:hover {
    background: ${({ $open }) => ($open ? 'var(--p-chosen)' : 'var(--split-hover)')};
    color: var(--n-ink);
  }

  &:focus-visible {
    outline: 2px solid var(--p-text);
    outline-offset: 1px;
  }

  & > svg {
    width: 13px;
    height: 13px;
    flex: none;
  }

  ${onPhone(`
    min-width: 44px;
    min-height: 44px;
    height: 44px;
    padding: 0 10px;

    &[aria-expanded='false'] {
      border-color: transparent;
      background: transparent;
    }
  `)}
`

/** Word labels on the bar's two actions: icons alone on a phone. */
const ActionLabel = styled.span`
  @media (max-width: 640px) {
    display: none;
  }
  [data-app='mail'][data-mobile-chrome] & {
    display: none;
  }
`

const PopoverPanel = styled.div`
  position: absolute;
  top: calc(100% + 1px);
  right: 8px;
  z-index: var(--platform-z-index-zi-app-menus, 120);
  box-sizing: border-box;
  width: min(380px, calc(100vw - 16px));
  max-height: min(72vh, 520px);
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--split-line);
  border-radius: 0;
  background: var(--split-sheet);
  color: var(--n-ink);
  box-shadow: var(--platform-shadow-md, none);

  ${onPhone(`
    left: 4px;
    right: 4px;
    width: auto;
    max-height: min(72dvh, 560px);
  `)}
`

const PopoverHeader = styled.div`
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 36px;
  padding: 0 4px 0 12px;
  border-bottom: 1px solid var(--split-line);
  background: var(--split-panel);
`

const PopoverTitle = styled.h3`
  margin: 0;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--n-soft);
`

const PopoverCloseBtn = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  min-height: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--n-soft);
  cursor: pointer;

  &:hover {
    color: var(--n-ink);
    background: var(--split-hover);
  }

  &:focus-visible {
    outline: 2px solid var(--p-text);
    outline-offset: -2px;
  }

  ${onPhone(`
    width: 44px;
    height: 44px;
  `)}
`

const PopoverBody = styled.div`
  display: grid;
  gap: 16px;
  padding: 12px;
`

const SectionBlock = styled.section`
  display: grid;
  gap: 8px;
  min-width: 0;
`

const SectionHeading = styled.div`
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--n-soft);
`

const HelpNote = styled.p`
  margin: 0;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.45;
  color: var(--n-faint);
`

const InlineFormRow = styled.div`
  display: flex;
  gap: 6px;
  min-width: 0;
`

const TextInput = styled.input`
  flex: 1 1 0;
  box-sizing: border-box;
  min-width: 0;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--n-btn-line);
  border-radius: 0;
  background: var(--split-sheet);
  color: var(--n-ink);
  font-family: var(--platform-typography-font-family, sans-serif);
  font-size: 12.5px;
  font-weight: 400;

  &::placeholder {
    color: var(--n-faint);
  }

  &:focus {
    outline: 1px solid var(--p-text);
    outline-offset: -1px;
    border-color: var(--p-text);
  }

  ${onPhone(`
    height: 44px;
    font-size: 16px;
  `)}
`

const SmallActionBtn = styled.button<{ $primary?: boolean }>`
  ${controlType}
  box-sizing: border-box;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  min-height: 0;
  padding: 0 10px;
  border: 1px solid ${({ $primary }) => ($primary ? 'var(--p-text)' : 'var(--n-btn-line)')};
  border-radius: 0;
  background: ${({ $primary }) => ($primary ? 'var(--p-text)' : 'var(--split-sheet)')};
  color: ${({ $primary }) => ($primary ? 'var(--p-on-text)' : 'var(--n-ink)')};
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: ${({ $primary }) => ($primary ? 'var(--p-deep)' : 'var(--n-btn-foot)')};
    background: ${({ $primary }) => ($primary ? 'var(--p-deep)' : 'var(--split-hover)')};
  }

  &:focus-visible {
    outline: 2px solid var(--p-text);
    outline-offset: 1px;
  }

  &:disabled {
    border-color: var(--split-fence);
    background: var(--split-panel);
    color: var(--n-faint);
    cursor: default;
  }

  ${onPhone(`
    min-width: 44px;
    height: 44px;
    padding: 0 12px;
    font-size: 13px;
  `)}
`

const ChipList = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
`

const RuleChip = styled.span`
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  min-height: 24px;
  padding: 0 8px;
  border: 1px solid var(--split-line);
  border-radius: 0;
  background: var(--split-panel);
  color: var(--n-ink);
  font-size: 12px;
  font-weight: 500;
  overflow-wrap: anywhere;

  ${onPhone(`
    min-height: 36px;
    font-size: 13px;
  `)}
`

const ChipRemoveBtn = styled.button`
  position: relative;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  min-height: 0;
  margin-right: -6px;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--n-faint);
  cursor: pointer;

  &:hover {
    color: var(--n-ink);
    background: var(--split-hover);
  }

  &:focus-visible {
    outline: 2px solid var(--p-text);
    outline-offset: -2px;
  }

  ${onPhone(`
    width: 36px;
    height: 34px;
  `)}
`

const CustomTabRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  padding: 6px 6px 6px 10px;
  border: 1px solid var(--split-fence);
  border-radius: 0;
  background: var(--split-panel);
`

const CustomTabInfo = styled.div`
  min-width: 0;
  display: grid;
  gap: 2px;
`

const CustomTabName = styled.div`
  font-size: 13px;
  font-weight: 600;
  color: var(--n-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const CustomTabMeta = styled.div`
  font-size: 11px;
  font-weight: 400;
  color: var(--n-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const FormGrid = styled.div`
  display: grid;
  gap: 6px;
  min-width: 0;
`

const ValidationError = styled.div`
  padding: 6px 8px;
  border: 1px solid var(--p-failed-text);
  border-radius: 0;
  background: var(--split-sheet);
  color: var(--p-failed-text);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.4;
`

function splitCsv(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map(item => item.trim())
    .filter(Boolean)
}

export function SplitInboxBar({
  tabs,
  activeTabId,
  counts,
  config,
  storeVipSenders = [],
  morningTriageCount,
  onSelectTab,
  onUpdateConfig,
  onOpenMorningTriage,
}: SplitInboxBarProps): React.ReactElement {
  const [customizeOpen, setCustomizeOpen] = useState(false)
  const [vipDraft, setVipDraft] = useState('')
  const [tabLabel, setTabLabel] = useState('')
  const [tabSendersOrDomains, setTabSendersOrDomains] = useState('')
  const [tabKeywords, setTabKeywords] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const tabListRef = useRef<HTMLDivElement>(null)
  useOutsideClose(barRef, customizeOpen, () => setCustomizeOpen(false))

  useEffect(() => {
    const activeButton = tabListRef.current?.querySelector<HTMLButtonElement>(
      `[data-split-tab="${CSS.escape ? CSS.escape(activeTabId) : activeTabId}"]`,
    )
    activeButton?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [activeTabId])

  const handleTabListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (tabs.length === 0) return
    const currentIndex = Math.max(
      0,
      tabs.findIndex(tab => tab.id === activeTabId),
    )
    let nextIndex: number | null = null
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % tabs.length
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = tabs.length - 1
    }
    if (nextIndex === null) return
    event.preventDefault()
    const nextTab = tabs[nextIndex]!
    onSelectTab(nextTab.id)
    window.requestAnimationFrame(() => {
      const btn = tabListRef.current?.querySelector<HTMLButtonElement>(
        `[data-split-tab="${CSS.escape ? CSS.escape(nextTab.id) : nextTab.id}"]`,
      )
      btn?.focus()
    })
  }

  const handleAddVip = (): void => {
    const trimmed = vipDraft.trim()
    if (!trimmed) return
    const next = addVipEntry(config, trimmed)
    if (
      next.vipSenders.length === config.vipSenders.length &&
      next.vipDomains.length === config.vipDomains.length
    ) {
      setFormError('Enter an email address (name@domain.com) or domain (@domain.com).')
      return
    }
    setFormError(null)
    onUpdateConfig(next)
    setVipDraft('')
  }

  const handleCreateCustomTab = (): void => {
    const tokens = splitCsv(tabSendersOrDomains)
    const senders = tokens.filter(t => t.includes('@') && !t.startsWith('@'))
    const domains = tokens
      .filter(t => t.startsWith('@') || (!t.includes('@') && t.includes('.')))
      .map(t => t.replace(/^@+/, ''))
    const keywords = splitCsv(tabKeywords)
    const result = addCustomSplitTab(config, {
      label: tabLabel,
      senders,
      domains,
      keywords,
    })
    if (!result) {
      setFormError('Provide a tab name and at least one sender, domain, or keyword.')
      return
    }
    setFormError(null)
    onUpdateConfig(result.config)
    onSelectTab(result.tab.id)
    setTabLabel('')
    setTabSendersOrDomains('')
    setTabKeywords('')
  }

  return (
    <BarShell ref={barRef} data-split-inbox-bar="">
      <TabsScroller
        ref={tabListRef}
        role="tablist"
        aria-label="Local split inbox tabs"
        onKeyDown={handleTabListKeyDown}
      >
        {tabs.map(tab => {
          const active = activeTabId === tab.id
          const stat = counts[tab.id] ?? { total: 0, unread: 0 }
          return (
            <SplitTabButton
              key={tab.id}
              type="button"
              role="tab"
              tabIndex={active ? 0 : -1}
              aria-selected={active}
              data-split-tab={tab.id}
              title={`${tab.label} — ${tab.description} (${stat.unread} unread of ${stat.total})`}
              $active={active}
              onClick={() => onSelectTab(tab.id)}
            >
              <TabLabel>{tab.label}</TabLabel>
              {(stat.unread > 0 || stat.total > 0) && (
                <TabCountGroup aria-label={`${stat.unread} unread of ${stat.total} threads`}>
                  {stat.unread > 0 && (
                    <UnreadPill $active={active}>{stat.unread}</UnreadPill>
                  )}
                  <TotalCount>
                    {stat.unread > 0 ? `/ ${stat.total}` : stat.total}
                  </TotalCount>
                </TabCountGroup>
              )}
            </SplitTabButton>
          )
        })}
      </TabsScroller>

      <ActionsCluster>
        <ShortcutHint title="Use [ and ] to switch split tabs">
          <KbdTag>[</KbdTag>
          <KbdTag>]</KbdTag>
        </ShortcutHint>
        <TriageLaunchBtn
          type="button"
          data-morning-triage-launch=""
          aria-label={`Open 2-Min Morning Triage (${morningTriageCount} cards)`}
          title="Open 2-Min Morning Triage Proposal Deck"
          onClick={onOpenMorningTriage}
        >
          <Sparkles aria-hidden="true" />
          <ActionLabel data-split-action-label="">Morning Triage</ActionLabel>
          {morningTriageCount > 0 && (
            <TriageCountBadge>{morningTriageCount}</TriageCountBadge>
          )}
        </TriageLaunchBtn>
        <CustomizeBtn
          type="button"
          $open={customizeOpen}
          aria-expanded={customizeOpen}
          aria-haspopup="dialog"
          aria-label="Customize local split inbox rules"
          title="Customize VIPs & local split tabs"
          data-split-customize=""
          onClick={() => {
            setFormError(null)
            setCustomizeOpen(open => !open)
          }}
        >
          <SlidersHorizontal aria-hidden="true" />
          <ActionLabel data-split-action-label="">Splits</ActionLabel>
        </CustomizeBtn>
      </ActionsCluster>

      {customizeOpen && (
        <PopoverPanel role="dialog" aria-label="Customize local split inbox">
          <PopoverHeader>
            <PopoverTitle>Local Split Inbox Rules</PopoverTitle>
            <PopoverCloseBtn
              type="button"
              aria-label="Close split inbox customization"
              onClick={() => setCustomizeOpen(false)}
            >
              <X size={15} aria-hidden="true" />
            </PopoverCloseBtn>
          </PopoverHeader>
          <PopoverBody>
            <HelpNote>
              100% local deterministic rules saved in this browser. Nothing leaves your device.
            </HelpNote>

            {formError && <ValidationError role="alert">{formError}</ValidationError>}

            <SectionBlock>
              <SectionHeading>VIP Senders &amp; Domains</SectionHeading>
              <InlineFormRow>
                <TextInput
                  type="text"
                  aria-label="Add VIP sender or domain"
                  placeholder="ceo@acme.com or @board.org"
                  value={vipDraft}
                  onChange={e => setVipDraft(e.currentTarget.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleAddVip()
                    }
                  }}
                />
                <SmallActionBtn type="button" $primary onClick={handleAddVip}>
                  <Plus size={13} aria-hidden="true" />
                  Add VIP
                </SmallActionBtn>
              </InlineFormRow>

              <ChipList>
                {storeVipSenders.map(sender => (
                  <RuleChip key={`store-vip-${sender}`} title="Account VIP sender">
                    {sender}
                  </RuleChip>
                ))}
                {config.vipSenders.map(sender => (
                  <RuleChip key={`vip-sender-${sender}`}>
                    {sender}
                    <ChipRemoveBtn
                      type="button"
                      aria-label={`Remove VIP ${sender}`}
                      onClick={() => onUpdateConfig(removeVipEntry(config, sender))}
                    >
                      <X size={12} aria-hidden="true" />
                    </ChipRemoveBtn>
                  </RuleChip>
                ))}
                {config.vipDomains.map(domain => (
                  <RuleChip key={`vip-domain-${domain}`}>
                    @{domain}
                    <ChipRemoveBtn
                      type="button"
                      aria-label={`Remove VIP domain ${domain}`}
                      onClick={() => onUpdateConfig(removeVipEntry(config, domain))}
                    >
                      <X size={12} aria-hidden="true" />
                    </ChipRemoveBtn>
                  </RuleChip>
                ))}
                {storeVipSenders.length === 0 &&
                  config.vipSenders.length === 0 &&
                  config.vipDomains.length === 0 && (
                    <HelpNote>No custom VIPs added yet.</HelpNote>
                  )}
              </ChipList>
            </SectionBlock>

            <SectionBlock>
              <SectionHeading>Add Custom Local Split Tab</SectionHeading>
              <FormGrid>
                <TextInput
                  type="text"
                  aria-label="Custom split tab name"
                  placeholder="Tab name (e.g. Grants, Legal, Clients)"
                  value={tabLabel}
                  onChange={e => setTabLabel(e.currentTarget.value)}
                />
                <TextInput
                  type="text"
                  aria-label="Custom split senders or domains"
                  placeholder="Senders or domains (e.g. roger@example.com, @legal.org)"
                  value={tabSendersOrDomains}
                  onChange={e => setTabSendersOrDomains(e.currentTarget.value)}
                />
                <InlineFormRow>
                  <TextInput
                    type="text"
                    aria-label="Custom split keywords"
                    placeholder="Keywords (e.g. contract, renewal, grant)"
                    value={tabKeywords}
                    onChange={e => setTabKeywords(e.currentTarget.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        handleCreateCustomTab()
                      }
                    }}
                  />
                  <SmallActionBtn type="button" $primary onClick={handleCreateCustomTab}>
                    <Plus size={13} aria-hidden="true" />
                    Add Tab
                  </SmallActionBtn>
                </InlineFormRow>
              </FormGrid>

              {config.customTabs.length > 0 && (
                <FormGrid>
                  {config.customTabs.map(tab => (
                    <CustomTabRow key={tab.id}>
                      <CustomTabInfo>
                        <CustomTabName>{tab.label}</CustomTabName>
                        <CustomTabMeta>
                          {[
                            ...tab.senders,
                            ...tab.domains.map(d => `@${d}`),
                            ...tab.keywords.map(k => `"${k}"`),
                          ].join(' · ')}
                        </CustomTabMeta>
                      </CustomTabInfo>
                      <SmallActionBtn
                        type="button"
                        aria-label={`Delete custom split tab ${tab.label}`}
                        onClick={() => {
                          if (activeTabId === tab.id) onSelectTab('all')
                          onUpdateConfig(removeCustomSplitTab(config, tab.id))
                        }}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </SmallActionBtn>
                    </CustomTabRow>
                  ))}
                </FormGrid>
              )}
            </SectionBlock>
          </PopoverBody>
        </PopoverPanel>
      )}
    </BarShell>
  )
}
