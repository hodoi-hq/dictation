
import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import { LanguageProvider } from './i18n';

try {
  document.documentElement.dataset.theme =
    localStorage.getItem('dictation-theme') === 'dark' ? 'dark' : 'light';
} catch {
  // Ignore storage failures in restricted contexts.
}

// Native desktop feel: suppress browser context menu & page shortcuts outside editable text.
const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
};

window.addEventListener('contextmenu', (event) => {
  if (isEditableTarget(event.target)) return;
  const selection = window.getSelection()?.toString().trim();
  if (selection) return;
  event.preventDefault();
});

window.addEventListener('keydown', (event) => {
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  if (mod && (key === 'p' || key === 's')) {
    event.preventDefault();
    return;
  }
  if (import.meta.env.PROD && (event.key === 'F5' || (mod && key === 'r'))) {
    event.preventDefault();
  }
});

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </React.StrictMode>
);
