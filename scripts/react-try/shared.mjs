/**
 * A list in a file of its own for the try-out apps, shown by two components (and in TanStack Start by a page of its own,
 * whose loader hands on a copy). Each app writes it as another kind of app does: Next.js `as const`, Vite `satisfies`,
 * TanStack Start with a type annotation, under the type check that says a list may be shorter than it is. make.mjs puts
 * other words into it in the third build, and shared-check.mjs opens both.
 */
const at = { next: ['lib/', '@/lib/breads'], start: ['src/data/', '../data/breads'], vite: ['src/data/', './data/breads'] };
const type = 'export interface Bread {\n  slug: string;\n  kind: "daily" | "weekend";\n  tone: string;\n  name: string;\n  text: string;\n  photo: string;\n  days: string[];\n}\n';
const list = (kind) => {
  const photo = kind === 'next' ? '"/pictures/oven.png"' : 'loaf';
  return `${kind === 'next' ? '' : 'import loaf from "../assets/loaf.png";\nimport type { Bread } from "./types";\n\n'}/** What we bake. */
export const breads${kind === 'start' ? ': Bread[]' : ''} = [
  { slug: "white", kind: "daily", tone: "pale", name: "White loaf", text: "Soft, with a thin crust.", photo: ${photo}, days: ["Monday", "Friday"] },
  { slug: "seed", kind: "daily", tone: "dark", name: 'Seed loaf', text: "Six seeds & a pinch of salt.", photo: "/pictures/rye.png", days: ["Tuesday"] },
  { slug: "braid", kind: "weekend", tone: "pale", name: "Sunday braid", text: \`Butter, eggs, “patience”.\`, photo: "/pictures/oven.png", days: ["Sunday"] },
]${{ next: ' as const', start: '', vite: ' satisfies Bread[]' }[kind]};

export const bakery = { title: "What we bake", contact: { hours: "Open from six", phone: "+14045550100" } }${kind === 'next' ? ' as const' : ''};

export const steps = ["Mix it", "Let it rest", "Bake it"];
`;
};
const listed = (from) => `import { useState } from "react";
import { bakery, breads, steps } from "${from}";
import BreadDetail from "./BreadDetail";

export default function BreadList() {
  const [slug, setSlug] = useState("seed");
  const weekend = breads.filter((b) => b.kind === "weekend");
  return (
    <section className="breads">
      <h2>{bakery.title}</h2>
      <ul className="all">
        {breads.map((b) => (
          <li key={b.slug} className={b.tone}>
            <span>{b.name}</span>
            <button type="button" id={\`show-\${b.slug}\`} onClick={() => setSlug(b.slug)}>Show</button>
          </li>
        ))}
      </ul>
      <div className="weekend">{weekend.map((b) => <p key={b.slug}>{b.text}</p>)}</div>
      <ol>{steps.map((s) => <li key={s}>{s}</li>)}</ol>
      <BreadDetail slug={slug} />
    </section>
  );
}
`;
// Next.js asks for a plain picture of the first page ahead of time, also while another page is open, and Chromium warns of it: so it is lazy there.
const detail = (from, kind) => `import { bakery, breads } from "${from}";

export default function BreadDetail({ slug }: { slug: string }) {
  const bread = breads.find((b) => b.slug === slug);
  if (!bread) return null;
  return (
    <article className="bread">
      <h3>{bread.name}</h3>
      <p>{bread.text}</p>
      <img src={bread.photo} alt="" width={120} height={90}${kind === 'next' ? ' loading="lazy"' : ''} />
      <ul>{bread.days.map((d) => <li key={d}>{d}</li>)}</ul>
      <a href={\`tel:\${bakery.contact.phone}\`}>Call</a>
      <small>{bakery.contact.hours}</small>
    </article>
  );
}
`;
const route = `import { createFileRoute, notFound } from "@tanstack/react-router";
import { breads } from "../data/breads";

export const Route = createFileRoute("/breads/$slug")({
  loader: ({ params }) => {
    const bread = breads.find((b) => b.slug === params.slug);
    if (!bread) throw notFound();
    return { bread };
  },
  head: ({ loaderData }) => ({ meta: loaderData ? [{ title: \`\${loaderData.bread.name} | The Oven\` }] : [] }),
  component: BreadPage,
});

function BreadPage() {
  const { bread } = Route.useLoaderData();
  return (
    <main className="bread">
      <h1>{bread.name}</h1>
      <p>{bread.text}</p>
    </main>
  );
}
`;

/** Puts the breads on the app's first page, under the shelf. Changes `files`. */
export function withShared(kind, files) {
  const root = kind === 'next' ? '' : 'src/', page = { next: 'app/page.tsx', start: 'src/routes/index.tsx', vite: 'src/App.tsx' }[kind], [folder] = at[kind];
  const from = kind === 'next' ? '@/lib/breads' : '../data/breads', first = kind === 'next' ? '"use client";\n\n' : '';
  const change = (p, was, to) => { if (!files[p].includes(was)) throw new Error(`${p} has no ${was}`); files[p] = files[p].replace(was, to); };
  files[`${folder}breads.ts`] = list(kind);
  if (kind !== 'next') files[`${folder}types.ts`] = type;
  files[`${root}components/BreadList.tsx`] = first + listed(from);
  files[`${root}components/BreadDetail.tsx`] = detail(from, kind);
  change(page, '<Shelf />', '<Shelf />\n      <BreadList />');
  change(page, 'import Shelf', `import BreadList from "${{ next: '@/', start: '../', vite: './' }[kind]}components/BreadList";\nimport Shelf`);
  if (kind !== 'start') return;
  files['src/routes/breads.$slug.tsx'] = route;
  change('tsconfig.json', '"strict": true', '"strict": true,\n    "noUncheckedIndexedAccess": true,\n    "exactOptionalPropertyTypes": true');
}

export const sharedWords = (kind) => `${at[kind][0].replace(/^src\//, 'src/kiln/').replace(/^lib\//, 'kiln/lib/')}breads.json`;
/** [pointer, what is there, what the third build has]; the first picture is the one the code brings, but in Next.js. */
export const SHARED = (kind) => [
  ['/breads/0/name', 'White loaf', 'Country white'], ['/breads/1/name', 'Seed loaf', 'Loaf with seven seeds'], ['/breads/1/text', 'Six seeds & a pinch of salt.', 'Seven seeds & <no> salt.'],
  ['/breads/2/text', 'Butter, eggs, “patience”.', 'Butter and eggs.'], ['/breads/0/photo/src', kind === 'next' ? '/pictures/oven.png' : '', '/pictures/new%20one.png'], ['/breads/1/days/0', 'Tuesday', 'Every Tuesday'],
  ['/bakery/title', 'What we bake', 'Our breads'], ['/bakery/contact/hours', 'Open from six', 'Open from seven'], ['/steps/1', 'Let it rest', 'Let it rest for a day'],
];
