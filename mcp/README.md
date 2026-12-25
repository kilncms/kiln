# kiln-mcp

Give your AI safe write access to your website. `kiln-mcp` is an MCP (Model
Context Protocol) stdio server over [Kiln](https://kilncms.com)'s REST API: an
agent can list a site's pages, read each page's editable fields, and edit them —
and that is *all* it can do.

**The security story in one line:** every write rides an owner-minted token
scoped to specific paths and field keys, passes a server-side sanitizer that
rejects scripts and executable markup outright, and then waits for the site's
owner to approve it. A token can also be allowed to publish by itself; then each
write is one attributed git commit, which the owner can take back in a click.

## Tools

| Tool | What it does |
|---|---|
| `site_info` | Orient: worker URL, token validity, what becomes of its edits, pages in scope (one cheap call) |
| `list_pages` | The HTML pages this token may see and edit |
| `get_fields` | One page's editable fields as `{key: {value, kind}}` — the keys are the schema |
| `edit_fields` | Send `{key, html}` / `{key, attr, value}` edits: one suggestion, or one revertible commit, as the token allows |

## Setup

You need two values:

- **`KILN_WORKER_URL`** — your site's Kiln auth worker (e.g. `https://auth.kilncms.com`,
  or your self-hosted worker URL).
- **`KILN_API_TOKEN`** — a 64-hex API token minted by the site owner.

### Minting a token (site owner, one time)

On Kiln Cloud, open your site in the [dashboard](https://app.kilncms.com), go to
**People** and press **Connect an assistant**. Choose what it may do and for how long.
The token is shown once, inside the settings for Claude Desktop below, ready to copy.
**Stop access** in the same place ends it.

Anywhere else, or to limit a token to certain pages and fields, mint it against the
worker with your GitHub token (any token with push access to the site's repo). Scope it as tightly as the job needs:

```bash
curl -s -X POST "$KILN_WORKER_URL/admin/api-tokens" \
  -H "Authorization: Bearer $GITHUB_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "repo": "owner/site-repo",
    "name": "menu-bot",
    "paths": ["menu/"],
    "keys": ["menu."],
    "kind": "suggest",
    "days": 90
  }'
```

The response contains `"token": "<64 hex>"` **once** — only its hash is stored,
so save it now. `paths` limits which files the token can touch, `keys` limits
which field keys (prefix match), and `days` sets expiry (omit for no expiry).
Revoke anytime with `POST /admin/api-tokens/revoke`
(`{"repo": "...", "id": "<record id>"}`). A site can have 20 tokens at once.

`kind` says what becomes of an edit:

| `kind` | In words | What `edit_fields` does |
|---|---|---|
| `read` | Reads only | Is refused |
| `suggest` | Suggests, you approve | Puts the edit in the owner's **Suggestions**, in the Kiln editor. The site does not change until the owner approves |
| `publish` | Publishes by itself | Commits to the live site at once |

Leave `kind` out and the token suggests. `readonly: true` still makes one that only
reads. Tokens made before there were kinds do what they always did: the read-only ones
read, and the others publish.

A suggestion carries the token's name, as in "Suggested by menu-bot (assistant)", so
name a token after what it does. (A token that suggests cannot be named with an email
address.) At most 30 suggestions of one token wait at a time; after that, edits are
refused until the owner has approved or declined some. If you revoke a token, what it
suggested before still waits for you.

### Claude Code

```bash
claude mcp add kiln-mcp \
  -e KILN_WORKER_URL=https://auth.kilncms.com \
  -e KILN_API_TOKEN=<your 64-hex token> \
  -- npx -y --package=@modelcontextprotocol/sdk@1 \
     --package=https://codeload.github.com/kilncms/kiln/tar.gz/refs/heads/release \
     kiln mcp
```

That needs [Node](https://nodejs.org) 20 or newer on the computer and nothing else: `npx`
fetches the released Kiln and runs its `kiln mcp`. From a checkout of this repository,
`cd mcp && npm ci`, and `node /path/to/kiln/mcp/index.mjs` takes the place of the `npx …` part.

**If you use a checkout from before Kiln 0.20.0, update it** (`git pull`). It does not know that a
token can suggest, and tells the assistant "Edits applied." when the change still waits for your yes.

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "kiln-mcp": {
      "command": "npx",
      "args": [
        "-y",
        "--package=@modelcontextprotocol/sdk@1",
        "--package=https://codeload.github.com/kilncms/kiln/tar.gz/refs/heads/release",
        "kiln", "mcp"
      ],
      "env": {
        "KILN_WORKER_URL": "https://auth.kilncms.com",
        "KILN_API_TOKEN": "<your 64-hex token>"
      }
    }
  }
}
```

For more than one site, give each its own name in place of `kiln-mcp`.

`--worker=` and `--token=` argv flags override the env vars if you prefer args.

## What edits are allowed

Content edits (`{key, html}`) take plain text or simple inline HTML — `b`, `i`,
`em`, `strong`, `a`, `br`, `ul`, `li`. Attribute edits (`{key, attr, value}`)
set things like an image `src` or `alt`. Scripts, event handlers, `javascript:`
URLs, iframes, and anything else executable are rejected server-side (HTTP 422)
no matter what the client sends — the sanitizer is enforced by the worker, not
by this package.

## When somebody else changed the page

An edit replaces only its own fields, so what other people change elsewhere on the page
stays. For the fields it does replace, newer words are never written over without a word:

- `GET /api/v1/fields` gives each field a `rev`, a short fingerprint of its words and
  attributes as they are now. An edit may send it back:
  `{"key": "hero.title", "html": "…", "rev": "…"}`. If the words are no longer the ones that
  were read, the answer is 409 with `"code": "changed"`, the key, the current words and
  their `rev`, and nothing of the call is written.
- `edit_fields` always sends the `rev` of what `get_fields` last read. A page that was not
  read in this session is not edited: the tool says to read it first.
- A suggestion remembers the words it would replace. If they have changed by the time the
  owner approves, the editor shows the words then, the words now and the suggested ones,
  and the owner chooses.

A script that calls the API itself and sends no `rev` replaces the field whatever it says
by then. A 409 without `"code": "changed"` means that the page kept changing while the edit was
being saved. Nothing was written, and it is safe to try once more.

## Development

```bash
cd mcp && npm install && npm test   # unit + integration + stdio boot tests
KILN_WORKER_URL=… KILN_API_TOKEN=… node index.mjs   # run directly
```

Pure logic lives in `lib.mjs` (zero dependencies); `index.mjs` is thin
`@modelcontextprotocol/sdk` wiring. License: AGPL-3.0-only, same as Kiln.
