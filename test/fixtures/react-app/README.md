# A small React app for the browser check

What Lovable or Bolt would make, after its words were moved into words files
(`src/kiln/`). `built/` is its build, committed, so the check needs no React
installed: two pages with moving between them and no load, a list, a row of
tabs that shows every text in one element, an accordion, a question and answer whose parts show their words
inside themselves (as shadcn's do), pictures and links (a picture the code
brings along, under a shade and with a link over it; a list of pictures in
links with one description for all; a link that is only an icon), and one page drawn
on a server (`served.html`), which React takes over late on purpose.

`node scripts/ui-check.mjs <url> --only react` serves it at `/uicheck-react/`.

To build it again: copy this folder somewhere outside the repository, run
`npm install` and `BASE=/uicheck-react/ npm run build` there, and copy its
`dist/` here as `built/`.
