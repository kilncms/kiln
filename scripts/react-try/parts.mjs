/**
 * What the try-out apps have beside the apps of test/react-sites.js: a menu
 * and a second page, a part with state of its own, one that comes late, and
 * for Vite the parts shadcn adds (its own wrappers, over the real Radix).
 */
const COUNT = `"use client";
import { useState } from "react";

export default function Count() {
  const [n, setN] = useState(0);
  return (
    <div className="count">
      <button type="button" onClick={() => setN(n + 1)}>Put one in the basket</button>
      <output>{n}</output>
    </div>
  );
}
`;
const STORY = `export default function Story() {
  return (
    <section>
      <h1>How we began</h1>
      <p>We started with one oven in 1998.</p>
    </section>
  );
}
`;
const nav = (from, attr) => `import { Link } from "${from}";

export default function Nav() {
  return (
    <nav>
      <Link ${attr}="/">Home</Link>
      <Link ${attr}="/about">Our story</Link>
    </nav>
  );
}
`;

/** Questions and answers as v0 and Lovable write them. On a server only the question is drawn. */
const FAQ = (ui) => `import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "${ui}";

const faqs = [
  { q: "Do you deliver?", a: "Only on Saturdays." },
  { q: "Can I pay by card?", a: "Yes, any card will do." },
];

export default function Faq() {
  return (
    <Accordion type="single" collapsible className="faq">
      {faqs.map((faq, i) => (
        <AccordionItem key={i} value={\`q\${i}\`}>
          <AccordionTrigger>{faq.q}</AccordionTrigger>
          <AccordionContent>{faq.a}</AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
`;

export const NEXT_MORE = {
  'next.config.mjs': `/** @type {import('next').NextConfig} */
const nextConfig = { images: { unoptimized: true }, distDir: process.env.DIST_DIR || ".next" };

export default nextConfig;
`,
  'app/layout.tsx': `import type { Metadata } from "next";
import type { ReactNode } from "react";
import Nav from "@/components/Nav";

export const metadata: Metadata = { title: "The Bakery" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="page">
        <Nav />
        {children}
      </body>
    </html>
  );
}
`,
  'app/page.tsx': `import { Suspense } from "react";
import Count from "@/components/Count";
import Faq from "@/components/Faq";
import Features from "@/components/Features";
import Hero from "@/components/Hero";
import Prices from "@/components/Prices";

export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <main>
      <Hero />
      <Features />
      <Count />
      <Faq />
      <Suspense fallback={<i>...</i>}>
        <Prices />
      </Suspense>
    </main>
  );
}
`,
  'app/about/page.tsx': `import Story from "@/components/Story";

export default function About() {
  return (
    <main>
      <Story />
    </main>
  );
}
`,
  'components/Prices.tsx': `export default async function Prices() {
  await new Promise((r) => setTimeout(r, 700));
  return (
    <section>
      <h2>What it costs</h2>
      <p>Four dollars for a small loaf.</p>
    </section>
  );
}
`,
  'components/Nav.tsx': nav('next/link', 'href').replace('{ Link }', 'Link'),
  'components/Count.tsx': COUNT,
  'components/Story.tsx': STORY,
  'components/Faq.tsx': FAQ('@/components/ui/accordion'),
  'components/ui/accordion.tsx': () => `"use client";\n\n${ACCORDION}`,
};

export const START_MORE = {
  'src/routes/__root.tsx': (text) => text.replace('{ charSet: "utf-8" }', '{ charSet: "utf-8" }, { name: "viewport", content: "width=device-width, initial-scale=1" }').replace('component: () => <Outlet />,', 'component: () => (\n    <>\n      <Nav />\n      <Outlet />\n    </>\n  ),').replace('import type { ReactNode } from "react";', 'import type { ReactNode } from "react";\nimport Nav from "../components/Nav";'),
  'src/routes/index.tsx': (text) => text.replace('      <Features />\n', '      <Features />\n      <Count />\n      <Faq />\n').replace('import Features', 'import Faq from "../components/Faq";\nimport Features').replace('import Features', 'import Count from "../components/Count";\nimport Features'),
  'src/routes/about.tsx': `import { createFileRoute } from "@tanstack/react-router";
import Story from "../components/Story";

export const Route = createFileRoute("/about")({ component: About });

function About() {
  return (
    <main>
      <Story />
    </main>
  );
}
`,
  'src/components/Nav.tsx': nav('@tanstack/react-router', 'to'),
  'src/components/Count.tsx': COUNT,
  'src/components/Story.tsx': STORY,
  'src/components/Faq.tsx': FAQ('./ui/accordion'),
  'src/components/ui/accordion.tsx': () => ACCORDION,
};

