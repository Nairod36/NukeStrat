import '@fontsource-variable/space-grotesk';
import '@fontsource/barlow-condensed/700.css';
import { createRoot } from 'react-dom/client';
import './style.css';
import './ui/hud.css';
import './ui/design.css';
import './ui/menu.css';
import './ui/coast.css';
import { App } from './ui/App';
import { restartOptions, urlOptions } from './ui/options';

declare global {
  interface Window {
    __errs?: string[];
  }
}

// Les erreurs sont gardées pour les captures automatisées.
window.__errs = [];
window.addEventListener('error', (e) => window.__errs!.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => window.__errs!.push(String((e.reason as Error)?.message ?? e.reason)));

const restart = restartOptions();
const url = restart ? null : urlOptions();
const initial = restart ? { opts: restart, dev: {} } : url;

// Pas de StrictMode : le double montage détruirait puis recréerait le contexte WebGL du canvas.
createRoot(document.getElementById('root')!).render(<App initial={initial} />);
