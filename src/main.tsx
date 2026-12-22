import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerAppSW } from './pwaUpdate'
import './index.css'
import App from './App.tsx'

registerAppSW()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
