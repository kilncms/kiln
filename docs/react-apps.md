# Editing a React app: Lovable, Bolt, v0 and others

Back to the [README](../README.md).

Lovable, Bolt and v0 usually make a React app. Its words are written in the
app's code, between the parts that draw the page. Kiln moves those words into
files of their own, once, and edits only those files from then on. The app
stays an app: its forms, sign-ins and database go on working, and you can go on
building it in the tool that made it.

If you would rather leave the app behind, [copy the site into plain
HTML](cli.md#copying-an-ai-built-app-into-plain-html) instead.

## Getting started

1. **Put the project in your GitHub account.** Lovable, Bolt and v0 each have a
   button that connects a project to GitHub.
2. **Add Kiln.** In the [dashboard](https://app.kilncms.com), add the
   repository and press **Add Kiln to my site**. Or run
   `npx github:kilncms/kiln#release` in the project's folder. Kiln's files go
   in the `public` folder, and two lines that load them go at the end of the
   file that writes `<body>`.
3. **Press Mark what can be edited**, or run
   `npx github:kilncms/kiln#release tag`. Kiln first says how many texts it
   can move and why it leaves the rest. Nothing is changed before you agree.
4. **Open your site's address with `/kiln` at the end**, sign in, click any
   words, type, and press **Publish**.

## What changes in the code

One component before:

```jsx
const points = [
  { title: "Baked at five", text: "Every morning." },
  { title: "Local flour", text: "From Cedar Mill." },
];
…
<h1>Bread worth waking up for</h1>
{points.map((p) => <li key={p.title}><h3>{p.title}</h3><p>{p.text}</p></li>)}
```

and after:

```jsx
import kilnWords from "../kiln/components/Hero.json";
const points = [
  { title: kilnWords.points[0].title, text: kilnWords.points[0].text },
  { title: kilnWords.points[1].title, text: kilnWords.points[1].text },
];
…
<h1 data-kiln-source="src/kiln/components/Hero.json#/h1">{kilnWords.h1}</h1>
{points.map((p, i) => <li key={p.title}><h3 data-kiln-source={`src/kiln/components/Hero.json#/points/${i}/title`}>{p.title}</h3>…</li>)}
```

A picture and a link beside those, before:

```jsx
<img src={hero} alt="A round loaf" />
<Link to="/menu">See the menu</Link>
```

and after:

```jsx
<img src={kilnWords.img.src || hero} alt={kilnWords.img.alt} data-kiln-attrs="src/kiln/components/Hero.json#src=/img/src alt=/img/alt" />
<Link to={kilnWords.linkTo.href} data-kiln-source="src/kiln/components/Hero.json#/link" data-kiln-attrs="src/kiln/components/Hero.json#href=/linkTo/href">{kilnWords.link}</Link>
```

A picture your code brings along stays in your code: the words file has an empty
address for it, and holds one only once somebody puts another picture there.

The words are in `src/kiln/components/Hero.json`. (An app with no `src` folder
gets a `kiln` folder at its top.) All of it is one commit, which you can undo
on GitHub.

A list may also stand in a file of its own, such as `src/data/services.ts`,
that several parts of the app show: a page with all services and a page for each
of them. Then that file reads its words from `src/kiln/data/services.json`, and
each part that shows one names the same place:

```jsx
// src/data/services.ts
export const services: Service[] = [
  { slug: "bread", title: kilnWords.services[0].title, text: kilnWords.services[0].text },
  …
// the page with all of them
{services.map((s, i) => <h3 data-kiln-source={`src/kiln/data/services.json#/services/${i}/title`}>{s.title}</h3>)}
// the page of one: const service = services.find((s) => s.slug === slug)
<h1 data-kiln-source={`src/kiln/data/services.json#/services/${services.indexOf(service)}/title`}>{service.title}</h1>
```

One edit changes both pages. The `slug` stays in the code, because the app looks
a service up by it.

Such a file stays as it is when something besides the pages reads it: a script
that makes the sitemap before the build, a function on the server, a page
written in MDX, or an import whose path is put together while the app runs.

**Every file is checked before it is written.** Kiln puts the words back into
the changed file and compares it with the file you had: they must be the same,
character for character, apart from the marks. A file that fails the check, or
that Kiln cannot read, is left alone and named.

## Which apps

| Made with | Known by | Typical for |
|---|---|---|
| Vite and React | `vite.config` and an `index.html` | older Lovable apps, most Bolt apps |
| TanStack Start | `src/routes/__root.tsx` | newer Lovable apps |
| Next.js, App Router | `app/layout.tsx` | v0 |

The app may be at the top of the repository or the only app in a folder of it.
Not yet: Next.js with only the Pages Router, layouts that all lie under a
folder such as `app/[locale]`, an app served under an address of its own
(`base`, `basePath`), Vue and Svelte.

## What editors can do

- Change headings, paragraphs, button and link words, labels, and the words of
  items in a list the code writes out. Bold and italic words in a sentence are
  edited where they stand.
- Change questions and answers in an accordion, the words of tabs and the items
  of a menu, as Lovable, Bolt and v0 make them (shadcn/ui). A click on a
  question types in it; its arrow opens the answer.
- Click a picture to put another in its place, to crop it, or to describe it for
  people who can't see it. A new picture goes into the folder of the one it
  replaces, or into `public/images`.
- Change where a link or a button leads: the address is in the toolbar beside
  its words. A link that is only an icon or a picture is clicked the same way.
  A link of TanStack Router can only lead to a page of the app.
- Look at the page on a phone before publishing.
- Undo and redo, reload without losing what was typed, publish several texts
  together, schedule a publish, see History and go back to an earlier version.
- If somebody else changed the same words, picture or address in the meantime,
  Kiln shows both and asks.

What stays in the code, and Kiln says so when it counts:

- words that come from a database or are worked out by the app,
- most words one part of the app hands to another,
- in a list, whatever the app also uses for something else: what it looks an
  item up by, sorts or compares, what it sends or saves (`JSON.stringify`), a
  word in an address, the name of an icon or a color, and a word that a
  TypeScript type spells out (`"Bread" as const`, a part that takes only
  `"Bread" | "Cake"`). If Kiln cannot follow what the app does with a list, the
  whole list stays,
- pictures and links that come from a database or are worked out by the app,
  pictures in the background of a part, pictures with several sizes written out
  in the code (`srcSet`, `<picture>`), and links that do something else when
  they are pressed,
- new or removed list items, new pages, the page's title and description, and
  the look.

An editor who was given only some parts of the pages can change nothing in an
app, because its files name no parts. One who was given folders can put in a new
picture only if the folder it goes to is among them.

Suggestions and comments are not available in an app yet: an editor who may
only suggest finds the texts read-only, with a sentence that says why.

## When a change is live

Publish saves the change to GitHub. What happens next is up to your host:

- **Vercel, Netlify, Cloudflare** and others that publish from GitHub build the
  app again by themselves. The editor watches the site and says **Published ✓**
  once the new words are there, usually after a minute or two.
- **Lovable's or Bolt's own hosting**: the change reaches your project there by
  itself, and goes live when you press **Publish** in Lovable or Bolt. The
  editor says so after each publish. When you add the site, the dashboard asks
  how it is published. With the setup tool, write `publishIn: 'Lovable',` (or
  `'Bolt'`) into `public/assets/kiln-config.js` if the site has an address of
  its own.
- **Kiln Cloud + hosting** takes apps made with Vite and React. GitHub builds
  the app after each change, with a build file you approve once. The app has to
  be at the top of its repository, not in a folder of it. An app made with
  TanStack Start or Next.js needs a host that runs it.

## Building on

Go on in Lovable, Bolt or v0 as before: they read the changed files from
GitHub. When the AI adds something to a page, its words are in the code at
first. Press **Mark what can be edited** once more, and Kiln moves the new ones.
Texts it moved before keep their place, with the words you gave them. When the
AI writes a whole part anew, without the words Kiln keeps for it, that part
shows what the AI wrote. **Mark what can be edited** gives its words a new file,
on every page that shows them, and the old one stays.

If you write a component yourself, any element can point at a string in a JSON
file under `src/kiln/`, and a picture or a link at its address there:

```jsx
<p data-kiln-source="src/kiln/pages/About.json#/intro">{words.intro}</p>
<img src={words.photo.src} alt={words.photo.alt} data-kiln-attrs="src/kiln/pages/About.json#src=/photo/src alt=/photo/alt" />
```

In the words file the last name of such a place has to be `src`, `alt` or `href`.

The words file and the element must agree: what the element shows is what the
string holds, and nothing else.