// ── shadcn's own files, shortened to what matters here ───────────────────────
const CN = 'const cn = (...c: (string | undefined)[]) => c.filter(Boolean).join(" ");\n';
const wrap = (name, part, cls) => `const ${name} = React.forwardRef<React.ElementRef<typeof ${part}>, React.ComponentPropsWithoutRef<typeof ${part}>>(
  ({ className, ...props }, ref) => <${part} ref={ref} className={cn("${cls}", className)} {...props} />,
);
${name}.displayName = ${part}.displayName;
`;
const withInside = (name, part, cls, inside) => `const ${name} = React.forwardRef<React.ElementRef<typeof ${part}>, React.ComponentPropsWithoutRef<typeof ${part}>>(
  ({ className, children, ...props }, ref) => (
${inside.replace('<PART', `<${part} ref={ref} className={cn("${cls}", className)} {...props}`).replace('</PART>', `</${part}>`)}
  ),
);
${name}.displayName = ${part}.displayName;
`;
const DIALOG = `import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";

${CN}
const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogPortal = DialogPrimitive.Portal;
const DialogClose = DialogPrimitive.Close;

${wrap('DialogOverlay', 'DialogPrimitive.Overlay', 'overlay')}
${withInside('DialogContent', 'DialogPrimitive.Content', 'dialog', `    <DialogPortal>
      <DialogOverlay />
      <PART>
        {children}
        <DialogPrimitive.Close className="x">
          <svg viewBox="0 0 10 10" width="10" height="10"><path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" /></svg>
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      </PART>
    </DialogPortal>`)}
${wrap('DialogTitle', 'DialogPrimitive.Title', 'text-lg')}
${wrap('DialogDescription', 'DialogPrimitive.Description', 'text-sm')}
export { Dialog, DialogTrigger, DialogClose, DialogContent, DialogTitle, DialogDescription };
`;
const MENU = `import * as React from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";

${CN}
const DropdownMenu = DropdownMenuPrimitive.Root;
const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;

const DropdownMenuContent = React.forwardRef<React.ElementRef<typeof DropdownMenuPrimitive.Content>, React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Content>>(
  ({ className, sideOffset = 4, ...props }, ref) => (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content ref={ref} sideOffset={sideOffset} className={cn("menu", className)} {...props} />
    </DropdownMenuPrimitive.Portal>
  ),
);
DropdownMenuContent.displayName = DropdownMenuPrimitive.Content.displayName;
${wrap('DropdownMenuItem', 'DropdownMenuPrimitive.Item', 'item')}
${wrap('DropdownMenuLabel', 'DropdownMenuPrimitive.Label', 'label')}
export { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel };
`;
const ACCORDION = `import * as React from "react";
import * as AccordionPrimitive from "@radix-ui/react-accordion";

${CN}
const Accordion = AccordionPrimitive.Root;

${wrap('AccordionItem', 'AccordionPrimitive.Item', 'border-b')}
${withInside('AccordionTrigger', 'AccordionPrimitive.Trigger', 'trigger', `    <AccordionPrimitive.Header className="flex">
      <PART>
        {children}
        <svg viewBox="0 0 10 10" width="10" height="10"><path d="M1 3l4 4 4-4" stroke="currentColor" fill="none" /></svg>
      </PART>
    </AccordionPrimitive.Header>`)}
const AccordionContent = React.forwardRef<React.ElementRef<typeof AccordionPrimitive.Content>, React.ComponentPropsWithoutRef<typeof AccordionPrimitive.Content>>(
  ({ className, children, ...props }, ref) => (
    <AccordionPrimitive.Content ref={ref} className="overflow-hidden" {...props}>
      <div className={cn("pb-4 pt-0", className)}>{children}</div>
    </AccordionPrimitive.Content>
  ),
);
AccordionContent.displayName = AccordionPrimitive.Content.displayName;

export { Accordion, AccordionItem, AccordionTrigger, AccordionContent };
`;
const TABS = `import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";

${CN}
const Tabs = TabsPrimitive.Root;
${wrap('TabsList', 'TabsPrimitive.List', 'tabs')}
${wrap('TabsTrigger', 'TabsPrimitive.Trigger', 'tab')}
${wrap('TabsContent', 'TabsPrimitive.Content', 'panel')}
export { Tabs, TabsList, TabsTrigger, TabsContent };
`;
export const VITE_MORE = {
  'index.html': (text) => text.replace('<meta charset="UTF-8" />', '<meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />'),
  'src/components/ui/dialog.tsx': DIALOG,
  'src/components/ui/dropdown-menu.tsx': MENU,
  'src/components/ui/accordion.tsx': ACCORDION,
  'src/components/ui/tabs.tsx': TABS,
  'src/index.css': `body { font: 16px/1.5 system-ui; margin: 0; padding: 16px; }
.overlay { position: fixed; inset: 0; z-index: 50; background: rgb(0 0 0 / .8); }
.dialog { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 50; width: min(90vw, 28rem); background: #fff; padding: 24px; box-sizing: border-box; }
.dialog .x { position: absolute; right: 12px; top: 12px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); }
.menu { z-index: 50; background: #fff; border: 1px solid #ccc; padding: 4px; min-width: 10rem; }
.item { padding: 6px 8px; outline: none; } .item[data-highlighted] { background: #eee; }
.tab[data-state=active] { font-weight: 700; }
.card { position: relative; display: block; width: 300px; height: 120px; overflow: hidden; color: #000; }
.card img, .card .dots { position: absolute; left: 0; top: 0; width: 100%; height: 100%; } .card .dots { width: 40px; height: 40px; }
.card b { position: absolute; left: 12px; top: 12px; }
`,
  'src/components/Shop.tsx': `import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "./ui/accordion";
import { Button } from "./ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";

export default function Shop() {
  return (
    <section>
      <a className="card" href="#feasts">
        <img alt="" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='3' height='1'%3E%3Crect width='3' height='1' fill='wheat'/%3E%3C/svg%3E" />
        <svg className="dots" viewBox="0 0 10 10"><circle cx="5" cy="5" r="1" /></svg>
        <b>Cakes for feasts</b>
      </a>
      <Dialog>
        <DialogTrigger asChild>
          <Button>Ask about a cake</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>Cakes to order</DialogTitle>
          <DialogDescription>Tell us two days ahead.</DialogDescription>
          <p>We bake for up to forty people.</p>
          <input name="who" aria-label="Your name" />
          <DialogClose asChild>
            <Button>Close the window</Button>
          </DialogClose>
        </DialogContent>
      </Dialog>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Choose a shop</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>Our shops</DropdownMenuLabel>
          <DropdownMenuItem>Main Street</DropdownMenuItem>
          <DropdownMenuItem>Station Road</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Accordion type="single" collapsible>
        <AccordionItem value="a">
          <AccordionTrigger>Do you deliver?</AccordionTrigger>
          <AccordionContent>Only on Saturdays.</AccordionContent>
        </AccordionItem>
        <AccordionItem value="b">
          <AccordionTrigger>Can I pay by card?</AccordionTrigger>
          <AccordionContent>
            <p>Yes, any card will do.</p>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      <Tabs defaultValue="loaves">
        <TabsList>
          <TabsTrigger value="loaves">Loaves</TabsTrigger>
          <TabsTrigger value="rolls">Rolls</TabsTrigger>
        </TabsList>
        <TabsContent value="loaves">Rye, wheat and spelt.</TabsContent>
        <TabsContent value="rolls">Poppy seed and plain.</TabsContent>
      </Tabs>
    </section>
  );
}
`,
  'src/App.tsx': (text) => text.replace('    <Features />\n', '    <Features />\n    <Shop />\n').replace('import Hero from "./components/Hero";', 'import Hero from "./components/Hero";\nimport Shop from "./components/Shop";'),
  'src/main.tsx': (text) => text.replace('import App from "./App.tsx";', 'import App from "./App.tsx";\nimport "./index.css";'),
};
/** What the first pass leaves in the code and an owner's developer may mark by hand (docs/react-apps.md): [words in the code, key]. */
export const BY_HAND = { 'src/components/Shop.tsx': [['<DropdownMenuItem>Station Road<', 'shop_2'], ['<TabsContent value="loaves">Rye, wheat and spelt.<', 'loaves'], ['<TabsContent value="rolls">Poppy seed and plain.<', 'rolls']] };
export const RADIX = { '@radix-ui/react-accordion': '^1.2.0', '@radix-ui/react-dialog': '^1.1.0', '@radix-ui/react-dropdown-menu': '^2.1.0', '@radix-ui/react-tabs': '^1.1.0' };

