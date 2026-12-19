import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App.tsx'

const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000

registerSW({
  immediate: true,
  onRegisteredSW(swUrl, registration) {
    if (!registration) return
    // 옛 서비스워커가 /engine/?replay=… 링크에 로스터 앱을 띄운 경우: 새 워커를 바로 받아 오면 autoUpdate가 새로 고쳐 시뮬레이터로 연다
    if (/\/engine(\/(index\.html)?)?$/.test(location.pathname)) void registration.update()
    setInterval(async () => {
      if (registration.installing || !navigator.onLine) return
      const resp = await fetch(swUrl, { cache: 'no-store' })
      if (resp.status === 200) await registration.update()
    }, UPDATE_CHECK_INTERVAL_MS)
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
