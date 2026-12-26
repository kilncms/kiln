// One page drawn on a "server": dist/served.html is index.html with the page already in it.
import { readFile, writeFile, rm } from 'node:fs/promises';
import { draw } from './dist-server/server.js';

const base = process.env.BASE || '/';
const html = await readFile('dist/index.html', 'utf8');
await writeFile('dist/served.html', html.replace('<!--app-->', draw(`${base}served`)));
await writeFile('dist/index.html', html.replace('<!--app-->', ''));
await rm('dist-server', { recursive: true });
