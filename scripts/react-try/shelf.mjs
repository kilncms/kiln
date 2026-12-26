/**
 * Pictures and links for the try-out apps: a picture the code imports, one written as an address, one of each in a
 * list, and a link of the app's own router beside plain ones. make.mjs builds the app a third time with other addresses
 * in its words files (build-addresses), and addresses.mjs opens both.
 */
import { deflateSync } from 'node:zlib';

const LINKS = { next: ['import Link from "next/link";', 'href'], start: ['import { Link } from "@tanstack/react-router";', 'to'], vite: ['import { Link } from "react-router-dom";', 'to'] };
const shelf = (kind) => {
  const [line, to] = LINKS[kind], pic = kind === 'next' ? 'Image' : 'img';
  return `${kind === 'next' ? 'import Image from "next/image";\n' : ''}${line}
import loaf from "../assets/loaf.png";

const shelf = [
  { name: "Country loaf", photo: loaf, url: "/about" },
  { name: "Dark rye", photo: "/pictures/rye.png", url: "https://example.com/rye" },
];

export default function Shelf() {
  return (
    <section className="shelf">
      <${pic} src={loaf} alt="A round loaf" width={120} height={90} />
      <${pic} src="/pictures/oven.png" alt="The oven" width={120} height={90} />
      <Link ${to}="/about">Read how we bake</Link>
      <a href="tel:+14045550100">Call the shop</a>
      <ul>
        {shelf.map((s) => (
          <li key={s.name}>
            <${pic} src={s.photo} alt="" width={60} height={45} />
            <a href={s.url}>{s.name}</a>
          </li>
        ))}
      </ul>
    </section>
  );
}
`;
};

/** Puts the shelf on the app's first page, under what it has. Changes \`files\`. */
export function withShelf(kind, files) {
  const root = kind === 'next' ? '' : 'src/', page = { next: 'app/page.tsx', start: 'src/routes/index.tsx', vite: 'src/App.tsx' }[kind];
  const change = (p, from, to) => { if (!files[p].includes(from)) throw new Error(`${p} has no ${from}`); files[p] = files[p].replace(from, to); };
  files[`${root}components/Shelf.tsx`] = shelf(kind);
  change(page, '<Features />', '<Features />\n      <Shelf />');
  change(page, 'import Features', `import Shelf from "${{ next: '@/', start: '../', vite: './' }[kind]}components/Shelf";\nimport Features`);
  if (kind !== 'next' && !Object.keys(files).some(p => p.endsWith('vite-env.d.ts'))) files['src/vite-env.d.ts'] = '/// <reference types="vite/client" />\n';
  if (kind === 'vite') {
    change('src/main.tsx', '<App />', '<BrowserRouter><App /></BrowserRouter>');
    files['src/main.tsx'] = `import { BrowserRouter } from "react-router-dom";\n${files['src/main.tsx']}`;
    const p = JSON.parse(files['package.json']);
    p.dependencies['react-router-dom'] = '^7.0.0';
    files['package.json'] = `${JSON.stringify(p, null, 2)}\n`;
  }
}

/** A real picture, 120 by 90, of one colour with a grain in it (so a build does not write it into the script). */
function picture(rgb) {
  const rows = [];
  let n = 7;
  for (let y = 0; y < 90; y++) { const row = [0]; for (let x = 0; x < 120; x++) for (const c of rgb) { n = (n * 1103515245 + 12345) & 0x7fffffff; row.push(Math.min(255, c + (n >> 16) % 40)); } rows.push(Buffer.from(row)); }
  const table = Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const part = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(120, 0); head.writeUInt32BE(90, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), part('IHDR', head), part('IDAT', deflateSync(Buffer.concat(rows))), part('IEND', Buffer.alloc(0))]);
}
/** Names Kiln gives pictures that are uploaded at the moment check.mjs sets the clock to (STAMP): the third build has them already. */
export const STAMP = 'kiln22';
export const pictures = (kind) => ({ ...Object.fromEntries(['images/new-loaf', 'images/new-country', 'pictures/new-oven'].map((n, i) => [`public/${n}-${STAMP}.webp`, picture([90 + 40 * i, 60, 120])])), [`${kind === 'next' ? '' : 'src/'}assets/loaf.png`]: picture([180, 120, 60]), 'public/pictures/oven.png': picture([60, 60, 70]), 'public/pictures/rye.png': picture([110, 70, 40]), 'public/pictures/new one.png': picture([40, 130, 70]) });

export const shelfWords = (kind) => (kind === 'next' ? 'kiln/components/Shelf.json' : 'src/kiln/components/Shelf.json');
/** [pointer, what is there, what the third build has]. */
export const ADDRESSES = [
  ['/img/src', '', '/images/new-loaf-kiln22.webp'], ['/img/alt', 'A round loaf', 'A green loaf'], ['/img_2/src', '/pictures/oven.png', '/pictures/new-oven-kiln22.webp'], ['/img_2/alt', 'The oven', ''],
  ['/linkTo/href', '/about', '/'], ['/linkTo_2/href', 'tel:+14045550100', 'mailto:shop@example.com'],
  ['/shelf/0/photo/src', '', '/images/new-country-kiln22.webp'], ['/shelf/0/url/href', '/about', '#shelf'], ['/shelf/1/photo/src', '/pictures/rye.png', '/pictures/new%20one.png'], ['/shelf/1/url/href', 'https://example.com/rye', '/about?from=rye'],
];
