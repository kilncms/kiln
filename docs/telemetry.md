# Anonymous usage counts

Kiln is free and open source, so the only way we know how many people use it is if their copy tells us. It does that with a small anonymous note, and you can turn it off at any time. This page lists everything in the note, and how to stop it.

There are two kinds of note:

1. **From the command-line tool**, each time you run the setup (`npx @kilncms/create`) or an update (`npx github:kilncms/kiln#release update`).
2. **From a sign-in service you run yourself** on your own Cloudflare account (the self-hosted worker), once a week.

Sites on Kiln Cloud send neither: Kiln's own service never sends notes to itself.

## What the command-line tool sends

| field | what it is | example |
|---|---|---|
| `id` | a random id your computer made the first time, kept in a file on your computer. It is not made from your name, your computer, your folder, your repository or any account. | `"5b0d7e0e-3f7c-4a51-9d1e-2c4f8a6b9e10"` |
| `v` | the Kiln version | `"0.19.3"` |
| `cmd` | `create` (the setup) or `update` | `"update"` |
| `adapter` | `html` for a plain HTML site, `astro` for an Astro site, `react` for an app React draws; left out when the tool does not know | `"html"` |
| `node` | the major version of Node.js you ran it with | `22` |
| `os` | the system type: `linux`, `darwin` (Mac), `win32` (Windows) or `other` | `"darwin"` |

The whole note, exactly as sent:

```json
{ "id": "5b0d7e0e-3f7c-4a51-9d1e-2c4f8a6b9e10", "v": "0.19.3", "cmd": "update", "adapter": "html", "node": 22, "os": "darwin" }
```

The first time, before anything is sent, the tool says so in the terminal:

```
Kiln sends us an anonymous count when you install or update it (the version, the command,
html, Astro or React, your Node version and system type), so we know how many people use it.
Nothing about you, your site or your files is in it; turn it off with
npx @kilncms/create telemetry off  or  KILN_TELEMETRY=0.
Details: https://kilncms.com/docs/telemetry
```

It is sent once the command has started its work, gives up after 1.5 seconds, is never tried again, and never slows down or stops the command. If it fails, nothing is printed.

## What a self-hosted service sends

Once a week, at a moment each copy picks at random (so they do not all send at once):

| field | what it is | example |
|---|---|---|
| `id` | a random id the service made for itself the first time, kept in its own storage (KV key `usage:weekly`) | `"9c1f4b2a-7d3e-4f60-8a19-0b5e6d7c8f21"` |
| `v` | the version of the service | `"0.19.3"` |
| `cmd` | always `worker-weekly` | `"worker-weekly"` |
| `sites` | how many sites it serves, as a range: `0`, `1`, `2-5` or `6+` | `"1"` |
| `editors` | how many people have editor access, all sites together, as the same ranges | `"2-5"` |
| `published` | whether anything was published through it in the last 7 days | `true` |

```json
{ "id": "9c1f4b2a-7d3e-4f60-8a19-0b5e6d7c8f21", "v": "0.19.3", "cmd": "worker-weekly", "sites": "1", "editors": "2-5", "published": true }
```

To know whether anything was published, the service keeps a marker in its own storage (KV key `usage:published`): the moment a publish last wrote it. A publish writes it at most once a week, however often the site publishes, because Cloudflare's free plan allows only a small number of storage writes a day and they belong to your editors. It removes itself after 8 days.

## What is never sent

Your name, email address, site address, site name, repository, the names or addresses of your editors, anything on your pages, file or folder names, error messages, and exact counts. Nothing else is added to the note, and the service that receives it throws away any field not listed above.

Your IP address is not stored. The receiving service counts connections in Cloudflare's rate limiter, which keeps them in memory for about a minute to stop floods, and writes no address anywhere.

## How to turn it off

When it is off, nothing is sent at all, not even a note that says it is off.

**The command-line tool**, any one of these:

- `npx @kilncms/create telemetry off` turns it off on this computer for good (`telemetry on` turns it back on; `telemetry status` says whether it is on and why). The choice is kept in `~/.config/kiln/telemetry.json` (or `$XDG_CONFIG_HOME/kiln/`, or `%APPDATA%\kiln\` on Windows).
- `KILN_TELEMETRY=0` (or `off`, `false`, `no`) in your environment.
- `DO_NOT_TRACK=1`, the shared switch some other tools also honour.
- It is off by itself in CI builds and on build services (when `CI`, `GITHUB_ACTIONS`, `GITLAB_CI`, `CF_PAGES`, `NETLIFY`, `VERCEL` and similar are set): test runs and deploys are not installs.

To see the note without sending it, set `KILN_TELEMETRY_DEBUG=1`: the tool prints it, starting with `[kiln telemetry]`, and sends nothing.

**A self-hosted service**: set `USAGE_PINGS = "off"` in the `[vars]` of its `wrangler.toml`, then deploy it (`npx wrangler deploy`). The setup writes this line for you, as `"on"`, or as `"off"` if you had already turned the tool's notes off on that computer. Setting `DO_NOT_TRACK` as a variable of the service works too.

## How long it is kept

Kiln keeps one line per id per day (the fields above and how many notes came that day) for 400 days, then deletes it. We use it only to count: how many copies are in use, which versions, html, Astro or React, and how many of them publish. The counts are not sold or shared.

## Questions

Write to hello@kilncms.com, or open an issue at https://github.com/kilncms/kiln/issues. The code that sends the notes is `cli/telemetry.mjs` and `weeklyPing` in `worker/usage.js`; the code that receives them is the rest of `worker/usage.js`.
