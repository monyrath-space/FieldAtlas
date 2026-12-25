import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { reloadWithFreshAssets } from './components/ErrorBoundary';
import './index.css';

const PRELOAD_RELOAD_KEY = 'fieldatlas:chunk-reload-attempted';

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    if (!sessionStorage.getItem(PRELOAD_RELOAD_KEY)) {
      sessionStorage.setItem(PRELOAD_RELOAD_KEY, '1');
      void reloadWithFreshAssets();
    }
  } catch {
    void reloadWithFreshAssets();
  }
});

// Clear the one-shot reload flag once the app boots cleanly so future deploys can also recover.
window.addEventListener('load', () => {
  window.setTimeout(() => {
    try {
      sessionStorage.removeItem(PRELOAD_RELOAD_KEY);
    } catch {
      // ignore
    }
  }, 5000);
});

createRoot(document.getElementById('root')!).render(<App />);
