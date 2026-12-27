import '@fontsource-variable/bricolage-grotesque/index.css'
import './assets/main.css'
import { createRoot } from 'react-dom/client'
import App from './App'

// Dateien, die neben dem Editor landen, sollen das Fenster nicht verlassen.
window.addEventListener('dragover', (event) => event.preventDefault())
window.addEventListener('drop', (event) => event.preventDefault())

createRoot(document.getElementById('root')!).render(<App />)
