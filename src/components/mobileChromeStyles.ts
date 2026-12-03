import { createGlobalStyle } from 'styled-components'
import {
  ComposeBody,
  ComposeDockFooter,
  ComposeDockRow,
  ComposeDockSendLater,
  ComposeDockTitleHint,
  ComposeDockToolbar,
  ComposeDockWindow,
  ComposeHeader,
  ComposeMinimizedStrip,
  ComposeToolbar,
  ContentColumn,
  FilterChip,
  FilterChipRow,
  MailBodyRow,
  MailToast,
  MailTopBar,
  MessageBody,
  MessageStickyAnchor,
  NavDrawerBackdrop,
  NavRail,
  PaneScroll,
  ReaderCondensedSubject,
  ReaderScrollBody,
  ReaderToolbarSwap,
  ReaderToolbarSwapLayer,
  RowLabels,
  TopAccountChip,
  TopBarNavToggle,
  TopBarSpacer,
  TopSearchField,
  TopSearchPanel,
  TopSearchWrap,
} from './mailShellStyles'

/**
 * The phone chrome: `?embed=mobile` (PureMobile) or a ≤640px frame.
 *
 * PureMailShell stamps `data-mobile-chrome` on the mail frame whenever
 * useMobileChrome() says so, and App drops the shell's identity header at the
 * same moment — so everything here is ONE switch, keyed on one attribute,
 * layered over the existing ≤768px rules rather than rewriting them. Desktop
 * never matches it.
 *
 * Colours come only from theme tokens (--pure-chrome-*, --puremail-*,
 * --platform-colors-*), so Light, Dark and Sepia all hold.
 */
const S = "[data-app='mail'][data-mobile-chrome]"

/** Fields iOS would zoom into below 16px. */
const ZOOMABLE_FIELDS = `
  input:not([type='checkbox']):not([type='radio']):not([type='range']):not([type='file']):not([type='color']),
  textarea,
  select,
  [contenteditable]:not([contenteditable='false'])
`

