/**
 * Reading a request's body with a cap on its size, shared by the routes that
 * take a body from anyone (worker/index.js: /usage/ping and the proxy routes;
 * worker/forms.js: /f/<id>).
 *
 * A body can arrive with no Content-Length (chunked HTTP/1.1, or HTTP/2 and
 * HTTP/3), and then request.arrayBuffer() or request.text() would read all of
 * it, up to Cloudflare's own request limit, before anything could count it.
 * This reads it piece by piece and stops, cancelling the rest, as soon as it
 * passes `max` bytes, so one large body cannot use up the worker's memory.
 */

/** Hands each piece of the body to `take`. false once it passes `max` bytes. */
async function readPieces(request, max, take) {
  if (Number(request.headers.get('Content-Length') || 0) > max) return false;
  if (!request.body) return true;
  const reader = request.body.getReader();
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      try { await reader.cancel(); } catch { /* already closed */ }
      return false;
    }
    take(value);
  }
  return true;
}

/** The body as text: { text } or { tooLarge: true } once it passes `max` bytes. */
export async function readBodyCapped(request, max) {
  const decoder = new TextDecoder();
  let text = '';
  const whole = await readPieces(request, max, (piece) => { text += decoder.decode(piece, { stream: true }); });
  return whole ? { text: text + decoder.decode() } : { tooLarge: true };
}

/** The body as it is, for a picture: { bytes } or { tooLarge: true }. */
export async function readBytesCapped(request, max) {
  const pieces = [];
  if (!await readPieces(request, max, (piece) => { pieces.push(piece); })) return { tooLarge: true };
  const bytes = new Uint8Array(pieces.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of pieces) { bytes.set(p, at); at += p.byteLength; }
  return { bytes };
}
