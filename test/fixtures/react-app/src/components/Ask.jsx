import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import kilnWords from "../kiln/components/Ask.json";

// A dialog the way Radix and shadcn make one: drawn at the end of <body>, everything beside it out of
// reach, the keyboard kept inside, and closed by Esc or by a press outside it.
function Dialog({ onClose, children }) {
  const box = useRef(null);
  useEffect(() => {
    const at = box.current;
    const beside = [...document.body.children].filter(el => !el.contains(at) && el.tagName !== 'SCRIPT');
    for (const el of beside) { el.setAttribute('aria-hidden', 'true'); el.inert = true; }
    document.body.style.pointerEvents = 'none';
    let last = at;
    at.focus();
    const into = (e) => { if (at.contains(e.target)) last = e.target; else last.focus(); };
    const outOf = (e) => { if (e.relatedTarget && !at.contains(e.relatedTarget)) last.focus(); };
    const outside = (e) => { if (!at.contains(e.target)) onClose(); };
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    const still = (e) => { if (!at.contains(e.target)) e.preventDefault(); };
    document.addEventListener('focusin', into);
    document.addEventListener('focusout', outOf);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key, true);
    document.addEventListener('wheel', still, { passive: false });
    return () => {
      for (const el of beside) { el.removeAttribute('aria-hidden'); el.inert = false; }
      document.body.style.pointerEvents = '';
      document.removeEventListener('focusin', into);
      document.removeEventListener('focusout', outOf);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('wheel', still);
    };
  }, []);
  return createPortal(
    <div className="shade"><div className="dialog" role="dialog" aria-modal="true" tabIndex={-1} ref={box}>{children}</div></div>, document.body);
}

export default function Ask() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="ask" onClick={() => setOpen(true)} data-kiln-source="src/kiln/components/Ask.json#/button">{kilnWords.button}</button>
      {open && (
        <Dialog onClose={() => setOpen(false)}>
          <h2 data-kiln-source="src/kiln/components/Ask.json#/h2">{kilnWords.h2}</h2>
          <p data-kiln-source="src/kiln/components/Ask.json#/p">{kilnWords.p}</p>
          <button className="close" onClick={() => setOpen(false)} data-kiln-source="src/kiln/components/Ask.json#/button_2">{kilnWords.button_2}</button>
        </Dialog>
      )}
    </>
  );
}
