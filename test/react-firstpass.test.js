/**
 * The reader for an app React draws (src/react-firstpass.js): which words of a
 * component can be moved into a words file without changing what a visitor
 * sees, why every other one is left, the change itself, and the check of a
 * changed component. Nothing here writes a file.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sameCode } from '../scripts/react-apps/same-code.mjs';
import {
  readReact, tallyReact, shownText, passingParts, appSettings, wordsPathFor, wordsImportFor, wordsFileText,
  changeReact, checkReactChange, skippedPath, REASONS, TEXT_TAGS,
} from '../src/react-firstpass.js';

const PATH = 'src/components/Hero.tsx';
/** A component around some JSX. */
const comp = (jsx, before = '') => `${before}export default function Hero(props) {\n  return (\n    <section>\n      ${jsx}\n    </section>\n  );\n}\n`;
const NONE = Object.fromEntries(REASONS.map(r => [r, 0]));
/** `safe` elements are taken and the rest are left as `left` says. */
function counts(code, safe, left = {}, options = {}) {
  const r = readReact(code, options.path || PATH, options);
  assert.notEqual(r.unread, true, `read: ${code.slice(0, 120)}`);
  assert.equal(r.safe.length, safe, `${code}\n${JSON.stringify(r, null, 1)}`);
  assert.deepEqual(r.left, { ...NONE, ...left }, code);
  assert.equal(r.total, safe + Object.values(r.left).reduce((a, b) => a + b, 0));
  return r;
}
/** The change is made and passes its own check, with the words read back from the file's text. */
function changed(code, options = {}) {
  const { path = PATH, ...opts } = options;
  const c = changeReact(path, code, opts);
  assert.ok(c.text, `changed: ${JSON.stringify(c)}\n${code}`);
  assert.equal(checkReactChange({ path, before: code, after: c.text, words: JSON.parse(c.wordsText), ...opts }), null, c.text);
  return c;
}
const nothing = (code, options = {}) => assert.deepEqual(changeReact(PATH, code, options), { none: true }, code);

test('react reader: words written in an element of the page are taken, in any of the tags and no other', () => {
  for (const tag of TEXT_TAGS) counts(comp(`<${tag}>Some words</${tag}>`), 1);
  counts(comp('<code>npm start</code>'), 0, { otherTag: 1 });
  counts(comp('<Card>Words</Card>'), 0, { otherPart: 1 });
  counts(comp('<select><option>One</option></select>'), 0, { otherTag: 1 });
  counts(comp('<svg><text>Words</text></svg><p>—</p><span>★</span>'), 0);
  counts(comp('<span className="material-icons">home</span><span className="sr-only">Menu</span>'), 0);
});

test('react reader: every other element is left under the reason that fits', () => {
  const whole = { pieces: false };
  counts(comp('<p>Hello {name}</p>'), 0, { mixed: 1 }, whole);
  counts(comp('<p>{open ? "Close" : "Open"}</p>'), 0, { fromCode: 1 });
  counts(comp('<h1>{props.title}</h1>'), 0, { otherPart: 1 });
  counts('export function H({ title }) { return <h1>{title}</h1>; }', 0, { otherPart: 1 });
  counts(comp('<h1>Build <span>faster</span> sites</h1>'), 1, { withTags: 1 }, whole);      // the span's own words can be marked, the rest cannot
  counts(comp('<button>Start <Arrow /></button>'), 0, { withTags: 1 }, whole);
  counts(comp('<p ref={x}>Hello {name}</p><Card>Go <b>now</b></Card>'), 1, { mixed: 1, withTags: 1 });      // where the pieces cannot be taken either
  counts(comp('<p data-kiln-source="src/kiln/a.json#/p">Words</p><div data-cms="x"><p>Words</p></div>'), 0, { marked: 2 });
  counts(comp('<p dangerouslySetInnerHTML={{ __html: "x" }}>Words</p>'), 0, { fromCode: 1 });
  counts(comp('<span ref={count}>0</span>'), 0, { fromCode: 1 });                     // a script fills it in
  counts('const row = { text: <p>Words</p> };\nconst helper = () => <p>Words</p>;', 0, { outside: 2 });
  counts(comp('<p>one\ttwo</p><p>a&#32;</p>'), 0, { odd: 2 });
  counts(comp('<Trans>Hello <b>world</b></Trans>'), 0);
});

test('react reader: what counts as a component', () => {
  counts('const Hero = () => <p>Words</p>;', 1);
  counts('export default () => <p>Words</p>;', 1);
  counts('const Hero = React.memo(forwardRef((props, ref) => <p>Words</p>));', 1);
  counts('class Hero extends React.Component { render() { return <p>Words</p>; } }', 1);
  counts('function Hero() { const row = () => <p>Words</p>; return row(); }', 1);
  counts('export const Route = createFileRoute("/")({ component: () => <p>Words</p> });', 1);
});

