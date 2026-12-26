import { lazy, Suspense, useEffect, useState } from 'react';
import Home from './pages/Home.jsx';
import Nav from './components/Nav.jsx';

const About = lazy(() => import('./pages/About.jsx'));
const base = import.meta.env.BASE_URL;

export default function App({ path }) {
  const [at, setAt] = useState(path ?? (typeof window === 'undefined' ? base : window.location.pathname));
  useEffect(() => {
    const back = () => setAt(window.location.pathname);
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  const go = (to) => (e) => {
    if (e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    window.history.pushState({}, '', to);
    setAt(to);
  };
  return (
    <>
      <Nav base={base} go={go} />
      {at === `${base}about` ? <Suspense fallback={<p>Loading</p>}><About /></Suspense> : <Home />}
    </>
  );
}
