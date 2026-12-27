# Publishing the npm packages

Three packages in this repository are on npm. This page is how a new version of each
goes out. Publish after every release that changed one of these folders: what is on npm
is as old as its last publish.

The repository's root package (`kiln`) is **not** for npm: it is marked
`private`, and the name `kiln` on npm belongs to someone else, which is why
no message or guide may ever say `npx kiln …`.

| Package | Folder | What it is |
|---|---|---|
| `@kilncms/astro` | `integrations/astro/` | provenance helpers for Astro sites in source mode |
| `kiln-mcp` | `mcp/` | the MCP server (scoped edits for AI agents) |
| `@kilncms/create` | `cli/` | the setup tool: `npm init @kilncms` (the name `create-kiln` on npm belongs to an unrelated project, KilnJS, checked 2026-10-22) |

## Every time

1. Raise `version` in the `package.json` of each package whose folder changed, and release that commit.
2. On GitHub: **Actions → Publish to npm → Run workflow**, on the `release` branch. Or:

   ```bash
   gh workflow run publish.yml -R kilncms/kiln --ref release
   ```

The workflow (`.github/workflows/publish.yml`) packs all three, runs `kiln-mcp`'s tests, and publishes each version that is
not on npm yet. No password or key is kept anywhere: npm trusts that one workflow of this repository, and only from the
`npm` environment, which is open to the `release` branch alone.

Then look:

```bash
npm view @kilncms/astro version; npm view kiln-mcp version; npm view @kilncms/create version
```

## Setting up that trust (once)

It takes an account that may publish the packages, signed in with its second step, and npm 11.15 or newer:

```bash
npx npm@11.15 login
npx npm@11.15 trust github @kilncms/create --file publish.yml --repo kilncms/kiln --env npm --allow-publish
npx npm@11.15 trust github kiln-mcp --file publish.yml --repo kilncms/kiln --env npm --allow-publish
npx npm@11.15 trust github @kilncms/astro --file publish.yml --repo kilncms/kiln --env npm --allow-publish
```

`npx npm@11.15 trust list <package>` shows what is set up.

## By hand, when the workflow cannot run

Publish from a clean checkout of a released commit (`git status` empty, on a `prod-…` tag), so what is on npm matches what
production runs: `npm login`, then `npm publish` in `integrations/astro/`, `mcp/` or `cli/`. `npm pack --dry-run` lists what
goes out first: 4 files for `@kilncms/astro`, 5 for `kiln-mcp`, and for `@kilncms/create` the built editor, the worker source and
the templates as well.

## What the guides say about npm

- The guides and the tool's own messages name `npx github:kilncms/kiln#release`,
  because that is always the newest release. `npm init @kilncms` (or
  `npx @kilncms/create`) runs the copy on npm. Never `npx create-kiln`: that runs
  the unrelated KilnJS.
- `cli/README.md` is the package's page on npm.
- The self-hosted route of the wizard copies `parse5` and `yaml` from
  `node_modules` next to the tool when it cannot reach npm. An installed
  package has its dependencies one level up instead, so that fallback does
  nothing there. It needs the network either way.

## What `npm pack` runs

`prepack` copies files into the package folder and `postpack` takes them out
again, so nothing generated is left behind and nothing generated is committed:

- `cli/prepack.mjs`: `dist/`, `worker/`, `src/`, `templates/`, `LICENSE`
  (`node prepack.mjs --clean` removes them).
- `scripts/pack-license.mjs`: the `LICENSE`, for `mcp/` and
  `integrations/astro/`.

If a pack is interrupted, run `node prepack.mjs --clean` in `cli/`: a leftover
`cli/dist` makes the tool in this checkout use that copy instead of the
repository's.