test('react reader: files that are not looked at, and files it cannot follow', () => {
  for (const p of ['src/components/ui/button.tsx', 'src/a.test.tsx', 'src/A.stories.tsx', 'vite.config.js', 'src/a.ts', 'app/opengraph-image.tsx', 'emails/Welcome.tsx', 'src/kiln/x.js']) assert.ok(skippedPath(p), p);
  for (const p of ['src/App.tsx', 'app/page.tsx', 'src/routes/index.tsx', 'components/hero.jsx', 'src/pages/Index.js']) assert.equal(skippedPath(p), null, p);
  assert.deepEqual(readReact('export default function (', PATH), { unread: true });
  assert.deepEqual(readReact(null, PATH), { unread: true });
  assert.deepEqual(changeReact(PATH, 'const <<<'), { left: 'unread' });
});

test('react reader: words exactly as React shows them', () => {
  const shown = (jsx) => changed(comp(jsx)).words[Object.keys(changed(comp(jsx)).words)[0]];
  assert.equal(shown('<p>Fish &amp; chips&nbsp;&copy; &#8217;</p>'), 'Fish & chips\u00a0© ’');
  assert.equal(shown('<p>\n        One line\n        and   the next\n\n        and another\n      </p>'), 'One line and   the next and another');
  assert.equal(shown('<p> spaces stay </p>'), ' spaces stay ');
  assert.equal(shown('<p>Hello{" "}\n        {"wor"}{`ld`}</p>'), 'Hello world');
  assert.equal(shown('<p>{"It\'s &amp; \\"quoted\\""}</p>'), 'It\'s &amp; "quoted"');
  assert.equal(shown('<p>&notathing; &rarr;</p>'), '&notathing; →');
  assert.equal(shownText('a\u00a0\nb', 'a\u00a0\nb'), null, 'a rare space at the end of a line is read in different ways');
  assert.equal(shownText('10\u00a0000', '10\u00a0000'), '10\u00a0000');
});

test('react change: the import, the value and the mark, and not a space more', () => {
  const c = changed('"use client";\nimport { Zap } from "lucide-react"; // icons\n\nexport default function Hero() {\n  return (\n    <section>\n      <h1 className="x">Build faster</h1>\n      <p\n        className="y"\n      >\n        Two\n        lines &amp; more\n      </p>\n      <p>Again</p>\n    </section>\n  );\n}\n');
  assert.equal(c.text, '"use client";\nimport { Zap } from "lucide-react"; // icons\nimport kilnWords from "../kiln/components/Hero.json";\n\nexport default function Hero() {\n  return (\n    <section>\n      <h1 className="x" data-kiln-source="src/kiln/components/Hero.json#/h1">{kilnWords.h1}</h1>\n      <p\n        className="y" data-kiln-source="src/kiln/components/Hero.json#/p"\n      >\n        {kilnWords.p}\n      </p>\n      <p data-kiln-source="src/kiln/components/Hero.json#/p_2">{kilnWords.p_2}</p>\n    </section>\n  );\n}\n');
  assert.equal(c.wordsText, '{\n  "h1": "Build faster",\n  "p": "Two lines & more",\n  "p_2": "Again"\n}\n');
  assert.equal(c.wordsPath, 'src/kiln/components/Hero.json');
});

test('react change: where the import goes', () => {
  assert.match(changed('"use client"\n\nexport default function A() { return <p>Words</p> }\n').text, /^"use client"\nimport kilnWords from "[^"]+";\n\n/);
  assert.match(changed('// a note\nexport default function A() { return <p>Words</p> }\n').text, /^\/\/ a note\nimport kilnWords/);
  assert.match(changed('\ufeffimport a from "a";\r\nexport default () => <p>Words</p>;\r\n').text, /^\ufeffimport a from "a";\r\nimport kilnWords from "[^"]+";\r\nexport/);
  assert.match(changed('import a from "a";\nconst b = 1;\nimport {\n  c,\n} from "c";\nexport default () => <p>Words</p>;').text, /from "c";\nimport kilnWords/);
  assert.deepEqual(changeReact(PATH, 'import a from "a"; export default () => <p>Words</p>;'), { left: 'place' });
  assert.deepEqual(changeReact(PATH, 'import kilnWords from "a";\nexport default () => <p>Words</p>;'), { left: 'name' });
});

test('react change: paths', () => {
  assert.equal(wordsPathFor('src/components/Hero.tsx'), 'src/kiln/components/Hero.json');
  assert.equal(wordsPathFor('app/page.tsx'), 'kiln/app/page.json');
  assert.equal(wordsPathFor('src/App.jsx'), 'src/kiln/App.json');
  assert.equal(wordsPathFor('apps/web/src/routes/blog.$slug.tsx', { base: 'apps/web' }), 'apps/web/src/kiln/routes/blog.$slug.json');
  assert.equal(wordsPathFor('other/src/App.tsx', { base: 'apps/web' }), null);
  assert.equal(wordsPathFor('src/../x.tsx'), null);
  assert.equal(wordsPathFor('src/a b.tsx'), null);
  assert.equal(wordsImportFor('src/components/Hero.tsx'), '../kiln/components/Hero.json');
  assert.equal(wordsImportFor('src/App.tsx'), './kiln/App.json');
  assert.equal(wordsImportFor('app/(site)/about/page.tsx'), '../../../kiln/app/(site)/about/page.json');
  assert.equal(wordsImportFor('page.tsx'), './kiln/page.json');
  assert.equal(wordsImportFor('web/app/page.tsx', { base: 'web' }), '../kiln/app/page.json');
});

