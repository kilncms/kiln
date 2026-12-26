/**
 * Three small apps of our own, as { path: text }: one of each kind of React
 * app Kiln adds itself to (src/react-app.js), laid out the way Lovable, Bolt
 * and v0 lay theirs out. Each one installs and builds as it stands here. Not a
 * test file.
 */

const TSCONFIG = `{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true,
    "resolveJsonModule": true,
    "skipLibCheck": true,
    "allowImportingTsExtensions": true
  },
  "include": ["src"]
}
`;

/** shadcn's button, as these tools add it: it hands every attribute on, a mark too. */
const BUTTON = `import * as React from "react";

export const Button = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement>>(
  ({ className, ...props }, ref) => <button className={className} ref={ref} {...props} />,
);
Button.displayName = "Button";
`;
const HERO = `import { Button } from "./ui/button";

export default function Hero({ name }: { name?: string }) {
  return (
    <section className="hero">
      <h1 className="title">Bread worth getting up for</h1>
      <p>Baked every morning on Main Street &amp; sold until it is gone.</p>
      <p>Build <strong>better</strong> mornings</p>
      <Button className="cta">Order a loaf</Button>
      {name && <p>{name}</p>}
    </section>
  );
}
`;
const FEATURES = `const features = [
  { id: "slow", title: "Slow dough", text: "Two days in the cold." },
  { id: "local", title: "Local flour", text: "From forty miles away." },
];

export default function Features() {
  return (
    <ul>
      {features.map((f) => (
        <li key={f.id}>
          <h3>{f.title}</h3>
          <p>{f.text}</p>
        </li>
      ))}
    </ul>
  );
}
`;
/** How many texts of an app's Hero and Features a first pass moves: 5 in Hero (two of them pieces of one line, and the word between), 4 in the list. */
export const HERO_AND_FEATURES = 10;

/** Vite with an index.html: an older Lovable app, or one of Bolt's. */
export const VITE = {
  'package.json': `${JSON.stringify({
    name: 'bakery', private: true, type: 'module',
    scripts: { dev: 'vite', build: 'tsc -p tsconfig.json && vite build' },
    dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
    devDependencies: { '@types/react': '^19.0.0', '@types/react-dom': '^19.0.0', '@vitejs/plugin-react': '^5.0.0', typescript: '^5.6.0', vite: '^7.0.0' },
  }, null, 2)}\n`,
  'tsconfig.json': TSCONFIG,
  'vite.config.ts': `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base: "/x/" is how a folder would be named
export default defineConfig({
  server: { host: "::", port: 8080 },
  plugins: [react()],
});
`,
  'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>The Bakery</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
  'public/robots.txt': 'User-agent: *\nAllow: /\n',
  'src/main.tsx': `import { createRoot } from "react-dom/client";
import App from "./App.tsx";

createRoot(document.getElementById("root")!).render(<App />);
`,
  'src/App.tsx': `import Features from "./components/Features";
import Hero from "./components/Hero";

const App = () => (
  <main>
    <Hero name={window.location.hostname} />
    <Features />
  </main>
);

export default App;
`,
  'src/components/Hero.tsx': HERO,
  'src/components/Features.tsx': FEATURES,
  'src/components/ui/button.tsx': BUTTON,
};

/** TanStack Start: a newer Lovable app. */
export const START = {
  'package.json': `${JSON.stringify({
    name: 'bakery', private: true, type: 'module',
    scripts: { dev: 'vite dev', build: 'vite build' },
    dependencies: { '@tanstack/react-router': '^1.130.0', '@tanstack/react-start': '^1.130.0', react: '^19.0.0', 'react-dom': '^19.0.0' },
    devDependencies: { '@types/react': '^19.0.0', '@types/react-dom': '^19.0.0', '@vitejs/plugin-react': '^6.0.0', typescript: '^5.6.0', vite: '^8.0.0' },
  }, null, 2)}\n`,
  'tsconfig.json': TSCONFIG,
  'vite.config.ts': `import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [tanstackStart(), viteReact()] });
`,
  'public/robots.txt': 'User-agent: *\nAllow: /\n',
  'src/router.tsx': `import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => createRouter({ routeTree, scrollRestoration: true });
`,
  'src/routes/__root.tsx': `import { HeadContent, Outlet, Scripts, createRootRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";

export const Route = createRootRoute({
  head: () => ({ meta: [{ charSet: "utf-8" }, { title: "The Bakery" }] }),
  shellComponent: RootShell,
  component: () => <Outlet />,
  notFoundComponent: () => <p>There is no such page.</p>,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
`,
  'src/routes/index.tsx': `import { createFileRoute } from "@tanstack/react-router";
import Features from "../components/Features";
import Hero from "../components/Hero";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return (
    <main>
      <Hero />
      <Features />
    </main>
  );
}
`,
  'src/components/Hero.tsx': HERO,
  'src/components/Features.tsx': FEATURES,
  'src/components/ui/button.tsx': BUTTON,
};

/** Next.js with the App Router: v0's. */
export const NEXT = {
  'package.json': `${JSON.stringify({
    name: 'my-v0-project', private: true,
    scripts: { dev: 'next dev', build: 'next build' },
    dependencies: { next: '^15.0.0', react: '^19.0.0', 'react-dom': '^19.0.0' },
    devDependencies: { '@types/node': '^22', '@types/react': '^19.0.0', '@types/react-dom': '^19.0.0', eslint: '^9', 'eslint-config-next': '^15.0.0', typescript: '^5.6.0' },
  }, null, 2)}\n`,
  'tsconfig.json': `{
  "compilerOptions": {
    "target": "ES2017",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": true,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
`,
  '.eslintrc.json': '{ "extends": "next/core-web-vitals" }\n',
  'next.config.mjs': `/** @type {import('next').NextConfig} */
const nextConfig = {
  images: { unoptimized: true },
};

export default nextConfig;
`,
  'public/robots.txt': 'User-agent: *\nAllow: /\n',
  'app/layout.tsx': `import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "The Bakery" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="page">{children}</body>
    </html>
  );
}
`,
  'app/page.tsx': `import Features from "@/components/Features";
import Hero from "@/components/Hero";

export default function Page() {
  return (
    <main>
      <Hero />
      <Features />
    </main>
  );
}
`,
  'components/Hero.tsx': HERO,
  'components/Features.tsx': FEATURES,
  'components/ui/button.tsx': BUTTON,
};
