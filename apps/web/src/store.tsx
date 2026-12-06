import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import type { DeckEngine } from './lib/engine'
import type { DeckState } from './lib/types'

const EngineContext = createContext<DeckEngine | null>(null)

export function EngineProvider({ engine, children }: { engine: DeckEngine; children: ReactNode }) {
  return <EngineContext.Provider value={engine}>{children}</EngineContext.Provider>
}

export function useEngine(): DeckEngine {
  const engine = useContext(EngineContext)
  if (engine === null) throw new Error('DeckEngine is missing from the component tree.')
  return engine
}

export function useDeck(): DeckState {
  const engine = useEngine()
  return useSyncExternalStore(engine.subscribe, engine.getState, engine.getState)
}
