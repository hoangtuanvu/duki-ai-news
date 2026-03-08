import { createRoot } from 'react-dom/client'
import App from './app/App'
import './lib/i18n'
import './styles/index.css'

createRoot(document.getElementById('root')!).render(<App />)
