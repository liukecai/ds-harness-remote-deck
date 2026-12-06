import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { DeckEngine } from './lib/engine'
import { EngineProvider } from './store'
import './styles.css'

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
