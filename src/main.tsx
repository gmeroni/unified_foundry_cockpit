import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { initAutosave } from './state/persistence';
import './styles/tokens.css';
import './styles/app.css';

initAutosave(); // debounced localStorage autosave for the lifetime of the app

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