const LIST = 'const features = [\n  { icon: Zap, title: "Fast", text: \'It\\\'s quick\', href: "/fast" },\n  { icon: Star, title: "Good", text: `Very good`, href: "/good" },\n];\n';
test('react change: a list written out in the file keeps its place and shape', () => {
  const c = changed(comp('{features.map((feature) => (\n        <a key={feature.title} href={feature.href}>\n          <feature.icon className="w-4" />\n          <h3>{feature.title}</h3>\n          <p className="t">{feature.text}</p>\n        </a>\n      ))}', LIST));
  assert.match(c.text, /\{ icon: Zap, title: kilnWords\.features\[0\]\.title, text: kilnWords\.features\[0\]\.text, href: "\/fast" \}/);
  assert.match(c.text, /features\.map\(\(feature, i\) => \(/);
  assert.ok(c.text.includes('<h3 data-kiln-source={`src/kiln/components/Hero.json#/features/${i}/title`}>{feature.title}</h3>'), c.text);
  assert.deepEqual(c.words, { features: [{ title: 'Fast', text: "It's quick" }, { title: 'Good', text: 'Very good' }] });
  assert.deepEqual(c.pieces.map(p => p.pointer), ['/features/0/title', '/features/0/text', '/features/1/title', '/features/1/text']);
});

test('react change: the map\'s own index is used, and one is added with a name nothing else has', () => {
  assert.match(changed(comp('{features.map((f, n) => <p key={n}>{f.title}</p>)}', LIST)).text, /features\/\$\{n\}\/title/);
  assert.match(changed(comp('{features.map(f => <p>{f.title}</p>)}', LIST)).text, /features\.map\(\(f, i\) => <p data-kiln-source=\{`src\/kiln\/components\/Hero\.json#\/features\/\$\{i\}\/title`\}>/);
  assert.match(changed(comp('{features.map(({ title, icon: Icon }) => <p><Icon /><b>{title}</b></p>)}', `const i = 1;\n${LIST}`)).text, /\(\{ title, icon: Icon \}, index\) =>/);
  assert.match(changed(comp('{features.map((f: Feature) => <p>{f.title}</p>)}', LIST)).text, /\(\(f: Feature, i\) =>/);
  assert.match(changed(comp('{features.map(function (f) { const { title } = f; return <p>{title}</p>; })}', LIST)).text, /function \(f, i\)/);
});

test('react change: lists inside lists, lists of words, objects, and the item that is open', () => {
  const plans = 'const plans = [{ name: "Free", points: ["One", "Two"] }, { name: "Pro", points: ["Three"] }];\n';
  const c = changed(comp('{plans.map((plan) => <div><h3>{plan.name}</h3><ul>{plan.points.map((point) => <li key={point}>{point}</li>)}</ul></div>)}', plans));
  assert.deepEqual(c.words, { plans: [{ name: 'Free', points: ['One', 'Two'] }, { name: 'Pro', points: ['Three'] }] });
  assert.match(c.text, /\/plans\/\$\{i\}\/points\/\$\{index\}`/);
  const d = changed(comp('{links.shop.map((l) => <a href={l.href}>{l.label}</a>)}<h2>{links.title}</h2>', 'const links = { title: "Shop", shop: [{ label: "New", href: "/new" }] };\n'));
  assert.deepEqual(d.words, { links: { title: 'Shop', shop: [{ label: 'New' }] } });
  assert.match(d.text, /<h2 data-kiln-source="src\/kiln\/components\/Hero\.json#\/links\/title">\{links\.title\}/);
  const e = changed('const quotes = [{ text: "One" }, { text: "Two" }];\nfunction Q() {\n  const [at, setAt] = useState(0);\n  const q = quotes[at];\n  const next = () => setAt((at + 1) % quotes.length);\n  return <p onClick={next}>{q.text}</p>;\n}\n');
  assert.match(e.text, /\/quotes\/\$\{at\}\/text/);
  const g = changed(comp('<ul>{["One", "Two"].map((x) => <li key={x}>{x}</li>)}</ul>{[{ icon: <A />, t: "Three" }].map((x, n) => <p key={n}><b>{x.t}</b><i>{x.icon}</i></p>)}'));
  assert.deepEqual(g.words, { list: ['One', 'Two'], list_2: [{ t: 'Three' }] });
  assert.match(g.text, /\{\[kilnWords\.list\[0\], kilnWords\.list\[1\]\]\.map\(\(x, i\) =>/);
  // The same name for both indexes: the outer one cannot be reached from the inner element.
  const f = changed(comp('{plans.map((plan, i) => <div><h3>{plan.name}</h3>{plan.points.map((point, i) => <li key={i}>{point}</li>)}</div>)}', plans));
  assert.deepEqual(f.words, { plans: [{ name: 'Free' }, { name: 'Pro' }] });
});

test('react reader: a string that code uses for anything but showing it is not moved', () => {
  const map = (inner) => comp(`{features.map((f) => ${inner})}`, LIST);
  for (const inner of [
    '<p id={f.title}>{f.title}</p>', '<a href={`/x/${f.title}`}>{f.title}</a>', '<p className={f.title}>{f.title}</p>',
    '<p onClick={() => pick(f.title)}>{f.title}</p>', '<p className={open === f.title ? "on" : ""}>{f.title}</p>',
    '<p style={{ color: f.title }}>{f.title}</p>', '<div><p>{f.title}</p>{icons[f.title]}</div>', '<div><p>{f.title}</p><Card title={f.title} /></div>',
    '<div><p>{f.title}</p><Card {...f} /></div>', '<div><p>{f.title}</p>{show(f)}</div>', '<div><p>{f.title}</p>{f.title.split(" ")[1][0]}</div>',
    '<div><p>{f.title}</p><Badge>{f.title}</Badge></div>', '<div><p>{f.title}</p><select><option>{f.title}</option></select></div>', '{ switch (f.title) { case "Fast": return null; } return <p>{f.title}</p>; }',
  ]) nothing(map(inner));
  // These say it, ask whether it is there, or show a part of it.
  for (const inner of [
    '<div key={f.title}><img alt={f.title} src="/a.png" /><p>{f.title}</p></div>', '<div aria-label={`About ${f.title}`}><p>{f.title}</p></div>',
    '<div>{f.title && <p>{f.title}</p>}</div>', '<div><span>{f.title.charAt(0)}</span><p>{f.title}</p></div>',
    '<div><span>{f.title.split(" ").map((n) => n[0]).join("")}</span><p>{f.title}</p></div>',
  ]) changed(map(inner));
  nothing(map('<p key={f.title}>{f.title}</p>'), { keys: false });
});

test('react reader: a list that cannot be followed is left whole', () => {
  const p = '<p>{f.title}</p>';
  for (const code of [
    comp(`{features.filter((f) => f.on).map((f) => ${p})}`, LIST), comp(`{features.slice(0, 2).map((f) => ${p})}`, LIST), comp(`{[...features, ...features].map((f) => ${p})}`, LIST),
    comp(`{features.map((f) => ${p})}`, `${LIST}features.push({ title: "More" });\n`), comp(`{features.map((f) => ${p})}`, `${LIST}features[0].title = "Other";\n`),
    comp(`{features.map((f) => ${p})}`, `export ${LIST}`), comp(`{features.map((f) => ${p})}`, `${LIST}export { features };\n`), comp(`{features.map((f) => ${p})}`, LIST.replace('const', 'let')),
    comp(`{features.map((f) => ${p})}`, `${LIST}type Title = (typeof features)[number]["title"];\n`), comp(`{features.map((f) => ${p})}`, `${LIST}useIt(features);\n`),
    comp(`{features.map((f) => ${p})}`, 'const features = [{ title: t("a") }, { title: "b" }];\n'), comp(`{features.map((f) => ${p})}`, 'const features = [{ title: "a" }, ...more];\n'),
    comp(`{features.map((f) => ${p})}`, 'const features = [{ title: "a" }, { name: "b" }];\n'), comp(`{features.map(draw)}`, LIST),
    comp(`{features.map((f) => { f = other; return ${p}; })}`, LIST),
  ]) counts(code, 0, readReact(code, PATH).left);
  // Missing in one item, and only shown where it is there.
  assert.deepEqual(changed(comp('{features.map((f) => <div>{f.title && <p>{f.title}</p>}</div>)}', 'const features = [{ title: "a" }, { name: "b" }];\n')).words, { features: [{ title: 'a' }, {}] });
});

test('react reader: a list with a written type is moved only when the type takes any string', () => {
  const list = (type, rest = '') => comp('{list.map((x) => <p>{x.title}</p>)}', `${rest}const list${type} = [{ title: "Fast" }];\n`);
  for (const code of [list(': { title: string }[]'), list(': Item[]', 'interface Item { title: string; icon?: Icon }\n'), list(': Array<Item>', 'type Item = { title: string | null };\n'), list(': readonly Item[]', 'type Item = { title: React.ReactNode };\n')]) changed(code);
  for (const code of [list(': { title: "Fast" | "Slow" }[]'), list(': Item[]', 'import { Item } from "./types";\n'), list(': Item[]', 'interface Item extends Base { name: string }\n')]) nothing(code);
  changed(list('').replace('];', '] as const;'));
  changed(list('').replace('];', '] satisfies { title: string }[];'));
  nothing(list('').replace('];', '] satisfies Item[];'));
});

test('react reader: names that mean something else inside are not mixed up', () => {
  // The inner `features` is another one: the outer list is not what is shown there.
  const c = changed('const features = [{ title: "Outer" }];\nfunction A() { return <div>{features.map((f) => <p>{f.title}</p>)}</div>; }\nfunction B({ features }) { features.sort(); return <div>{features.map((f) => <p>{f.title}</p>)}</div>; }\n');
  assert.deepEqual(c.words, { features: [{ title: 'Outer' }] });
  assert.equal(c.text.split('data-kiln-source').length, 2);
  // One made in a block may or may not be meant: left alone.
  nothing('const features = [{ title: "Outer" }];\nfunction A() { if (x) { const features = get(); use(features); } return <div>{features.map((f) => <p>{f.title}</p>)}</div>; }\n');
  // Made in a block of another function: it cannot be this one.
  changed('const features = [{ title: "Outer" }];\nfunction A() { useEffect(() => { if (x) { const i = 1; show(i); } }); return <div>{features.map((f, i) => <p key={i}>{f.title}</p>)}</div>; }\n');
  // Two lists of one name, each in its own component.
  const d = changed('function A() { const l = ["One"]; return <ul>{l.map((x) => <li>{x}</li>)}</ul>; }\nfunction B() { const l = ["Two"]; return <ul>{l.map((x) => <li>{x}</li>)}</ul>; }\n');
  assert.deepEqual(d.words, { l: ['One'], l_2: ['Two'] });
});

test('react reader: parts that hand a mark on to the element that shows the words', () => {
  counts(comp('<motion.h1 {...fade}>Words</motion.h1>', 'import { motion } from "framer-motion";\n'), 1);
  counts(comp('<motion.h1>Words</motion.h1>', 'import { motion } from "./mine";\n'), 0, { otherPart: 1 });
  counts(comp('<Link to="/">Words</Link>', 'import { Link } from "react-router-dom";\n'), 1);
  counts(comp('<Link href="/">Words</Link>', 'import Link from "next/link";\n'), 1);
  counts(comp('<Link href="/" legacyBehavior>Words</Link>', 'import Link from "next/link";\n'), 0, { otherPart: 1 });
  const files = [
    { path: 'src/components/ui/button.tsx', text: 'import { Slot } from "@radix-ui/react-slot";\nconst Button = React.forwardRef<A, B>(({ className, asChild = false, ...props }, ref) => {\n  const Comp = asChild ? Slot : "button";\n  return <Comp className={cn(className)} ref={ref} {...props} />;\n});\nconst buttonVariants = cva("x");\nexport { Button, buttonVariants };\n' },
    { path: 'src/components/ui/card.tsx', text: 'function CardTitle({ className, children, ...props }) { return <h3 {...props}>{children}</h3>; }\nfunction CardBox({ children, ...props }) { return <div {...props}><b>{children}</b></div>; }\nfunction CardLoad({ children, ...props }) { return <div {...props}>{children}{icon}</div>; }\nfunction CardMaybe(props) { if (x) return null; return <div {...props} />; }\nfunction Plain(props) { return <div {...props} />; }\nfunction Choice(props) { return <option {...props} />; }\nexport { CardTitle, CardBox, CardLoad, CardMaybe, Plain, Choice };\n' },
    { path: 'src/components/ui/dialog.tsx', text: 'import * as D from "@radix-ui/react-dialog";\nconst DialogTitle = ({ className, ...props }) => <D.Title {...props} />;\nconst DialogContent = ({ children, ...props }) => <D.Portal><D.Content {...props}>{children}<X /></D.Content></D.Portal>;\nexport { DialogTitle, DialogContent };\n' },
  ];
  const passes = passingParts(files);
  assert.deepEqual(passes, { 'src/components/ui/button': ['Button'], 'src/components/ui/card': ['CardBox>', 'CardTitle', 'Plain'], 'src/components/ui/dialog': ['DialogTitle'] });
  assert.deepEqual(passingParts([...files, { path: 'src/components/Big.tsx', text: 'import { Button } from "@/components/ui/button";\nexport default function Big(props) { return <Button size="lg" {...props} />; }' }])['src/components/Big'], ['default']);
  const code = comp('<Button size="lg">Start</Button><Button asChild><a href="/">Go</a></Button><CardTitle>Title</CardTitle><CardBox>Box</CardBox>', 'import { Button } from "@/components/ui/button";\nimport { CardTitle, CardBox } from "./ui/card";\n');
  counts(code, 4, {}, { passes });
  counts(code, 1, { otherPart: 3 });
  assert.match(changed(code, { passes }).text, /<Button size="lg" data-kiln-source="src\/kiln\/components\/Hero\.json#\/button">\{kilnWords\.button\}<\/Button>/);
});

test('react reader: parts that show the words they are given inside themselves, such as a question and its answer', () => {
  const ui = (name, text) => ({ path: `src/components/ui/${name}.tsx`, text });
  // shadcn's accordion as it was until 2024, and as it is now.
  const old = ui('accordion', 'import * as React from "react";\nimport * as AccordionPrimitive from "@radix-ui/react-accordion";\nimport { ChevronDown } from "lucide-react";\nconst Accordion = AccordionPrimitive.Root;\nconst AccordionItem = React.forwardRef<A, B>(({ className, ...props }, ref) => <AccordionPrimitive.Item ref={ref} className={cn("border-b", className)} {...props} />);\nconst AccordionTrigger = React.forwardRef<A, B>(({ className, children, ...props }, ref) => (\n  <AccordionPrimitive.Header className="flex">\n    <AccordionPrimitive.Trigger ref={ref} className={cn("flex", className)} {...props}>\n      {children}\n      <ChevronDown className="h-4 w-4" />\n    </AccordionPrimitive.Trigger>\n  </AccordionPrimitive.Header>\n));\nconst AccordionContent = React.forwardRef<A, B>(({ className, children, ...props }, ref) => (\n  <AccordionPrimitive.Content ref={ref} className="text-sm" {...props}>\n    <div className={cn("pb-4 pt-0", className)}>{children}</div>\n  </AccordionPrimitive.Content>\n));\nexport { Accordion, AccordionItem, AccordionTrigger, AccordionContent };\n');
  const now = ui('faq', 'import { Accordion as AccordionPrimitive } from "radix-ui";\nimport { ChevronDownIcon } from "lucide-react";\nfunction AccordionTrigger({ className, children, ...props }: React.ComponentProps<typeof AccordionPrimitive.Trigger>) {\n  return (\n    <AccordionPrimitive.Header className="flex">\n      <AccordionPrimitive.Trigger data-slot="accordion-trigger" className={cn("flex", className)} {...props}>\n        {children}\n        <ChevronDownIcon />\n      </AccordionPrimitive.Trigger>\n    </AccordionPrimitive.Header>\n  );\n}\nfunction AccordionContent({ className, children, ...props }) {\n  return <AccordionPrimitive.Content {...props}><div className={cn("pt-0", className)}>{children}</div></AccordionPrimitive.Content>;\n}\nexport { AccordionTrigger, AccordionContent };\n');
  const more = [
    ui('menu', 'import * as M from "@radix-ui/react-dropdown-menu";\nimport { DropdownMenu as D } from "radix-ui";\nconst Item = ({ className, ...props }) => <M.Item {...props} />;\nconst Item2 = (props) => <D.Item {...props} />;\nexport { Item, Item2 };\n'),
    ui('tabs', 'import * as T from "@radix-ui/react-tabs";\nconst TabsContent = (props) => <T.Content {...props} />;\nexport { TabsContent };\n'),
    // Said twice, shown in a second place, words or code of its own beside them, not always drawn: none of these.
    ui('tooltip', 'import * as T from "@radix-ui/react-tooltip";\nexport const Tip = (props) => <T.Content {...props} />;\n'),
    ui('select', 'import * as S from "@radix-ui/react-select";\nexport const SelectItem = ({ children, ...props }) => <S.Item {...props}><S.ItemText>{children}</S.ItemText></S.Item>;\n'),
    ui('odd', 'import { Star } from "./mine";\nimport { X } from "lucide-react";\nexport const Words = ({ children, ...props }) => <p {...props}><b>{children}</b> now</p>;\nexport const Mine = ({ children, ...props }) => <p {...props}>{children}<Star /></p>;\nexport const Twice = ({ children, ...props }) => <p {...props}><b>{children}</b><i>{children}</i></p>;\nexport const Maybe = ({ children, open, ...props }) => <p {...props}><b>{open && children}</b></p>;\nexport const Named = ({ children, ...props }) => <p {...props}><X>close</X>{children}</p>;\nexport const Drawn = ({ children, ...props }) => <p {...props}><svg><title>arrow</title></svg>{children}</p>;\nexport const Fine = ({ children, ...props }) => <p {...props}><svg viewBox="0 0 1 1"><path d="M0 0" /></svg>{/* the words */}<span>{children}</span></p>;\nexport const Spaced = ({ children, ...props }) => <button {...props}>{children} <X />{" "}</button>;\nexport const InFragment = ({ children, ...props }) => <p {...props}><>{children}</></p>;\nexport const Spoken = ({ children, ...props }) => <p {...props}><X /><span className="sr-only">{children}</span></p>;\nexport const Unseen = ({ children, ...props }) => <p {...props}><noscript>{children}</noscript></p>;\n'),
  ];
  const passes = passingParts([old, now, ...more]);
  assert.deepEqual(passes, {
    'src/components/ui/accordion': ['AccordionContent>', 'AccordionTrigger>'], 'src/components/ui/faq': ['AccordionContent>', 'AccordionTrigger>'],
    'src/components/ui/menu': ['Item', 'Item2'], 'src/components/ui/tabs': ['TabsContent'], 'src/components/ui/odd': ['Fine>', 'Spaced>'],
  });
  const top = 'import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";\n';
  const list = changed(`${top}const faqs = [{ q: "Do you deliver?", a: "On Saturdays." }, { q: "By card?", a: "Yes." }];\nexport default function Faq() { return <Accordion type="single">{faqs.map((faq, i) => (<AccordionItem key={i} value={`+"`${i}`"+`}><AccordionTrigger className="text-left">{faq.q}</AccordionTrigger><AccordionContent>{faq.a}</AccordionContent></AccordionItem>))}</Accordion>; }\n`, { passes });
  assert.match(list.text, /<AccordionTrigger className="text-left" data-kiln-inside=\{`src\/kiln\/components\/Hero\.json#\/faqs\/\$\{i\}\/q`\}>\{faq\.q\}<\/AccordionTrigger>/);
  assert.match(list.text, /<AccordionContent data-kiln-inside=\{`src\/kiln\/components\/Hero\.json#\/faqs\/\$\{i\}\/a`\}>/);
  assert.deepEqual(list.words, { faqs: [{ q: 'Do you deliver?', a: 'On Saturdays.' }, { q: 'By card?', a: 'Yes.' }] });
  const one = comp('<AccordionTrigger>Do you deliver?</AccordionTrigger><AccordionContent>Only <b>on</b> Saturdays.</AccordionContent>', top);
  counts(one, 2, { withTags: 1 }, { passes });                 // the bold word is an element of its own; the words beside it have no place that could be named
  const after = changed(one, { passes });
  assert.match(after.text, /<AccordionTrigger data-kiln-inside="src\/kiln\/components\/Hero\.json#\/\w+">\{kilnWords\.\w+\}<\/AccordionTrigger>/);
  // The other mark there would name an element that holds more than the words.
  assert.equal(checkReactChange({ path: PATH, before: one, after: after.text.replace('<AccordionTrigger data-kiln-inside', '<AccordionTrigger data-kiln-source'), words: after.words, passes }), 'unsafe');
});

test('react change: words beside tags or code are taken piece by piece, nothing is wrapped', () => {
  const code = comp('<h1>Build <span>faster</span> sites{" "}\n        <b>now</b></h1>\n      <button>Start <Arrow /></button>\n      <p>© {year} Acme</p>');
  const c = changed(code);
  assert.deepEqual(c.words, { h1: ['Build ', ' sites '], span: 'faster', b: 'now', button: ['Start '], p: [' Acme'] });
  assert.ok(c.text.includes('<h1 data-kiln-pieces="src/kiln/components/Hero.json#/h1?at=0,2">{kilnWords.h1[0]}<span data-kiln-source="src/kiln/components/Hero.json#/span">{kilnWords.span}</span>{kilnWords.h1[1]}\n        <b '), c.text);
  counts(code, 5);
  // Turned off, only elements with nothing but words are taken, and the check does not let pieces through.
  counts(code, 2, { withTags: 2, mixed: 1 }, { pieces: false });
  assert.deepEqual(changed(code, { pieces: false }).words, { span: 'faster', b: 'now' });
  assert.equal(checkReactChange({ path: PATH, before: code, after: c.text, words: c.words, pieces: false }), 'unsafe');
  // What stands inside such an element and is not taken is the same before and after.
  changed(comp('<h2>Hi {props.name}, <em>{props.day}</em> <i>{open ? "a" : "b"}</i> <Card>Words</Card></h2>'));
});

test('react change: lists left alone when the caller says so, and the check holds to it', () => {
  const code = comp('<h1>Words</h1><h2>All {n} <b>{features[0].title}</b></h2>{features.map((f) => <p>{f.title}</p>)}', LIST), off = { lists: false };
  assert.deepEqual(changed(code, off).words, { h1: 'Words', h2: ['All '] });
  counts(code, 2, { inList: 2 }, off);
  counts(code, 4);
  const c = changed(code);
  assert.deepEqual(c.words, { h1: 'Words', h2: ['All '], features: [{ title: 'Fast' }, { title: 'Good' }] });
  assert.equal(checkReactChange({ path: PATH, before: code, after: c.text, words: c.words, ...off }), 'unsafe');
  nothing(comp('{features.map((f) => <p>{f.title}</p>)}', LIST), off);
});

test('react check: anything else that changed is found', () => {
  const before = comp('<h1 className="x">Build faster</h1>\n      {features.map((f) => <p>{f.title}</p>)}', LIST);
  const c = changed(before), words = c.words;
  const check = (after, w = words) => checkReactChange({ path: PATH, before, after, words: w });
  assert.equal(check(c.text), null);
  assert.equal(check(c.text, {}), 'words');
  assert.equal(check(c.text, { ...words, h1: 'Build slower' }), 'value');
  assert.equal(check(c.text, { ...words, extra: 'More' }), 'value');
  assert.equal(check(c.text, { ...words, n: 1 }), 'words');
  assert.equal(check(c.text.replace('className="x"', 'className="y"')), 'differs');
  assert.equal(check(c.text.replace('<section>', '<section >')), 'differs');
  assert.equal(check(c.text.replace('#/h1"', '#/h2"')), 'place');
  assert.equal(check(c.text.replace('/title`', '/text`')), 'place');
  assert.equal(check(c.text.replace('features[0].title', 'features[1].title')), 'value');
  assert.equal(check(c.text.replace(/import kilnWords.*\n/, '')), 'import');
  assert.equal(check(c.text.replace(' data-kiln-source="src/kiln/components/Hero.json#/h1"', '')), 'place');
  assert.equal(check(`${c.text}\nalert(1);\n`), 'differs');
  assert.equal(check(c.text.replace('href: "/fast"', 'href: kilnWords.features[0].title')), 'value');
  assert.equal(check('const <<<'), 'unread');
  assert.deepEqual(changeReact(PATH, c.text), { none: true }, 'a second time there is nothing left to do');
});

test('react reader: what an app\'s build takes', () => {
  const app = (build, ts, deps = {}) => [{ path: 'package.json', text: JSON.stringify({ scripts: { build }, dependencies: deps }) }, { path: 'tsconfig.app.json', text: ts }];
  assert.deepEqual(appSettings(app('vite build', '{}')), { json: true, lists: true, why: null });
  assert.equal(appSettings(app('tsc -b && vite build', '{ /* a note */ "compilerOptions": { "moduleResolution": "bundler", "paths": { "@/*": ["./src/*"] }, }, }')).json, true);
  assert.equal(appSettings(app('tsc && vite build', '{ "compilerOptions": { "moduleResolution": "node" } }')).json, false);
  assert.equal(appSettings(app('tsc && vite build', '{ "compilerOptions": { "moduleResolution": "Bundler", "noUncheckedIndexedAccess": true } }')).lists, false);
  // Settings taken from another file may hold that one; said here to be off, it is off.
  const from = (more) => appSettings(app('tsc && vite build', `{ "extends": "@tsconfig/strictest", "compilerOptions": { "moduleResolution": "Bundler"${more} } }`));
  assert.deepEqual([from(''), from(', "noUncheckedIndexedAccess": false').lists], [{ json: true, lists: false, why: 'extends' }, true]);
  assert.deepEqual(appSettings(app('vite build', '{ "compilerOptions": { "noUncheckedIndexedAccess": true } }')), { json: true, lists: false, why: 'noUncheckedIndexedAccess' });
  assert.equal(appSettings(app('vite build', 'not a settings file')).json, true);
  assert.equal(appSettings(app('next build', '{ "compilerOptions": {} }', { next: '15' })).json, true);
  const code = comp('<h1>Words</h1>{features.map((f) => <p>{f.title}</p>)}', LIST);
  assert.deepEqual(changeReact(PATH, code, { lists: false }).words, { h1: 'Words' });
});

test('react reader: the numbers over many files', () => {
  const t = tallyReact([{ path: PATH, text: comp('<p>Words</p><p>Hi {name}</p>') }, { path: 'src/a.test.tsx', text: '' }, { path: 'src/B.tsx', text: 'const <' }]);
  assert.deepEqual([t.files, t.skipped, t.total, t.safe, t.strings, t.left.mixed, t.unread], [2, 1, 2, 2, 2, 0, ['src/B.tsx']]);
  const whole = tallyReact([{ path: PATH, text: comp('<p>Words</p><p>Hi {name}</p>') }], { pieces: false });
  assert.deepEqual([whole.total, whole.safe, whole.strings, whole.left.mixed], [2, 1, 1, 1]);
  assert.equal(wordsFileText({ a: 'x' }), '{\n  "a": "x"\n}\n');
});

test('react change: a compiler that is not Kiln\'s reads the same program before and after', async () => {
  const lines = [
    '<p>Fish &amp; chips&nbsp;&copy; &#8217; &hellip;</p>', '<p>\n   One\n   two   three\n\n  four </p>', '<p> a </p>', '<p>\r\n  One\r\n  two\r\n</p>',
    '<p className="x">Hello{" "}\n   {"wor"}{`ld`}</p>', '<h1>Build <span>faster</span> sites{" "}\n <b>now</b></h1>', '<p>It\'s “q” \\n {\'\\n\'}</p>', '<p>10\u00a0000 — &lt;b&gt; &apos;x&apos; &bogus; & </p>',
    '{f.map(x => <p key={x.t}>{x.t}</p>)}', '{["a", "b"].map((x) => <b>{x}</b>)}', '{f.map(function (x) { return <i>{x.t}</i>; })}', '<button>Go <Arrow /></button>', '<p>© {year} Acme,\n  Inc.</p>',
  ];
  for (const jsx of lines) for (const pieces of [false, true]) {
    const code = `const f = [{ t: 'It\\'s \\u00e9', u: "/x" }, { t: \`Two\n lines\` }];\nexport default function H() {\n  return <div>${jsx}</div>;\n}\n`;
    const c = changeReact(PATH, code, { pieces });
    if (c.none) continue;
    assert.equal(checkReactChange({ path: PATH, before: code, after: c.text, words: c.words, pieces }), null, c.text);
    const [was, now] = await sameCode(PATH, code, c.text, c.words);
    assert.equal(now, was, c.text);
  }
});
