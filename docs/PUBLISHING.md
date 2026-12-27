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

Publish from a clean checkout of a released commit (`git status` empty, on a
`prod-…` tag), so what is on npm matches what production runs. Raise `version` in the
`package.json` of each package you publish, and commit that first.

```bash
npm login                      # as an account that may publish these packages
npm ci && npm test             # at the repository root

# 1. @kilncms/astro — no dependencies; a scoped package is public only when told to be
cd integrations/astro
npm pack --dry-run             # 4 files: LICENSE, README.md, index.mjs, package.json
npm publish                    # publishConfig.access is "public"
cd ../..

# 2. kiln-mcp
cd mcp
npm ci && npm test
npm pack --dry-run             # 5 files: LICENSE, README.md, index.mjs, lib.mjs, package.json
npm publish
cd ..

# 3. @kilncms/create — packs the built editor, the worker source and the templates with it.
cd cli
npm pack --dry-run             # read the list; prepack copies dist/, worker/, src/, templates/ and LICENSE in, postpack removes them
npm publish
cd ..

npm view @kilncms/astro version; npm view kiln-mcp version; npm view @kilncms/create version
```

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
