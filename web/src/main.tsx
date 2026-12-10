import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, publicScreen } from './App';
import { AuthProvider } from './auth/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ConfirmHost } from './components/ConfirmDialog';
import { i18nReady } from './i18n';
import '@fontsource-variable/inter';
import '@fontsource-variable/plus-jakarta-sans';
import './styles.css';
import { initMode } from './theme';

initMode();

// Download the screen for this page before the first render: the landing pages
// arrive as pre-rendered HTML, and showing a spinner over them would flash.
let signedOut = true;
try { signedOut = !localStorage.getItem('huddle:session'); } catch { /* storage blocked */ }
const first = publicScreen(location.pathname, signedOut);
// A failed download still renders; the page then shows its own loading state.
void Promise.all([first?.preload().catch(() => {}), i18nReady]).then(start);

function start() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>
        <AuthProvider>
          <App />
          <ConfirmHost />
        </AuthProvider>
      </ErrorBoundary>
    </StrictMode>,
  );
}
