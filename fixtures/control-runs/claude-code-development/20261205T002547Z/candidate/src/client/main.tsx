import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, type Boot } from './App.js';

function readBoot(): Boot | null {
  const element = document.getElementById('boot');
  if (!element?.textContent) {
    return null;
  }
  try {
    return JSON.parse(element.textContent) as Boot;
  } catch {
    return null;
  }
}

const root = document.getElementById('root');
if (!root) {
  throw new Error('#root absent');
}
createRoot(root).render(
  <StrictMode>
    <App boot={readBoot()} />
  </StrictMode>,
);
