import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { getLanguage, loadDictionary, setCurrentLanguage } from './i18n';

// Fetch the Bangla dictionary before the first render when Bangla was chosen on this device, so the
// app never flashes English. If it cannot be fetched, show English for this visit only.
loadDictionary(getLanguage()).then((ok) => {
  if (!ok) setCurrentLanguage('en', false);
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
});