/** What is typed in the browser, and what the second build holds: [words, new words]. */
export const EDITS = {
  next: [['Bread worth getting up for', 'Bread at six sharp'], ['Slow dough', 'Slower dough'], ['Order a loaf', 'Order two loaves'], ['We started with one oven in 1998.', 'We started with two ovens in 1998.'], ['Four dollars for a small loaf.', 'Five dollars for a small loaf.'], ['Only on Saturdays.', 'We’re out every day but Sunday. '.repeat(40).trim()]],
  start: [['Bread worth getting up for', 'Bread at six sharp'], ['Slow dough', 'Slower dough'], ['Order a loaf', 'Order two loaves'], ['We started with one oven in 1998.', 'We started with two ovens in 1998.'], ['Only on Saturdays.', 'Every day but Sunday.']],
  vite: [['Cakes to order', 'Cakes for a party'], ['We bake for up to forty people.', 'We bake for up to fifty people.'], ['Close the window', 'Close it again'], ['Our shops', 'Both our shops'], ['Station Road', 'Harbor Road'], ['Yes, any card will do.', 'Yes, every card will do.'], ['Rolls', 'Small rolls'], ['Rye, wheat and spelt.', 'Rye, wheat and oats.'], ['Poppy seed and plain.', 'Sesame and plain.'], ['Do you deliver?', 'Do you bring it to my door?'], ['Only on Saturdays.', 'Every day but Sunday.'], ['Cakes for feasts', 'Cakes for weddings']],
};
