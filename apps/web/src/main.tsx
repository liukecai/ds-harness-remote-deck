import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { DeckEngine } from './lib/engine'
import { installIosStandaloneInsets } from './lib/ios-standalone'
import { pwa } from './lib/pwa'
import { EngineProvider } from './store'
import './styles.css'

// Runs before the first render so an iOS home-screen launch never paints the
// topbar under the status bar while `env()` is still reporting 0.
installIosStandaloneInsets()
pwa.init()

const engine = new DeckEngine()
const root = document.getElementById('root')
if (root === null) throw new Error('Root element missing')

createRoot(root).render(
  <StrictMode>
    <EngineProvider engine={engine}>
      <App />
    </EngineProvider>
  </StrictMode>,
)
