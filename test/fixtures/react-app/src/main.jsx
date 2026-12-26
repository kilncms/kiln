import { createRoot, hydrateRoot } from 'react-dom/client';
import App from './App.jsx';
import './app.css';

const root = document.getElementById('root');
// The page "served" was drawn on a server and is taken over here; every other one is drawn here.
// It is taken over a little late on purpose: whatever touches it before that is a mismatch, and is counted.
if (root.firstElementChild) {
  window.__mismatch = [];
  setTimeout(() => hydrateRoot(root, <App />, { onRecoverableError: (e) => window.__mismatch.push(String(e)) }), 700);
} else createRoot(root).render(<App />);
