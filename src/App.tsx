import { TopToastHost } from './components/TopToast'
import type { RaceData } from './types'
import { terran } from './data/terran'
import { zerg } from './data/zerg'
import { protoss } from './data/protoss'
import { RosterProvider } from './roster/RosterContext'
import { RosterBuilderPage } from './roster/RosterBuilderPage'
import { GameRecordsProvider } from './roster/gameRecords'
import { OwnedModelsProvider } from './roster/ownedModelsStore'
import { OwnedModelsLinkImport } from './roster/components/OwnedModelsLink'
import { LangProvider } from './LangContext'
import { AuthProvider } from './AuthContext'
import { LangToggleBar } from './components/LangToggleBar'
import './components/card/card.css'

const RACES: RaceData[] = [terran, zerg, protoss]

function App() {
  return (
    <LangProvider>
      <AuthProvider>
        <RosterProvider>
          <GameRecordsProvider>
            <OwnedModelsProvider>
              <RosterBuilderPage races={RACES} />
              <OwnedModelsLinkImport />
            </OwnedModelsProvider>
          </GameRecordsProvider>
        </RosterProvider>
      </AuthProvider>
      <LangToggleBar />
      <TopToastHost />
    </LangProvider>
  )
}

export default App
