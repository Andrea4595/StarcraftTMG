import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import '../roster/roster.css'
import '../components/card/card.css'
import './simulator.css'
import { LangProvider } from '../LangContext'
import { AuthProvider } from '../AuthContext'
import { TopToastHost } from '../components/TopToast'
import { SimulatorApp } from './SimulatorApp'
import { registerAppSW } from '../pwaUpdate'
import { followThemeChanges } from '../theme'

registerAppSW()

// 로스터 앱에서 고른 화면 테마를 따른다(첫 적용은 engine/index.html 머리 스크립트)
followThemeChanges()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LangProvider storageKey="tmg-sim-lang">
      <AuthProvider>
        <SimulatorApp />
        <TopToastHost />
      </AuthProvider>
    </LangProvider>
  </StrictMode>,
)
