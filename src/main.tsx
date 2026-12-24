import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import GameOverlay from './GameOverlay'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {window.gamePanel ? <GameOverlay /> : <App />}
  </StrictMode>,
)
