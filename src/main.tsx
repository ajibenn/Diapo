import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { initServiceWorker } from './pwa/registerSw';
import { requestPersistentStorage } from './storage/storagePersist';
import './styles/app.css';

let isAppBusy = false;
initServiceWorker(() => isAppBusy);
void requestPersistentStorage();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App
        onBusyChange={(busy) => {
          isAppBusy = busy;
        }}
      />
    </AppErrorBoundary>
  </StrictMode>,
);