export const MobileChromeStyle = createGlobalStyle`
  /* No layout shift when a classic scrollbar comes and goes. */
  html {
    scrollbar-gutter: stable;
  }

  /* 16px fields: iOS zooms the page into anything smaller on focus. Global
     (not frame-scoped) so portalled overlays — settings, menus — hold too. */
  @media (max-width: 640px) {
    html {
      max-width: 100%;
      overflow-x: hidden;
    }
    ${ZOOMABLE_FIELDS} {
      font-size: 16px !important;
    }
  }
  html[data-embed='mobile'] {
    max-width: 100%;
    overflow-x: hidden;
  }
  html[data-embed='mobile'] :is(${ZOOMABLE_FIELDS}) {
    font-size: 16px !important;
  }

  /* The toast is portalled to <body>, outside the frame that carries
     data-mobile-chrome, so it keys on the embed flag on <html> instead.
     (The ≤640px case lives on MailToast itself.) Centring with left: 50%
     capped its width at half the screen — a skinny column on a phone. */
  html[data-embed='mobile'] ${MailToast} {
    left: 12px;
    right: 12px;
    bottom: calc(12px + env(safe-area-inset-bottom, 0px));
    width: auto;
    max-width: calc(100vw - 24px);
    transform: none;
  }

  /* ── Width: nothing may push past a 390px screen. ───────────────────── */
  ${S},
  ${S} ${MailBodyRow},
  ${S} ${ContentColumn} {
    max-width: 100%;
    overflow-x: clip;
  }
  ${S} ${PaneScroll} {
    overflow-x: hidden;
  }

  /* ── Touch: every control a finger can hit is at least 44px. ────────── */
  /* :where() keeps the exclusions weightless, so the targeted rules below
     (search field, row checkboxes) override these without a fight. */
  ${S} :is(button, [role='button'], [role='tab'], [role='menuitem'], select):where(:not([data-chrome='list-row']):not([role='checkbox']):not([data-touch-exempt])) {
    min-height: 44px;
    min-width: 44px;
  }
  ${S} input:where(:not([type='checkbox']):not([type='radio']):not([type='file']):not([type='range'])) {
    min-height: 44px;
  }
  /* Toolbars grow to hold 44px controls instead of clipping them. */
  ${S} [data-chrome='toolbar'] {
    height: auto;
    min-height: 48px;
  }
  /* The 13px checkboxes keep their look; the hit area grows round them. */
  ${S} [role='checkbox'][data-row-check],
  ${S} [data-select-controls] > [role='checkbox'] {
    position: relative;
  }
  ${S} [role='checkbox'][data-row-check]::before,
  ${S} [data-select-controls] > [role='checkbox']::before {
    content: '';
    position: absolute;
    inset: -15px;
  }

  /* ── ONE bar of chrome, at most 48px. ───────────────────────────────── */
  ${S} ${MailTopBar} {
    box-sizing: border-box;
    height: 48px;
    max-height: 48px;
    gap: 2px;
    padding: 0 4px;
  }
  ${S} ${MailTopBar} [data-mobile-hide],
  ${S} ${MailTopBar} [data-narrow-hide] {
    display: none !important;
  }
  ${S} ${MailTopBar} ${TopBarSpacer} {
    display: none;
  }
  ${S} ${TopBarNavToggle} {
    display: inline-flex;
  }
  ${S} ${TopSearchWrap} {
    flex: 1 1 0;
    min-width: 0;
    max-width: none;
  }
  ${S} ${TopSearchField} {
    height: 40px;
    min-height: 0;
    padding: 0 10px;
  }
  ${S} ${TopSearchField} input {
    min-height: 0;
  }
  /* The ⌘K hint is a keyboard fact; a phone has no keyboard to hint at. */
  ${S} ${TopSearchField} > [data-chrome='meta'] {
    display: none;
  }
  /* Results span the screen, not the narrow field above them. */
  ${S} ${TopSearchPanel} {
    position: fixed;
    top: 50px;
    left: 4px;
    right: 4px;
    max-height: calc(100dvh - 60px);
  }
  ${S} ${TopAccountChip} {
    width: 44px;
    height: 44px;
    justify-content: center;
    padding: 0;
    border-color: transparent;
  }
  ${S} ${TopAccountChip} > span:not(:first-child),
  ${S} ${TopAccountChip} > svg {
    display: none;
  }

  /* The rail is a slide-over drawer whenever the phone chrome is on — also
     when PureMobile embeds Mail in a frame wider than 768px. */
  ${S} ${MailBodyRow} {
    overflow: hidden;
  }
  ${S} ${NavRail}${NavRail} {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 60;
    flex: none;
    width: min(304px, 86vw);
    max-width: 86vw;
    background:
      linear-gradient(var(--pure-chrome-sidebar), var(--pure-chrome-sidebar)),
      var(--platform-colors-surface, var(--platform-colors-bg, #ffffff));
    box-shadow: 0 18px 48px color-mix(in srgb, #0f172a 24%, transparent);
    overscroll-behavior: contain;
    transform: translateX(-100%);
    visibility: hidden;
    transition:
      transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1),
      visibility 0s linear 220ms;
  }
  ${S} ${NavRail}${NavRail}[data-mobile-open] {
    transform: none;
    visibility: visible;
    transition: transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  @media (prefers-reduced-motion: reduce) {
    ${S} ${NavRail}${NavRail},
    ${S} ${NavRail}${NavRail}[data-mobile-open] {
      transition: none;
    }
  }
  ${S} ${NavDrawerBackdrop} {
    position: absolute;
    inset: 0;
    z-index: 59;
    display: block;
    background: color-mix(in srgb, #0f172a 34%, transparent);
  }

  /* ── One refresh, and no bulk bar until something is selected. ──────── */
  ${S} [data-duplicate-refresh] {
    display: none !important;
  }
  /* Nothing selected: no header row at all — top bar, filter tabs, threads. */
  ${S} [data-has-selection='false'] {
    display: none;
  }
  ${S} [data-selection] {
    padding: 0 8px;
  }
  /* With a selection: the actions wrap onto a second row rather than
     running off the edge (an overflow scroller would clip their menus). */
  ${S} [data-selection='active'] {
    flex-wrap: wrap;
    row-gap: 0;
    column-gap: 0;
    padding: 2px 4px;
  }

  /* ── Filter tabs: tighter, with a fade and trailing room at the right
     edge so the last tab reads as "scroll for more", never as sliced. ─── */
  ${S} ${FilterChipRow} {
    /* Grow to hold the 44px tabs: a wide ?embed=mobile frame (>768px) keeps
       the row's desktop fixed height, which sliced the tabs vertically. */
    height: auto;
    min-height: 44px;
    gap: 0;
    padding: 0 4px;
    scroll-padding-inline: 4px;
    -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent);
    mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent);
  }
  /* Trailing room: the last tab can scroll fully clear of the fade. */
  ${S} ${FilterChipRow}::after {
    content: '';
    flex: none;
    width: 24px;
    height: 1px;
  }
  ${S} ${FilterChip} {
    padding: 0 9px;
  }

  /* ── The list: sender · time over subject, nothing hidden under a hover. */
  ${S} [data-row-star],
  ${S} [data-row-hover-actions] {
    display: none !important;
  }
  /* Hover/focus hid the time behind the triage icons; a tap must not. */
  ${S} [data-chrome='list-row'] [data-row-time] {
    opacity: 1 !important;
    min-width: 0;
  }
  ${S} [data-chrome='list-row'] ${RowLabels} {
    max-width: 40%;
  }

  /* ── Reading: a sticky 48px bar with a 44px way back, readable type. ─── */
  ${S} [data-reader-toolbar] {
    height: 48px;
    gap: 0;
    padding: 0 4px;
    background: var(--puremail-pane-header-bg, var(--pure-chrome-bar));
    /* Clip sideways only: the More menu still drops down out of the bar. */
    overflow-x: clip;
    overflow-y: visible;
  }
  /* The triage cluster (Snooze … File, More) is pinned and never shrinks, so
     File and More are always on screen at 390–450px. The flexible middle —
     the reply cluster — gives way instead: it shrinks to what is left and
     scrolls sideways inside itself. It holds no menus, so its scroller clips
     nothing; the bar keeps overflow visible for the File/More/Snooze menus. */
  ${S} [data-reader-toolbar] > * {
    flex: none;
  }
  ${S} [data-reader-toolbar] > ${ReaderToolbarSwap} {
    flex: 1 1 0;
    min-width: 0;
  }
  ${S} ${ReaderToolbarSwapLayer} {
    gap: 2px;
    overflow-x: auto;
    overflow-y: hidden;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }
  ${S} ${ReaderToolbarSwapLayer}::-webkit-scrollbar {
    display: none;
  }
  ${S} ${ReaderToolbarSwapLayer} > * {
    flex: none;
  }
  ${S} ${ReaderToolbarSwapLayer} > ${ReaderCondensedSubject} {
    flex: 1 1 auto;
    min-width: 64px;
  }
  /* Mark unread is the first item in More: on a phone the duplicate button
     goes, buying the reply cluster room. */
  ${S} [data-reader-toolbar] > [data-phone-in-more] {
    display: none;
  }
  ${S} ${MessageStickyAnchor} {
    top: 48px;
  }
  ${S} [data-reader-back] {
    min-width: 44px;
    height: 44px;
  }
  ${S} [data-reader-back] svg {
    width: 20px;
    height: 20px;
  }
  ${S} ${ReaderScrollBody} {
    padding: 16px 14px 28px;
  }
  ${S} ${MessageBody} {
    max-width: 100%;
    font-size: 16px;
    line-height: 1.6;
    overflow-wrap: anywhere;
    /* A designed mail wider than the phone scrolls inside itself, never the page. */
    overflow-x: auto;
  }
  ${S} ${MessageBody} :is(img, video) {
    max-width: 100%;
    height: auto;
  }

  /* ── Compose: full-screen, and every control row wraps. ─────────────── */
  ${S} ${ComposeDockWindow}[data-dock-floating] {
    inset: 0;
    width: 100%;
    height: 100%;
    border: 0;
    box-shadow: none;
  }
  ${S} ${ComposeHeader} {
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px 12px;
  }
  ${S} ${ComposeBody} {
    gap: 10px;
    padding: 12px;
  }
  ${S} ${ComposeToolbar},
  ${S} ${ComposeDockToolbar},
  ${S} ${ComposeDockFooter} {
    flex-wrap: wrap;
    row-gap: 0;
    overflow: visible;
  }
  ${S} ${ComposeDockFooter} {
    gap: 2px;
    padding: 6px 8px calc(8px + env(safe-area-inset-bottom, 0px));
  }
  ${S} ${ComposeDockFooter} [data-chrome='meta'],
  ${S} ${ComposeDockTitleHint} {
    display: none;
  }
  ${S} ${ComposeDockSendLater} {
    width: 44px;
  }
  ${S} ${ComposeDockRow} {
    min-height: 44px;
    padding: 0 12px;
  }
  ${S} ${ComposeMinimizedStrip} {
    left: 0;
    right: 0;
    width: auto;
  }

  /* ── Local Split Inbox Tabs: zero overflow, 44px touch targets on phone. ─
     The bar clips sideways only, so the customise popover still drops down
     below it; the tabs scroll inside their own strip with the same fade and
     trailing room as the filter tabs above. */
  ${S} [data-split-inbox-bar] {
    box-sizing: border-box;
    max-width: 100%;
    height: auto;
    min-height: 44px;
    gap: 2px;
    padding: 0 4px;
    overflow-x: clip;
    overflow-y: visible;
  }
  ${S} [data-split-inbox-bar] [role='tablist'] {
    min-width: 0;
    scroll-padding-inline: 4px;
    -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 20px), transparent);
    mask-image: linear-gradient(to right, #000 calc(100% - 20px), transparent);
  }
  ${S} [data-split-inbox-bar] [role='tablist']::after {
    content: '';
    flex: none;
    width: 20px;
    height: 1px;
  }
  /* Every tab one weight, so switching never reflows its neighbours. */
  ${S} [data-split-inbox-bar] [role='tab'] {
    min-height: 44px;
    font-weight: 500;
  }
  /* Icons alone on the two bar actions; a phone has no [ ] keys to hint at. */
  ${S} [data-split-inbox-bar] [data-split-action-label],
  ${S} [data-split-inbox-bar] kbd {
    display: none;
  }
  ${S} [data-split-inbox-bar] :is([data-morning-triage-launch], [data-split-customize]) {
    min-width: 44px;
    min-height: 44px;
    padding: 0 10px;
  }
  /* The customise popover spans the screen, inset 4px, and scrolls inside. */
  ${S} [data-split-inbox-bar] > [role='dialog'] {
    left: 4px;
    right: 4px;
    width: auto;
    max-width: none;
    max-height: min(72dvh, 560px);
  }

  /* ── Morning Triage Deck: full-screen sheet, never wider than the phone. ─ */
  ${S} [data-morning-triage] {
    max-width: 100vw;
    overflow-x: hidden;
  }
  ${S} [data-morning-triage] kbd {
    display: none;
  }
  ${S} [data-morning-triage] [role='toolbar'] > * {
    min-width: 0;
  }
  ${S} [data-morning-triage] [role='menu'] {
    max-width: calc(100vw - 24px);
  }
`
