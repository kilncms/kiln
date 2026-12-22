/**
 * The front door for addresses written with %-codes.
 *
 * Cloudflare Pages decides whether a function runs from the address as it was
 * written, but its file server decodes the address before finding the file.
 * So /%6Dembers/ (the "m" written as %6D) never reached the members gate and
 * was served the members page itself. _routes.json sends every address that
 * contains a % here (and only those, so ordinary page views cost nothing): one
 * that decodes into the members area is sent to its plain form, where the gate
 * in members/_middleware.js runs. An address that begins with /members/ as it
 * was written has the gate in front of it already and goes on as it is, codes
 * and all: the file server writes a name such as a&b.pdf with a code itself, so
 * taking the code out would send a member round in a circle. Every other
 * address goes on unchanged too.
 */
export async function onRequest({ request, next }) {
  const url = new URL(request.url);
  let decoded;
  try {
    decoded = decodeURIComponent(url.pathname);
  } catch {
    return new Response('That address is not valid.', { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }
  if (!/^\/members(\/|$)/.test(url.pathname) && /^\/members(\/|$)/i.test(decoded)) {
    const plain = encodeURI('/members' + decoded.slice('/members'.length));
    if (plain !== url.pathname) {
      url.pathname = plain;
      return new Response(null, { status: 308, headers: { Location: url.toString(), 'Cache-Control': 'no-store' } });
    }
  }
  return next();
}
