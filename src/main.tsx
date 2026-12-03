import './heldInRoom'
import { createRoot } from 'react-dom/client'
import { bridge } from '@purescience/platform-ui/bridge/client'
import { App } from './App'
import { installMailAppearance } from './lib/mailAppearance'
import { MailStyles } from './ui/styles'
import { guardDevelopmentTiming } from './lib/developmentTiming'
import { applyMobileEmbedMarker } from './lib/mobileEmbed'

if (import.meta.env.DEV) {
  const restore = guardDevelopmentTiming(performance)
  import.meta.hot?.dispose(restore)
}

bridge.deferViewportReady()

// ?embed=mobile → data-embed="mobile" on <html> before the first paint, so
// the single-bar phone chrome never flashes the desktop stack first.
applyMobileEmbedMarker()

installMailAppearance()

createRoot(document.getElementById('root')!).render(
  <>
    <MailStyles />
    <App />
  </>,
)
