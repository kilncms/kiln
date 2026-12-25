/**
 * Says how far a copy is, to the one who is waiting for it (`kiln rescue
 * --tell=<address>`). Kiln's service starts a copy on a machine that holds no
 * key, and gives it a word that is good for this alone: saying numbers about
 * that one copy.
 *
 * Nothing here may slow the copy down or stop it. A message is sent and
 * forgotten: nobody waits for its answer, and whatever goes wrong with it is
 * nobody's fault.
 */

export const EVERY_MS = 3000;     // at most one message in this time, and one more when the stage changes
export const LIMIT_MS = 4000;     // a message that has no answer by then is dropped
const MOST = 5000;                // the biggest number the service takes

const whole = (n) => Math.max(0, Math.min(MOST, Math.floor(Number(n) || 0)));
/** An https address, or one of this very computer, where nothing leaves it (the tests). */
const goodAddress = (to) => { try { const u = new URL(to); return u.protocol === 'https:' || (u.protocol === 'http:' && u.hostname === '127.0.0.1'); } catch { return false; } };

/**
 * { say(doing, done, of) }. `doing` is 'reading', 'files', 'comparing' or
 * 'putting'. Without an address to tell, or without the word, it says nothing.
 */
export function teller({ to = '', word = '', send = (...a) => fetch(...a), every = EVERY_MS, limit = LIMIT_MS } = {}) {
  if (!word || !goodAddress(to)) return { say() {} };
  let stage = '', last = 0, next = null, timer = null;
  const go = () => {
    clearTimeout(timer); timer = null;
    const body = JSON.stringify({ say: word, ...next });
    last = Date.now();
    try {
      send(to, { method: 'POST', headers: { 'content-type': 'application/json' }, body, redirect: 'error', signal: AbortSignal.timeout(limit) })
        .then((r) => r.body?.cancel()).catch(() => {});
    } catch { /* it is not told */ }
  };
  return {
    say(doing, done = 0, of = 0) {
      next = { doing, done: whole(done), of: whole(of) };
      if (doing !== stage) { stage = doing; go(); return; }
      // the newest numbers go when the time is up, whatever was said in between
      if (!timer) { timer = setTimeout(go, Math.max(0, last + every - Date.now())); timer.unref?.(); }
    },
  };
}
