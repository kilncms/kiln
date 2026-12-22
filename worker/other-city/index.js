/**
 * Asks GitHub for a person's token from another city (../github-token.js says
 * why). A Durable Object stands in one place, chosen when it is first asked
 * for, and goes out to the internet from there. This one keeps nothing and
 * logs nothing. It has no public address: only the Kiln service reaches it,
 * through its ELSEWHERE binding.
 *
 * It is a service of its own because Cloudflare cannot roll a service back
 * past the release that first brought a Durable Object.
 */
import { ask } from '../github-token.js';

export class OtherCity {
  async fetch(request) {
    let out;
    try { out = await ask(await request.json()); } catch { out = { status: 0, tok: {} }; }
    return new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json' } });
  }
}

export default { fetch: () => new Response('Not found', { status: 404 }) };
