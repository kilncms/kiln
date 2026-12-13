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

/** The body as text: { text } or { tooLarge: true } once it passes `max` bytes. */
export async function readBodyCapped(request, max) {
  if (Number(request.headers.get('Content-Length') || 0) > max) return { tooLarge: true };
  if (!request.body) return { text: '' };
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      try { await reader.cancel(); } catch { /* already closed */ }
      return { tooLarge: true };
    }
    text += decoder.decode(value, { stream: true });
  }
  return { text: text + decoder.decode() };
}
