/**
 * GitHub's own sign-in address, asked for a person's token.
 *
 * github.com limits how often one internet address may ask it, and a Worker
 * goes out by an address it shares with every other Worker in the same city.
 * When somebody else has used that up, GitHub answers 429 and "wait 300
 * seconds" to everyone there, before it looks at what was asked. Asking again
 * from the same place is then no use: on 2026-12-22 one person was turned away
 * twenty times in half a minute. Asked at the same second, the same GitHub
 * answered from three other cities.
 *
 * So a refusal like that is asked again from another city: other-city/ is a
 * small service of its own that does nothing but ask GitHub from where it was
 * told to stand. A service set up without the ELSEWHERE binding asks from here
 * only, a little later each time, as before.
 *
 *   askForToken   the one way to ask: { tok, status, tries, from }
 *   ask           one question to GitHub, from wherever it runs
 */

const UA = 'kiln-cloud';
const TOKEN_URL = 'https://github.com/login/oauth/access_token';
/** Where to ask from after here, in this order. Far apart on purpose: near ones may share an address. */
export const CITIES = Object.freeze(['enam', 'wnam', 'weur', 'apac']);
/** Milliseconds before each round of asking from here (and then from every city). */
export const ASK_WAITS = Object.freeze([0, 400, 1000, 2000]);
/** A place that does not answer must not keep a person waiting. A renewal is given longer: its answer must not be lost. */
const CITY_MS = 4000, LONG_MS = 10000;
/** And after this long, whatever is left to try, the person is told to press once more. */
const ALL_MS = 15000;

/** GitHub looked at what was asked: a token, or an `error` that is about it. A 429 or a 5xx says nothing about it, whatever its body says. */
const answered = (tok, status) => !!tok.access_token || (typeof tok.error === 'string' && status !== 429 && status < 500);

/** One question to GitHub, from wherever this runs (other-city/index.js asks with it too). */
export async function ask(body) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': UA }, body: JSON.stringify(body), signal: AbortSignal.timeout(LONG_MS),
  });
  const tok = await res.json().catch(() => null);
  return { status: res.status, tok: tok && typeof tok === 'object' ? tok : {} };
}

async function askFrom(env, city, body, ms) {
  let timer;
  try {
    const there = env.ELSEWHERE.get(env.ELSEWHERE.idFromName(`github-token:${city}`), { locationHint: city });
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('late')), ms); });
    const res = await Promise.race([there.fetch('https://elsewhere.invalid/', { method: 'POST', body: JSON.stringify(body) }), late]);
    const out = await res.json();
    return { status: Number(out.status) || 0, tok: out.tok && typeof out.tok === 'object' ? out.tok : {} };
  } catch { return null; } finally { clearTimeout(timer); }
}

/**
 * Ask GitHub for a token. `body` is what its address takes, without the app's
 * own details: { code } or { grant_type, refresh_token }. A refusal that says
 * nothing about it (429, 5xx, no answer) leaves a code as good as it was, so
 * it is asked again: from each other city at once, then from here a little
 * later. `once`: from here and each city one time, for something GitHub might
 * have used up before the answer was lost (a refresh token).
 */
export async function askForToken(env, creds, body, { waits = ASK_WAITS, once = false, sleep = (ms) => new Promise(r => setTimeout(r, ms)) } = {}) {
  const full = { client_id: creds.client_id, client_secret: creds.client_secret, ...body };
  const until = Date.now() + ALL_MS;
  let tok = {}, status = 0, tries = 0, from = 'here';
  const done = () => {
    if (!answered(tok, status)) { const { error, ...rest } = tok; tok = rest; }   // so that nobody reads an `error` that is not about what was asked
    // How often GitHub turned the service away, for the operator: only when it did.
    if (tries > 1) console.warn(JSON.stringify({ evt: 'github_code_swap_asked_again', tries, status, from, ok: !!tok.access_token }));
    return { tok, status, tries, from };
  };
  for (const wait of once ? waits.slice(0, 1) : waits) {
    if (tries && Date.now() + wait > until) break;
    if (wait) await sleep(wait);
    tries++; from = 'here';
    try { ({ tok, status } = await ask(full)); } catch { tok = {}; status = 0; }
    if (answered(tok, status)) return done();
    // Only a plain "not now" may be asked again elsewhere when the asking itself may use something up.
    if (once && status !== 429) return done();
    if (!env.ELSEWHERE) continue;
    for (const city of CITIES) {
      if (Date.now() > until) break;
      const out = await askFrom(env, city, full, once ? LONG_MS : CITY_MS);
      tries++;
      if (!out) { if (once) return done(); continue; }
      from = city; tok = out.tok; status = out.status;
      if (answered(tok, status)) return done();
      if (once && status !== 429) return done();
    }
  }
  return done();
}
