import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { installBrowserApi } from './browser-api'
import './styles.css'

// В браузерной версии (Node-сервер + Edge) preload отсутствует — ставим
// fetch/SSE-реализацию window.api. В Electron остаётся preload API.
installBrowserApi()

const container = document.getElementById('root')
if (!container) {
  throw new Error('Не найден корневой элемент приложения (#root)')
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>
)
