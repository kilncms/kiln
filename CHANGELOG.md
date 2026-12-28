# Changelog

All notable changes to Kiln are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
aims to follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.22.10] - 2026-12-28

For every service, also one you run yourself. The editor on your sites is the same as in 0.22.6.

### Security
- **No script runs on the service's own pages, whoever adds it:** on a domain with Cloudflare's visitor count switched on,
  Cloudflare wrote its script into every page, also the one a sign-in link opens. The service now tells it to leave the pages
  as they are, and the pages allow no script at all.

## [0.22.9] - 2026-12-28

For every service, also one you run yourself. The editor on your sites is the same as in 0.22.6.

### Changed
- **The service's own pages look like Kiln:** the sign-in by email, a link that no longer works, `/setup` and the page that
  stops the notes were plain text on an empty page. They now have the dashboard's card, colors and letters, say more in
  fewer words, and work the same on a phone. A page still asks nothing of any other address: the letters and the logo are
  part of it.
- What went wrong with an address or a code is said right over its field, and screen readers read it out with the field.

## [0.22.8] - 2026-12-28

For a service that hosts sites. The editor on your sites is the same as in 0.22.6.

### Fixed
- **A sign-in link by email keeps what brought the person:** the button they pressed on the website, and the ad or post they
  came from. Before, both were lost when the link opened in another browser, as it does for somebody who taps an ad in
  Instagram or Facebook.

## [0.22.7] - 2026-12-28

For a service that hosts sites. The editor on your sites is the same as in 0.22.6.

### Changed
- **A hosted site that was taken down comes back by itself** within a few minutes of its owner paying, or being given more
  free days. Before, its owner also had to press a button. The button is still there.
- **Its own domain comes back with it,** at the name the site went by, when the domain still points here. Before, the domain
  had to be set up again.

## [0.22.6] - 2026-12-28

The last of what reading every line of Kiln found: the small ones. Update the editor on your sites, and your service if you
run one.

### Security
- **A copy never holds anything from your own network,** also when a name leads there: Kiln looks at the address behind every
  name before it fetches a file, and keeps nothing the browser had from such an address. Before, only some names were looked at.
- **Code hidden behind the inner end of a script** is found when an invited person's change is looked through.

### Fixed: what you edit
- **Going back to an older version of a list** brings a block's look back too, when only its class had changed. Before,
  nothing happened and nothing was said.
- **Taking the whole site back to an earlier day** leaves programs and links in the repository what they were, not plain files.
- **Events that share a place or a day:** a change goes to the event it was made on.
- **Publish all from another page** sends words beside the site's own map or video, checked against that page's file.
- **A link inside a link cannot be made** any more, and an invited person can add a link to a page with an old open anchor.
- **A heading that ends in #** keeps it in a Markdown file, and a number that stands for no letter no longer stops the page.
- **A shared picture taken off a page** takes its large card on X with it.
- **The AI helper says when the words changed** while it was working on them.

### Fixed: the service
- **Comments that wait for an answer are read first,** so many hundreds of settled ones no longer push them out. That holds for
  comments settled from this version on.
- **Stop on the set-up of a name bought through Kiln** is a stop. Before, the name was put on the site again within
  minutes. Setting it up again later works too: it was refused, because the name is registered at Cloudflare.

### Fixed: bringing a site in
- **A link in the title of a folded part** leads where it did.
- **A picture that came only as its small stand-in** is listed in the report as missing.
- **A clock or a counter that ran on** while the two sites were compared is no longer listed as words a script put there.
- **A page nested thousands of parts deep** is told in the report and does not stop the copy.

## [0.22.5] - 2026-12-27

The second part of what reading every line of Kiln found. Most of it is about words, pictures and links staying as people
left them. Update the editor on your sites, and your service if you run one.

### Security
- **If you back up your own service with `scripts/backup-cloud.mjs`: delete Wrangler's logs on that computer.** Wrangler keeps
  what it prints in a log of its own, and for a backup that was the GitHub App's key and the lists of people, in plain text
  beside the encrypted archive. Only somebody who can open your files on that computer could read it. The folder is
  `~/Library/Preferences/.wrangler/logs` on a Mac and `~/.config/.wrangler/logs` on Linux. Backups, restores and the
  end-to-end tests write no such log any more. Sites on Kiln Cloud and people who use no backup script have nothing to do.

### Fixed: what you edit
- **An invited person can schedule or suggest a change to a part that holds a film or a form of the site's own.** It was refused, or
  the film was cut out.
- **A changed word no longer takes the site's own furniture with it.** A part that holds a table, a film, a drawing or a box of
  the site's own keeps them exactly as they are in the file when a word beside them changes.
- **A picture or a link somebody else changed meanwhile is asked about,** as words always were. Before, the later publish
  won without a word.
- **Words typed while something is being sent stay.** That holds for a suggestion, a schedule, a draft and Page settings: what was
  typed after the press waits for the next one.
- **Going back to an earlier version** of a second part puts the first look away properly, and words typed during a look are shown
  after Cancel, since they still wait for Publish. "Undo this" and Undo after changing a new form twice take back one step.
- **After Find & replace the page shows the new words at once,** so the next edit builds on them and no longer says that
  another editor published changes.
- **A list block whose every word changed is found again** by its price, picture and class. Where nothing tells it, nothing is
  published and the person is told.
- **Saving an older whole-page version** says so when it was started and not finished. A page without a title gets one when
  you give it one, and the title of a drawing in the page is no longer taken for the page's.
- **A time that cannot be scheduled is said beside the time,** before anything is sent: "Pick a time from now on, up to a year
  ahead." Before, the answer was "bad time".
- **An entry that was moved in its list and then removed** is not published any more. Publish sent its new place for a file
  that was gone, and that part failed.
- **Somebody who sends edits for review** is told "Send for review when ready" after signing in again, and not "Publish".
- **An event keeps the site's own way of writing its day.** "5 September" becomes "10 April", with no weekday, year or hour
  the site never showed, and a German page gets a German date whatever the owner's browser speaks.

### Fixed: menu, theme, pages
- **Site menu:** removing, moving and adding links keeps the lists they stand in whole, a new link beside a dropdown gets its
  list item, a menu saved twice no longer doubles, and one page in an old text encoding no longer stops every other page.
- **Theme** finds a site's style sheets when the site is kept in a folder, refuses a value that would break the sheet, and
  leaves dark-mode settings alone.
- **The "Top bar" has the same tools as the round button,** also on a site built from content files: entries and drafts, their
  history, and the site icon.
- **Search site text** reads 300 pages and says when a site has more. "Choose pages" lists every page.
- **A new page needs a title and says so,** and "$$" in a title stays "$$".
- **Named versions** keep accented letters readable ("Café menu" is "cafe menu").
- Settings can no longer save a file the editor cannot read, and Google sign-in switched off and on again is on.

### Fixed: content files (Astro, Hugo, Eleventy, Jekyll)
- **Bold and italics no longer show their marks** where Markdown does not read them, as in "**Price:**10" and in Japanese or
  Chinese text.
- **A new entry** is checked for whole numbers, lists of numbers and real dates before it is sent, so the site's build does not
  turn it away.

### Fixed: copying a site
- Letters of older encodings, style sheets and pictures that were missed, code left standing in a page, and forwarding addresses.
  One odd address no longer ends the whole run. `--again` is needed to write over a copy that was edited.
- Pictures a style sheet gives in several sizes or kinds (`image-set`) come along.
- The look that compares the copy with the old site names words that are cut off, tries every question that folds open, and
  sends nothing to the old site.

### Fixed: the service
- An owner's list shows every suggestion that waits, also after more than 900 were decided (those decided from now on).
- A refused address says whether the link sent to it still works. Setting a site's status to what it already is changes
  nothing. The dashboard is told when a person's free days have begun before, so it promises no new ones.
- The operator's playbook names all eight Stripe events, every timed job, and how two accounts are joined.
- The setup tool makes the first commit itself, and the package it makes starts.
- A backup that would lack people's lists fails and says so, in place of "backup ok". A release that stops halfway asks the
  service what it runs before it says so.

## [0.22.4] - 2026-12-27

Every line of Kiln is being read once more from the start. This is the first part of what that found. If
you run your own service, update it, and update the editor on your sites.

### Security
- **A content file of one site could change what an invited editor of another may do.** A text file with a TOML heading named
  `__proto__` was read into the one object that every other object in the running service takes its missing settings from.
  Until Cloudflare started a fresh copy of the service, an editor on another site could be given a right their owner had
  not given, or be refused one. Only somebody with a site of their own on the same service could do it. The reader keeps each
  table to itself now, the service no longer has that name at all, and a test gives such files to every reader. Nothing we
  can see shows that anybody did this.
- **An invited editor could add a script to a text that already held one of the owner's.** On a site edited from its
  Markdown files, Kiln compares the scripts in a changed text with those that were there. It looked for the end of each in a
  lower-case copy, where the Turkish letter İ is two characters, so a counted number of them hid what was added; and it
  took `</scriptx>` for the end, which no browser does. Both are closed. Nothing we can see shows that anybody did this. Sites of plain web pages were never affected.
- **One page could hold up the job that looks after every site.** A page of thousands of tags that are never closed took the
  service longer to read than Cloudflare allows a run, so the run was ended, and the next one began with the same page. While
  that went on, notices and scheduled publishes of other sites waited. Such a page is told apart before it is read, the
  patterns that were slow on it are gone, and a check, a repair or a scheduled publish that a run does not come back from is
  not first in line again.
- **An editor limited to some parts of a page could change how the rest of it shows,** by leaving a link or a hidden tag open
  at the end of their own part. Such a save is refused.
- **A site's own build no longer holds a key that can write to its repository.** For a site GitHub builds and Kiln hosts,
  building and publishing are two jobs now, and only the second, which runs nothing of the site's, may write. This is so for
  sites set up from now on; one that has the earlier build file goes on working with it.

### Fixed
In the editor:
- An event moved to another day, or given another link, is published with it. The page showed the change, the publish
  sheet named it, and the file kept the old day. Editing an event also leaves a poster or anything else in it alone.
- A picture that has several sizes (`srcset`) is really replaced. Visitors went on seeing the old one.
- A picture made smaller twice, then taken back with Undo or shown in a copied block, is still there after Publish.
- A link's new address is kept when the link is clicked once more. A block let go in the gap between two others stays there.
  A photo that cannot be read no longer takes the others of a gallery with it. An animated GIF goes on moving.
- Two documents whose names hold no Latin letters are two files, and a new `menu.pdf` no longer replaces the one older links
  open.
- "Entries & drafts" lists every entry of a long collection, the newest first, and an entry's box is right after a publish.
- Words typed into one part while another is still opening are kept. A description taken back stays taken back.

On sites and in the service:
- Kiln's lines go in the right place on pages in Turkish and Azerbaijani, where they used to split the closing tag.
- A folder of pages called `functions` belongs to the site, unless it holds programs, and so does what stands under `.well-known`.
- A repository whose site is in a folder (`docs`) is told so, and is not given an editor its host would not find.
- Kiln Cloud: a site removed while its files go up does not stay on the web; a payment that arrives for a site that is gone
  is given back; an address left behind by an ended site can be used again; one site that cannot be reached no longer holds
  up the others; reminders of a trial's end go out before anything stops; and a form that is full says so to its owner.

## [0.22.3] - 2026-12-27

### Fixed
- **A copy of a site whose job never began is given up on in minutes.** When the month's free minutes on GitHub are used up,
  GitHub still takes the order for a job and ends it at once without a word. The person then waited half an hour for a copy
  that was never begun. Kiln now asks how its jobs stand, tells the person and the operator within about five minutes, and
  says why. Kiln Cloud only.

### Added
- The operator is told when copying sites has used 60, and 90, in a hundred of the month's GitHub minutes
  (`CONVERT_MONTH_MINUTES`, 2,000 unless set). Kiln Cloud only.

## [0.22.2] - 2026-12-27

A complete audit before a wider launch. If you run your own service, update it. Nothing we can see on Kiln Cloud shows that
any of what follows was used by anybody.

### Security
- **A site we keep could be given somebody else's repository.** While a site was moving to a host of its own, two requests
  sent at the same moment could leave one repository's name beside the checks another one had passed, and the person could
  then edit a repository on Kiln that is not theirs. Each step is written only while the move is still where it was read,
  and whose repository it is, is asked of GitHub again right before the site takes its name. Kiln Cloud only.
- **An invited editor could run code in the site's build, or on its pages.** The ways found are closed: a setting at the
  top of a content file that names code or steers the build (`layout`, `permalink`, `templateEngineOverride` and their
  like), a settings block given to a file that had none, a new `.mdx` entry or a `.md` copied to `.mdx`, `{{ … }}` in the
  text of a site Astro does not build, a page saved under a script's name, a new page that names a script the site does not
  have, and an older version brought back from a commit that was never the site's. In an `.mdx` file an invited editor adds
  no `{ … }` and no tag at all, wherever it stands: MDX also runs those in a table, a footnote or an indented line. The
  owner can still do all of it.
- **A link could change who is signed in on a site.** The small script on each site took any sign-in it found in the page's
  address. Now only one that was started in the same browser, or that comes from Kiln's own sign-in page or dashboard, is
  taken without a question. For any other the page asks first, and the address a sign-in goes back to can no longer hold
  another one. **This takes the new `kiln.js`:** a site we host gets it
  by itself in the days after this release; for any other, press **Update Kiln** in the dashboard or run
  `npx github:kilncms/kiln#release update` in the site's folder.
- Signing out ends an invited editor's session at the service too, and not only in the browser.
- What a draft, Undo or History brings back onto the page is checked as the page itself would read it.
- **Scheduled publishing:** one site with very many schedules could hold up everybody else's. A run now takes one of each
  site in turn, a site holds a hundred at a time, and somebody taken off the repository no longer publishes by what they
  left waiting. On Kiln Cloud only sites there can schedule.
- Made-up page views, floods of sign-up emails and an assistant's key sent over plain http are held back.
- Changing a plan asks whether you may save to the very site whose plan changes, and a site on its way to a host of its own
  no longer stays on our hosting because its domain was connected late: such a domain can be let go of. Kiln Cloud only.
- `kiln rescue --render` no longer copies what a site's first page forwards to on a private network.

### Changed
- The self-hosting guide goes all the way from nothing to an editor on your site, on Cloudflare Pages, Netlify, Vercel or
  GitHub Pages, and says how to set up sign-in links by email. The setup tool asks where your site is published.
- The example settings for your own service no longer stop one editor after 20 requests a minute.
- The AI helper uses Claude Haiku 5.5 unless you name another model.
- An invited editor needs the **New posts & pages** tool to copy an entry, as for any new page.
- A code of conduct, forms for reporting a fault or an idea, which versions get security fixes, and what you agree to when
  you contribute.

### Fixed
- **The setup tool stopped at its second step for a new self-hosted worker.** Cloudflare's `wrangler` prints the id of new
  storage in another form where there is no settings file yet, and Kiln did not read it. If it stopped for you there, run
  `npx github:kilncms/kiln#release` again.
- The setup tool never deploys over a worker that already serves other sites of yours: it offers to use that worker for
  this site too. It never takes the storage of another worker, helps with a Cloudflare account that has no `workers.dev`
  address yet, and shows why a step failed.

## [0.22.1] - 2026-12-26

### Changed
- **The card after the first publish in the demo is in plain words.** It said "That was a Git commit" and showed the commit
  message. It now says "That’s it. Your change is live.", that only the visitor sees it in the demo, and what happens on a
  website of their own. After Undo it no longer speaks of commits either. Sites with Kiln on them never showed this card.

## [0.22.0] - 2026-12-26

### Added
- **Lists that several parts of a Lovable, Bolt or v0 app share.** Newer apps keep their services, projects, team or
  questions in a file of their own, such as `src/data/services.ts`, and show them on more than one page. Their texts can
  now be edited too, and one edit changes every page that shows it. What the app looks an item up by, sorts or compares
  stays in the code. In an app that is marked already, press **Mark what can be edited** once more.
- Apps whose type check has `noUncheckedIndexedAccess` get the texts of their lists too.
- **An email when something waits for you.** The owner of a site on Kiln Cloud gets one email when a suggestion from an
  invited editor or an AI assistant, or somebody else's comment, waits for them: sent once things have been quiet for ten
  minutes, and at most every six hours. Its button opens the suggestions or comments in the editor. The site's card in the
  dashboard shows how many wait, and the emails can be switched off under Account.
- **Visitor numbers.** On Kiln Cloud an owner can switch on a page that shows how many people visited, which pages they
  saw and where they came from. No cookies, and nothing is kept that could tell who somebody was: no address, and a part of
  a page's address that looks like an email address or a key is left out. Off until the owner switches it on.
- **New pages go into your sitemap.** When you or somebody you invited makes a page or a post, it is added to the site's
  sitemap in the same change. If the site has none and its address is known, the owner's next page makes one and names it in
  robots.txt. Hidden pages, members pages and templates are never listed.
- **Change a page's address.** Page settings has "Address". The links to the page, the menu and the sitemap follow in the
  same change, and the old address leads to the new one: by a line in `_redirects` where the host is known to read it, by a
  small page everywhere else. Comments, waiting suggestions, scheduled changes and
  who may edit the page go along, and History keeps the versions from before.
- **Page settings show how the page looks from outside**: about how Google shows it, and as a link somebody shares, while
  you type. The picture of the shared link is chosen there, from your device or from the site, with the part of it that
  shows. The owner can keep a page out of search engines with one tick, which also takes it out of the sitemap.
- **Site icon.** The owner chooses the small picture in a browser's tab, in a search and on a phone's home screen, sees it in
  all three places first, and it goes on every page in one change. For sites made of HTML pages.
- **Videos and maps.** "Add a section" has Video (a link from YouTube or Vimeo) and Map (an address, or a link from
  Google Maps or OpenStreetMap). A video or map from these sites that was on the page before has a "Change video" button
  while you are signed in: another link, another name for people who can't see it, or off the page. The service lets an
  invited editor put these on a page and refuses a frame from any other address, as before.
- **Booking pages.** "Add a section" has Booking page for the owner: paste the link to your page on Calendly, Cal.com, Acuity
  or Google Calendar, and visitors pick a time without leaving the site.
- **Pictures and links in apps made with Lovable, Bolt and v0.** Click a picture to put another in its place, crop it or
  describe it, and change where a link or a button leads. They are published, scheduled, undone and asked about like words,
  and the editor says "Published" once the site shows them. If your app is already set up, press "Mark what can be edited"
  once more; your texts keep their place. Pictures and links that come from a database or are worked out by the app stay in
  the code.
- **Crop.** A picture's toolbar has Crop: drag the frame over the part that stays, in any shape, in the shape its place on
  the page has, square, wide or tall. For pictures of their own, in galleries, in texts and from content files.
- **Notice on every page.** The site's owner writes one short line ("Closed December 24 to January 2"), with a link and a
  last day if they like, and one change puts it at the top of every page. It is gone by itself after its last day, by the
  visitor's own calendar, and can be changed or taken off at any time. A header pinned to the top of the screen begins
  under it. For sites whose pages are HTML files; self-hosters need the new `kiln.js` and `kiln-features.js` for the last day
  and the header.

### Security
- An invited editor limited to some parts of pages could change every text of a site built from content files, and of a
  React app, because such files have no parts to compare with. The service refuses these changes now, and scheduled ones
  too. The editor shows the texts as locked, and People & access no longer offers the choice of parts on such a site.
  Nobody limited to pages or folders was affected, and nobody could change files outside the folders they were given.

### Fixed
- An app made with Lovable, Bolt or v0 could show a white page when somebody opened it in the minute after a publish: for
  up to 42 seconds our hosting answers some requests from the old version and some from the new, and a page of one asked
  the other for a script it did not have. The scripts of the version before stay up for one more publish now, which also
  helps somebody who still has the app open; and `kiln.js` notices when nothing was drawn, on any host, and loads the
  page again by itself after half a second, up to six times within half a minute.
- A payment could be put on record without what it was for. Stripe sends one message that the payment page is done and
  one with the subscription, a second older, and when the page's came first the other was taken for out of date: the site
  was active, but the record did not say whether it was paid by the month or by the year, nor until when. Both count now,
  in either order. No customer's record was affected.
- On our hosting, a second change published within some seconds of the first could take more than five minutes to show on
  a site made with Astro, Lovable, Bolt or v0: the build file had GitHub stop the first build, and stopping one that is
  just starting takes GitHub five minutes. A build that runs is finished now, and the newest change is built next. The
  file is in your repository, so this holds for sites set up from now on; in an older one, change
  `cancel-in-progress: true` to `false` in `.github/workflows/kiln-build.yml`.
- On an iPhone, with a block's bar of buttons open, a tap on Undo could do nothing: the bar folded under the finger, the
  page moved, and Safari gave the tap to what had come to lie there.
- B, I and Clear keep to what they are for. Making a colored word bold took its color away in a text of several
  paragraphs, B on a word of a bold paragraph did nothing, and Clear did nothing on a word a fade-in had shown. A colored
  word deleted and typed anew, or copied to another text, keeps its color, and a word copied out of a heading does not
  make a heading where it is pasted.
- In apps made with v0 and Lovable's newer kind, a picture under a shade can be opened with a tap on an iPhone.
- Redo after Undo of a replaced picture showed a broken picture until the page was published, and the full-size original
  that goes with it was not sent.
- On a site of more than 100 pages, a change of the menu or of a shared header or footer reached the first 100 only. It
  reaches up to 1,000 pages now, and waits a minute by itself when so many cannot be read at once. A file that begins with
  a byte order mark keeps it.
- Taking a deleted page out of the sitemap could take a comment along that had a `<url>` in it.
- A picture from a content file: undone, it still left a file waiting for Publish, and replaced twice and then undone once,
  it named a file that was no longer there. The publish sheet counted it as two changes.
- An empty dark pill stood where the status line is after a picture of a content file was opened.
- A picture for shared links is written with its whole address and as a JPEG. A path alone, as before, is ignored by most
  services that show a shared link.
- In the Suggestions panel one very long word pushed Review, Decline and Approve out of reach.
- In Safari, turning a list back into paragraphs wrote the font and color of the moment into the text, so a later change of
  the site's look passed those lines by. In Firefox a list made under a label in capitals was in capitals too.
- In Safari and Firefox on a computer the last button of the text toolbar fell to a second row.
- On a phone the last line of a page could lie under the pencil and Publish with no way to scroll it clear, so it could not
  be touched.
- **Mark what can be edited**, in an app made with Lovable, Bolt or v0: a text that the code spells out as a type
  (`"Bread" as const`) stays in the code now, because moving it stopped the app's build where that checks types, and a
  part the AI wrote anew under Kiln's old marks can be marked again.
- (Self-hosting) The package for `npm create` left out some of the files the service imports.

## [0.21.1] - 2026-12-26

### Added
- **Questions and answers in a React app can be edited.** Lovable, Bolt and v0 make them with ready-made parts
  (shadcn/ui's accordion) that show their words beside an arrow or inside a box of their own. A click on a question types
  in it, its arrow opens the answer, and an answer that is shut keeps its edit. The items of a menu and the words of a tab
  are taken too. In an app that is set up already, press "Mark what can be edited" once more.

### Fixed
- "See it on a phone" showed an empty phone in an app made with Vite, and the old words of some texts in other apps. It
  shows the page as it is drawn, with your edits.

## [0.21.0] - 2026-12-26

### Added
- **React apps from Lovable, Bolt and v0 are edited in their own files.** Kiln recognizes an app made with Vite,
  TanStack Start or Next.js, adds itself to it, and moves the words written in its components into files of their own
  (`src/kiln/`), in one commit. The app shows the same words in the same places and stays an app: forms, sign-ins and
  the database go on working. Every changed file is checked first: with the words put back it must be the old file,
  character for character, or it is left alone and named. From the dashboard (Add Kiln, then Mark what can be edited)
  and from the setup tool (`tag`). See [Editing a React app](docs/react-apps.md).
- **The editor in such an app** waits for React to finish drawing, keeps up when a part of the page is drawn again, keeps
  what was typed through a reload, and watches the site itself until the new words are there. On Lovable's or Bolt's own
  hosting it says that a change goes live when you press Publish there.
  A sentence with a bold or colored word, a number or an icon in it is edited part by part, where it stands. When the app
  itself changes a text while you type in it, your words stay. When somebody else published the same text meanwhile, you
  are asked whose stays. Two tabs keep their own edits side by side.
- **When the AI adds a page or a text later**, "Mark what can be edited" takes the new words too and leaves every word you
  changed as it is. Undoing an old publish leaves a list alone when it has other entries by now, and says so.
- **Kiln Cloud + hosting takes apps made with Vite and React.** GitHub builds the app after each change, with a build
  file the owner approves once. An address inside the app answers when it is opened directly.

### Fixed
- On a site Astro builds, "Schedule for later…" was missing from the menu while edits to text were waiting. It is there
  now, publishes them at the time you choose, and lists the changes that are already scheduled.
- A screen reader now hears the name of a tab or a menu's item that can be edited, and Enter starts typing in it.

## [0.20.3] - 2026-12-26

An audit of the whole product before more people come to it. We found no sign that anyone used one of these faults.

### Security
- **A stranger could open another site's members pages.** Somebody with a free trial could type a second address of a
  customer's site (its `pages.dev` address, for example) as the address of a trial site of their own, invite themselves
  there, and be let in by the customer's members gate. Before a sign-in is handed to a gate, the service now asks the
  site itself which repository it belongs to. An address that Kiln's hosting gave a site, or a site's own domain there,
  can no longer be typed for another.
- **The six-digit code in a sign-in email could be guessed** by sending very many guesses at the same moment: the count
  of five tries was kept where two requests can read the same number. It is now counted in one step in the database, and
  so are the sign-in emails asked for. On a service you run without a database the limiter counts the tries.
- **Removing an editor could fail on a service with about a thousand open sessions**, and the editor stayed in. What a
  session may do is now read from the site's People list each time it is used, so a removal or a smaller set of pages
  holds from the next click.
- An invited editor can no longer add what a site's build would run or fill in (`{{ … }}`, `{% … %}`, `<% … %>`,
  `<?php`, a block that opens with `---js`) to an .html page. What the page already has stays.
- The limits on requests count an IPv6 connection as one, not as many. One connection can ask for 30 sign-in emails and
  start 6 unpaid sites an hour, and sign-in emails to addresses with no account yet have a share of their own, so a
  flood of made-up addresses cannot keep customers out.
- On Kiln Cloud, a site whose Kiln files are older than 0.5.0 can no longer be signed in to with GitHub until it is
  updated: those files were handed the GitHub token itself. A repository under a GitHub name that has since changed hands
  can no longer be added by the name's last owner.
- `kiln rescue`: the copier no longer follows a site on the internet to an address inside your own network (a router, a
  file server), also when a public name points there. That page would have ended up in the copy.
- Only an owner, or an editor who may schedule changes to that page, can cancel a scheduled publish. Before, anyone
  invited to the site could, also somebody who may only comment.
- Setting up a domain, or mail for one, is limited to twelve times a day for an account.

### Changed
- The README and the guides say what Kiln does today, and that a limit on pages is a limit on changing them, not on
  reading them.

## [0.20.2] - 2026-12-26

### Fixed
- **The pictures of the old page and the new one are there as soon as a copy is ready.** For the first minute "What to
  check" could open without them. Which pictures came is now written on the copy itself. Adds the database migration
  `0045_copy_pictures.sql`.

## [0.20.1] - 2026-12-25

### Fixed
- **A form made to work keeps the look of its button.** "Make it work" gave the new form a plain grey button on
  many copied sites, above all on those that came from WordPress. It now has the color, the corners, the letters and
  the size the old button had, and it keeps them when the form is changed later.

## [0.20.0] - 2026-12-25

### Added

- "What to check" begins with the pages that came out most different, and shows them: the old page and the copy side by side, six pages at most and the home page always. `kiln rescue --pictures=<dir>` keeps the pictures (640 points wide, the first 1600 points of a page, 120 KB at most), the copying job signs each like its answer (`POST /cloud/convert/picture`), and only the site's own account can see them. They go after 30 days, and with the site. The lines of the report are in the same order.
- While a website is being copied in, the dashboard says how far it is: "Reading page 12 of 40", "Fetching pictures and files", "Comparing the copy with your old website: 5 of 40", "Putting it in place". The machine that copies still holds no key. Each copy gets a random word that is good for one thing, saying numbers about that copy while it is being made (`POST /cloud/convert/progress`), and only the word's SHA-256 is kept, for 45 minutes. `kiln rescue --tell=<address>` sends the numbers; it never waits for an answer, and a message that is lost changes nothing. A workflow file from before the new `say` input goes on working: GitHub refuses the input it does not know, and the job is started once more without it.
- The contact form of a copied site can be made to work where it stands. A form from Wix, Squarespace or WordPress still shows on the copy and sends nowhere. The owner presses it in the editor, the line says so, and **Make it work** opens the form panel with that form's own questions, choices and button already in it. The new form takes the old one's place in the page's file, with its position, its width and the heading above its questions, and nothing is made until the owner publishes. Undo, the publish dialog and "Put the old form back" bring the old form back. An invited editor reads that the form does not send anywhere and whom to ask. Search boxes, sign-ins, shop and payment forms, and forms that another service answers are left alone. The report of a copy names this way too.
- A change the site's host could not put on the site can be taken back where it is told. The notice says why when Kiln knows the reason (the host's limit is reached, a file is too big), and "Undo this change" puts every file it wrote back as it was, unless somebody has published to one of them since. Before, there was a line with a link to GitHub, and every later publish failed along with the first. It works for a menu, Find & replace and a new page too, and after the page has been closed.
- The address of a deleted page can lead on. The question before a page is deleted asks where visitors who still have its address should go: the home page, another page, or nowhere. The page, its links, its line in the sitemap and the new line in `_redirects` are one change, and "Bring it back" takes all of it back. A new page at such an address takes it over when the site's owner makes it. It is asked where the site's host reads `_redirects`: Kiln's hosting, Cloudflare and Netlify.
- The whole site can go back to an earlier day. The owner opens it from Search & jump, or from **The whole site…** in History, picks a day (or a moment of that day) and reads first which pages change, come back or come off the site. It is one new change on top of the history, and **Undo** right after puts every file back. Kiln's own files, the settings of the site's host, and pictures added since stay as they are. When somebody publishes in the meantime, nothing is written and the owner is shown it anew.
- **Check the whole site**, in Search & jump, for the owner: links that lead nowhere, links to a part of a page that is not there, pictures that are missing, not described or very large, pages without a title or a description, titles used twice, pages hidden from search engines, and a `robots.txt` that shuts all of them out. What is wrong on many pages is one line that names them all. A dead link whose page was surely meant can be pointed at it on every page with one press.
- `kiln rescue` and bringing a website over: an address of the old site that is at another place in the copy leads to the right page (`_redirects`).
- Before publishing, the page is looked at as a phone shows it. While the dialog with the changes is open, the page is laid out at a phone's width in a frame nobody sees, once as it was and once with the edits, and what the edits made worse is said beside the edit that did it: wider than the screen, cut off, lying on other words, a picture taller than the screen. What was wrong before is not said. **See it on a phone** in the same dialog shows the page with the edits in it. The frame holds the page without its scripts, so no visit is counted. (`src/editor/phone-look.js`; the kinds of trouble follow OpenSpace's phone check, MIT.) On twelve pages of real businesses a full stop added to each of 778 parts raised no warning, and two more words raised two.
- The warnings in the dialog before publishing put themselves right. A link to a page that is not there is pointed at the page that was surely meant ("Link to /menu"), or taken off; a picture without a description gets one in the same row; a heading left empty gets its words back. Each is an edit like any other: it shows in the before and after, and Undo takes it back. Before, every warning closed the dialog and left the person to find the control.
- An assistant suggests, the owner approves. An API token now has a kind: `read`, `suggest` or `publish`. What a token that suggests sends to `PATCH /api/v1/edits` passes the same checks as before, and then waits in the editor under Suggestions, as "Suggested by Claude for the menu (assistant)", until the owner approves or declines it. The answer is 202 with `suggested: true` and no commit. One token can have 30 suggestions waiting; decided ones are deleted after 30 days.
- `GET /api/v1/fields` gives each field a `rev`, a short fingerprint of its words and attributes. An edit that sends it back is refused with 409 `changed` when the words are others by then, with the current words in the answer, and nothing of the call is written. `kiln-mcp` always sends it, and asks for the page to be read first when it was not. An edit without a `rev` works as before.
- A suggestion remembers the words it would replace, whoever made it. When they have changed by the time the owner presses Approve, nothing is published yet: the dialog shows the words then, the words now and the suggested ones, and the owner chooses "Use the suggestion" or "Decline". Before, the newer words were replaced without a word. In an editor older than this one, the first press says that the page changed, and pressing Approve again publishes.
- `GET /api/v1/pages` also says the token's name and kind, and `site_info` in `kiln-mcp` tells the assistant what will become of its edits.
- The owner of a site on Kiln Cloud connects an AI assistant or a script from the dashboard, under People: a name, what it may do (it suggests unless the owner chooses otherwise) and for how long (90 days unless chosen otherwise). The token is shown once, with the settings for `kiln-mcp` ready to copy, and access can be stopped at any time. The service has three routes for it, for the site's owner only: `GET` and `POST /cloud/sites/tokens`, and `POST /cloud/sites/tokens/revoke`. A site can have 20 tokens at once, wherever they are made; `POST /admin/api-tokens` answers 409 `too_many` after that. Listing a site's tokens no longer reads every other site's.
- `kiln mcp` starts the tool for AI assistants, so its settings need no checkout of this repository: `npx` fetches the released Kiln and runs it. The dashboard's settings for an assistant use it, with a name per site. **If you run `kiln-mcp` from an older checkout, update it**: it does not know that a token can suggest, and tells the assistant "Edits applied." when the change still waits for the owner.

### Changed

- Page settings: the title, description and picture that a shared link shows follow the page's own when they said the same before (`og:title`, `twitter:title` and so on), with or without the site's name behind the title. Where they have words of their own, those stay, and Page settings shows them in boxes of their own.
- Search & jump also finds Suggestions, Comments and People & access.
- **A new API token suggests unless you ask for something else.** A script that makes its own tokens and publishes with them has to ask for `"kind": "publish"`; `"readonly": false` is not enough. `"readonly": true` still makes one that only reads. Every token that exists keeps doing what it did.

### Fixed

- A site on Kiln Cloud that moves to its owner's own GitHub repository takes its assistants, suggestions, comments and scheduled publishes along. They were filed under the old repository, where nobody would have seen them again. If the answer is cut off half way, the five-minute job brings the rest.
- A suggestion that waits is in the owner's list however many were decided before it. The list ended at 300, whichever those were, and could then say that nothing was waiting.

### Security

- One suggestion from an API token can hold 200 KB at most. There was no limit, so thirty huge ones could have made the owner's list of suggestions too big to open. Nobody's site or words were reachable by this.

## [0.19.41] - 2026-12-25

### Fixed

- `kiln rescue` and bringing a website over: pictures from Wix, Cloudinary and other services that write commas into a picture's address come across. A picture's list of files (`srcset`) was cut at every comma, so every address in it fell to pieces, and a browser that follows the list showed no picture at all. The list is now read the way a browser reads it, by one reader for the copier and the editor (`src/srcset.js`). A Wix site that was copied before has to be copied again to get its pictures. Of a picture that is listed up to five times as sharp as an ordinary screen, as Wix lists every one, the copy keeps the sizes up to twice as sharp: the others weighed five times as much as all the rest of such a copy, and nobody sees the difference.
- Saving the site menu, Find & replace, publishing a shared part and making a new post never put a page's older words back. Each of them reads many pages before it writes, and a publish by somebody else in that moment was written over without a word. They now build on the exact version they read (`commitFresh` in `src/github.js`): if the site changed meanwhile, nothing is written and the change is worked out again with the new words in it. Find & replace asks for a new preview when a page with a match has changed, as before.
- Publishing a page asks about somebody else's change to the same words at the moment of writing too, not only a few seconds before, and also when the first look could not be made. Nothing is written over; the edits stay, and pressing Publish again shows the choice. GitHub can answer with the older file for a few seconds after a publish, so a page is looked at three times before anybody is told that somebody else was there.
- The first pass (`kiln tag`, **Mark what can be edited**, **Make this whole page editable**) now marks prices, opening hours, phone numbers, mail addresses and street addresses wherever they stand on a page, the header and footer included. It used to look at headings, paragraphs, pictures, buttons and lists only, and small businesses keep these in plain boxes, table cells and lists of terms: on the pages of a dozen real businesses 187 of 459 texts with a price, a time or a phone number could be edited, and now 458 can. The one left says whether the shop is open right now, and is left out on purpose.
- The first pass also marks the other words in plain elements in the main text of a page: the cells of a table, terms and their answers, labels, lines of a list. A number is named by the words beside it ("beard trim price"). In a list of cards the same part has the same name in every block, also where one card lacks a part. Icons, counters, menus, forms, cookie notices and text that a script written in the page fills in are left out, and so is a table of more than 300 cells. A page gets at most 1,000 marks this way. A site that is already set up gets the new marks when the pass is run again, except inside lists of blocks that were set up before; nothing it had is touched. A tag that is never closed is not marked, by the pass or by hand: a browser makes several parts of it, and a change to one would be written into another.
- Clicking words or a picture that nobody has set up is answered in the status line. Whoever may use **Make text/images editable** gets a **Make this editable** button there, which opens the same question that tool asks; anyone else is told to ask the site's owner. Links still go where they go, and there is no line for a click on empty space, a menu or a button.
- `kiln rescue`: the files a page links to or plays come along. PDFs, Word, Excel and PowerPoint files, calendars, contact cards, books, sounds and films used to stay on the old site, linked at their full address there, so a restaurant's menu was gone the day the old site was switched off or its domain moved. They are now in `assets/rescued/files/`, each under a name a visitor can read when saving it, also when the page shows the file in a frame and when its address has no ending (`/download/12/`). They come from the site itself and from the hosts pictures were already copied from. They are fetched after the pictures, menus and forms before films, within the same limits. A link to a file of another website stays a link to it.
- `kiln rescue`: an error page sent in place of a PDF is not saved as one.
- `kiln rescue`: a link to a file that is not copied (an archive, a program, one that is too big) always points at the old site in full. Links to `.docx`, `.xlsx`, `.ics`, `.m4a` and other kinds were tried as pages, and then led nowhere in the copy.
- `kiln rescue`: when `--max-minutes` runs out before every file is copied, the report says so. It used to blame the size limit and offer a bigger one.
- Our hosting says what kind of file an Office document, a calendar, a contact card, a book and more kinds of sound and film are. They went out as files of no known kind.

### Added

- Before a hosted site's domain is moved to us, the service lists the files the pages still use from the old website at that very address, because they can no longer be opened once the domain shows the new site (`old_files` in the answers of `/cloud/sites/domain`: how many, up to five names, the page each one is on, and a sentence). It reads the site's pages on GitHub for four seconds at most, stores nothing, and never holds up the move.

## [0.19.40] - 2026-12-22

### Fixed

- Signing in with GitHub works while GitHub turns the service away for a few minutes. GitHub limits how often one internet address may ask it for a person's sign-in, and a Cloudflare Worker shares its address with every other Worker in the same city. A refusal like that is now asked again from another city at once (`worker/github-token.js`, and the small service `worker/other-city/` behind the optional `ELSEWHERE` binding). It holds for the dashboard, for connecting a GitHub account and for signing in on a site. A service of your own without the binding asks again from where it is, as before.
- A busy GitHub no longer signs a site's owner out. When a kept sign-in was renewed and GitHub answered "too many requests", the answer was taken for a no and the sign-in was ended. Now it stands, and is renewed the next time.

### Added

- The operator's pages can also be opened with one Google account, known by Google's number for it (the secret `CLOUD_ADMIN_GOOGLE`). Unset, only the GitHub person can, as before.

### Changed

- The email to a customer whose card is declined (`CARD_FAILED_NOTE`) is on, on staging and production. The privacy page lists what is kept for it since the same day.

## [0.19.39] - 2026-12-22

### Fixed

- `kiln rescue --menu-shim`: a page with a picture that floats up and down, or anything else that moves by itself, keeps its phone menu. The page is looked at with and without its menu, and may differ in nothing else; what moves stood elsewhere the second time, and on a slower computer the menu was refused for that.
- `kiln rescue --menu-shim`: links of a phone menu that slides in are no longer left out on a slow computer. Whether a visitor can make out a part is asked of pictures of the open menu, and those could be taken while it was still moving. Only a still picture can say no now: where the picture moves, it is taken again, and of a part that nothing lies over the page is looked at afresh before the no counts.
- `kiln rescue`: a server that is slow to send its pictures does not carry the comparing far past its time (`--check-minutes`), and a style sheet that is written while its pictures are still on their way is written once more when they are here.

## [0.19.38] - 2026-12-22

### Fixed

- `kiln rescue`: a page with hundreds of late pictures no longer keeps the other pages of the copy waiting while it is compared with the old site. The files a page still lacks are fetched four at a time (one at a time with a `--delay` above 250), a page that lacks none waits for nobody, and the time the fetching takes is not held against the page. Before, such pages could run out of time, and so could the phone menus of the others: the report then said they had not been compared or copied.

## [0.19.37] - 2026-12-22

### Added

- `kiln rescue --menu-shim`: the phone menu of the copy opens as it did on the old site. While the old site is open beside the copy, its menu button is pressed at the width of a phone, and the copy's button does the same with one small script: a panel that is there already, one that slides in, one that is drawn only when it is pressed, one that the old script puts somewhere else on the page as it opens (Webflow, and themes that keep the phone menu at the end of the page), and the lists inside it, also a list in a list, and a folder that waits away from its button and has a way back (Squarespace). It closes by its button, a link, Escape and a press outside.
- What comes in sight when the copy's menu opens must have been in sight in the old site's open menu: the same part, with the same words, at the same address. What never had a place in it (a link for staff or a "Log out" that a script took away or hid, a price for the trade) is left out of the open menu at every width, also of a list that opens under a finger or by the Tab key, and is named in the report. So are other words that a script wrote over those in the page, and links that are there but were kept nearly clear, cut away or far off the page. Lists that take their time to open, or are many, or deep, are waited for. The old site is sent nothing while its menu is tried, no button that signs out or empties something is pressed, and no address that does so is asked for. Where that cannot be done, or the old menu does not open, the copy is made as before.
- Nothing else of the page is touched by the menu. The page is, letter for letter, the one that is made without it, with the menu's own marks added. A page there was no time to open gets the menu when its menu is the same as on a page where it was tried, without any part that is not. The other pages are named in the report.
- `kiln rescue --no-menu-check` leaves the trying of the menu out.

### Fixed

- `kiln rescue`: a page whose style sheet keeps everything out of sight until the old site's script has started, as Squarespace's does, no longer opens empty for two seconds. The parts are there at once.
- `kiln rescue --menu-shim`: a site whose script tells the page how wide it is, so that a picture and its words stand under each other on a phone, does so in the copy too. The words stood squeezed beside the picture.
- `kiln rescue`: a size the old site's script wrote on a part for its style sheet to reckon with is kept. Such words came out several times too large, on Squarespace sites above all.
- What a script of the old site writes for a big window (a class, a setting, a number of columns) is asked for at five widths, each with the page loaded in a window of that width, and holds in the copy only where it held there. A script that asks for the width only once gets the right answer for a phone and for a computer.
- `kiln rescue`: the number of pictures beside each other in a gallery whose script sets it is kept, for the computer and for the phone. Such a gallery came out as one tall stack.
- `kiln rescue`: a gallery whose script gives each picture its place, laid like bricks, stands in as many columns as before. Its pictures lay on top of one another, or had no height at all where the script had set their size too. Where such parts cannot be laid out, the report names them.
- `kiln rescue`: on some sites with several pages, what was learned on one page could not be used on the next, and the comparison with the old site stopped for the whole copy. It goes on now.

## [0.19.36] - 2026-12-22

### Added

- `kiln rescue` finds what a page of the old site shows only after a while, or when an arrow or a dot is pressed: guest reviews that change by themselves, pictures that fade into each other, words that take turns in one box. It goes by what the page does, not by the names of sliders. In the copy they stand in a row that a visitor moves by hand, and none lies over another. With `--menu-shim` the old site's own arrows and dots move that row. Clocks, counters, a changing word in a heading, adverts, cookie notices and lines that are true for one visit ("booked an hour ago", "good evening") are left as they are.
- `kiln rescue --menu-shim`: a header that changes once the page is scrolled, such as white words that turn dark on a solid ground, does the same in the copy, and changes back at the top.
- Reviews and other parts that a script put on the old page keep their look. The style rules that script wrote for them come into the copy with them.

- `kiln rescue --menu-shim` opens tabs whose buttons name the part they open, also where the old page did not mark them as tabs. Only the first tab could be read in the copy.

### Changed

- The report of `kiln rescue` says only what was looked at: each page at the top and scrolled down, what changes by itself, and the arrows and dots. What was found and could not be brought over is named by page and heading, such as a button that shows more of a list. Pages that could not be watched are listed.
- The report of a copy in the dashboard is in an owner's words. The home page is called the home page, and the names of files and tags are gone.

### Fixed

- When a sign-in has ended, **Sign in again** brings an invited editor, and an owner without GitHub, to the site's sign-in card and back to the page they were on. It sent everybody to Google, also a person who signs in with a link sent by email.
- **New post or page**: the text of a new page is in the style most of the words of the page it is made from are in. It took the style of the first paragraph, and on a page that begins with a small label the new page's text came out tiny and in capitals. It is never the style of a label, a caption, a button, a line in capitals or words that wait for a script to show them.
- The editor: a list, a heading or a line made under a small label looks the same while it is typed as once it is published. It showed in the label's capitals until **Done**.
- **+ Add section**: the small picture of a section with slides that lie over each other, such as guest reviews, shows the one a visitor sees. All of them were printed over one another, in the picture and in the copy on the page. The copy of a slider that fades keeps one slide up when it is published.
- The page to sign in at (`/kiln`) says on each button who it is for, as it is on that site. A site whose files we keep offers its owner Google and email, and no GitHub button. It told every owner to use GitHub or Google, though an owner with only an email address signs in by email. A way the service has not switched on is not shown (`GET /healthz?repo=`).
- A header that shows one name or logo over the picture and another once the page is scrolled shows the right one at the top of a copy. Both could stand there at once.
- A header whose change on scrolling cannot be written down, or any such header in a copy made without `--menu-shim`, scrolls away with the page. It stayed over the page in white words on white.
- Tabs in a copy: the tab that was open first loses its look when another one is pressed. Two of them looked open.
- A part that a script fills and that would stand in the copy as a long heap of plain words is left out and named in the report.

## [0.19.35] - 2026-12-22

### Added

- A members area made from the dashboard, on Kiln Cloud + hosting (`MEMBERS_AREA`). One press gives the site a first members page and a page to sign in at, both made from one of its own pages, in one commit. They go up in one upload with the gate, so there is no moment in which they are public, and we then ask for the page without a sign-in at each address of the site; if it were handed out, the area is closed again at once. Refused, with nothing changed, when anybody can read the repository, and when another host publishes it. Switching off asks whether the pages are kept, where our hosting shows them to nobody, or deleted, and the area is called closed once nobody is let in any more: until then it is closing, and we try again every five minutes, also when the plan has ended. When the page to sign in at has been taken out of the site, one press puts it back.
- The owner of a site, and an editor whose pages include the whole of `members/`, open the members pages with the sign-in they edit with (`POST /members/pass`), for as long as they may change the site. Before, only somebody added as a member got through, so the owner could not open their own members page.
- The editor's **New post or page** asks who can open a new page, on a site whose members area is guarded at that moment. Members only puts it in `members/`, and takes the tick from "Add it to the menu", which would show its title on every public page; it can be ticked again.
- An editor who may change a members page can add pictures to it, also when the rest of the members area is outside their pages. Pictures that are there already are never written over.
- **+ Add section** offers the sections the site already has: this page's first, then those of its other pages, each as a small picture of itself. A copy goes where the person clicked, with its words and pictures ready to be changed, and Undo takes it away. A site with ready-made sections of its own keeps those first. Before, a site without them got a page about files and folders and nothing to add.
- `kiln rescue` compares every page of the copy with the original. Each page is opened in a browser beside the old one, at the width of a computer and of a phone, and scrolled to its end. What a visitor saw there and the copy hides is made visible, however it was hidden: parts that fade or slide in, a gallery or a number a script fills in, pictures and backgrounds that load late, a loading screen, a page a script holds still. Menus, dialogs, cookie notices, hidden form fields and words for print or screen readers stay as they are. A slider becomes a row of slides to move by hand. Tabs and accordions open in the copy with `--menu-shim`, and stand open without it.
- What still did not come across is named in the report under "What to check", by page and heading ("The photo gallery under "Photos" on the home page did not come across"). Pages there was no time to compare are listed. `--no-check` leaves the comparing out, `--check-minutes` sets how long it may take (8), and `--max-minutes` how long the whole run may take. The comparing needs Chrome and `playwright-core`; without them the copy is made as before and the report says that it was not compared.
- `kiln rescue` also copies the full-size picture a small one links to, and puts back the email addresses Cloudflare hides from a page without scripts.

### Fixed

- **+ Add section** stands between the sections of a page that a site builder made, where it was only at the end, and is not shown to an editor whose sections could not be saved: one kept to some parts of pages, or one who suggests.
- An invited editor who may change only single pages is not offered **New post or page**, and one who may not change the whole site is not offered **Site menu**. Both could only be refused, after the work was done. The refusal no longer ends with the service's own words for it.
- **People & access** asks for an email address, not a Google one, and says after each person who was added that we do not email them, with the address to send them and a Copy button. The tools, pages and days one person was given are no longer carried over to the next.
- **People & access**: a tool ticked after **Reviewer preset** is given. The person was saved as one who can only comment, whatever the form showed.
- A new page's link in the menu goes before a button at the end of it, such as "Members" or "Book now", and into the list when the button stands outside it. So does a link added in **Site menu**.
- The editor: a new bullet or numbered list starts where the cursor is. The words typed next used to join the line above and leave an empty bullet. Enter twice leaves the list, Backspace at its start undoes it, the button pressed again turns it back into lines, and Undo takes the list back without losing words.
- The editor: text pasted from Word, Google Docs, Pages, Notes or another website takes the site's own look. Headings, bold, italic, links and lists stay; fonts, sizes, colors and empty lines go. A table comes in as one line for each row.
- The editor: a new post is listed in a card like the others on a blog page that is marked as a post list and holds the site's own cards. It was a large heading with no card.
- A new page or post no longer shows "Start writing here." to visitors. The words are in the editor only, until something is typed.
- The page history says what happened to the page it belongs to: "Made this page" on a new page, "Added Classes to the menu" on the others, "Added the post …" on the blog page, and "Took Classes off the menu" when the new page was undone.
- The editor: help text in its windows is darker, so it can be read. On a phone, a tap on the only line of a new page opens that line and not "Add a section".
- The editor: the line about a picture that was put in names the button that is there, "Done", and a page that is brought back is said to be live "usually in under a minute" in both places.
- Change plan, going up: a credit from an earlier change that no bill has used yet is named, and that it comes off the next payments.
- A picture added on a members page was kept in `assets/uploads/`, where anybody with its address could open it. It goes to `members/files/` now, where documents went already. One in the header, the footer or the menu, which the public pages show too, stays in `assets/uploads/`. Pictures added before this stay where they are.
- On our hosting, a line of `_redirects` that shows one page at the address of another (status 200) and leads into `members/` is left out, so it cannot hand out a members page. The site's page in the dashboard shows the lines that were left out (migration 0044, `hosting.rules_out`).
- On our hosting, one file or one line no longer keeps a whole site from being updated. A line of `_redirects` or `_headers` that Cloudflare refuses (a status such as `200!` or `404`, a rule that leads back to itself, too many or too long rules), and a file whose name has a bare `%` in it, such as `100% true.pdf`, are left out, and the rest goes up. The site's page in the dashboard names each with the reason, files over 25 MB too.
- **Switch off** on a members area ends in closed whatever happens to the site's copy. When the copy without the members pages does not go up, the gate is shut and lets nobody in, and the copy follows when it can. While a copy is held, the dashboard says what holds it, where it said "a few minutes".
- A members area is called closed about half a minute after its copy went up, and after several looks in a row. It was said some seconds early, while an address could still answer from the copy before.
- Two changes to one members area at the same moment, and two copies of one preview, are kept apart exactly, and the next one is not told "busy" for up to a minute after the last has ended.
- **New post or page**, with Members only picked, says that only members can open the page. It still said to add it to the menu.
- An editor whose pages do not take in the members area reads that on the page where members sign in, and whom to ask. They were asked to sign in, with no reason. A site that has a members area already gets the new page to sign in at when its owner takes it from `templates/members-login.html`.
- A signed-in member can open a members file with `&`, `+`, `,`, `;`, `=`, `@`, `:`, `$`, `#` or `?` in its name. The browser was sent round in a circle. A site on Cloudflare Pages gets this with the next update of its members gate.
- A change that names a new picture on a members page which the browser could not keep waits, as it does on any other page, and the page does not go live without the picture.
- On our hosting, an address with more than one slash before `members` is sent to its plain form before anything is served.
- A page whose address only begins with `/members`, such as `/membership`, kept its documents in `members/files/`, where its visitors could not open them.
- The emails about a hosted site that is coming down, and the line on a site that was taken down, name the day in the operator's time zone (`OPERATOR_TIMEZONE`), as the failed-payment email does. They counted it in UTC and could name the day after.
- A failed payment tells the operator once, whichever of Stripe's two notices comes first. When the subscription's "past due" came before the failed charge, no alert was sent.
- The daily totals keep what the operator's own paid sites add to each day (`own_mrr_cents` in `GET /admin/cloud/totals`, null for the days before this), so the admin's money history can leave them out as its other figures do.
- The editor: a form that was removed and could not be switched off is said, with "Try again". It went on taking entries from anybody who had the page open, and nothing said so.
- The editor: removing or changing a form that was pasted without its `</form>` takes the form alone. It took everything after it in the same part of the page too.
- The editor: no blank band under the buttons of "There's a saved draft of this page".
- A failed payment is written to the activity record once, whichever of Stripe's two notices comes first, so "two or more failed in 24 hours" counts it. When "past due" came first, no line was written.
- Monday's email to the operator leaves the operator's own paid sites out of its money and out of who began to pay, as the admin's Money page does. Where a week ago their share was not kept yet, the email says so and gives no figure.
- The emails about moving a site, connecting a domain, forwarding mail and a domain registered through us name the day in the operator's time zone (`OPERATOR_TIMEZONE`), as the hosting emails do. So do the sentences beside them in the dashboard, the Change plan dialog, the drafts the operator sends, and the notes to the operator about a move, a domain or a removed site. They counted it in UTC and could name the day after.
- On our hosting, an address that is not there, or a page that was deleted, showed an empty white page on a site with no `404.html`. It shows a small page with the site's name, "This page isn't here" and a link to the home page now, in the site's language where we have the words. Nothing is added to the site's own files, and a site with a `404.html` keeps its own. Every hosted site gets it by itself over the days after the release.
- On our hosting, a change published while an earlier one was still going up could wait up to five minutes. It goes up right after the earlier one now, always the newest last, and one that still could not go is taken up within a minute.
- The editor: "usually under a minute", said while a change goes live, gives way to "longer than usual this time" once it has taken longer.
- Deleting a page left its link in the menu and its card on the blog page. The question before the delete offers to take those out too, ticked, in the same change, and **Bring it back** puts them back with the page.
- `kiln rescue` asks again, after a growing wait, for a page or a file that failed in passing (429, 500 and up, a broken connection). One such answer for the first page used to end the whole copy.
- A copy that stopped for no reason of the old site's is started once more by itself before its owner is told that it stopped, and takes none of the three tries. Starting the job is asked again when GitHub is busy or does not answer.
- `kiln rescue`: a copied style sheet no longer carries the checksum of the old site's file. We write new addresses into it, so browsers refused it and the page came out with no styles (every Webflow site that sends one).
- The report of a copy no longer says that a picture did not come across when it is in the copy.
- `kiln rescue`: a part the old site kept hidden stays hidden on a page that was not opened for comparing, and what a script had drawn is copied without anything a browser would run. The browser that opens the old site runs in its sandbox.
- The report an owner reads in the dashboard leaves out every sentence meant for somebody at a terminal, and says what can be done about a form that stopped working.
- On our hosting, a redirect or a header for an address with letters beyond a to z, such as `/café`, works. It was sent as it stood in the file, and visitors' browsers ask for `/caf%C3%A9`.
- On our hosting, a suggestion pushed while the copy of its preview before was failing is shown. It waited for the next push.
- When GitHub takes no more requests for a while, the dashboard says that GitHub did not answer. It said the Kiln app was not installed on the repository.

## [0.19.34] - 2026-12-21

### Fixed

- The loader of 0.19.33 asked for the second script (`kiln-features.js`: galleries, events, tag filters, documents, forms) on pages that have none of these, and not on pages that do, so they did not run for visitors. A site updated to 0.19.33 needs this version: `npx github:kilncms/kiln#release update`, or Update in the dashboard.

## [0.19.33] - 2026-12-21

### Added

- Change plan: a paying site changes between Kiln Cloud and Kiln Cloud + hosting, and back, from the dashboard. `POST /cloud/sites/plan` with `preview: true` answers what the change would cost and do, and changes nothing: the charge for today from Stripe's own preview of the invoice, or the credit and the next payment. A charge Stripe gives no figure for is not offered. The change is then made as of the same moment (`at`, for 30 minutes), so what is charged is what was shown, and two presses are one change at Stripe; a charge asked for without that moment is not made. The answer says what was charged (`charged`), from Stripe's own invoice. `/cloud/me` says `change_plan` where all this is there. A payment the bank wants confirmed is said as that, and after a declined card the next try is made with new figures, since Stripe answers the same press from memory.
- A site in its owner's GitHub repository can come to our hosting while it is paid for: it goes up at an address of ours, and its own host and address are left alone. Nothing is charged when our app cannot reach the repository or the address is taken. A site that moved to its own host can come back the same way, to the address it had with us. The 21 days we keep a site up for its move are given once: a site that goes up and down again goes on from where it stopped, and gets a day back for each day on our hosting.
- A site in its owner's GitHub repository can leave our hosting by itself: once its own host is seen to show that very site, the plan changes, the old address keeps the site for 7 days, sends visitors on for 30 days, then comes down.
- **New post or page** works on a site with no `_templates/` (a site copied from WordPress, Squarespace or Wix, uploaded files, plain HTML on GitHub); before, it said the template was missing. The page is made from one of the site's own pages, picked under "Start from": it keeps that page's header, menu, footer and styles, and gets its own title, description and address, with a title and a text to click on. That page's own heading, pictures and words are left out, in a banner above the text as well. A post goes first on the site's blog page when that page is a plain list we can add to; otherwise a page called Blog is made with it. The page, the list and the menu link are one commit, and a taken address is refused. The last screen says on how many pages the menu has the link: one change writes up to 100. The owner has **Undo** right after, which puts back the very files that were there. An editor kept to some folders is offered only pages in them, and what they make goes in the same folder. When GitHub's last answer is lost, we look whether the page is there before saying that nothing was created. A site with any of `_templates/page.html`, `post.html` or `post-card.html` works as before.
- The service lets an invited editor save such a page. When the site has no template for it, the new page may carry what the page named in the commit message (`Made from <path>`) already carries, and nothing else. That page must be in the commit before and inside the editor's own pages, and an editor limited to certain sections is still refused.
- The editor: a deleted page can be brought back. "Deleted pages" comes after the site's pages in Search & jump, for whoever may delete a page (the site's owner). It lists each page's address, who deleted it and when, with "Bring it back", and the dialog right after a delete has the same button. The page's file is written back exactly as it was before the delete, as one new change ("Bring back about.html (via Kiln)"), and the editor watches the site for it as after a publish. A page made at that address since is never written over. Pages deleted on GitHub or by a push are listed too. The list reads the newest 300 changes and goes further back with "Show older". A scheduled change that waits for a deleted page is said on its row. On a site built from content files nothing changes: a removed entry is still brought back from History.
- A customer whose card is declined can get one email about it, by itself (`CARD_FAILED_NOTE`, off everywhere until the privacy page says what it keeps). It names the site, says that nothing has been switched off yet and which day editing stops, and where to change the card and pay the open bill. When editing is off already it says so, and for a site on our hosting which day the site comes down. Before, only the operator was told, and the customer found out in the dashboard or when editing stopped. One email for each failed bill, from its first failed try only; none unless Stripe says the bill is still owed when the email goes, for a subscription that is set to end, for an account with no address, or for the operator's own accounts and those left off the list. An email that could not be sent is tried again every hour for a week. The operator's list and the "Payment failed" draft know it went: the list rests three days, then says so, and the draft follows it up.
- Two more alerts to the operator, each at most once an hour (`OWNER_ALERTS`): a sign-in email that could not be sent, and somebody turned away because the whole service has started its 30 new sites for the hour.

### Changed

- "Email me how Kiln works" on kilncms.com sends up to 20 emails an hour and 100 a day (it was 5 and 20). Past that an ask is kept and waits, and the five-minute job sends its email when there is room, the oldest first and each once; before, the person was thanked and nothing was kept. The answer is "Thanks. We'll email you soon.", whether the email goes now or later. At most 100 asks wait: past that the box says it is full, in the same words for every address, and gives hello@kilncms.com to write to. An email that finds no room in three days, or fails three times, is not sent any more, and the address may ask again. Somebody who signs up while they wait is not sent it. `GET /admin/cloud/prospects` marks the ones that wait (`waiting`, on each row and as a count, in place of `refused`).
- A plan change on the last day of a period: when the difference is under $0.50, which Stripe adds to the next payment instead of charging it, the dialog says so before and after.
- A plan change is refused, with the reason, while the last payment has failed (Stripe would credit days nobody paid for), while the subscription is cancelled but still paid up (resume it first), while a domain is on our hosting or on its way there, and when the yearly plan came with a domain. A site with pages only for its members is refused on the way to a host of its own, which would show them to everybody: before the payment, when the plan is changed, and before the first file is copied. Stripe is asked how the subscription stands, not only the site's row.
- The plan on the site's row is written as soon as Stripe made the change. It used to wait for Stripe's notice, which still writes the same plan and puts the row right if it could not be written.
- After a failed payment, the emails and the site check say which way on Stripe's page a new card is really charged: the plan's own page there, Update payment method, then Pay and save. A card added in the wallet, or the bill paid by itself, leaves the old card on the subscription, and the next payment fails again.
- A domain bought at Cloudflare: the answer says what works, which is to transfer it to another domain company first. It said to write to us and that we would connect it, which nobody can while Cloudflare is its seller.
- The email on day 14 of an unfinished move, the line on a site whose address stopped, and the two refusals that sent people to a subscription page now say where the button is: Plan on the site's page, Change plan.

### Fixed

- The limit on how many sign-in emails one connection may have sent counts an IPv6 connection by the block it is given (its /64), as the home page's email box and forms do. It counted each address by itself, and one host has as many of those as it likes.
- Signing in to the dashboard by email says when the email could not be sent, and offers Google and GitHub. It used to say "Check your email" all the same. An email that did not go is not one of the address's three links in 15 minutes, and somebody whose address Cloudflare blocks is told to use another address, with no alert to the operator, since sending works. At a site the page says nothing of any of this, as before, and it no longer takes longer to answer when it has an email to send, or looks up less for an address on the site's list: either would tell who is on it.
- A copied site that was chosen for Kiln Cloud and is then paid for on Kiln Cloud + hosting is recorded as chosen for hosting (`chosen_plan`), in the statement that records the payment. The dashboard went on saying that the customer's own host would publish it.
- Moving a site to a host of the customer's own: when GitHub does not answer while the files are being copied, the sentence says that the files copied so far are kept. It said "Nothing was changed" beside the count of copied files.
- An old subscription's failed charge no longer puts a site back to past due when another subscription pays for it now. Stripe goes on trying the last bill of a subscription for a while, and each try set the paying site's end of editing and told the operator.
- A database that could not write a mark when a charge failed no longer costs the operator the alert about it. The mark is then kept in KV alone.
- The "Payment failed" draft names the day editing stops in the operator's time zone, as the list and the alert do. It could name the day after.
- A plan change that Stripe did not answer is no longer reported as "nothing was changed" without looking: Stripe is asked what became of it, and when nobody can say, the answer says so. The operator is told what Stripe's notice puts right by itself, and what to do where it does not. The same press sent again after a later change is not taken for a new one: how the subscription stands counts, not the answer Stripe saved.
- A failed payment for a plan change, which leaves the plan as it was, can no longer mark the site's own payment as failed.
- Recent changes: an owner's own save counts as made in Kiln. It is under the owner's own name on GitHub and says "(via Kiln)" in its message, which is now read too, and never given out.
- "Email me how Kiln works": an ask that could not be kept gives back what it took, so the next try is not thanked with nothing sent. The scrambled copy of an address goes when its 30 days are over; it stayed a day longer.
- The editor said "History keeps it recoverable" when a page was deleted, and History could not bring it back, since it is opened from the page. What it says now names Deleted pages.
- History of a page that was deleted once and is there again: the delete is a line in the list ("Deleted this page") with no buttons that could only fail, and the history of one part of such a page can be read.

### Security

- The check on what an invited editor saves reads a page the way today's browsers do. An invited editor may change the words of a site and may not put a script on it, and the service holds them to that on every save. The check could be got past by somebody who left the editor out and sent a page straight to the service: it read some pages differently from the browser that shows them. Now a page is refused when it is not plain UTF-8 text, when anything in it that can run, load or send a form elsewhere is not on the page already, wherever in the file it stands, and when markup that does nothing where it is would start to run. A scheduled change is held to the same check once more at the moment it goes out. What a site's owner saves is not limited by this, and an editor's ordinary changes are saved as before.
- The same check goes by the whole name of the file, so a page in a folder called `contents` is held to it as every other page is.
- The same check compares a page with the file that is on the branch, and takes no other word for what was there before. No element may take the name of the page's own Kiln settings, and the loader, the editor and the members sign-in page read only settings that a script wrote. A page that is mostly tags one inside the other is refused at once: reading it could take longer than the five-minute run has.
- The members sign-in page goes on to a members page of the same site and to no other address. A site you run yourself that has the page already keeps its own copy: copy `templates/members-login.html` over it.
- A scheduled change, an accepted suggestion or an API edit on a page over 1 MB started from an empty page, because GitHub leaves the content out of its answer for a file of that size. The file is now read in full. A scheduled change whose part is no longer on the page publishes nothing.
- An invited editor could not save three honest things: a new page made from one whose script line carries a site builder's own marks, a copied row that holds a named field, and a new page on a site with a `<base>` of its own.

## [0.19.32] - 2026-12-21

### Changed

- Moving a copied site to a host of the customer's own is on for everybody (`OWN_HOST_MOVE = "on"` in production; it was "test"). Somebody on Kiln Cloud ($4.99) whose site is on a site builder or a web host can have it copied, choose a host that publishes from GitHub, and have the files moved into a GitHub repository of their own when they subscribe.
- The same move goes at the pace GitHub takes files. GitHub refuses a burst of new files after about 80 in a minute, and a bigger site stopped part way with "copy stopped". Files now go 24 at a time, one turn every 20 seconds, and `POST /cloud/sites/move/go` answers how long to leave before the next (`wait`, in seconds). When GitHub asks for a longer wait, the move waits that long and goes on by itself, from the file it had reached.
- A move that stopped says why to a page opened later too: `GET /cloud/sites/move` answers the stop's sentence (`said`). A stop left from before is cleared when GitHub only asks for time, and of two tabs asking for the next turn at once, one copies and the other is told to wait.
- Forms are switched on for Kiln Cloud (2026-12-14): `FORMS` and `FORMS_RECIPIENTS` are "on" in production and staging. A site's owner can add a contact, sign-up or booking form in the editor ("Add a section", then Form) or make one in the dashboard. What visitors send is kept 90 days, shown in the dashboard's Forms section and emailed to the owner, and to up to five more addresses once each has confirmed. Forms answer on a host of their own, `forms.kilncms.com` (`FORMS_ORIGIN`; staging: `forms-staging.kilncms.com`), behind an invisible Turnstile check whose widget is made for that host. The guides say what forms do (`README.md`, `docs/for-site-owners.md`, `docs/for-editors.md`, `docs/cli.md`). A test keeps the two forms hosts and their routes in the settings file whether forms are on or off (`test/forms-host-pinned.test.js`), because a form's address is written into customers' pages. No new version: the service's code is that of 0.19.31. A copy of Kiln you run yourself is unchanged: it has no forms.

### Added

- "Where is your site now?" has one more kept answer, `web_host`, for a site on a web host such as GoDaddy, Bluehost or Hostinger.

### Security

- `parse5` 8.1.1 in the service, the editor and the command line tool (it was 8.0.1). Text with two broken characters in a row could make the parser throw (GHSA-wp8c-jm64-5g84), and the request that carried it failed.

## [0.19.31] - 2026-12-14

Forms, still switched off (`FORMS` and `FORMS_RECIPIENTS` stay "off" in every environment): what a review asked for before they are switched on. With forms off nothing changes for a visitor, and for a customer only the editor's dialogs change a little: their close button is bigger on a touch screen (44px), a dialog's title keeps clear of it on a phone, and a row of buttons that does not fit wraps onto a second line. Migration 0043 adds one column to `forms`.

### Added
- Forms, the service: the dashboard's save (`POST /cloud/forms`) takes `was`, the form's `updated_at` as the dashboard read it, and refuses a form changed since (409 `changed_elsewhere`, with the newer `updated_at`), as the editor's saves do. A change names only what it changes: whatever it leaves out, the field list too, keeps its stored value. A save that names no `was` is taken as before.
- Forms, the service and the editor: a page left with an older copy of a form. An entry refused for a required field because its page's list is no longer honoured is counted by the form in the problem tally (kind `form_page_behind`, where `PROBLEM_TALLY` is on), and `GET /cloud/forms` answers each form's count for the last 30 days (`behind`). The editor says so when it opens such a page, or when the form is pressed, and offers "Update the form on this page", which writes the form again from the service's list for the next Publish.
- Forms, the editor: "This form is switched off" opens by itself only after the publish that brought the form back; a form that was on the page already, switched off on purpose, is not said again after every publish. The dialog has "Change the form", so such a form can be reworded while it is off.
- Forms, the service: an entry is kept only while its form is there and on, in the same statement; a form removed or switched off at that moment answers "closed" and keeps nothing.
- Forms: what the service and the editor say to an owner about forms says "we", not "Kiln".
- Forms, the form script: the plain look sits in a cascade layer of its own, the first the page names, so a site whose own styles are in layers (Tailwind 4) wins over it too. A field whose only edge is an outline of the site's is no longer taken for bare.
- The editor: on a phone a dialog's title keeps clear of the 44px close button, and a dialog with four buttons wraps them.
- Forms, the service: a field list kept before the lists had times (trial builds only) is honoured 30 days from 14 December 2026 and no longer, whatever is saved after.
- Forms, the editor: a form the service has switched off that is on a page all the same (its page was restored from History, or it is on a second page) says so when it is pressed, and after the publish that brought it back, and offers "Take entries again" or "Remove it from the page". Before, it opened its ordinary panel while visitors were told it was closed.
- Forms, the editor and the service: putting a form back after a publish that failed or was undone. The service answers what each save replaced and has a verb for going back (`POST /editor/forms {back}`), which does not remember the list that was kept for a page nobody saw. All forms are asked at once, the failure is said first, and a form that could not be put back is said. "Nothing changed" after a kept form no longer leaves the service ahead of the page.
- Forms, the editor: the page's file loses with a removed form only the section "Add a form" wrote (a `<section>` whose class is exactly `kiln-form-section`), as on screen, and the service is told a form is gone only when the committed file no longer holds it.
- Forms, the service: a change, a new form and taking a form away are each one statement, so two saves landing together cannot both pass, a site cannot get a twenty-first form, and an entry that arrives as a form is taken away is never left without its form.
- Forms, the form script: a Kiln form gets a plain look of its own (a box round each field, room to type, 16px at least, 44px to press) that any rule of the site's own wins over. A field that a site's stylesheet strips bare, so that nothing showed where to type, gets its box back.
- The editor: the close button of every dialog is 44px on a touch screen (it was 38px on a phone). "Changed somewhere else" in the form panel is two buttons, "Show the newer one" and "Save mine over it".
- Forms, the editor: a published form can be removed in its panel ("Remove the form"). It leaves the page shown at once, comes back with Undo, and is taken out of the page's file at Publish, together with the section "Add a form" wrote around it. The service is told only once that page is published (`POST /editor/forms {off: id}`): the form stops taking entries and keeps the ones it has, for the owner to read or remove in the dashboard. A form Kiln no longer has (removed in the dashboard, or made for another site) now opens a dialog that says so and offers to take it off the page.
- Forms, the service: a form's HTML carries a short mark of its field list (a hidden `_kiln_v`), and a form remembers the last five field lists it had, each with when it stopped being the form's own (`forms.fields_prev`, migration 0043, as JSON in the one column). An entry is judged by the list its page has: a list before, for 30 days after it stopped, when the mark names it; otherwise the list as it is now, whether or not the entry names the field. So a page one or more changes behind still sends, leaving a name out is no way past a required field, a required tick box is enforced, and an old mark is no lasting way past a field made required since. A change of a label or of a dropdown's choices leaves the remembered lists as they are.

### Changed
- Forms, the service: a required field left empty is refused whether or not the entry names the field, a required tick box included. Which fields are required is read from the list the visitor's page has: an entry whose mark is that of the list before the newest change is judged by that list, so a page published before a field was added or made required still sends; any other mark, or none, is judged by the list as it is now. Before, an entry that left a field's name out got past it.
- Forms, Publish keeps the service and the page together. When several forms wait they are all checked first, as one lot, and none is kept unless all of them can be (the new ones are counted against the limit of 20 together). When the page's own save then fails, or the owner undoes the publish, each form the service kept goes back to what the page carries: a changed form gets back the fields it had, a new form is taken away again (`{unmake: id}`), a removed form takes entries again (`{on: id}`), and the change waits for Publish as it did before. A form added while "saving the form…" is on screen is no longer dropped: it waits for the next Publish.
- Forms, two tabs: `/editor/forms` says when each form last changed, and the editor sends that time with a check and with a save (`was`). A form changed since then in another tab or in the dashboard is refused (`changed_elsewhere`, 409) and said in the form panel, and it is written over only when the owner presses "Save mine over it".
- The form script no longer starts the person check when the site's owner or an editor, signed in and editing, comes into a form.

## [0.19.30] - 2026-12-13

Forms in the editor, the form script on customers' sites, and the fixes from a review, all still switched off (`FORMS` and `FORMS_RECIPIENTS` stay "off" in every environment). With forms off, the editor, the features runtime and every existing route behave as in 0.19.29.

### Added
- Forms, still behind the `FORMS` setting: a date field (a native date input; an entry must send a real day); `GET|POST /editor/forms`, where the editor of a site's owner lists the site's forms and makes or changes one, with the same rules and limits as the dashboard (an owner session only, whether Kiln keeps the site's files or the owner signed in with GitHub, and only while that person may still change the repository, asked for a read as for a write as on every other owner route; never an invited editor's; 404 while `FORMS` is off); and the hidden check frame `/f/<id>/check`, which only the site's own addresses may frame and which hands its Turnstile token to the page's own origin only. A refused entry's JSON answer names the field (`name`) as well as its label.
- Forms in the editor, still behind `FORMS`: "Form" in the editor's Add a section dialog, offered only when the service says forms are on for the site (its `/auth/session` answer then carries `forms: true`; while it does not, the editor asks the service nothing about forms, and its menus, tooltip and search read as they did before). It starts from Contact, Sign-up or Booking request; the owner edits the field list (label, type, required, dropdown choices, order), the button text and the thank-you message; Kiln checks the form when it is added or changed (`check: true`) and keeps it when the owner publishes the page that carries it, just before the page is saved: a form visitors are sending does not change under a page that still has its old fields, and a form that is started and left is never made, so it does not count toward the site's 20. The plain HTML goes into the page as a normal change for Publish, and Undo takes back a change to a form. Where forms are on, pressing a Kiln form on the page while editing opens the same panel, and a form never sends while the owner edits; a form the dashboard removed says so. No request about forms waits longer than 20 seconds.
- The form script, in the features runtime (loaded for a page with a Kiln form): it sends in place with `Accept: application/json` after a token from the hidden check frame, says "Sending…" on the button, puts the thank-you message where the form was and a refused field's words next to it; on any failure the plain post goes, and the service's "One moment" page does the check. A check frame that cannot answer is given up at once when it has loaded and said nothing, and within 5 seconds otherwise (12 for a frame that opened and gives no token), and a check that failed is not started again at Send. Every press of Send carries a key (`_kiln_send`), and the service keeps an entry that carries one once: an entry whose answer was lost on the way and that is sent again the plain way makes no second entry and no second email.
- Forms, still behind `FORMS`: a required field is asked for only when the entry names it. A page published before the owner added a required field does not have the field, and its visitors are no longer refused for it; a page that has the field names it even when it is left empty, and is refused as before.

### Fixed
- A self-hosted service with no `HOSTING_SERVICE_URL` at all keeps serving everything when `FORMS_ORIGIN` is its own address, as in 0.19.29; only a `HOSTING_SERVICE_URL` that is set and cannot be read keeps the forms host to `/f/`.
- The editor on a phone: a dialog keeps to the part of the screen above the keyboard, so Save and Cancel stay in sight while typing; the search palette fills that part, as it filled the screen before.
- Forms, still behind `FORMS_RECIPIENTS`: joining two accounts keeps the record of every address that pressed Stop on the joined account's forms (where both accounts have one for an address, the earlier stop and any once-more ask stay), and carries the confirm-email counts and the hour's entry-email count to the kept account; before, the five-minute job removed those stops with the joined account, so the owner could email such an address again at once. A database without migration 0042 joins as before.
- Forms, still behind `FORMS_RECIPIENTS`: an extra address for a form's entries gets its confirm email only when the site has a paid plan or a card on file. A site in its free days with no card, which takes nothing but a GitHub account, could send those emails under Kiln's address to anyone; it is now refused with `recipients_need_card` and a sentence the dashboard can show in its dialog.
- Forms, still behind `FORMS`: on a service with hosting (Kiln Cloud), forms stay off until `FORMS_ORIGIN` is set to a host of its own, so the words customers write (thank-you text, form names) can never show on the sign-in host even if that setting is forgotten. With `FORMS_ORIGIN` set, the confirm and stop links' pages reached on any other host answer a 308 to the same path on `FORMS_ORIGIN`, so old links keep working; and the forms host serves nothing but forms also when `HOSTING_SERVICE_URL` cannot be read.
- Forms, still behind `FORMS_RECIPIENTS`: Confirm lifts an address's stop for the account only when its own confirm took, in one batch, so a Stop pressed at the same moment in another tab is never undone. When a person says yes to a once-more ask on another form, the form where they first stopped can ask them again (a plain confirm link with a new stop link; nothing more until they press Confirm), where before it refused for ever with words that said Kiln had asked already; once a once-more ask was made, a later stop stays final. Two asks at the same moment to stopped addresses on a full form can no longer make a sixth address.
- Forms in the editor, still behind `FORMS`: a form whose owner chose their own thank-you page sends the visitor there after an in-place send too, as the plain post does; the JSON answer names the page (`redirect`).
- Forms: the confirm and stop links' pages (`/f/confirm/`, `/f/stop/`, `/f/off/`) and the check frame (`/f/<id>/check`) are counted for the address that opens them, as `/notes/stop` is, since each reads the database.
- Forms: in the owner's entry email, a line of a visitor's that ends with a line separator, a paragraph separator or a next-line mark is quoted like every other line, so nothing a visitor writes can stand in the email without the quote mark.
- Forms in the editor, still behind `FORMS`: listing and saving a form go through the editor's one way of asking the service, so an ended sign-in is handled as for every other request, and the service's own words for a refusal are shown.
- Forms in the editor, still behind `FORMS`: on a phone every button, box and tick in the form panel is at least 44 px; the buttons that move or remove a field are a row of their own that reads as buttons, not faint words in the corner; a refusal or a missing label is scrolled into sight above Save; and, where forms are on, the menu item is called "Add a section", as its dialog is, so a form is not hidden behind "Add a gallery or events" (Search finds it by "form" too).
- On a phone, a dialog keeps to the part of the screen above the keyboard, with the field being typed in shown, so Save and Cancel are no longer under the keyboard while typing in it.

## [0.19.29] - 2026-12-13

### Added
- Kiln Cloud: forms on customers' sites, switched off (`FORMS` and `FORMS_RECIPIENTS` are "off" in every environment, so nothing changes until a later release switches them on). A site's owner makes a form in the dashboard and puts its plain HTML on a page. Each entry is checked for a person on Kiln's own address (Cloudflare Turnstile), kept 90 days, emailed to the owner and, once each confirms, to up to five other addresses, every one with a Stop link. Entries can be read, downloaded as CSV and deleted in the dashboard. Forms refuse password and card fields, and entries that hold a card number. Migrations 0041 (forms and their entries) and 0042 (extra addresses and stops) add new tables only.

### Changed
- Kiln Cloud: while `FORMS` is on, an address given that is already in use but never confirmed (from a GitHub profile, or typed into the payment page) gets Kiln's confirm link, since form entries are emailed only to a confirmed address. While `FORMS` is off, nothing is sent, as before.

## [0.19.28] - 2026-12-13

### Added
- Kiln Cloud + hosting: "In files on my computer" in the dashboard's add-a-site wizard. A person drops the folder of a finished site, or a .zip of it (up to 400 files, 30 MB in all, 10 MB for one file); the browser reads it and shows what goes in and what is left out before anything is sent, and Kiln checks every name and file again, keeps the files in a private repository and puts the site up, ready for the editor. A send that is cut off is sent again to the same site, never a second one. Source that still needs a build step (a Vite or React project's `src`) is refused with the folder to choose instead. The operator is told the first time each uploaded site goes up. Behind the `FILES_UPLOAD` setting (exactly `on`), off by default; migration 0040 adds the `uploads` table (a random key, counts and the commit for each such site, no file names).

### Fixed
- The operator runbook's steps for deleting an account showed the marks of an unfinished merge since December 5; both of their lines are kept, and a test now fails on any merge mark left in the worker, the editor, the command line or the docs.

## [0.19.27] - 2026-12-13

### Changed
- Kiln Cloud: the operator's four numbers are counted on Atlanta time (America/New_York, daylight saving included), as the books are kept: a month begins at local midnight on the 1st, and the last 30 days are today and the 29 days before it from local midnight, with the 30 days before those. They were counted in UTC, so a payment or a cancellation late on the last evening of a month fell into the next one. Every definition is otherwise the same; the overview's numbers now carry `zone`.

### Added
- Kiln Cloud: the operator's Money page and Monday's money part show what customers were charged, Stripe's fees (card processing, Managed Payments, Billing) and what is left after them, for this month, last month and the last 30 days on Atlanta time (for the fees, the 30 whole days before today, since the totals are read once a day). The sales tax Stripe collects as the seller of record and passes on is neither money in nor a fee. The service reads Stripe's balance transactions once an Eastern day in its scheduled run (again an hour after a read that did not work) and keeps only the totals (KV `ops:stripe-fees`), so opening the page never asks Stripe. Each page of the read has a time limit, and so has the whole read, and it runs last in the scheduled run, so a slow Stripe holds up no other job. Stripe's key needs permission to read the balance; when Stripe refuses, the page and the mail say the fees are not known and why.

## [0.19.26] - 2026-12-12

### Fixed
- Kiln Cloud: a second payment page for the same site is refused while the first one has been paid and Stripe's confirmation has not reached Kiln yet; the customer is told the payment is being confirmed. An earlier payment page that is still open is closed at Stripe when a new one opens, so only the newest page can take a payment; if it was paid at that same moment, no new page opens. A paid page whose subscription has since ended, or was cancelled as a second one, never stops a new payment.

## [0.19.25] - 2026-12-12

This release is for the operator of a Kiln Cloud service.

### Added

- Kiln Cloud's operator sees four numbers on the admin Insights page, for the last 30 days, the 30 before and each of the last six calendar months (UTC). They are counts over everyone, leave out the operator's own accounts and the accounts left off the list, and keep nothing new about anyone:
  - **First change published**: of the people whose first 7 days ended in that time, how many published a first change within those 7 days (dated by the activity record's first publish line, or a site's own first or last publish). With the activity record off, it is the older count: of those who signed up in that time, how many have published at all.
  - **Paid after free days**: of the sites whose free days ended in that time, how many were paid for. Sites removed after their free days ended are counted too, when the activity record has the line that said they were added. A subscription that is behind on a payment counts as paid only after a charge went through.
  - **Cancelled**: of the subscriptions paying at some point in that time (paying when it began, or begun or paid again inside it), how many stopped. A site removed by its owner while paying counts as stopped then.
  - **Money a month per paying customer**: from the activity record for every window, now included, so the figures compare like with like. A subscription behind on a payment counts as paying until it ends. Each site is priced from its own subscription line's plan and period, else the site's plan and period as they are now, else it is left out and counted as "not known". Without the activity record this number is not known.
- The operator can list fixed monthly costs on the Money page (kept as one list, `ops:costs` in KV), and the page shows money a month after them. A list that cannot be read is shown as not known, with no way to add, change or remove a line until it can be read again, and `POST /admin/cloud/costs` then refuses to replace it. Amounts must be plain numbers of dollars (`12.50`, `$1,200`), and letters that turn the direction of text are taken out of names.
- Monday's operator mail adds a money part: money a month now and at the week's start (the daily totals' line for the day seven days ago), how many subscriptions began and stopped since that line was written with what they bring in a month, the fixed costs, and the four numbers for the last 30 days. Prices are read from Stripe each Monday, as the Money page reads them; without Stripe they are $4.99 and $14.99.
- Because of that money part, Monday's mail now goes out whenever there is any money a month, any fixed cost, or any of the four numbers counted over somebody, even on a week with nothing else to say.
- When the activity record cannot be read, the overview and Monday's mail leave the four numbers out, and neither says the record is off unless it is. When the customers cannot be read, the overview leaves the four numbers out, and Monday's mail is not sent, as before. Money per paying customer reads "not known", not "nobody", when every paying site's money is not known.

## [0.19.24] - 2026-12-12

This release is for people who run Kiln on their own Cloudflare account, and for everyone who leaves the editor open in a background tab.

### Fixed

- On a copy of Kiln you run yourself, the five-minute job no longer uses up Cloudflare's free daily KV allowance. It used to list KV three times on every run, even with nothing scheduled: about 860 of the free plan's 1,000 listings a day for the whole account, so the account's other workers could run out. Now scheduling a post (or renaming a repository) leaves a small note saying when it is due, the job reads those notes (a few reads, from the free plan's 100,000 a day) and lists only when something is due, and it lists once an hour in any case. With nothing scheduled that is about 70 listings a day. Posts scheduled before this update still go out on time. A post that cannot go out when it is due (GitHub cannot be reached) is tried on every run for an hour, then once an hour. On such a copy the job's heartbeat is written once an hour, so `cron_age_s` in `/healthz?deep=1` can read up to about an hour there. Kiln Cloud's own job is unchanged. To get it, run `npx github:kilncms/kiln#release update --worker` in your site's folder and let it deploy.
- Who is online, on a copy you run yourself: the service lists a site's editors at most once every two minutes and reads the entries it already knows in between, so a person who leaves or moves page still shows at once, and a person who arrives can take up to about three minutes to show to others. Before, each 30-second ping listed KV, and one editor left open for about eight hours spent a free account's whole day of listings. Kiln Cloud lists on every ping, as before.

### Changed

- The editor asks who is online every 30 seconds only while its tab is in view. A tab left in the background asks nothing, and asks at once when you come back to it; someone whose editor stays in a background tab drops off others' "who is online" within about six minutes.

## [0.19.23] - 2026-12-07

This release is for people with a Kiln Cloud account, and for the operator of a Kiln Cloud service.

### Added

- When a way to sign in is added to an account or removed from it (Google, an email address or GitHub, including when two accounts join or one is split off), the account's owner gets a short notice by email, and the customer's card gets a line. A removed Google or email address gets the same notice. The operator chooses Auto, Ask or Off for it on the notes page, under "Sign-in changed (security)", and it starts on Ask: the notice waits there with Send and Skip, and changes made before the Send join it. It has no stop link and is not held by the notes' hours, rest days or caps. It is never sent for the operator's own account.
- A site added from GitHub to Kiln Cloud that is still in its free days can move to Kiln Cloud + hosting (`POST /cloud/sites/to-hosting`). Asked first, the service says what would change in four sentences and changes nothing; asked again with `confirm: true`, the site's plan changes, it goes up on our hosting at its temporary address, and that becomes the address edited in Kiln. The site's own address and host are not changed. Only the site's owner can do it, and a site with a subscription or whose files Kiln keeps is refused with a sentence that says why.

### Changed

- Joining two accounts now needs a second secret: starting the join gives the page a secret that it keeps in its own storage, and finishing the join needs it as well as the code. A join started before this release ends as expired, and is started again from the account page. The account page must be updated with this release or before it.
- The setup tool's help names its shorter command first: `npx @kilncms/create`, with `npx github:kilncms/kiln#release` as the same tool from GitHub. The setup tool is now 0.1.3.

## [0.19.22] - 2026-12-07

This release is for people who add a site to Kiln Cloud from GitHub.

### Added

- Before Kiln changes a repository, the look at it now also reads the live site's home page, with the same care as Check this site, and says whether the page's words come from the files Kiln would change (`live_match`: `match`, `differs` or `unknown`). When they do not, the live site may be built from another folder, another branch or files that are not in GitHub yet, and Kiln's change would not show on it, so the page can say so before anything is changed. It never refuses anything.
- When no host has published from the repository lately, the look's answer carries each host's own steps for publishing from GitHub, as the waiting step's answer already did.
## [0.19.21] - 2026-12-07

This release is for people who add a site to Kiln Cloud from GitHub.

### Added

- Before Kiln changes a repository, the look at it now says whether any host has published from it lately (GitHub Deployments and commit statuses, which Netlify, Vercel and GitHub Pages leave), so the page can tell the person before anything is changed if no host seems to be connected.
- While Kiln waits for the person's host to publish its change, a new read-only route says what the host is doing: publishing, published, failed (with a link to its log), stalled, or no signs of a host at all after a few minutes, with each host's own steps for connecting a GitHub repository. Hosts that do not leave these signs (Cloudflare) are named as such.

## [0.19.20] - 2026-12-07

This release is for people adding a site from GitHub that is not live anywhere yet, and for anyone reporting a security problem.

### Added

- A site in a GitHub repository that is not live anywhere yet can be added on Kiln Cloud + hosting. It is given the temporary address Kiln's hosting will give it, and that address is its address for the check that a site is not added twice and for the free days. The repository and the GitHub account still count for the free days as before, so a new temporary address does not start them again. On Kiln Cloud, where your own host publishes the site, an address is still needed: the answer says so and names the hosting plan, and nothing is written.
- SECURITY.md now says which versions are supported, how to report a problem privately, what to expect and by when, what the policy covers, and that research done in good faith under its rules will not be met with legal action.

### Changed

- The setup tool's package, `@kilncms/create`, is raised to 0.1.2, so its next publish carries the anonymous usage counts added after 0.1.1 was published. Its package lock now follows its version.

## [0.19.19] - 2026-12-07

This release is for people who use Kiln Cloud's emails, forwarded addresses and Remove.

### Added

- Replies to Kiln Cloud's emails are now read on the hosted service. Every reply still reaches the operator's inbox first, unchanged. A person's own reply, sent from their account's address and passing the mail checks, is also shown on their account in the admin page, and the automatic notes to them pause. A reply that only asks for more time gives seven more free days once, to a site with no subscription whose free days have ended or end within two days.

### Changed

- The emails Kiln Cloud sends say "we" where Kiln was the one doing something, and "your Kiln account page" where they said "your dashboard". The facts, button names and links in them are unchanged.

### Fixed

- Removing a site now switches off its forwarded email address too, as Stop does: the forwarding rule is deleted, and the inbox is let go when no other site uses it. The domain's other records, its email among them, keep working. If Cloudflare does not let the rule go, the site is removed all the same and the operator is told which address still forwards.
- A removed site no longer leaves its domain's set-up behind in the service's records.

## [0.19.18] - 2026-12-06

This release is for anyone who signs in with GitHub.

### Fixed

- Signing in or connecting with GitHub no longer fails when GitHub briefly asks Kiln to wait while it confirms the sign-in: Kiln asks again a few times before saying anything, in the dashboard's sign-in, connecting GitHub, joining accounts and the editor's own sign-in.

## [0.19.17] - 2026-12-06

This release is for people who add a site to Kiln Cloud from GitHub.

### Changed

- The address of a site must be a real web address (with a dot and a known ending); a single word like a host's name, words with spaces or a local address are refused with a plain sentence.
- The look before a site is added from GitHub now says exactly what adding it will change in the repository: the commits by name, the files added, the pages that get a line, and what the first pass marks, so the page can show it and ask first.
- The owner of a site can change its address.

### Fixed
- The live address of a site added from GitHub must be a web address people can visit: a host name with a dot and an ending of letters. A single word such as "cloudflare" used to be saved as `https://cloudflare`. Adding, the look before adding and the new address change refuse anything else with one sentence (`not_an_address`).

### Added
- `POST /cloud/sites/address`: the owner of a Kiln Cloud site changes its live address (same rule; a hosted site and an address another site has are refused).
- The look before adding a repository names what "Add Kiln to this site" would add and change (branch, Kiln's files, the pages that get a line) and what "Mark a first pass of what can be edited" would mark, so the wizard can show the changes before they are made.

## [0.19.16] - 2026-12-06

This release is for people who use Kiln Cloud.

### Changed

- The "Your site is copied" email points to your Kiln account page instead of "your dashboard".
- After you join two of your own Kiln accounts, each account's own address gets the confirmation once.
- "Make a separate account instead" never leaves the other account without a way to sign in; if it would, nothing changes and the page says the choice has run out.

### Fixed

- Two tests that failed now and then because of a random id.

## [0.19.15] - 2026-12-06

This release is for the operator of Kiln Cloud. Nothing changes for customers: the move to your own host is still on only for the operator's own accounts.

### Changed

- A site waiting to move to its own host cannot connect a domain to Kiln; the person is asked to connect it at their own host once the move is finished.
- The temporary address of an unfinished move is marked before it comes down, and only while the site still waits, so a payment for hosting that lands at the same moment always wins.
- The day-14 notice to someone whose subscription is set to end tells them to resume it before switching to Kiln Cloud + hosting.
- The move's notes go to the people the move is switched on for; every other note keeps its audience.

## [0.19.14] - 2026-12-06

This release is for the operator of Kiln Cloud. Nothing changes for customers: the move to your own host is still on only for the operator's own accounts.

### Added

- When someone has paid for Kiln Cloud but has not finished moving their site to their own host, reminder notes go on day 3 and day 10, and a notice on day 14 says when the temporary address will stop. The notice is a service mail that always goes, and the temporary address comes down no sooner than 7 days after it went and never before day 21. The files are kept, and switching to Kiln Cloud + hosting puts the site back up. The reminders start on Ask, so they wait in the admin until the operator lets them go (migrations 0038 and 0039).
- A note when the move is done, and the copy and trial mails name the chosen host for people who chose one. Everyone else gets the same mails as before.
- An owner can switch a running subscription between Kiln Cloud and Kiln Cloud + hosting. An upgrade is charged at once and goes through only if the charge does; a downgrade is credited on the next invoice. The admin counts sites that moved and then cancelled within 35 days.

### Changed

- Kiln Cloud cannot be chosen while a site's own domain is live on Kiln, a site that has moved cannot set up a domain on Kiln, and the payment check for a move looks at the charge that paid the current period.

## [0.19.13] - 2026-12-06

This release is for the operator of Kiln Cloud. Nothing changes for customers: the move to your own host is still on only for the operator's own accounts.

### Added

- After a site has moved to its own host, its temporary address keeps showing the copy for 7 days, then sends every visitor to the same page at the new address for 30 days, then comes down. A site whose paid time is over skips the 7 days. A scheduled job does this, reading only moves with something due, and a move it cannot finish is tried again later without holding up the others (migration 0037).
- The move asks Stripe whether the payment is real when it starts and again before its last step: an active subscription, a paid invoice that is not fully refunded, and no dispute that is open or lost. If Stripe does not answer, the step waits.

### Changed

- A site whose own domain is connected to Kiln cannot start the move until the domain has moved to the new host, and the job never touches such a site.
- The move refuses Kiln's own addresses as the new host, refuses a source file over 20 MB before anything is written, and answers "not yours" for a repository of another account before anything else is said about it.

## [0.19.12] - 2026-12-06

This release is for the operator of Kiln Cloud. Nothing changes for customers: the switch is on only for the operator's own accounts.

### Added

- Bring your own host, the move, behind `OWN_HOST_MOVE` (now `"test"` in production: on only for accounts the operator marked as their own). After a site we keep is paid for on Kiln Cloud, its owner can move it into an empty repository in their own GitHub: name the repository, add Kiln's app to it, and Kiln copies the site's files there in one commit (leaving out workflow files, with a fresh settings file naming the new repository), then checks that the person's host shows the site before the site's record changes in one step. Each step can be run again safely after a stop. Migration 0036 adds a table that records where each move stands.
- A repository already holding files is refused with nothing written, and so are another person's repository, Kiln's own organisation and a repository another site uses. A refund or an opened dispute on the payment stops the move.

### Changed

- Hosting leaves a moved site alone: no build onto Kiln's hosting, no editor updates written into the new repository, no take-down notices. The temporary address keeps its last files until the later step that winds it down.

## [0.19.11] - 2026-12-06

This release is for the operator of Kiln Cloud. Nothing changes for anyone yet: the new switch is off in production.

### Added

- Bring your own host, first piece, behind the switch `OWN_HOST_MOVE` (off in production). A copy of a site started with a plan and a host keeps both on the site (migration 0035: `chosen_plan`, `own_host`, `move_state`). While the switch is on, a site we keep whose host publishes from GitHub can be paid for on Kiln Cloud ($4.99 a month or $49.99 a year); the payment marks the site's move to its own host as waiting and leaves its hosting as it is, and the operator's note and alert name the host. `/cloud/me` then says the switch is on and gives each site's chosen plan, host and move state.
- With the switch off, every answer is the same as before.

## [0.19.10] - 2026-12-06

This release is for people who use Kiln Cloud, and for the operator of Kiln Cloud.

### Changed

- If you add your card during your free days and then cancel before anything is charged, your site now stays up until your free days end and comes down a few days later, the same as a free trial. Before, it stayed up for 30 days as if a paid plan had ended.
- The note we send after you cancel during your free days now says that no charge was made and that your site keeps working until your free days end on a given day, and thanks you for trying Kiln. Before, it said you were paid up until a day.
- The operator's alert for a cancel during the free days now says that no charge was made and when the free days end, instead of "paid until".
- The operator's playbook now says that more free days for a site whose card is already on file are given in Stripe.

### Fixed

- If Stripe turns down the free days when you add your card, the payment page now opens again without them, so you can still subscribe (charged at once, as before cards were taken early). The operator hears about it at most once a day.
- The operator's test send of the cancel note now fills in the cancelled site, so it shows the same day the real note would.

## [0.19.9] - 2026-12-06

This release is for people who use Kiln Cloud.

### Added

- One Kiln account per person. Signing in with GitHub, with Google, or with a link we email you now reaches the same account when we can be sure the address is yours: a Gmail address Google confirms, or the address our emailed link reached. A Google address we can't be sure of gets an account of its own, as before.
- Join your own two accounts on the Account page: start there, sign in to the other account in the same browser, and you see what moves before anything changes. Two accounts that both pay can't be joined there; write to us and we'll do it by hand.
- "Ways to sign in" on the Account page lists GitHub, Google and the email link with the login or address of each. You can add Google or an email link, and remove a way as long as one stays. Removing a way signs out every session that came in by it, and the dialog tells you first when that includes the session you're using.
- The operator can join two accounts of one person when that person asks in writing from both accounts' own addresses.

### Changed

- When an emailed link reaches an account through its Google address, it adds the email way to that account only when the address is a Gmail address. Otherwise it signs you in and writes nothing, as before.
- A session that came in with Google or by email is never the operator, even after it connected GitHub.
- Kiln Cloud turns this on with `ONE_ACCOUNT = "on"`. A copy you run yourself keeps it off unless you set it, and with it off sign-in works exactly as before.

## [0.19.8] - 2026-12-06

This release is for people who run the open-source version, and for the operator of Kiln Cloud.

### Added

- Anonymous usage counts from the open-source version. The install and update
  commands send one short note when they run: a random install id, the Kiln
  version, the command, plain HTML or Astro, the Node version and the system
  type. A copy of the service you run yourself sends one note a week with the
  same id and rough counts (how many sites and editors, in ranges such as
  "2-5", and whether anything was published that week). Never a site's
  address, a name, an email, a file or an IP address. Each is off with one
  setting: `KILN_TELEMETRY=0` (or the standard `DO_NOT_TRACK=1`) for the
  commands, `USAGE_PINGS = "off"` in the worker's `wrangler.toml` for the
  service. `KILN_TELEMETRY_DEBUG=1` prints the note and sends nothing. Every
  field, with an example, is in `docs/telemetry.md`.
- Kiln Cloud keeps those counts for 400 days, one row per install a day, and
  copies the public npm downloads and GitHub stars, forks and open issues once
  a day. The operator sees open-source use in the admin's Insights, under "The
  open-source version".

## [0.19.7] - 2026-12-06

This release is for Kiln Cloud's customers.

### Added

- During the free days, a person can add their card and is charged only when
  the free days end. Right after their first published change, the dashboard
  asks for the card, and under Subscribe it says "Nothing is charged until"
  the day the free week ends. Once the card is in, the free-days reminders and
  the "trial ended" email stop, and the first charge falls on that day. With
  less than two days of free days left, Subscribe charges at once, as before.
  Stripe sends its own note when the card is added and before the first charge.

### Fixed

- Two payment pages finished for the same site no longer make two
  subscriptions: the second is cancelled at once (free during the free days,
  refunded if it was charged), and we are told.
- A card cancelled during the free days now reads as cancelled, open until
  the free days end, instead of naming a first charge. Nothing is charged.

## [0.19.6] - 2026-12-06

This release is for Kiln Cloud's customers.

### Changed

- The notes about a person's own site are on for Kiln Cloud: a few short
  emails at the moments they help, each sent once, at most one in any two
  days, between 9:00 and 18:00 Eastern. Every note has a link that stops
  them for good; stopping them never stops the emails about payments or
  about a site working. People who had an account before today get none of
  the getting-started notes.

## [0.19.5] - 2026-12-05

This release is for whoever runs a Kiln service, and for the people it
writes to.

### Changed

- The automatic notes and the trial emails now use their final words. Each
  note opens with the person's first name ("Hi there!" when there is none),
  ends with one closing line, and is signed with the operator's name with
  Kiln under it. Links go to the person's Kiln account page. The two "your
  trial ends in two days" emails and the "your trial has ended" email read
  the same way and still say the price, the day, and what happens to a site
  Kiln hosts. The offer of another week stays only where the service has an
  operator to read the reply, in words the reply check still recognises.
- The line at the foot of each note now reads "You're receiving this because
  you have a Kiln account. Stop these emails:" with the stop link.
- The page that confirms an email address now says: "We write to you about
  your own site and how it's going. Every note has a link that stops them."

### Added

- Every email Kiln sends to a person ends with the company's postal address:
  the notes, the trial emails, the welcome and copied-site emails, the
  sign-in links, notes written by the operator, and the "how Kiln works"
  email. Alerts to the operator do not carry it.

## [0.19.4] - 2026-12-05

This release is for whoever runs a Kiln service. The "Email me how this
works" box on kilncms.com can now send its one email.

### Added

- `POST /prospects/ask`: someone with no account leaves an email address
  (and, if they like, their site's address) and gets one plain email on how
  Kiln would work for their site, from the operator's name at
  `CUSTOMER_MAIL_FROM`. It is checked with Cloudflare Turnstile (the answer
  must come from kilncms.com or one of its previews, for the action
  `prospects`), sends at most one email per address in 30 days, 5 asks an
  hour per connection, and 5 emails an hour and 20 a day for the whole
  service; the operator gets one alert when a limit is used up. The email
  never repeats the site address the visitor typed.
- `GET /admin/cloud/prospects`: the operator's list of these asks, newest
  first, with whether the address has signed up since. Rows go after 90 days.
- Migration `0032_prospects.sql` (a new table only) and the switch
  `PROSPECTS`, on in production, off elsewhere. It needs the secret
  `TURNSTILE_SECRET`.

## [0.19.3] - 2026-12-05

This release is for whoever runs a Kiln service. People who edit a site see
no change. The check on replies by mail now reads replies from Gmail and
other providers whose connecting address Cloudflare writes in quotes, and a
dependency is updated for a security advisory. Replies by mail stay off,
and no setting changes.

### Fixed

- **The reply check reads the connecting address in quotes.** When Cloudflare
  reports an ARC result it writes the address of the sending server in
  quotes, as in `arc=pass smtp.remote-ip="2a00:1450:4864:20::233"`. The check
  took any quote in the field as text the sender had added, so it refused
  honest replies from Gmail. Now that one property is set aside first, and
  only when its value is nothing but an IP address. A quote anywhere else in
  the field, or anything else in that value, still passes nothing.

### Security

- **DOMPurify is updated to 3.5.1.** `npm audit` reports versions up to
  3.4.18 for a bypass of the `SAFE_FOR_TEMPLATES` option
  ([GHSA-qm7q-q8h9-jg8q](https://github.com/advisories/GHSA-qm7q-q8h9-jg8q),
  [GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j)).
  Kiln does not use that option. The editor bundle in `dist/` is rebuilt.

## [0.19.2] - 2026-12-03

This release is for whoever runs a Kiln service. People who edit a site see
no change. The check on replies by mail now reads Cloudflare's results as
Cloudflare really writes them, and on Kiln Cloud two settings change:
"set it up for me" copies by itself, and the automatic notes go to the
operator's own test accounts only. Replies by mail stay off.

### Fixed

- **The reply check reads Cloudflare's two SPF results.** Cloudflare writes
  one SPF result for the name the sending server gave (`smtp.helo`) and one
  for the envelope sender (`smtp.mailfrom`). The check took the second as
  text the sender had added, so it would have refused every honest reply.
  Now only the result for the envelope sender counts, a `smtp.helo` result
  never does, and a field with two results for the envelope sender, or two
  DMARC results, still passes nothing.

### Changed

- **For Kiln Cloud, "set it up for me" now copies by itself.**
  Production's `SET_UP_AUTOMATIC` is `on`: a person's "Have us set it up for
  you" starts the copy at once, with the same checks, limits and mails as
  their own copy button. Only an ask that could not start, or whose copy
  failed, goes to the operator's list, with the reason.
- **For Kiln Cloud, the automatic notes are on for the operator's own test
  accounts only.** Production's `AUTO_NOTES` is `mine`: the notes go only
  to the accounts the operator has marked as his own on their card, and
  nobody else is written to. Before marking an account that way, make sure
  its inbox is one the operator controls.

## [0.19.1] - 2026-12-03

This release is for whoever runs a Kiln service. People who edit a site see
no change. The operator's page of automatic notes gets what it needs to
start from Kiln's own words, to show the words without the footer, and to
pause every note at once. Everything that was switched off stays off.

### Added

- **One pause for every automatic note.** `POST /admin/cloud/notes/pause-all`
  with `{ "paused": true }` stops every automatic note until it is sent
  again with `false`. While paused, nothing goes by itself and nothing is
  marked as sent, so a note that is still due goes after the pause. Notes
  that wait for the operator still wait, and his own Send and a try still
  work. The page of notes, the overview and the morning mail say the notes
  are paused. Apply migration 0031 first; a database without it reads as
  not paused.
- **Kiln's own words as a starting point.** Each note on
  `GET /admin/cloud/notes` carries `raw`: its words with `{hi}`, `{site}`,
  `{dashboard}` and `{operator}` left to fill, which can be saved as they
  are and read exactly as Kiln's own.
- **The words without the footer.** The preview also answers `body`, the
  same words without the footer and the stop link.

### Changed

- `{hi},` with a comma greets "Hi Ada," and `{operator}` on a line of its
  own is the operator's full name, as Kiln's own notes are signed.
- The note after a cancellation says the day the site is paid up until,
  when it is known.
- A customer's next note on the overview says when it will wait for the
  operator (`waits: true`).
- Staging reads replies, at an address of its own. Production is unchanged.

### Fixed

- The mail log no longer skips a line when two lines share one moment: ask
  for the next page with `next_before` and `next_before_id`.
- Names lose two more blank letters (U+2800 and U+3164) before they are put
  in a note.
- A first name that looks like a place, such as `{operator}`, now stays as
  it was typed in the operator's own words, and pressing pause stops a run
  that is already sending before its next note.

## [0.19.0] - 2026-12-03

This release is for whoever runs a Kiln service. People who edit a site see
no change. Kiln can now write to a person by itself at each stage, read their
replies back onto their card, and copy a site in when a person asks it to.
All three arrive switched off, on Kiln Cloud, the service we run, as on a
service you host yourself: nothing is sent, read or copied by itself until
the operator sets a setting to "on".

### Added

- **`AUTO_NOTES`: notes to a person at each stage.** Kiln writes to a person
  once, in the operator's name, when their stage calls for it (a set time
  after their site was added, their free days ending, and so on), with the
  operator's own draft words. Each note is `auto` (it goes by itself), `ask`
  (it waits on the operator's list for Send or Skip) or `off`. Every note is
  a line on the person's card. "mine" sends the notes only to the accounts
  the operator marked as his own, to try them with nobody real written to.
- **The operator's page of notes.** Each note with its state and the
  operator's own words for it (`GET /admin/cloud/notes`, saved with
  `POST /admin/cloud/notes/save`, shown with a preview that sends nothing);
  a try
  that sends one note now to the operator's own inbox, or to one of his own
  accounts, whatever the setting says (`POST /admin/cloud/notes/try`); and
  one mail log of every note and reply (`GET /admin/cloud/mail`). The
  morning mail leads with replies and what Kiln sent. Only the operator can
  use these routes; they answer while the setting is off.
- **`REPLIES_IN`: replies read back onto a person's card.** The worker can
  take mail sent to the reply address. It always forwards each message to
  the operator first. With the setting on, a person's own answer from their
  account's address, passing the checks Cloudflare made on the sender, is
  kept on their card with the new words only, and the operator is told once.
  The worker gets no mail until an Email Routing rule sends the address to
  it; this release makes none.
- **`SET_UP_AUTOMATIC`: "set it up for me" can copy by itself.** With it on,
  a person's ask starts the copy at once, as their own copy button would,
  with its checks, limits, free days and mails. Only a copy that could not
  start or that failed goes to the operator's list, with the reason.
- **Migration `0030_auto_notes.sql`**: five columns on `accounts` (the stop
  link's token, a stop, a pause, who stopped, the operator's Resume) and two
  tables (`auto_notes`, the operator's setting for each note, and
  `auto_notes_since`, one row). Columns and tables only; no row is changed.

### How the notes keep people safe

- One automatic note to a person in 48 hours, at most 3 a week to a person
  and 20 an hour across the service, and only between 9:00 and 18:00 in the
  operator's time zone. Each note goes to a person once.
- A stop link in every note, with the one-press unsubscribe that mail
  programs show. A person who stopped the notes gets none again, and the
  operator's Resume cannot undo their stop.
- A person who answered gets no note for 7 days.
- Never to an account left off the list, or with no address Kiln may write
  to, and the notes about getting started never go to people who signed up
  before the notes first ran.
- A reply is kept only when the sender's checks pass for the From address's
  own domain; free days by reply need the strictest check, only for a site
  with no subscription whose free days end within two days or have ended,
  and only once.

### For Kiln Cloud

- In `[env.production.vars]` of `worker/wrangler.toml`, `AUTO_NOTES`,
  `REPLIES_IN` and `SET_UP_AUTOMATIC` are "off". The top of the file
  (`[vars]`), which a service you host yourself starts from, has all three
  off too.

## [0.18.2] - 2026-12-03

The last of the seven pieces that came switched off in 0.18.0 is now on for
Kiln Cloud, the service we run. A service you host yourself is not changed
by this: the setting is off there until you set it to "on" yourself.

### Changed

- **On for Kiln Cloud** (`[env.production.vars]` in `worker/wrangler.toml`):
  `OPERATOR_COPY`, the operator copying a site in for a person or running a
  copy again. The 0.18.0 entry below says what it does and what it refuses.

## [0.18.1] - 2026-12-03

Six of the seven pieces that came switched off in 0.18.0 are now on for Kiln
Cloud, the service we run. A service you host yourself is not changed by
this: each setting is off there until you set it to "on" yourself.

### Changed

- **On for Kiln Cloud** (`[env.production.vars]` in `worker/wrangler.toml`):
  `EDITOR_DAYS`, `CAME_FROM_PAGES`, `FIRST_QUESTIONS`, `LEAVING_QUESTIONS`,
  `SET_UP_FOR_ME` and `ADDRESS_CONFIRM`. The 0.18.0 entry below says what
  each one does and what it keeps. Our privacy page lists every item, with
  why it is kept and for how long.
- **Still off:** `OPERATOR_COPY`, the operator copying a site in for a
  customer.
- The top of the file (`[vars]`), which a service you host yourself starts
  from, still has all seven off.

## [0.18.0] - 2026-12-03

This release is for whoever runs a Kiln service. People who edit a site see
no change. Seven new pieces arrive switched off, each behind its own setting,
so a service you host yourself works as before after the update. What changes
at once is the operator's "Write to these people today" list, and a few
faults a security review found.

### Added

Each of these is off unless its setting is exactly "on". While one is off its
routes answer `{ ok: true, recorded: false, reason: "off" }` (a customer's)
or `{ ok: true, recording: false }` (the operator's) before anything is read
or written, and `/cloud/me` leaves its field out. Each keeps something about
a person: if other people sign up to your service, say so on your privacy
page before you switch one on.

- **`FIRST_QUESTIONS`: three questions on a first visit.** Before their first
  site a person can say where their site is now, who will edit it and how
  they heard of Kiln (`POST /cloud/account/welcome`, `welcome` on
  `/cloud/me`). The operator reads the answers on the admin overview and in
  the customers' download.
- **`ADDRESS_CONFIRM`: an address is used only once it is confirmed.** An
  address a person types waits until they open a link sent to it and press
  Confirm. The link signs nobody in. One email to an address in ten minutes,
  five a day from an account, eight a day to an address; an address nobody
  confirmed is cleared after 30 days. Needs customer mail.
- **`LEAVING_QUESTIONS`: why a person stopped.** After a site's free days end
  the dashboard can ask what stopped them (`POST /cloud/sites/stopped`) and
  take an ask for 7 more days (`POST /cloud/sites/more-days`, which gives no
  days by itself), and the reason a customer gives on Stripe's cancel page is
  kept on their card. Each tells the operator once. Needs `CUSTOMER_CARD`.
- **`CAME_FROM_PAGES`: where a person came from.** The page of your own site
  they landed on (host and path, no query) and the host that sent them, kept
  once, in the account's first hour. Needs `CAMPAIGN_TAGS`.
- **`EDITOR_DAYS`: is the editor used.** One row for each day a site's editor
  was opened (kept 400 days, gone with the site) and a count of the site's
  publishes with the moment of the first. Only the operator reads them.
- **`SET_UP_FOR_ME`: "set my site up for me".** A person sends the address of
  their site and asks the operator to copy it in
  (`POST /cloud/account/set-up`). It starts no copy: it is one line on the
  operator's list. Needs `CUSTOMER_CARD`, `OPERATOR_NAME` and the copying of
  sites.
- **`OPERATOR_COPY`: the operator copies a site in for a person**
  (`POST /admin/cloud/customer/copy`) or runs a copy again
  (`POST /admin/cloud/site/recopy`). A redo over changes the person has
  published is refused unless the operator asks for it by name, and ten
  copies an hour can be started this way. Needs the copying of sites.
- **`run_by` on `/cloud/me`**: the first name in `OPERATOR_NAME`, or null,
  for pages that say who will answer.

### Changed

For a service with `CUSTOMER_CARD` on, the list of people to write to today
reads differently from this release on:

- **"Not set up" is only for an account that never had a site.** A person who
  took their last site off gets a line of their own, "Took their site off
  Kiln", for thirty days or until the operator writes or calls, with a draft
  that asks what made them take it off.
- **An account can be left off the list**: the operator's own second account,
  or another login of a person who is already on it (`off_list` and `same_as`
  on `POST /admin/cloud/customer/card`). A failed payment on such an account
  still shows.
- **A line about free days that are ending says the day**: "Trial ends
  today", "Trial ends tomorrow", "Trial ends on Friday".
- **Every day in the list and in the morning summary is the operator's day**
  (`OPERATOR_TIMEZONE`). They were UTC days.
- **One person, one place.** Where a follow-up is due, the person's other
  lines are folded into it (`also` and `folded` on the line). A failed
  payment is never folded.
- The customers' download has one more column, "Left off the list".
- `POST /cloud/account`, the routes under it and `POST /cloud/sites` are
  counted on the limiter the other dashboard routes use.
- The five-minute job logs three more lines: `editor_days`, `address_pending`
  and `gates`.

### Security

Update the service to get these.

- **An operator alert that is due once is sent once.** The mark that says an
  alert went was read and then written, so the same event arriving many
  times in the same moment could send as many emails. The mark is now taken
  in the database in one step.
- **The caps on what one account can send in a day hold when requests arrive
  together.** Every count the new routes keep is taken the same way, one
  statement that checks and writes.
- **A new address is never shown as confirmed.** Every place that sets an
  account's address at once also clears the mark an earlier address earned.
- **A site's name loses the invisible characters that turn text around**, and
  keeps the joiners that scripts and emoji are written with.

### Upgrading

Database migration `0029` adds the columns and the two tables (`editor_days`,
`gates`) these pieces write. Apply it before the new service; `npm run
deploy:prod` does so. A service on a database it has not reached works as
before and keeps none of this. On the day you switch `EDITOR_DAYS` on, run
the migration's last two statements again so that publishes made in between
are counted.

## [0.17.0] - 2026-12-03

This release is for whoever runs a Kiln service. People who edit a site see no
change but the wording of two emails. Everything new is switched off until
its setting is "on", so a service you host yourself works as before after the
update.

### Added

- **A customer card and log for the operator** (setting `CUSTOMER_CARD`, off
  unless "on"; database migration `0028`). For each account the operator can
  keep a few facts (what the person came for, why they left, the next step
  and its day) and a dated log: notes, calls, what the operator wrote, what
  the person answered and what they asked for, with when they were told it
  was done. The admin routes are under `/admin/cloud/customer`, and
  `/admin/cloud/customers.csv` downloads every customer with their card and
  log for a spreadsheet. Only the operator can read or write any of it. While
  the setting is off nothing is read or written. If you switch it on for a
  service other people sign up to, say so on your privacy page first.
- **"Write to these people today."** The admin overview lists the people
  worth a note today (signed up and stuck, free days ending, a first change
  published, a payment that failed and so on), one line a person, each with
  a draft. `GET /admin/cloud/write` answers the draft and
  `POST /admin/cloud/write` sends it as one plain-text email to the
  account's own address, or only logs it when the operator sent it from
  their own mail. One press sends once: the same note again, or a second
  note to the same person within ten seconds, is refused, and a note that
  could not be sent leaves no line saying it went. The note goes from
  `OPERATOR_MAIL_FROM` (else `CUSTOMER_MAIL_FROM`) under the name in
  `OPERATOR_NAME`.
- **What the operator hears about customers** (setting `OWNER_ALERTS`, off
  unless "on"): one short email to the operator's own address when somebody
  subscribes, publishes a first change during the free days, sets a
  subscription to end, or a payment fails, and one list a morning of the
  people to write to that day. The list goes at the first five-minute run
  from `OPERATOR_SUMMARY_HOUR` (8 unless set) and before 12:00 in
  `OPERATOR_TIMEZONE` (America/New_York unless set). Each is sent once, and
  none is ever addressed to a customer.
- `OPERATOR_NAME`: the name of the person who runs the service. Its first
  word signs the personal line in the customer emails and the operator's
  notes. Unset, the emails carry no personal line and a draft no signature.
- `kiln update --worker` and the packed worker carry the new files.

### Changed

- **The emails a customer gets say the one next step first.** The welcome
  email and the reminder two days before the free days end are rewritten:
  the reminder is worded by what the person has done so far (published a
  change or not), and where the service has an operator's name the email
  asks one question and makes one offer in that person's name.
- The operator's "subscribed" email names the plan as customers read it.

### Fixed

- A note to the operator whose subject has letters outside ASCII (a site
  called "Zoë's Café", or the arrow in the billing notes) now carries the
  subject encoded the standard way for a mail header (RFC 2047), so it
  arrives readable in every mail program.

### Upgrading a service you host

- Apply the database migrations before you deploy the new worker:
  `npx wrangler d1 migrations apply <your database> --env <your environment> --remote`.
  Migration `0028` adds two tables, `customer_log` and `customer_card`, and
  changes nothing that exists. A worker on a database without them works as
  before and keeps no card.
- The card and the log are about a person and are removed with the account:
  `docs/deleting-data.md` has the two extra statements for a removal by hand.

## [0.16.2] - 2026-12-02

### Fixed

- **A site built with JavaScript is no longer copied as an empty page when it
  keeps hidden copies of its forms.** Netlify finds the forms of a site drawn
  by JavaScript (built with React or Vite, for example) in
  copies written into the page inside a hidden box. `kiln rescue` counted
  those hidden forms as words on the page, so it copied the empty page the
  server sends instead of saying the site is drawn by JavaScript, and the
  copy was never made in a browser. Now only what a visitor sees counts:
  anything with the `hidden` attribute, `aria-hidden="true"`, an inline
  `display:none` or `visibility:hidden`, a hidden input or a
  screen-reader-only class, and everything inside it, is left out. A page
  whose visible parts hold no words at all is blank too. A picture, or a
  short page such as "Thanks!", is still a page.
- With `--render`, a page that still shows no words and no pictures once the
  browser has drawn it is left out as blank, and when the site as a whole is
  blank the run ends with an error that says so and why it can happen (a
  password, a coming soon page, a page that waits for a click), instead of
  passing an empty page as a copy. Kiln's copying service then tells the
  site's owner the pages came out blank, as it already does for that case.

## [0.16.1] - 2026-12-01

### Added

- The operator's overview sends the activity record's newest lines (the last
  90 days, at most 200, newest first), so the admin page's What happened and
  its funnel can read them. For the operator only; nothing new is kept.

### Fixed

- Taking someone off a site's People and changing someone's rights at the
  same moment, from the editor or the dashboard, no longer lets one undo the
  other: the list is read and written under a short lock.

## [0.16.0] - 2026-12-01

### Added

- **More facts for Kiln's operator**, for the admin page's redesign. The
  operator's overview now gives the released editor version, the plan prices,
  and for each site where it is served and whether it is up, its domain and
  its state, and the way it was added; and how many Needs-you lines are
  hidden and until when. `GET /admin/cloud/site?site=` gives one site's
  people (a count and roles, never names or addresses), its recent commits,
  its hosting and domain, and what Kiln did when it first put the site up.
  `GET /admin/cloud/payments` gives the latest payments and the failed ones,
  and with `?account=` what one customer has paid so far (saying so when the
  total is not the whole story). Each payment carries nine fields and nothing
  of a card or a billing address. All of it is for the operator only: anyone
  else is refused with nothing of any customer in the answer, and a refusal is
  written in the security log.

### Changed

- The look before adding a repository says nothing about free days when
  GitHub did not give the repository's number, instead of seven: the days are
  then counted when the site is added.
- The operator's overview reads the released editor's version once, however
  many sites there are.

### Security

- The development tools' lockfile takes ws 8.23.1, for an advisory published
  on 1 December (memory exhaustion through unbounded automatic replies). ws
  comes in only through wrangler and miniflare, which pin 8.21.0, so an
  override sets it; Kiln's service and editor do not use ws.

## [0.15.1] - 2026-12-01

### Fixed

- **A repository's free days are counted once, even when GitHub fails.**
  Adding a GitHub repository now asks GitHub for the repository's own number
  before anything is written. If GitHub does not give it, the site is not
  added and the answer says to try again in a minute; nothing is kept. Before,
  the add went ahead without the repository's mark, so in that rare case the
  same repository could later have had its free days again.
- The refusal for a site that needs a GitHub sign-in reads truly for everyone
  without one: "This needs a GitHub sign-in, and you signed in with Google or
  by email. Sign out, then sign in with GitHub." It said "signed in with
  Google" to people who had signed in by email.

## [0.15.0] - 2026-12-01

### Added

- **People from the dashboard.** A site's owner can see who may edit the site,
  invite someone with the editor's default tools, change what they may do, and
  take them off, from Kiln Cloud's dashboard as well as from the editor:
  `GET /cloud/sites/people?site=`, `POST /cloud/sites/people` and
  `POST /cloud/sites/people/remove`. They use the editor's own People code and
  list, whatever the letter case of the repository's name. Only the account
  that owns the site may use them, and, for a site in its owner's GitHub
  repository, only while GitHub says that person can still push to it, asked
  each time; when GitHub cannot be asked (its own limit, or a GitHub sign-in
  that has run out), they say so. Taking off someone who is not on the list
  says so. Ten a minute
  for an account; refusals are written in the security log with the account.
  No email is sent: invited people sign in at the site with Google or an email
  link, as before.
- **A site's recent changes.** `GET /cloud/sites/changes?site=` gives the last
  ten commits on the site's branch: when, who, whether Kiln made it, and a link
  to it on GitHub (no link for a site whose files Kiln keeps). Nothing is kept.
- **`/cloud/me` says more about each site:** when its paid period ends
  (`paid_until`), when it was last published through Kiln (`last_publish`),
  and its price by its period (`price`), read from a copy of the plan prices
  the service keeps fresh.

## [0.14.0] - 2026-12-01

### Added

- **A look before adding a site.** `GET /cloud/sites/look` answers, for a
  signed-in dashboard session, what adding a GitHub repository (`?repo=`) or
  copying a site in (`?origin=`) would answer: the same refusal and words as
  adding, whether Kiln's hosting would take the site and whether it needs the
  Astro build file, and the free days it would get. It writes nothing: no
  row, no stored key, no first sighting for the free days, no email. A site
  already on Kiln is said to be added, never whose. Each account may look ten
  times a minute (`RL_LOOK`), and a refused look is written in the security
  log with the account. `/cloud/me` says `looks: true`. The dashboard does not
  use it yet: the add-a-site wizard will, to refuse an address before the
  free days start.

### Fixed

- **Words typed in one tab are no longer lost when another tab publishes.**
  Another tab's "published" notice now carries the words it sent, and a tab
  stops showing a part as waiting only when its own words are the ones that
  went; words typed since stay waiting. **Publish all** reads what is waiting
  again when pressed, and if anything changed since the list was shown it
  redraws the list and sends nothing until the next press.
- Choosing **Several pages together** in Settings while edits wait on other
  pages opens the list of them once, with each page's age, so nothing older
  counts on the Publish button without having been shown. It also opens after
  the same Save reloads the editor.
- The editors' and site owners' guides say that waiting edits are lost when a
  private window is closed or the browser clears the site's stored data.

### Changed

- The test service's and production's rate limits have numbers of their own.
  A number is shared, counts included, by every worker in a Cloudflare
  account that uses it, and other workers in the same account used the ones
  Kiln had. For a self-hosted Kiln: give each limiter a number no other
  worker in your account uses.

## [0.13.7] - 2026-12-01

### Fixed

- **The operator's alert for "a refused reach into another account" no longer
  goes off for ordinary refusals.** The security log wrote such a line for
  every refused request to People and access or the API tokens, including one
  with no sign-in at all or one GitHub did not answer, so anyone could set the
  alert off by naming a site's repository. The line is now written only when
  GitHub answered that the signed-in person cannot change the repository, and
  the alert is sent only for a refusal to someone signed in.
- Hiding a line of "Needs you" on the operator's page no longer writes a line
  in that person's activity record: it changes nothing on their account.
- The sentence about the free days left on a later site says "Subscribe
  before they end", now that a site's page has no row.

### Security

- The MCP package's lockfile takes cross-spawn 7.1.2, for an advisory
  published on 1 December (command injection on Windows when spawning batch
  files). Kiln's service and editor do not use cross-spawn.

## [0.13.6] - 2026-11-30

### Fixed

Publishing several pages together (0.11.0), found by a second read of its
code:

- **Edits left waiting in a browser belong to the person who made them.** On
  a shared computer the next person to sign in had the last person's waiting
  edits counted on their Publish button, listed as their own and sent by
  "Publish all". Each kept copy now carries a one-way mark of its maker (never
  their name): another person's copy is not counted, listed or published, is
  not thrown away when its page is opened, and is offered on its own page
  with the question, which says the edits are someone else's.
- A waiting change that adds a picture the browser no longer holds stays
  waiting, with its reason, and the rest is published; the page is no longer
  written with the address of a picture that was never sent.
- The older of two edits to one shared part is cleared when the newer one is
  published, so the next Publish no longer asks about the person's own words.
- An edit put back from a kept copy that had no version of its file is
  compared part by part again, so someone else's words in that part are asked
  about, not written over.
- When a part shared across pages takes a set over the limit, the sheet says
  so and offers the other pages, with "Only this page" for the shared part.

Also: a customer email that cannot be sent is counted with its site, and a
wrong sign-in code is counted before the security log's line is written.

## [0.13.5] - 2026-11-30

### Added

- **A test of the operator's alerts.** An alert that has never arrived is not
  known to arrive, and every real one would read as an alarm. With the key
  `alert:test:ask` put in the store by hand, the five-minute run sends one
  alert whose subject is "Kiln alert: TEST, no action needed" by the same way
  as a real one, and removes the key. The runbook lists the alerts and has the
  command.

## [0.13.4] - 2026-11-30

### Changed

- The operator's alerts are switched on in Kiln's own production service.
- `SECURITY.md` names 0.13.x as the supported line.

## [0.13.3] - 2026-11-30

### Security

- **Publishing several pages at once (0.11.0 to 0.13.2): a crafted branch
  name got past the checks.** The two routes that publish or put back several
  files in one commit put the branch's name into the path of a GitHub address
  without refusing `..`, so a signed-in editor could name one branch and reach
  another: an editor limited to some sections of a page could put the whole
  page back to another version on the live branch, and a tag could be moved
  forward by one commit. Both routes now refuse a branch whose name has an
  empty part or a part that begins with a dot, as git does. The routes for one
  page were never affected. If you run Kiln yourself on 0.11.0 or later,
  update the service (`kiln update --worker`).

### Fixed

- The security log, the problem tally and feature use (all off unless
  switched on) no longer let one request wait on a write another request
  began; a request that ended early could have left later requests for the
  same row unanswered.
- A dispute on a charge that matches no site on record still alerts the
  operator.
- The daily site check also asks a paid site that is set to end, and takes
  two sites a run.
- The runbook has the steps for deleting an account, which remove its lines
  of the activity record with it.

## [0.13.2] - 2026-11-30

### Added

- **Alerts for the operator, off until the service's `ALERTS` setting says
  "on".** An email whose subject starts "Kiln alert:", saying what happened,
  what it affects and the first thing to do, at most once an hour for each
  kind: two or more payments failing within a day; a message refused although
  it has the shape of one Stripe sends (the signing secret may be wrong); a
  burst of refused requests, or a refused reach into another account; three
  publishes failing within an hour. Each works only while the recording it
  reads is on. It is switched on for Kiln's own test service in this release.
- The runbook lists the log lines of the recordings and of the alerts, with
  what to do about each.

### Fixed

- A sign-in link that cannot be sent now names its site in the problem tally.
- A test of feature use failed on Mondays.

## [0.13.1] - 2026-11-26

### Changed

- Daily totals, the security log, the problem tally, feature use and campaign
  tags are switched on in Kiln's own service, now that the privacy page says
  what each keeps.

## [0.13.0] - 2026-11-26

### Added

- **Four more recordings for the operator, each off until the service's
  settings say "on":** daily totals for the whole of Kiln (`DAILY_TOTALS`, no
  person in it); a security log of refused requests, counted by the hour and
  never with a network address (`SECURITY_LOG`; it counts the refusals the rate
  limits make, which nothing recorded before); a daily tally of the problems
  the service meets, by kind and site (`PROBLEM_TALLY`); and weekly counts of
  each feature's use per site, counts only (`FEATURE_USE`). Each has an
  operator-only read route under `/admin/cloud/`.
- Refunds and disputes from Stripe are noted in the activity record, and a
  dispute sends the operator an alert email.
- `/healthz?deep=1` says how long ago the five-minute schedule last ran
  (`cron_age_s`), for an outside watch.

## [0.12.1] - 2026-11-26

### Changed

- The activity record and the daily site check are switched on in Kiln's own
  production service, now that the privacy page says what they keep.

## [0.12.0] - 2026-11-26

### Added

- **An activity record.** The service can keep one dated line for each thing
  that happens to an account or a site: signed up, a site added (and which
  way), a set-up step done, each change published (the time, the site, and
  whether the owner or an invited editor published it, never what changed),
  a subscription started, renewed, set to end, failed or ended, free days
  ended or given, each email Kiln sends about a site, a site removed, hosting
  taken down or put back up, a domain going live, and the operator's own
  actions. A line holds a few named words or numbers and never page content,
  writing, a token or an address. The operator reads it at
  `GET /admin/cloud/activity`. Lines are kept with the account and removed with
  it. Switch: `ACTIVITY_RECORD`.
- **A daily site check.** Once a day the service asks each site's public
  address, the editor file its home page loads, and its `/kiln` page whether
  they answer, and keeps the result and the editor version for 30 days. It
  uses no one's GitHub token and asks a few sites each five minutes. The
  operator reads the latest at `GET /admin/cloud/checks`. Switch:
  `SITE_CHECK_DAILY`.
- Both are off unless the service's settings say `"on"`. On Kiln's own service
  they are switched on in staging with this release and in production once
  the privacy page says so. A self-hosted service keeps both off; whoever runs
  one and switches them on should say so on their own privacy page.

## [0.11.0] - 2026-11-26

### Added

- **Edits on several pages can be published together, as one commit.** Until
  now every Publish was one page and one commit, so a person changing 30 pages
  made 30 commits and the host rebuilt the site 30 times. Edits still wait in
  the person's own browser as they move from page to page, and nothing is sent
  until Publish. When other pages hold waiting edits, the editor's menu shows
  **Waiting on other pages** under **Your unpublished edits**: a sheet lists the
  pages with their changes before and after, **Open** and **Discard** (which
  asks first). **Publish 7 edits on 3 pages** sends them all as one commit and
  the host rebuilds once; **Only this page** publishes the one page as before.
  The note under **What changed?** becomes the commit's first line. New pictures
  go in the same commit, and a change to a header or footer marked as shared
  goes to every page that has it.
- **A choice in Settings, under "Your editor (this browser)": One page at a
  time or Several pages together.** One page at a time is the default. With
  Several pages together the Publish button counts every page, the browser does
  not ask "Leave site?" when the page's edits are safely kept, coming back to a
  page puts its waiting edits back without a question, and waiting edits are
  kept 30 days from the last change to a page. If the browser has no room to
  keep them, the editor says so and asks before the page is left.
- **When someone else changed the same part of a page meanwhile**, nothing is
  published and the editor asks, part by part, **Keep theirs** or **Use mine**.
  A change to another part of the page stands beside yours, a part no longer on
  the page stays waiting, and when two publishes meet Kiln checks and tries
  again by itself.
- Each page's History lists the change as "Published with 29 other pages".
- The worker can save several content files of a generated site as one commit,
  and says `sourceSets: true` in `/healthz`. The editor uses it from the next
  release; until then each content file is still saved by itself.
- **The limits.** Up to 100 pages and 20 new pictures in one publish. An
  invited editor publishes 20 pages at a time, and the editor offers **Publish
  these 20 first**. What waits lives in one browser: another device, another
  browser or a private window does not have it, and clearing the browser's data
  removes it. **Save as draft** still carries a page's work between devices.
  There is no ten-second Undo after publishing several pages together; History
  takes a change back, one page at a time.
- **What stays as it was.** Publishing one page works as before and is the
  default. **Schedule for later** schedules one page's changes, and scheduled
  changes are not part of a set. People who may only suggest or only comment do
  not see any of this, and the demo on the home page does not have it.
- **Updating.** A self-hosted site of plain pages gets all of this by updating
  its editor files (`npx github:kilncms/kiln#release update`); its worker can
  stay as it is. Kiln Cloud + hosting sites are updated for you, and Kiln Cloud
  sites on your own host run the same update command.

### Changed

- The one address to write to is hello@kilncms.com everywhere.

### Fixed

- Connecting GitHub to an account that began by email or with Google shows
  GitHub's account picker, so the person chooses which GitHub account joins.
  When that GitHub account already has its own Kiln account, the person stays
  signed in as they are, the account is named, and the one button offered is
  to connect a different GitHub account. Before, that button signed them in as
  the other account.
- Unpublished edits brought back to a page, with "Pick up where you left off?"
  or when coming back to a page, are compared with what the page held when they
  were made. Before, they were compared with the page as it was loaded again, so
  if someone else had published to the same part in between, publishing wrote
  over their words without asking. Now it asks: **Someone else changed this
  page** for one page, **Keep theirs** or **Use mine** for several.
- A new picture chosen on a page waits in the browser as long as the page's
  unpublished edits can be offered back. Before, a picture chosen several days
  before a page's last edit could be thrown away while the edits were still
  offered, and the page was then published pointing at a picture that was never
  sent.

## [0.10.6] - 2026-11-26

### Fixed

- **Free days the operator gives a site on a domain of its own hold.** The
  domain keeps a mark of when its free days began, and setting the domain up
  again or going live on it brought the site back in line with that mark,
  which took the given days away. The mark now moves with the days.
- The page a person reads when an address has asked for more than eight
  sign-in links in a day says so in plainer words.

## [0.10.5] - 2026-11-26

### Added

- **The operator can give a site seven more free days.** `POST
  /admin/cloud/grant` takes `more_days: true`: a site nobody pays for gets
  seven days added to the end of its free days, or seven full days from now
  when they are over, and is open for editing again. Kiln's two emails about
  the end of the days can go once more for the new end. A site with a
  subscription is refused: its dates are Stripe's.
- **"Needs you" lists free days that ran out with nobody subscribing**, for
  a week after they ended, with who to write to. The lines about free days
  carry `more_days`, so the admin page can offer the seven days on the line.
- The overview answers `customers_not_read` when the customers could not be
  read, so the admin page can say so.

### Fixed

- **Setting a site to Trial from the admin page did not hold once its free
  days were over.** The five-minute job closes any unpaid site more than
  seven days old, so the status went back to canceled within five minutes.
  Setting such a site to `trialing` now starts seven days from that moment.
- **Hiding a line of "Needs you" hid the next occurrence too.** A line
  about a day (free days that end or ended, the day editing stops after a
  failed charge) now carries that day in its key, so next month's failed
  charge is a new line.
- **A customer who typed the operator's address into the dashboard was
  treated as one of the operator's own accounts** on the overview, and left
  out of "Needs you" and the funnel. An account is now the operator's by
  address only when the address was confirmed for it: Google's, or one an
  emailed sign-in link went to.
- A dashboard sign-in begun at another address of the service (an old link
  to its `workers.dev` address) starts again at the fixed address, where it
  can finish. Before, its cookie and its callback were on different hosts.
- `POST /cloud/account/came-from` answers 503 when the database cannot
  write for the moment. It answered "not recorded" with a 200, and the
  dashboard then threw the tags away.

### Security

- **A stranger could keep a known address from signing in by email for a
  day with eight requests.** Since 0.10.2 the ninth sign-in link asked for
  an address in a day was refused, and the count is kept for the address
  whoever asks. Past the eighth, the email is now still sent, with the link
  and no code: the codes, which are what the count protects, stay at 40
  guesses a day, and the person can still get in by pressing the link.
- **Five wrong codes void the code and no longer the link in the same
  email.** The link cannot be guessed and only the inbox has it; voiding it
  let whoever asked for an email cancel it for the person it went to.

## [0.10.4] - 2026-11-24

### Changed

- **The email a customer gets when they add a site says how editors sign
  in as it is now:** "with Google, or with a link sent to their email". It
  said Google only. The guides for editors, for the members area and for
  self-hosting say the same.
- `/cloud/me` answers `operator`: whether the person signed in runs the
  service. The dashboard shows its Admin link from it, instead of asking the
  operator's overview once a visit, which every customer's browser was
  refused and noted as an error in its console.

## [0.10.3] - 2026-11-24

### Security

- **Plain http to the service is sent to https, and nothing is answered
  over it.** A read gets a 301 to the same address over https, anything
  else a 308 (a POST stays a POST). Before, the service answered plain
  http, and a sign-in started over it sent GitHub a plain http callback,
  where the sign-in's code would have come back unencrypted. HSTS (0.10.2)
  covers a browser only after its first https answer; this covers the
  first request. A local development server (localhost) keeps plain http.
- **Every address the service hands out is built from its own fixed https
  address**, never from how a request arrived: the callbacks of the GitHub
  and Google sign-ins, the links in its emails, the Connect GitHub link, and
  the address written into a site's settings or given to a copying job. It
  is `HOSTING_SERVICE_URL` where that is set, and otherwise the request's
  host over https.
- The release script checks after each deploy that plain http to the
  worker is sent to https, and stops the release if it is not.

## [0.10.2] - 2026-11-24

### Security

- **A sign-in code sent by email can be guessed at only a few times a day.**
  An address could be sent three sign-in links every 15 minutes, and each
  code allows five wrong tries, which added up to 1,440 guesses a day at one
  person's codes and as many emails in their inbox. An address now gets at
  most eight sign-in links in any 24 hours as well (at most 40 guesses a
  day), and one network address may have at most five sign-in emails sent in
  a minute, to any addresses (a new rate-limit binding, `RL_MAIL`). Each
  address's counts are kept as a scrambled copy of it, as before.
- **Every answer of the service tells browsers to use HTTPS only and not to
  guess types,** and a page of the service (the sign-in pages, the setup
  page) may not be shown inside another site's frame. Nothing of Kiln is
  meant to be framed: the editor opens sign-in in a window of its own.
- A test now asks every dashboard route that takes a site, as three other
  people (signed in with GitHub, with Google and by email), about a site of
  another account: nothing of that account is in any answer, nothing of it
  changes, and no outside service is asked about it. The operator's routes
  refuse them all.

### Added

- **Where a customer came from, ready to switch on.** `POST
  /cloud/account/came-from` keeps the campaign tags of the link a person
  followed to Kiln (`utm_source`, `utm_medium`, `utm_campaign`) on their
  account, once, in its first hour, so the operator's funnel can be read per
  campaign; the overview answers them as `came_from`. First-party: the
  dashboard sends what it found in its own address, and nothing else is
  asked or kept. Off unless the setting `CAMPAIGN_TAGS` is `on`, which waits
  for the privacy page to say so. Database migration 0021 adds the three
  columns and is applied before the service.

## [0.10.1] - 2026-11-24

### Changed

- **The operator's own accounts are not customers in the operator's view.**
  The account that asks for the overview, and any other account Kiln
  writes to at the same address (the operator trying the dashboard with
  Google or with an email link), are no longer in `needs_you` and are not
  counted in `funnel`. They are still listed in `customers`, each with
  `operator: true`, so the admin page can mark them. Before, the overview
  told the operator to write to themself about a test account with no site,
  and counted the operator's own paid test site as a paying customer.

### Added

- **A line of "Needs you" can be hidden.** Each line of `needs_you` has a
  `key` (its kind, the account and the site), and `POST
  /admin/cloud/needs/hide {key}` hides it for 30 days: for someone the
  operator has already written to, or a test account Kiln cannot tell from
  a customer. `{key, undo: true}` shows it again at once. If it is still so
  after 30 days, it comes back by itself. Kept in KV `nhide:<key>`, which
  is read key by key, so a line hidden a moment ago stays hidden on the
  next load. Operator only, as the rest of `/admin/cloud/`.

## [0.10.0] - 2026-11-24

### Added

- **The operator of Kiln Cloud can see who the customers are, how far each
  one got, and who needs a word.** Until now the operator's overview counted
  accounts and listed sites, so an account that never added a site was a
  number and nothing more. `GET /admin/cloud/overview` now also answers
  `customers`, one entry for each account, newest first: what to call the
  person, how they sign in (GitHub, Google, email), the address Kiln writes
  to for them or none, when they signed up, when they were last at the
  dashboard, the furthest stage they reached (signed up, added a site, set
  up, published, paying) and each of their sites with its plan, its status,
  how far its set-up got, when its free days end or what it is paid until,
  and when a change was last published to it. `needs_you` is the short list
  of what only the operator can act on, most urgent first: a trial that ends
  within three days for an account Kiln has no address for (so Kiln's own
  reminder cannot reach them), a payment that failed, a site added more than
  two days ago that is not ready to edit, and a person who signed up between
  two and thirty days ago and has no site. Each says in one sentence what is
  so and what can be done. `funnel` counts the accounts that reached at
  least each stage. Everything the overview answered before is unchanged,
  it is still answered to the operator alone, and the new part holds no
  token and no id at Stripe or GitHub. Two moments are recorded for it:
  `accounts.last_seen`, written at a sign-in to the dashboard and otherwise
  at most once an hour while a dashboard is open, and `sites.last_publish`,
  written at most once a minute for a repository when a change is saved to
  it through Kiln: someone publishing in the editor, a content file saved,
  an entry added or removed, a suggestion accepted, a scheduled change going
  out. A commit made on GitHub directly is not counted, and neither is a
  draft on one of Kiln's own branches. Neither write can fail the sign-in or
  the save it follows. For someone who runs the service: database migration
  0020 adds the two columns and must be applied before the service
  (`wrangler d1 migrations apply`). On a database it has not reached
  everything works as before, the overview still answers, and both moments
  are empty. Both are also empty for everything that happened before the
  migration: a site shows a last publish from its first one afterwards.
  A site counts as ready to edit once a first pass marked what can be
  edited, Kiln keeps its files, a change was published through Kiln, or an
  editor has been open on it, so a site that is in use is not listed as
  stuck for want of a recorded publish.

### Fixed

- **A post scheduled just before its repository was renamed stays in the
  list under the new name.** A rename moves what Kiln stores for a site to
  the new name, and scheduled posts are found by listing what is stored.
  Such a listing can be a minute behind a write, and a move that began in
  that minute could take it as "nothing is scheduled", finish at once, and
  leave the post under the old name: still published when it was due, but
  missing from the list under the new name and not cancellable there. A
  move now waits two minutes past its start before it believes a listing
  that shows no scheduled posts, and the scheduled job files them under the
  new name in that time.

## [0.9.0] - 2026-11-23

### Added

- **A person who signed in with Google or by email can connect their GitHub
  account to the same Kiln Cloud account.** Until now an account either had
  GitHub or it did not, so a customer who started with an address and later
  wanted to add a site from a repository of their own needed a second
  account. Now one account holds both: the sites Kiln keeps the files of and
  the sites in the person's own repositories. For a customer: connecting
  sends them to GitHub once and back to the dashboard. Afterwards they reach
  the same account whichever way they sign in, with GitHub, with Google or
  with a link sent to their address, and Kiln keeps writing to the address it
  confirmed for them, not to the one GitHub shows. On a day they sign in
  without GitHub, what needs GitHub (adding a repository, or a site in a
  repository of their own) says so, and connecting again gives that sign-in
  its GitHub part and changes nothing else. A GitHub account that already has
  a Kiln account of its own cannot be connected to another one: two accounts
  are never made into one. An account that began with a GitHub sign-in is
  still never reached by an address or by Google. For someone who runs the
  service: database migration 0019 adds `accounts.linked_at` and must be
  applied before the service (`wrangler d1 migrations apply`). On a database
  it has not reached everything works as before, and connecting answers that
  the service is not ready for it. The dashboard's account answer
  (`/cloud/me`) gains `github_session` and `linked`. Connecting is four
  steps: `POST /cloud/link/start`, `/cloud/login?link=`, `/cloud/callback`
  and `POST /cloud/link/finish`. The account is changed only in the last one,
  for a request that carries the session that asked, the code its dashboard
  was given, and the key the browser that came back from GitHub was given, so
  an address with a code that is passed to somebody else connects nothing.
  What is kept while connecting is under way (KV `link:`, `linkback:` and
  `linkn:`) is gone within minutes and is not in the backup.

## [0.8.0] - 2026-11-23

### Removed

- **Lemon Squeezy is no longer a billing company the service can use.** Kiln
  Cloud sells through Stripe alone. Lemon Squeezy stops all payments on 31
  March 2027, and Kiln's own store there never sold a subscription. For a
  customer nothing changes: Subscribe, Manage billing and Remove work through
  Stripe, as they have since 0.7.0. For someone who runs the service: billing
  is on only where `STRIPE_SECRET_KEY` is set. The seven `LS_*` settings
  (`LS_API_KEY`, `LS_STORE_ID`, `LS_VARIANT_CLOUD`, `LS_VARIANT_MANAGED`,
  `LS_VARIANT_CLOUD_YEARLY`, `LS_VARIANT_MANAGED_YEARLY` and
  `LS_WEBHOOK_SECRET`) are no longer read and can be deleted. With those
  alone nobody can pay, and Subscribe answers that the payment page could not
  be opened. The address `/cloud/webhook/ls` is gone: a notice sent there is
  answered "not found" and changes nothing, so delete the webhook in Lemon
  Squeezy as well. The dashboard's account no longer carries
  `ls_customer_id`. The two database columns Lemon Squeezy used,
  `sites.ls_subscription_id` and `accounts.ls_customer_id`, stay in the
  database and are neither read nor written, so this release has no
  migration. A service that still has Lemon Squeezy subscriptions must stay on
  0.7.x until every one of them has ended. From this version on a site paid
  that way counts as having no subscription: Remove would take the site away
  without cancelling it, and Manage billing would not open for it.

### Fixed

- **A site Kiln took down from its hosting is told what gets it back, in
  words that fit where its owner stands.** After free days nobody subscribed
  for, the owner read "Now that the site is subscribed, put it up again",
  though nobody had subscribed. An owner who has not subscribed now reads "To
  put the site back, subscribe and then press the button to put it up", and
  one who has subscribed since reads "Now that the site is subscribed, press
  the button to put it up again". A site whose plan ended is told the same two
  ways.

## [0.7.0] - 2026-11-17

### Added

- **Kiln Cloud can take payment through Stripe.** Lemon Squeezy stops taking
  new stores and will stop all payments on 31 March 2027, so the service can
  now sell through Stripe Managed Payments instead, with Stripe as the seller
  of record. For a customer: Subscribe opens Stripe's own payment page for the
  site's plan, paid by the month or by the year, with their address filled in.
  The page says "Sold through Link", and Link sends the receipt. The seven
  free days are still Kiln's own and still need no card. Manage billing opens
  Stripe's billing page, and Remove cancels the subscription first, as before.
  For the operator: Stripe sells once `STRIPE_SECRET_KEY` is set, and until
  then Lemon Squeezy works exactly as it does today. The other settings are
  `STRIPE_WEBHOOK_SECRET` and the four price ids (`STRIPE_PRICE_CLOUD`,
  `STRIPE_PRICE_CLOUD_YEARLY`, `STRIPE_PRICE_MANAGED`,
  `STRIPE_PRICE_MANAGED_YEARLY`). Stripe's notices arrive at
  `/cloud/webhook/stripe`; a notice that is not signed, or is more than five
  minutes old, is refused, and the same notice twice changes a site once. The
  admin page's store line reads Stripe's account and prices, and a plan paid
  by the year counts as a twelfth of its price each month. Database migration
  0017 adds the Stripe columns and must be applied first. The playbook
  (section 15) has the setup steps.
- **Both plans can be paid by the year, once the yearly prices exist in the
  billing store.** The service knows a yearly variant of the plan without
  hosting (`LS_VARIANT_CLOUD_YEARLY`) beside the one of the hosting plan.
  Subscribe then asks "Pay monthly" or "Pay yearly", and a domain is named
  only for the hosting plan, and only where names can be registered.
- **Anyone without GitHub can sign in with a link sent to their email.** Next to
  Continue with Google there is now Get a sign-in link by email: on a site's
  sign-in card and on the members sign-in page for the editors and members the
  owner invited, and on the dashboard for owners with no GitHub account, who
  can also start on Kiln with nothing but an email address. Kiln sends the
  address a link and a 6-digit code. Opening the link and pressing Sign in, or
  typing the code in the window that asked, signs the person in, exactly as
  Google would. There are no passwords: the service keeps only scrambled
  copies of the link and the code, for 15 minutes, and each works once. An
  address that is not invited gets the same answer and no email, so nobody can
  learn who is invited, and an address can ask for at most three links in 15
  minutes. A dashboard account is found only by an address Kiln itself has
  confirmed (by an email sign-in or by Google), never by the address GitHub
  reports, and an account linked to GitHub is never reached this way; Google
  and email at the same address are one account. A service that cannot send
  email says so on the page instead. Database migration 0018 adds the
  confirmed sign-in address and must be applied before the service; the
  dashboard shows its button only once the service says it can send links.

### Fixed

- **A change the service saves for a site's owner carries the owner's name.**
  On a site a generator builds, a change saved in the editor by the owner was
  signed "admin" in the repository's history. It now carries the owner's
  GitHub name, as a change they save with their own GitHub sign-in does.
- **After a site Astro builds is put on Kiln's hosting, the steps say where
  its first pass is made.** They said a developer and the setup tool do it.
  They now point to Mark what can be edited on the site's row, which shows
  first what it would move out of the templates.

## [0.6.9] - 2026-11-13

### Added

- **A new domain through Kiln: renewal, ending and leaving (the service's
  part, and still switched off).** The whole piece is OFF on the test service
  and on production (`REGISTER_DOMAINS` is not set), and with it off none of
  this can be reached. A name stops renewing within five minutes of its
  yearly plan being canceled, and renews again when the plan is paid again:
  the service asks Cloudflare for the change, reads the registration back,
  and believes only what it then reads. When the change does not show, the
  operator is told once a day to switch it by hand. Once a day each name's
  end date is read back. The owner of a name that will not renew is written
  to 30 days and 7 days before it runs out. Past that day the name is marked
  as run out, the site's domain is put away and the operator is told. A
  customer can ask to take the name away ("Take this name with me"), before
  or after its first 60 days, also for a site that was removed, and the
  service can list an account's registrations for the dashboard. The operator
  has three actions for a registration nobody heard back about and for a
  name that has left (free this row, mark registered, handed over). A
  customer now hears by email when a registration fails or stops part way.
  The emails about a site coming down, and the answer to Remove, say that a
  registered name stays registered and how to ask for it. Nothing in this
  part can register a name, and the earlier tests that prove one press
  registers once pass unchanged. The playbook's pages for it wait in
  `worker/runbook-new-domain.md` until the new playbook is joined to this
  branch.
- **A new domain through Kiln: the chosen name is registered, once, and the
  site is put on it (the service's part, and still switched off).** The whole
  piece is OFF on the test service and on production (`REGISTER_DOMAINS` is
  not set), and while it is off the press described here is no route at all:
  it answers 404, as an address nobody knows does. With it on, the owner of a
  paid yearly site can press Register for a name they searched for. The
  service asks for the name's price once more, writes a row, and only the one
  request whose row was written asks Cloudflare to register the name. That
  call is sent from one place (`registerOnce` in `worker/register.js`) and is
  never sent a second time: a second press, a second tab, a press after a
  timeout and the five-minute job all find the row and send nothing. Only
  Cloudflare's own word "failed" lets the customer choose again. After
  fifteen minutes without word from Cloudflare the row is marked `stuck`, the
  operator is emailed, and nothing more happens until a person has looked.
  When Cloudflare says the name is registered, the customer gets one email
  ("NAME is yours"), the operator gets a note with both prices, and the name
  becomes a waiting domain of the site, marked `registered`: its owner is
  shown no name servers and is not reminded, and the set-up is never put away
  for waiting (the operator is told once after an hour instead). The whole
  service writes at most `REGISTER_DAILY_MAX` registrations in 24 hours, and
  the operator is told once when that is reached. With `REGISTER_STANDIN` on
  (the test service only) nothing reaches Cloudflare's registrar, names
  beginning `taken`, `pricey`, `slow`, `fail` and `stuck` behave as named,
  and the stand-in stops once a name counts as registered. `/cloud/me` now
  says `new_domain: { offered: false, registration }` for a site with a name
  being registered or registered. Not built yet: switching renewal off when a
  plan ends, the reminders before a name runs out, handing a name over, the
  operator's buttons for a row that is stuck, and the dashboard.
- **A new domain through Kiln, included with the yearly form of the hosting
  plan: the paid year, the switch, and the search (the service's part, and
  switched off).** This piece is OFF on the test service and on production,
  and stays off until matters outside the code are settled. It is on only
  where `REGISTER_DOMAINS` is exactly `on`; with it off nothing is offered and
  its routes do not exist. Nothing in the service can register a name yet:
  this part only looks. With the switch on, `/cloud/me` says `registers` and,
  for each site, `new_domain` (`{ offered: true }` for a site on Kiln Cloud +
  hosting that is up, paid by the year, with no domain, whose subscription and
  account have not had a name). `GET /cloud/sites/newdomain?site=&q=` searches:
  it asks Cloudflare once for names and once what each costs, and answers with
  each name and one line ("Included with your yearly plan", "Taken. Someone
  else already has this name.", "Costs more than your plan covers.", and so
  on). A name may be had only when both of Cloudflare's yearly prices, the
  first year and the renewal, are at most `REGISTER_MAX_USD` (15), its ending
  is one of .com .org .net .dev .app .xyz, and it is a standard name priced in
  US dollars. No price is sent to the dashboard. Typing with accents or in
  another script is refused before anything is asked; an account searches 20
  times an hour and 60 times a day. `REGISTER_STANDIN` puts a stand-in in
  Cloudflare's place on the test service and is refused anywhere else.
  Migration `0016_registrations.sql` adds the `registrations` table,
  `sites.billing_period`, `sites.paid_until` and `domains.registered`.
- **The hosting plan can be paid by the year where the service is told of a
  yearly variant.** `LS_VARIANT_MANAGED_YEARLY` is a third billing variant.
  Where it is not set, nothing changes anywhere. Where it is set,
  `/cloud/checkout?site=&period=year` opens the yearly form for a site on the
  hosting plan, `/cloud/me` says `yearly: true`, and the billing company's
  webhook writes on the site whether it is paid by the `month` or the `year`
  and up to when it is paid. The yearly price lives in the billing company's
  settings, not in the code.
- **One press moves the words written in an Astro site's templates into files
  Kiln can edit (the service's part).** For a site Astro builds,
  `POST /cloud/sites/firstpass` used to answer 409 with the report. Where the
  report finds headings, paragraphs, quotes or captions that hold words only,
  the press now moves those words out of each `.astro` template into a words
  file, `src/kiln/<the template's path>.md` (front matter with one line for
  each piece, such as `p_1: "…"`, and nothing below it), and leaves each one
  showing in the same place: the template imports the file (one line added to
  its code fence, or a fence added at the top when it has none), shows
  `{kilnWords.p_1}` where the words stood, and names the words file on the
  element (`data-kiln-source`), so the editor saves to the words file and the
  service still never writes template code. Nothing else in a template
  changes, not a space, and the words are kept exactly, line breaks and spaces
  too. Every changed template is checked before anything is written: with the
  words put back (as the service's own YAML reader reads them from the words
  file) and the added line and attributes taken out it must be the file as it
  was, byte for byte, and read again its moved pieces must count as marked and
  no other count may have changed. A template that fails, one that already
  uses the name `kilnWords`, one whose words file is there already (it is
  never written over), one whose path could not stand in an import, and one
  the reader cannot follow are left alone and named (`left_alone`), and the
  rest of the site is still done. All of it is one commit in the owner's name,
  `Mark what can be edited`. Looking (`GET`) answers state `ready` with what
  the press will move (`move`) and the report's numbers; the press answers
  with how many pieces can now be edited and the commit's address. A site with
  nothing safe to move, and a second press, get the report and 409 as before.
  Hosting's own first pass, made when a site is first put up, still only
  reports for such a site. On a real build of the fixture the built page was
  the same apart from the one new attribute; words that hold quotes, `>` or
  line breaks show the same in a browser but are written differently in the
  built file (`&#39;`, `&quot;`, `&gt;`, and the line breaks kept). The
  dashboard does not show any of this yet.
- **The owner of a site Astro builds can be told how much of it Kiln could
  make editable by itself (the service's part).** For such a site,
  `GET /cloud/sites/firstpass` used to answer only that the site is built
  before it is published. It now reads every `.astro` file under `src/` (at
  most 400, each at most 2 MB, as adding Kiln does) and answers with state
  `report`: how many headings, paragraphs, quotes and captions the templates
  hold, how many of them are words only, written right there, so that a
  first pass could take them, and how many are left because they come from
  content files or from code, mix words with a value, have tags inside, sit
  in a loop or a condition, or are already marked. It also gives the numbers
  for the ten files that hold the most, the names of files it could not
  read, and the sentences to show, starting "Kiln can make N of M headings
  and paragraphs on this site's templates editable by itself." Pressing the
  button (`POST`) answers 409: "Kiln cannot mark these by itself yet. This
  report shows what it will be able to do." Nothing is written to the
  repository either way. A site with more than 400 template files is told
  what it was told before. The dashboard does not show the report yet.
- **A reader for `.astro` templates** (`src/astro-firstpass.js`, used by the
  service only, so the editor's built files are the same). `readAstro(text)`
  walks one template without a parser package: past the code fence, through
  tags and their attributes, and through `{ … }` code with its strings,
  template strings and comments. For each text element that is safe to take
  it gives the tag, the line, and the exact places of the element and of its
  words; every other one is counted under the reason it is left. A file it
  cannot follow answers `unread` and is named in the report. The step that
  makes the change will build on these places.

- **The owner of a site whose files Kiln keeps can take the files along
  without writing to anyone (the service's part).** The service has a new
  answer for the dashboard, `GET /cloud/sites/files?site=`: GitHub's own
  short-lived link to one zip of the site's files, and a name for the file.
  It works with editing switched off. It is there once the site has been paid
  for; before that the answer says "You can download this site's files once
  the site has been paid for. Subscribe on the site's row first." Where
  billing is not set up on a service at all, the download is open. The
  operator gets one line about a site's download, at most once an hour, and
  the link itself is never logged.
- **The dashboard is told when the file of a domain's records can be
  downloaded.** What the service says about a site's domain now carries
  `has_records: true` whenever Kiln still holds the domain's zone, also for a
  domain that was put away when hosting ended, so the download can be offered
  at the moment a person moving away needs it.
- **The emails about a site coming down fit a site whose files Kiln keeps,
  and say what becomes of a domain of the site's own.** Both emails, the line
  about hosting in the two free-trial emails, and the sentence on a site that
  was taken down used to speak of "your own GitHub repository" to people who
  have never seen one. They now say "Kiln keeps your site's files", and the
  two emails add that the files can be downloaded from the site's row. For a
  site that is live at its own domain, the emails add that the domain stops
  showing the site, that email at the domain keeps working, and that the
  three steps for moving are under Moving away on the site's row.
- **The operator's playbook covers the service as it runs today.** The page at `/admin/cloud/runbook` now has the hosting account, the switches and secrets by name, the timers, every note Kiln sends the operator, each case where a customer is told to write in, free days, hosting, previews, own domains and email forwarding, leaving, accounts, releasing, rolling back, the logs, and a daily and a weekly look.
- **Kiln's hosting now takes a site that Astro builds.** Until now such a
  site was answered with "Kiln found no home page", because its repository
  holds source and the pages exist only after a build. Now its owner is shown
  one button, Add the build file. It opens GitHub's own new-file page with a
  short build file filled in (`.github/workflows/kiln-build.yml`, kept here as
  `templates/kiln-build.yml`, with a pnpm form for a site that installs with
  pnpm), and the owner presses Commit changes there. From then on GitHub
  builds the site on every change and puts the finished pages on a branch
  named `kiln-built`, and Kiln shows that branch at the site's address. No
  secret is involved: the build uses only the pass GitHub gives each run, and
  Kiln reads the branch with the access its App already has. The dashboard is
  told where the build stands (`build.state`: `needs_file`, `building`,
  `failed`, `late` or `built`, with a sentence for each), and "Build
  again" (`POST /cloud/sites/hosting/build`) looks at once whether a build has
  finished. A site that runs a program for each visit, or that installs with
  a tool other than npm or pnpm, is told so in a plain sentence and nothing is
  uploaded. Pages under `members/` of a built site are guarded exactly as on a
  plain site. A built site gets no previews of suggestions, because a
  suggestion's branch holds source there and not pages. A plain site is
  published as before. Needs migration `0014_built_sites.sql`; a database it
  has not reached keeps working. The dashboard's part (the button and the
  line that says where the build stands) is separate work.

- **"Add Kiln to this site" now works for a site that Astro builds.** Until
  now the button sent the owner of an Astro site to a terminal. It now reads
  the repository and, with one press, adds Kiln's files to the site's public
  folder (`public`, or the plain folder named after `publicDir:` in the Astro
  settings), the helper file `src/lib/kiln-astro.mjs`, and the two lines,
  written with `is:inline`, to every `.astro` file under `src/` that closes
  `<body>`. It is one change in the owner's name, it adds only what is
  missing, it never replaces a file, and it never touches `astro.config.*`.
  Before the press the owner is told which files and which layout file will
  change. Afterwards they are told that their host is building the site
  again, and that nothing can be edited until the person who built the site
  adds one line for each part, with the address of the guide. When no file
  under `src/` closes `<body>`, or the Astro settings name a `base`, a
  `srcDir`, an `outDir` or a public folder that is not a plain name, or there
  are more than 400 `.astro` files, nothing is changed and the owner is told
  to ask the person who built the site to run the setup tool. A site Astro
  builds that is put on Kiln's hosting gets Kiln added the same way; Kiln's
  hosting still does not build such a site. The first pass at what can be
  edited, and "Check this site", say what they said before for an Astro site.
  Sites of plain pages, and sites built by another generator, are not
  affected.
- **The service can tell the dashboard which repositories Kiln can reach for
  the person who is signed in.** On the plan where a site lives in your own
  GitHub repository, the dashboard had no way to know whether Kiln's GitHub
  App was on your account or which repositories it could reach, so you typed
  the repository's name from memory. The service now answers that: whether
  the App is installed, the repositories it can reach (the first hundred,
  each with whether it is private, its website, and whether it is already a
  site of yours), and, for one named repository of yours or of an
  organization, whether the App can reach it and whether you may change it.
  When GitHub does not answer, the service says so, and the App is not
  reported as missing. The link for installing the App is now the one for the
  App the service runs on, so a test service or a self-hosted one sends
  people to its own App. The dashboard does not use any of this yet.
- **A suggestion on a site Kiln hosts gets a preview of its own.** When
  somebody who may only suggest saves a change, or somebody shares a preview
  link, the editor writes it to a branch (`kiln/suggest-<name>` or
  `kiln-drafts`). Kiln's hosting now puts that branch up at an address of its
  own, `https://pv-<the start of the site's id>-<the branch>.<subdomain>.workers.dev`,
  each time the branch changes. A preview never has the pages under `members/`
  in it, tells search engines to leave it out, and is never attached to the
  site's own domain. A site has five previews at most: a sixth takes the place
  of the one changed longest ago. A preview comes down when its branch is
  deleted, when the site comes down from Kiln's hosting or is removed, and
  after thirty days without a change. The link the editor shows leads to the
  preview once the site's settings file names the pattern, and Kiln writes it
  there by itself (the next entry). It needs migration `0010_previews.sql`. A
  service without it has no previews and works as before.
- **On Kiln's hosting nobody types the `preview:` line.** The editor writes a
  suggestion to a branch of its own, and shows "Open preview", only when the
  site's settings file (`assets/kiln-config.js`) has a `preview:` line. On
  Cloudflare Pages or Netlify the owner types it. On Kiln's hosting Kiln now
  writes it: as one more step when a site first goes on the hosting (one
  commit in the owner's name, "Kiln: suggestions on this site get a preview of
  their own"), in the settings file of a site Kiln starts or copies, and once,
  from the five-minute job, for a site that was on the hosting already (that
  commit names no person, so GitHub shows it as made by the Kiln app). The one
  line goes in straight after `worker:`, and every other character of the file
  stays as it was. A `preview:` line the owner typed is never touched, and
  neither is a settings file in which Kiln cannot tell where its line belongs:
  suggestions on such a site work as before, without a preview, and Kiln looks
  again once a day. "Check this site" has one more line for a hosted site that
  is online, "Suggestions get a preview".

- **A preview comes down as soon as its suggestion is approved or declined.**
  It used to stay up until the suggestion's branch was deleted, which nobody
  does, so a declined suggestion could still be opened for up to thirty days.
  Where the same person has another suggestion waiting on the same branch, the
  preview stays for that one.

### Changed

- **The editor's last terse or technical messages are plain sentences.**
  Only words changed, and nothing works differently. No message a person
  reads has a dash in the middle of it now: each is two sentences, or one
  joined with a comma. "Repo", "commit" and "branch" are gone from what an
  editor reads, except in the first-run guide's lesson on what a commit is
  and in the panels written for whoever builds the site. A message that
  only named a fault gives the reason and the next step. "Cancelled" is
  spelled "canceled". Four examples, before and after:
  - "Photo upload failed" is now "The photo upload did not go through."
    followed by the reason, such as "The site could not be reached, so
    please check your connection and try again."
  - "Committing to GitHub…" is now "Saving to GitHub…", and "Approved ✓
    View the commit" is now "Approved ✓ See the change".
  - "That block is empty after sanitizing" is now "That block was not
    added. Nothing is left of it once Kiln takes out the code it does not
    allow. Pick another block, or ask whoever builds the site to look at
    its file."
  - "Could not load." in the list of scheduled changes is now "The
    scheduled changes could not be read just now. Try again in a moment."

### Removed

- **The hand script that set a hosted customer up is gone.**
  `scripts/managed-onboard.mjs` attached a domain to a Cloudflare Pages
  project and made a forwarding rule by hand, from the days when a person at
  Kiln set each hosted site up. The dashboard now does every one of its steps
  by itself (hosting, the customer's own domain, email forwarding), on
  Workers and not Pages, so the script described a way of working that no
  longer exists.

### Fixed

- **A site paid by the year no longer reads "It renews each month".** The
  dashboard is told which sites are paid by the year, and their rows say
  they renew each year.

- **Putting up a hosted site with many pictures takes less of the service's
  memory.** While it copied a group of files to Cloudflare, the service held
  every file's bytes beside their base64 text until the whole group was sent.
  It now keeps the text alone, reads no more than 20 MB of files from GitHub
  at one moment, and writes one log line, `hosting_copied`, with the size of
  each copy. A group still goes in one request, so a very large group can
  still be more than the service may hold.

- **The operator is told when the set-up of a domain is put away, and when a
  site Kiln keeps the files of is removed from the admin page.** A set-up
  that was put away only wrote a log line, so the operator learned of it when
  the customer wrote. And Remove on the admin page left out what the owner's
  own Remove does for a kept site: the note that names the day its repository
  may be deleted, and the mark that ends its owner's editing session at once.

- **Saving a picture holds one copy of it in the service's memory, not two.**
  The service kept a picture's text twice for as long as it waited on GitHub;
  the second copy is now let go once its size has been checked, and a picture
  whose request is 5 MB or less has its GitHub token asked for before the
  picture is read, not while it is held. The end-to-end scripts print the
  first 300 characters of an answer of 500 or more on the line of the check
  that failed, so GitHub's own 500 can be told from the service's.
- **The same old site can be copied in three times in 30 days.** "Bring my
  site in" already let one account copy a site once in 30 days. Accounts
  that pay for nothing can now have the same old address copied three times
  in 30 days between them, and the next one is asked to write to
  hello@kilncms.com. An account that pays for a site is not held back.
- **A domain has its free days once.** When a site on Kiln's hosting that is
  not paid for goes live on its own domain, Kiln remembers when that site's
  free days began. A later site that is set up on the same domain has its
  free days counted from that day, and is told so when they are over.
  Setting a domain up is not held back, and a site that is paid for is not
  affected.
- **Free days cannot be started again by adding the same repository at a
  new address.** A site's seven free days were counted from the address that
  was typed, so removing a site and adding its repository again at another
  address began them again. They are now counted from the earliest of three
  things Kiln remembers: the address, the repository itself (by GitHub's
  permanent number for it, so a new name or a new owner does not change it)
  and the GitHub account (for an account that pays for no site). A site
  added when its free days are already over is closed for editing at once,
  and the dashboard says why. An account that pays for a site still gets
  seven fresh days on each new repository.
- **A busy GitHub is no longer read as "This site is not yours to sign in
  to".** When an owner signs in, Kiln asks GitHub whether their account may
  change the site's repository. If GitHub did not answer (it was down, or it
  asked everyone to wait a few minutes), Kiln took that for a no and told the
  owner the site was not theirs. Now the page says "GitHub did not answer just
  now", that nothing is wrong with the account or the site, and to sign in
  again in a few minutes. A real no from GitHub is still a no.
- **Removing a site no longer costs you the inbox its address forwarded to.**
  A forwarded address stays on after its site is removed, so mail to that
  domain keeps arriving. But Kiln then lost track of whose address it was, and
  the same person, asking for the same inbox on a new site, was told "Kiln
  cannot confirm that inbox by itself". Each forwarded address now remembers
  the account it was set up for, so the inbox is still yours: on a new site it
  is switched on at once, with no second email to confirm. Anybody else who
  asks for that inbox is refused as before, and the removed site's address
  goes on forwarding untouched. It needs migration `0011_forward_account.sql`.
  Until that has run, everything works as it did before this fix. An address
  whose site was removed before the migration ran has no account on record,
  so for that one the old answer stands and hello@kilncms.com sets it up.

### Security

- **An account that signs in with GitHub is known by GitHub's number for the
  person, not by their login.** A login is not permanent: a person can rename
  their GitHub account, and somebody else can then take the old name. Until now
  the person who renamed found an empty dashboard with fresh free days, and
  whoever took the old name signed in as the old account, with its sites, its
  billing page and the editor of any site whose files Kiln keeps. Now a renamed
  person finds their own account and their new login is written down, and a
  person who holds somebody's old login gets a new, empty account. Apply
  migration `0012_github_id.sql` before you deploy this worker. An account from
  before this change gets its number the first time its person signs in. To
  close that gap at once, run `node scripts/fill-github-ids.mjs <login> …` and
  then the statements it prints (see "Database changes" in `ENVIRONMENTS.md`).
- **The route the copying job answers on is counted for each address**, like
  the dashboard's other routes. It takes no sign-in (its answer is signed
  instead), so until now a stranger could send it requests without limit.
- **One account cannot use up what GitHub allows Kiln's App by asking about
  one repository after another.** The service's answer about one named
  repository asks GitHub as Kiln's App, and the App has one allowance at
  GitHub that every customer's saving shares. One account may now ask about
  thirty different repositories in an hour. After that the service answers
  "You have asked about many repositories in a short time. Wait a few minutes,
  then try again." A "no" (Kiln's App is not on the repository, or the
  repository is not yours) is kept for one minute, so a dashboard that looks
  every four seconds asks GitHub once a minute. A "yes" is kept for three
  seconds as before.
- **Nobody learns whether somebody else's private repository exists or has
  Kiln on it.** For a repository that is not yours, the service no longer
  says whether Kiln's App is installed on it, and it no longer asks GitHub as
  the App about it at all. It asks GitHub with your own sign-in first whether
  the repository is yours, and asks as the App only when it is.
- **An address that waits for an inbox is not switched on by somebody else's
  confirmation.** Kiln's hosting keeps one list of confirmed inboxes for all
  customers. If one customer asked to forward mail to an inbox that was not
  theirs and was ignored, and the inbox's real owner later set up forwarding
  of their own and pressed the button, the first customer's address could be
  switched on too. Now, when an account sets an inbox up or asks for the
  email again, an address of any other account that waits for the same inbox
  stops counting as asked for. It is never switched on, and its owner is told
  that Kiln cannot confirm that inbox by itself. Two sites of the same account
  that wait for the same inbox are both switched on as before.
- **An inbox is not taken off Cloudflare's list from under an address that
  has just started to use it.** Stopping a forwarded address, and setting up
  an inbox that was left behind on the list, both take the inbox off the list
  after looking whether any address still uses it. The look and the removal
  now happen together, one request at a time for an inbox. A stop that meets
  another request at work on the same inbox still stops the address and
  leaves the inbox where it is. A set-up that meets one answers "Kiln is
  already working on the forwarded address for this site. Wait a minute, then
  look at the site's row again."

- **A site on Kiln's hosting has five previews at most, even when many
  branches are pushed at the same moment.** Until now each of those pushes
  counted the site's previews by itself, found fewer than five and put up a
  whole copy of the site, so one push that carried hundreds of suggestion
  branches made hundreds of copies in Kiln's hosting account and could leave
  no room for anybody else's site. The database now refuses the sixth, and a
  preview whose place was taken while it was being copied comes down again.
  One site also gets sixty copies of previews in an hour at most. If a preview
  does not show after a great many pushes, push to its branch again in the
  next hour.

- **A site and a preview can never be given the same name on Kiln's
  hosting.** A site's Worker was named after its repository and a preview's
  after its branch, with nothing to keep the two apart, so a person who owned
  one hosted site and could make a branch on another could name them to match
  and have their own site answer at the address the other site's editor
  offers as "Open preview". No site's name begins with `pv-` any more (a
  repository named that way gets `s-` in front), a preview is not put up when
  its name already belongs to a site or to another site's preview, and the
  database refuses two previews of one name. Sites that are up keep the
  address they have. If you run your own service, apply migration
  `0013_preview_names.sql`.

- **Only a suggestion or a shared draft that was written in Kiln is put up
  as a preview.** A preview has a public address. An invited editor who may
  only suggest could point a suggestion branch at any commit of the
  repository: an old one that still held a page the owner had since removed,
  or the newest commit of somebody's unfinished working branch, and that
  content would have gone public. A branch (`kiln/suggest-…` or
  `kiln-drafts`) is now put up only when it is one to fifty commits ahead of
  the site's own branch, at most twenty behind it, and every one of those
  commits was written through Kiln's editor. Kiln copies the very commit it
  looked at, and a preview that was up already stays as it was. If a
  suggestion of yours has no preview, approve or decline what waits on its
  branch, or bring the branch up to date with the site's branch, and save
  again.

## [0.6.8] - 2026-11-13

### Added

- **A site on Kiln's hosting can have a members area.** Put pages under
  `members/` and add the sign-in page (`members-login.html`) to the top of the
  site, and only the people on the site's list of members can open those pages,
  after they sign in with Google. There are no functions and no secrets to set
  up: Kiln uploads the gate with the site's files the next time it publishes
  the site, and the gate works at the site's temporary address and at its own
  domain. Every other page is still served as a plain file. "Check this site"
  says in a line of its own whether the members area is on. For whoever runs
  the service: the members area is switched on by one new secret,
  `HOSTING_MEMBER_KEY`, together with the new variable `HOSTING_SERVICE_URL`
  (both are in ENVIRONMENTS.md). Until the secret is set, a hosted site's pages
  under `members/` are left out of what is published, so they are never served
  to everybody, and "Check this site" says so and asks the owner to write to
  hello@kilncms.com. (Before this release such pages went up as plain files
  that anyone could open.)

- **"Check this site" says when the members sign-in page is missing.** A site
  on Kiln's hosting with pages under `members/` sends whoever is not signed in
  to `members-login.html` at the top of the site. Where that page is missing,
  the members line now says so and names the file to copy, so a member is not
  left on a page that does not exist.

### Fixed

- **On a phone, the demo's banner no longer covers the guide's "Now publish
  it."** After a first edit in the demo, the guide's second tip stands over
  Publish, at the foot of the screen. On a phone that is also where the
  demo's banner sits while Undo, Redo and Publish share the pencil's row. The
  banner lay on the tip's first words, and a visitor on a 390 px screen read
  "n it." beside Skip. While that tip is up the banner now steps aside, as it
  already does for a field's toolbar and for the menu, and it is back as soon
  as the tip has gone. The browser check now looks at the words of both of
  the guide's tips and fails when anything lies on them
  (`src/editor/firstrun.js`).

- **People & access says how soon a removed person loses access.** It said "at
  once" for everybody. That is so for an editor. A member is turned away from
  the members area within about five minutes, which is how often a site's gate
  asks Kiln whether each signed-in member is still on the list. The dialog, the
  README and the members guide now say so.

- **A forwarded email address that was stopped can be set up again with the
  same inbox.** Before, the second set-up was refused with "Kiln cannot confirm
  that inbox by itself", although the question before a stop says "You can set
  it up again any time." A stop now also takes the inbox off Cloudflare's list
  of inboxes, unless another site still forwards to it or waits for it, so
  nothing of a stopped address stays behind. Setting the address up again has
  Cloudflare write to the inbox once more, and the address is on as soon as
  the button in that email is pressed. An inbox that an earlier stop left on
  the list is treated the same way: it is asked afresh, not refused. If
  Cloudflare does not take the inbox off its list, the stop still stands.

- **A forwarded email address works about a minute after its inbox pressed
  the button, not up to five.** People press the button in Cloudflare's email
  and write to the new address straight away, and until Kiln had made the rule
  that mail bounced. Kiln's service now looks for the press every minute.

### Security

- **An address typed on a Kiln account is no longer proof that an inbox
  belongs to that account.** The address on the account is whatever its owner
  typed in the dashboard, and nobody checks it. Before, someone could type
  another person's address there and have mail forwarded to an inbox that
  person had confirmed for a different site, with no word to them. Now an
  inbox counts as the account's own only when the account signs in with Google
  and the inbox is the address Google confirmed, or when the inbox pressed the
  button in an email that this account had Cloudflare send. An inbox that
  another customer forwards to or waits for is refused as before, and the
  sentence now reads: "Kiln cannot confirm that inbox by itself. Write to
  hello@kilncms.com and we will set it up with you."

## [0.6.7] - 2026-11-13

### Added

- **A person with no GitHub account can start a site, and Kiln keeps its
  files.** The service now answers for it, though the dashboard has no button
  yet. `POST /cloud/sites/start` with a name ("Oak Bakery") makes a private
  repository in a GitHub organization of Kiln's own, fills it with Kiln's
  starter site, writes the site's own settings file, and registers it to the
  account that asked, on the free trial every new site gets and with the
  address Kiln's hosting will give it. The site belongs to that account and to
  nobody else, however the account signs in, and GitHub is never asked who owns
  it. An account may have one such site that is not paid for at a time, and the
  whole service starts at most 30 an hour. Two presses at once make one site.
  If something fails after the repository was made, the person is told in one
  sentence, no site is left in their list, and the operator is told the
  repository's name. Removing such a site works as for any site, and the
  operator is told that its repository may be removed by hand after 30 days.
  Nothing in the service deletes, renames or hands over a repository. The
  ordinary way to add a site refuses a repository in that organization.
  Where customer mail is on and the account has an address, the person gets
  one welcome mail for the site. It says the site's name as they typed it,
  that Kiln made its files and keeps them, its temporary address, that the
  editor opens from the site's row in the dashboard with Open the editor and
  no password, the day the free trial ends and what happens then, and that a
  domain of their own can be added from the same row. It does not speak of
  GitHub.
  `/cloud/me` and `/healthz` say `keeps` when the service can do this, and
  `/cloud/me` says `kept` on each such site. It is switched on with three
  settings for a second GitHub App that may make repositories there
  (`KEEP_ORG`, `KEEP_APP_ID`, `KEEP_APP_KEY`, the key as GitHub hands it out),
  and needs Kiln's hosting; `KEEP_STARTER` names another starter site than
  `kilncms/kiln-demo`. Without them nothing changes.
- **A site can be brought in from somewhere else: the service side of "Bring
  my site in".** The dashboard has no button yet. `POST /cloud/sites/bring`
  with the old site's address, a name if the person gave one, and `mine: true`
  (the tick that says the site is theirs to copy) starts a site Kiln keeps the
  files of, with an empty repository, and starts a job on a GitHub Actions
  runner that copies the old site into it with `kiln rescue`. The service
  itself never reads the address: only the runner does. The address must be
  one anyone can open on the web: an IP address, `localhost`, a name with no
  dot, an ending such as `.local` or `.internal`, a port other than 80 or 443,
  a name and password, and any address of Kiln's own are each refused with one
  sentence. The limits of starting a site hold here too, and accounts that pay
  for no site get one copy of a given site in 30 days. The runner answers on
  `POST /cloud/convert/done` and signs its answer with a shared secret
  (`X-Kiln-Signature`, the HMAC-SHA256 of the body). A wrong or missing
  signature changes nothing, and an answer that arrives twice is taken once.
  When the copy worked, the service writes the site's own settings file,
  marks the copy done, and puts the site on Kiln's hosting by itself, with the
  same code that runs when a signed-in owner presses Put it on Kiln's hosting:
  Kiln is added to the site, pages get their character-set line, a first pass
  marks what can be edited, and the site is published. Nobody is signed in
  then, so those changes carry the account's own name and address, and the
  operator's note says "By: Kiln, after a copy". The job has its answer at
  once and the site goes up after it. The owner then gets the mail "Your site
  is copied": how many pages, that the site is up and its temporary address,
  what did not come across, how the editor opens, and the free days. When the
  site could not be put up, or is not up 20 seconds after the answer, the copy
  still counts as done, the mail says that Put it on Kiln's hosting on the
  site's row puts it up, and the operator is told what went wrong.
  When it did not, the owner gets "The copy of (the address) did not work"
  with the reason, what to try, and that nothing was charged, and `POST
  /cloud/sites/bring/again` starts the copy once more, three tries for a site
  at most. A copy whose job says nothing for 30 minutes is given up on, and
  its owner and the operator are told. `/cloud/me` and `/healthz` say `brings`
  when the service can do this, a site that was brought in carries `bring` on
  `/cloud/me`, and `GET /cloud/sites/bring?site=<id>` adds the report of what
  was left out. It is switched on with `CONVERT_SECRET` where sites can be
  started, and needs migration `0009_conversions.sql`; `CONVERT_REPO` and
  `CONVERT_WORKFLOW` name another job than `convert.yml` in `kiln-converter`
  in the organization where Kiln keeps files. When GitHub answers 401 to the
  start of the job, the token the service remembered is forgotten and the
  start is tried once more with a new one, so a token that stopped working
  early does not fail every copy until it runs out. Nothing here deletes,
  renames or hands over a repository.

- **The owner of a site Kiln keeps the files of can edit it, with no GitHub
  account.** The service now answers for it, though the dashboard has no
  button yet. `POST /cloud/sites/editor` with the site's id answers with the
  site's own address, ending in `/kiln` and carrying a sign-in for its owner.
  Opening that address opens the editor, signed in under the person's own
  name. It works for the account the site belongs to and for nobody else, and
  only once the site is up on Kiln's hosting and while it may be edited.
  Otherwise one sentence says what to do first. The sign-in lasts 30 days,
  works only at the site's own address and only on that site's files, and ends
  when the site is removed. Kiln reads and saves the files with its own access
  to the repository, and every change carries the person's name and email as
  its author, a scheduled change included. If the plan ends, the owner can
  still open the editor and read the site, and nothing is published until the
  plan is renewed. The owner also gets back in at the site itself: on its
  sign-in page, Continue with Google gives the site's owner the same sign-in
  and returns them to the page they came from. It is given only to the Google
  person whose Kiln account owns that very site. Anybody else who presses the
  button is looked up in the site's list of people, as before, and a site whose
  files Kiln does not keep is unchanged. Where the dashboard would refuse, a
  plain page says what to do. Check this site reads differently for such a
  site: the line about installing the Kiln app is left out, no line sends the
  owner to GitHub or asks them to change a file by hand, and where another
  site's list says "the repository" it says "your site's files". Until the
  site is on Kiln's hosting, the list says to put it there. The list for every
  other site is word for word as before. An owner who signs in with GitHub
  sees no change.

- **A person with no GitHub account can have a Kiln account, and sign in to
  the dashboard with Google.** The service now answers for it, though the
  dashboard has no button yet. `GET /cloud/login/google` sends the person to
  Google with the client the service already has, and Google returns them to
  `/google/callback`, the address it already knows, so nothing new has to be
  registered with Google. Only an address Google has confirmed is taken. The
  account is found again by Google's own id for the person and is never joined
  to another account, even one with the same address. The dashboard gets its
  session exactly as after a GitHub sign-in, and `/cloud/me` now says for every
  account its `name`, its `github_login` (empty for a Google account) and
  `google: true` or `false`. A sign-in that does not finish is a plain page
  with a link back to the dashboard. Until Kiln can keep a site's files for
  such a person, a Google account can add no repository ("Adding a repository
  of your own needs a GitHub sign-in. Sign out, then sign in with GitHub.")
  and reach none, and is never the operator. Migration
  `0008_accounts_without_github.sql` must be applied before the worker is
  deployed: it rebuilds the `accounts` table so that a login may be empty,
  keeping every row, and adds `accounts.google_sub`, `accounts.name` and
  `sites.kept`. Signing in with GitHub is unchanged.
### Changed

- **The editor reads right for an owner who has no GitHub account.** The
  owner of a site whose files Kiln keeps comes in from the Kiln dashboard or
  with Google, and can open no repository and no page on github.com. When
  the sign-in service says so (`kept: true` in its answer to
  `GET /auth/session`), the editor leaves out its links to a commit on
  github.com, says "Publishing: saving…", "Published ✓" and "Saving…" where
  it named GitHub, and speaks of "your site's files" where it said "your
  repo". When their sign-in has ended, "Sign in again" leads to the Google
  sign-in, and where an invited editor is told to ask the site's owner, this
  owner is told to open the editor again from their Kiln dashboard at
  app.kilncms.com. Everybody else reads every sentence exactly as before.

- **The report `kiln rescue` writes now reads in everyday words.**
  `RESCUE-REPORT.md`, and the same lines printed at the end of a run, say
  "Pages copied", "Pictures, styles, fonts and other files copied", "Scripts
  taken out" and "Marked so you can edit them" where they said "Pages
  crawled", "Assets localized", "Scripts stripped" and "Kiln-tagged". The
  report opens with "What was copied from" and the address, and the section
  "What freezing cost" is now "What to check". The line about the site's own
  list of its pages, the count of things still loaded from other websites and
  the note about `--max-pages` are reworded the same way. Nothing the tool
  copies, counts or decides has changed. The section "Next steps" is still
  last, the sentence "This site draws its pages with JavaScript" and the exit
  code are as they were, and anything that read the old wording by machine
  needs the new words.

### Fixed

- **What you type counts as an edit while you type it.** A person who
  clicked into a part of the page, typed, and did not click anywhere else saw
  no count on the Kiln button and a Publish button that still read "Publish",
  and closing the tab then asked nothing. The editor took the change in only
  when the part was left. Now, a short moment after the last key, the count
  goes up and the button reads "Publish 1 edit", and the copy of the edits
  kept in the browser remembers that number for "Pick up where you left
  off?". Closing or reloading the tab while still in the part asks "Leave
  site?", even right after the last key. Typing more in the same part is
  still one edit, words put back as they were bring the count back down, and
  Undo takes back everything typed in a part in one step, as before.
- **A button of the Kiln menu that is meant to be hidden is hidden.**
  "Entries & drafts" opens the entries of a site that keeps collections of
  them. On a site with none it was drawn in the menu all the same, and did
  nothing when clicked, because the menu's own style for a button won over
  the mark that hides it. A menu button marked hidden is no longer drawn. On
  a site that has collections the button is there as before.
- **The notice of a newer editor no longer covers "Make this whole page
  editable".** With "A newer Kiln editor is available" on screen, Kiln menu >
  Make text/images editable put its bar under the notice, so the button
  "Make this whole page editable" could not be pressed, and the ✕ of the
  notice did nothing there, because the mode took the click for itself.
  While that bar is up, or the bar that asks where a new section should go,
  the notice is put away, and it comes back when the bar goes. Neither mode
  takes a click on the notice any more.
- **After "Delete page" the owner is no longer left on the page that was
  deleted.** Page settings stayed open, still offering "Publish" and "Delete
  page…" for a page that was gone, and said only to take its link out of the
  site menu. Now Page settings closes and one dialog says "This page was
  deleted", that the page stays visible until the site's host has published
  the change, which takes about a minute, and that Kiln does not remove
  links to it from other pages: "Check your site menu, and any list of posts
  that names this page, and remove the link there." Its one button is "Go to
  the home page". The dialog has no ✕, and Esc or a click outside it goes to
  the home page as well.
- **The status line stops saying a change is scheduled once it was
  cancelled.** After a scheduled change was cancelled the dialog said "That
  scheduled change was cancelled. Nothing was published." while the status
  line went on reading "Scheduled for Friday 13 November at 3:17 AM…", also
  after the dialog was closed. The status line now says the same sentence as
  the dialog as soon as the cancel is taken.

### Security

- **The database change for accounts with no GitHub login is safer to run by
  hand.** `worker/migrations/0008_accounts_without_github.sql` now adds its
  two columns to `sites` first. If the file is ever run a second time by hand,
  it stops at that first line, and no Google account loses its name or its
  sign-in. Nothing changes for a database the file has already been applied
  to.
- **One account can no longer use up everybody's allowance for new sites, or
  get new free days by starting again.** An account may start 3 sites that
  Kiln keeps the files of in 7 days, and 10 if it pays for a site. Sites it
  removed are counted too, and bringing a site in counts the same as starting
  one. A person over the number reads one sentence that says when they can
  start the next one and to write to hello@kilncms.com if they need more.
  Nothing is made for a start that is refused, and it takes nothing from the
  30 an hour the whole service starts. An account that pays for nothing has
  its free days once: a second site gets what is left of the days that began
  with its first site, and none once they are over, and the answer carries a
  sentence (`free_days`) that says so. The site can still be subscribed. The
  count is kept in a new table, `kept_starts`, added to
  `worker/migrations/0009_conversions.sql`.
- **The address the copying job answers on reads no more than an answer can
  be.** `POST /cloud/convert/done` looked only at the length a request gave
  for itself, so a body sent in pieces with no length was taken into memory
  whole before it was refused. It is now read through a reader that stops at
  300,000 bytes and answers "too large" without waiting for the rest. An
  answer of the right size is read and checked as before.
- **Nobody can stop another person's site from being brought in.** The mark
  that says a site was copied already was kept for the site alone, so whoever
  asked first for an address held everybody else off it for 30 days. It is now
  kept for the account and the site together: it stops the same account from
  copying the same site again and again, and nobody else. What one account may
  start over time is held by its own count of 3 in 7 days.
- **A person who signed in with Google is written to only at the address
  Google confirmed.** The dashboard stored any address a person typed for
  notices, and Kiln's mails went there and it went on what they published,
  though nobody had confirmed it. For an account that signed in with Google,
  Kiln now writes down the address Google confirmed at every sign-in (a new
  column, `google_email`, added to `worker/migrations/0009_conversions.sql`)
  and uses that address alone for its mails, for the author of a change, and
  for what the dashboard shows. Such a person who tries to give another
  address reads "Kiln writes to the address you signed in with. To use another
  address, sign in with that Google account." Nothing changes for an account
  that signed in with GitHub.
- **The routes that write a site's content files hold the same rule.** The
  owner of a site whose files Kiln keeps cannot write a file under `.github`
  through them either, and is told so in a sentence.
- **The owner of a site whose files Kiln keeps cannot schedule a change to a
  file under `.github`.** Saving such a file was already refused, but a
  scheduled change was not checked, and it went out with the service's own
  token. Scheduling one is now refused with "Kiln does not change this file,
  so nothing was scheduled. It changes the pages and files of your site, and
  never anything in the .github folder. Choose another page or file and
  schedule it again." A change of that kind that was already waiting is
  dropped when its time comes and is never written. An owner who signed in
  with GitHub schedules exactly as before.
- **The editor of a site whose files Kiln keeps makes branches and named
  versions, and no other kind of ref.** The service passed on a request to
  make a ref of any name. It now passes on a branch (`refs/heads/...`) and the
  tag a named version is kept as (`refs/tags/kiln/<time>-<name>`), and refuses
  the rest before GitHub is asked.
- **The editor of a site whose files Kiln keeps reads what it needs from the
  site's repository and nothing more.** The service passed on any read below
  the repository, which could have included the list of people who work on
  it. It now passes on the repository itself, its files, its git objects,
  commits, branches and comparisons, and the deployments and statuses that say
  a publish is live. Any other read gets the sentence a request for another
  repository gets, "This sign-in is for one repository only, and this request
  is for something else, so Kiln did not send it to GitHub." An owner who
  signed in with GitHub reads exactly as before.
- **The token the service uses for a site works on that site's repository
  only.** The service asked GitHub for a token that was good for every
  repository of the installation, which in the organization where Kiln keeps
  sites' files means every customer's repository. It now asks for a token for
  the one repository, for customers' own repositories as well. Where a site
  still spells its repository as it was named before a rename, the service
  looks the repository up once and asks for the token by its id. Making a new
  site in Kiln's organization still uses a token for the organization, since
  the repository does not exist yet.
- **A sign-in to the dashboard can only be finished in the browser that
  started it.** Somebody could start a sign-in, stop before the last step and
  pass that address to another person, whose dashboard was then signed in to
  the first person's account. Pressing "Sign in" with GitHub or with Google
  now leaves a cookie in the browser for ten minutes, and the sign-in finishes
  only where that cookie is. Anywhere else nobody is signed in, and the page
  says "The sign-in did not finish. Kiln could not tell that this sign-in was
  started in this browser, so nobody was signed in. Nothing is wrong with your
  account. Go back to the Kiln dashboard and sign in again. If it keeps
  happening, check that this browser accepts cookies from Kiln." Signing in at
  a site, as an editor or a member, is not changed.

## [0.6.6] - 2026-11-13

### Added

- **A hosted site's own domain can have one email address forwarded to an
  inbox its owner already reads.** The service now answers the dashboard for
  it, though no page asks yet. `GET /cloud/sites/mail?site=` says what stands
  and whether forwarding is offered: only at a domain that is live, that has no
  email of its own, on a site that may be edited. When it is not offered, the
  answer holds the sentence why. `POST /cloud/sites/mail` sets it up (mail is
  switched on for the domain, Cloudflare writes to the inbox, and Kiln waits),
  asks whether the inbox has confirmed, has the confirmation email sent again
  at most once every ten minutes, and stops it (the rule goes, the domain's
  mail records stay). The rule is made only once Cloudflare says the inbox has
  confirmed, by "check now" or by the five-minute job, and the owner is then
  written to: "hello@yourdomain.com now reaches you@inbox". An inbox that
  confirmed earlier gets no second email, and the address is on at once, but
  only when the Kiln account has shown that the inbox is its own: it is the
  address on the account, or another of the account's sites already forwards
  to it. Every customer's domain is in one Cloudflare account, where an inbox
  that confirmed for one customer counts as confirmed for all of them, so an
  inbox that confirmed at somebody else's asking is refused (`inbox_elsewhere`)
  with one sentence that says to use the address on the account or to write to
  hello@kilncms.com, and nothing is made at Cloudflare. "Check now", "Send it
  again" and the five-minute job hold to the same rule before a rule is made
  or an email is sent. When
  an inbox has not confirmed after 7 days its owner gets one reminder, and
  after 30 days Kiln stops waiting and says so on the site's row. A domain
  with email of its own is never touched, and a parked domain that says "no
  mail here" is told first that those two records are replaced. A change to a
  new inbox waits beside the address that works: the row stays on with the
  address and inbox that work, and carries `changing_to` (the address, the
  inbox and when it was asked for) until the new inbox confirms. Then the rule
  is replaced, the row takes the new address and inbox, and the owner is
  written to. "Send it again" and the reminder after 7 days are about the
  waiting change, and after 30 days only the change is dropped: an address
  that works is never switched off by waiting. A change of the address alone,
  to the same inbox, happens at once, and stopping drops a waiting change with
  the address. When hosting
  ends or a site is removed, the forwarded address is left as it is, so mail
  keeps arriving for as long as the domain's name servers point at Kiln.
  `/cloud/me` carries `forwarding` and each site's `forward`. The setup tool
  now copies `worker/domain-mail.js` for a service somebody hosts themselves.
### Fixed

- **A person who suggests a change now learns what became of it, and an
  owner is told that one waits.** A tester sent two suggestions as an invited
  person who may only suggest. The owner approved one and declined the other
  with a note. Back as the suggester there was nothing about either, though
  the owner's dialog says "The person who suggested it sees that it was
  declined, with your note if you write one." Now the suggester's Kiln menu
  has "My suggestions" once they have sent one. It lists each one: the page,
  the day it was sent, and where it stands ("Waiting for the owner",
  "Approved and published on Thursday 12 November", "Declined on Thursday 12
  November" with the owner's note). When one was decided since they last
  looked, the Kiln button shows a small dot and the status line says it once,
  for example "Your suggestion for About was approved and is live." or "Your
  suggestion for About was declined: Not this month." Opening the list
  clears the dot. An owner with a suggestion waiting sees the same dot and
  reads once on each page load "1 suggestion is waiting for you: Kiln menu,
  then Suggestions." Kiln's service already gave an invited person their own
  suggestions only. It now also refuses to match two sign-ins that both lack
  an email address, so nobody reads a suggestion that is not theirs.
- **People who signed out no longer count as online.** A tester signed in as
  one person after another in one browser, and the Kiln menu read "2 online",
  then "3 online": each person who had signed out kept counting for up to six
  and a half minutes. Now Sign out tells Kiln's service that the person has
  left, and they stop counting at once. The sign-out never waits more than a
  second and a half for this and goes ahead whatever the service answers. A
  person counts once however many tabs they have open, and never counts
  themselves. A service older than this release ignores the new message, and
  the person stops counting when their entry runs out, as before.
- **Leaving the page while any save is being sent asks first.** Since 0.6.5
  the browser asks "Leave site?" while a Publish or a "Save to all pages"
  is on its way. A tester left during one of the editor's other saves and
  the change was lost without a word. Now every save that writes to the site
  is counted, from the press of its button until Kiln's service has answered
  or the attempt has failed: "Replace everywhere", Theme's Apply, Page
  settings' Publish, Settings' Save, making, duplicating, removing or
  deleting a post or a page, Save as draft and Delete draft, scheduling a
  change and cancelling one, sending a suggestion and approving or declining
  one, Undo after a publish, "Go back to this" and Undo on a site built from
  content files, naming a version in History, "Make this whole page
  editable" and adding the first reusable block. The demo sends nothing and
  asks nothing, as before.
- **No Publish button on a page you cannot change.** An invited editor who
  may change only some pages opened one that is not theirs. The status line
  said so, but the Kiln menu still showed a greyed Publish button that never
  woke, with no word of why. On a page they cannot change at all, the menu no
  longer shows Publish, Discard edits or Schedule for later. Everything that
  takes them to a page they can work on stays, with changes they already
  scheduled and Sign out. On a page where some parts are theirs, nothing
  changes.

## [0.6.5] - 2026-11-13

### Fixed

- **A domain can be set up again after its set-up was put away or the domain
  was moved away.** The emails for both say the owner can set the domain up
  again, and pressing the button was refused with "Kiln's hosting already has
  the domain set up". Cloudflare keeps the earlier zone for a while (about a
  week after the name servers move away), and Kiln asked it for a second one.
  Now the set-up takes up the site's own earlier zone where Cloudflare still
  holds it, and makes no new one. The website records at the bare name and
  `www` are deleted again, every other record is set to DNS only, the two
  names are attached to the site's Worker where they are not, and Cloudflare
  is asked to look at the name servers again. The owner gets the same two
  name servers as before, in the dashboard and in a new email. While the name
  servers still point elsewhere the set-up waits, and the five-minute job does
  not put it away as one that was changed away again. When they already point
  back, the job makes the domain live as usual, and the owner is written to
  that it is live. A zone that is not this site's own earlier one is refused
  as before, and a zone taken up again is never deleted, whatever fails.
- **A domain whose name servers changed and which never goes live is no longer
  left waiting unseen.** The five-minute job put a set-up away after 25 days
  only while its zone still waited at Cloudflare. A zone that took hold, and
  whose certificate never arrived or whose site never answered, stayed
  "waiting" with a give-up day in the past, and nobody heard of it. Now, once
  the name servers have pointed at Kiln's hosting for more than 24 hours and
  the domain is still not live, the job writes one log line (`domain_stuck`,
  with the repository, the domain, and whether it waits for the certificate
  or for the site to answer) and sends the operator one note that says where
  to look. Both go once for a domain. The set-up stays as it is and nothing
  is removed, because the zone answers for the domain. The service also stops
  promising a day on which such a set-up is put away. From the moment
  Cloudflare has seen the name servers change, what the dashboard is told has
  no `gives_up_at` and carries `taking_hold: true`, so the dashboard can say
  that the name servers have changed and Kiln is finishing the set-up.
### Changed

- **Theme names each setting in words a shop owner uses.** A setting was listed
  under its style sheet name with the dashes taken out, so the starter site
  showed "R sm", "Maxw" and "Cream 2". Each is now named for what it does:
  "Corner roundness, small", "Widest the page gets", "Space at the page's
  edges", "Shadow, small", "Cream, second shade", "Heading font", "Text font".
  A name Kiln does not know keeps its own words ("Brand ink"), and a name of
  two or three letters is given the word for what it is ("Ink color"). The
  owner still sees the style sheet's own name in small print under it.
- **A font is shown by its name, and the one the site had can always be put
  back.** The list of fonts showed raw CSS and offered "Inter, serif", a
  sans-serif face with a serif fallback. Once another font was applied, the
  line the site started with was gone from the list. A font is now listed by
  its first family's name ("Fraunces", "Inter"). The value a setting had when
  Theme was opened stays in its list, marked "(as it is now)", or "(as it was
  before)" once Apply has changed it, and choosing it writes the original line
  back byte for byte. Every other face comes with fallbacks of its own kind:
  the site's own list for that face where it has one. A face Kiln cannot place
  is offered by itself. This memory lasts until the page is loaded again.
- **A value Theme cannot change safely shows "Set in the style sheet".** A
  shadow's long value, a gradient or a curve was printed raw beside its name.
  It now shows those words and nothing to type in. A shadow that starts with
  a color is no longer taken for a color.
- **Theme says what Apply will change before it publishes.** A sentence above
  the buttons names what is about to change: "This changes the mustard color
  and the heading font on every page." Two settings are named and the rest are
  counted. The history entry says the same ("Theme: mustard color, heading
  font (via Kiln)") where it said "Theme: 2 tokens". The dialog says "Saved 2
  changes", and the status line ends on "The new theme is live ✓". It no
  longer offers "View site" for a theme change, which opened the style sheet.
- **What is scheduled can be seen and cancelled at any time.** "Schedule for
  later…" was in the Kiln menu only while the page held an unpublished edit,
  and the list of what is already scheduled lived inside that dialog.
  Scheduling an edit clears it from the page, so the item left the menu, and
  the only way to see or cancel a scheduled change was to make a throwaway
  edit. The item now stays while anything is scheduled for the site: with
  nothing left to schedule it reads "Scheduled changes (2)" and opens the list
  alone. Each row says the page, the time in words to the minute ("Thursday 12
  November at 8:45 PM") and who scheduled it ("by you", "by Rosa", "by the
  site owner"). Cancel asks one question first, and says afterwards that the
  change was cancelled and that nothing was published. The list is drawn again
  as soon as a schedule is made or cancelled. It used to read "Nothing
  scheduled." until the dialog was reopened, because the service's list can
  run a minute behind. After scheduling, the dialog and the status line say
  when the change will be published, and that the page here shows the
  scheduled words until then while visitors still see the old ones.
  The count is read when the page loads, for the site's owner as for an
  invited editor, and what this browser scheduled or cancelled in the last
  two minutes is remembered across a reload, because the service's own list
  can be a minute behind (a tester found the owner's menu without the item
  after a reload, before this was released).

- **Leaving the page while a save is being sent asks first.** "Site menu >
  Save to all pages" writes many pages and takes ten seconds or more. Someone
  who closed the tab or followed a link in that time lost the save, and
  nothing warned them. From the press of the button until the service has
  answered, the browser now asks its own "Leave site?" question, and the same
  holds for a publish that is on its way. It asks at no other time, apart from
  the question it has always asked while there are unpublished edits.

## [0.6.4] - 2026-11-12

### Added

- **The service can set a hosted site up on its owner's own domain.** This is
  the service's side only: the dashboard's panel comes next. For a site that is up on
  Kiln's hosting, the service looks at a domain and changes nothing: who it
  was bought from, whether it has email, which records Kiln can see, and
  anything that must be done first (DNSSEC switched off where the domain was
  bought, a domain bought at Cloudflare, a name nobody owns). Setting it up
  makes everything ready on Kiln's side and leaves the domain's email records
  working. The records the old host left for every name are dropped, and
  every other record is kept. The owner gets an email with the two name
  servers to enter where the domain was bought, a link to that company's own
  instructions when Kiln knows them, how many records Kiln kept, and the day
  the set-up is put away if nothing happens. Until the name servers are
  changed, the site and its email stay where they are. The owner can ask Kiln
  to look again, stop a set-up that is not live yet, and download the
  domain's records as a file. A site whose editing is switched off can still
  do those three, so nobody is trapped. The list of sites says whether the
  service can do this at all and where each site's domain stands.
- **A site goes live at its own domain by itself.** Every five minutes the
  service looks at up to ten domains, the one it looked at longest ago first.
  Once a domain's name servers have changed and the site answers there, the
  domain is live: that is the site's address from then on, `www` is sent on
  to the bare name (or the other way round for a site whose address was the
  `www` one), every visitor gets HTTPS, and the owner gets an email with the
  address, saying that the temporary address keeps working and that email
  and the other records are untouched. A site that does not answer yet (a
  certificate takes a few minutes) is looked at again on the next run. A
  set-up still waiting after 14 days gets one reminder with the two name
  servers. After 25 days the set-up is put away and the owner is told how to
  start again. When the owner points a live domain's name servers elsewhere,
  the site goes back to its temporary address, nothing is deleted, and the
  owner gets an email saying how to bring the domain back.
  A domain is called live only once Cloudflare has issued its certificate,
  for the bare name and for `www`. The first trial on the staging service
  showed why: the service reaches the site inside Cloudflare's own network,
  where no certificate is needed, so the site "answered" minutes before a
  visitor's browser could open it (`certificateReady` in `worker/domain.js`).

- **Kiln can tell where a domain was bought when it asks from the live
  service.** The registry refused the question because it did not say who
  was asking. It says so now.
- **A site on its own domain can be edited at both of its addresses.** Once
  a domain is live, the owner and the people they invited can sign in and
  edit at the domain and still at the temporary address. While a domain
  still waits for its name servers, only the temporary address counts, even
  when the owner had already given the domain as the site's address: until
  the name servers change, what answers at the domain is not the site Kiln
  publishes (`worker/cloud.js`).
- **A site's own domain is dealt with when the site comes down or is
  removed.** A domain that still waits for its name servers is removed with
  the site. A domain that is live is taken off the site and put away, and
  everything else about it stays: its other records, such as its email, keep
  working. A site that stays on Kiln has its temporary address again, and its
  row says how to move the domain away (download its records, then change
  the name servers where the domain was bought). The note the operator gets
  when a site is taken down says the same in one more sentence, and so does
  the answer to removing a site. When Cloudflare does not answer, that is
  logged and the site comes down or is removed all the same
  (`worker/hosted.js`, `worker/cloud.js`, `worker/domain.js`).
- **"Check this site" knows about a site's own domain.** Once the domain is
  live, the check looks at the site there, and its lines still say that Kiln
  publishes a change. When the domain does not answer, the line says what
  the owner can have changed (its name servers) and what to press. While a
  domain still waits for its name servers, the check looks at the address
  the hosting gave the site and adds one line: the domain is ready on Kiln's
  side, it waits for its name servers to be changed where it was bought, and
  the site's row in the dashboard shows the two names to enter
  (`worker/sitecheck.js`, `worker/cloud.js`).

### Fixed

- **A sign-in that fails at its last step says so in plain words.** When
  GitHub or Google did not hand the sign-in over, the person was left on a
  page that read "GitHub OAuth error" above whatever the company had answered,
  such as the raw text of a "429, wait a few minutes" reply (seen for real on
  12 November). Each way that step can fail now has its own page: the company
  is asking everyone to wait; the sign-in was already used or took too long;
  the company did not answer; the service's own details were not accepted
  (which is for whoever runs the service); and Google could not confirm the
  address. Every page says whether anything is wrong with the person's account
  (it almost never is), what to do next, and links back to the sign-in page of
  the site they came from. What the company really answered goes to the
  service's log for whoever runs it, never with a token in it
  (`worker/signin-trouble.js`).

- **"Check this site" looks at a hosted site where it really is.** For a site
  on Kiln's hosting the check asked the address on record, which is the
  owner's own domain, and that domain is not pointed at Kiln. So the list said
  the address did not answer, or that Kiln was not on the page, and told the
  owner to look "at your host". The check now looks at the address the hosting
  gave the site, and says so. Where a line used to say "wait for your host to
  publish it", it says that Kiln publishes a change in a few seconds, and what
  to press when it has not (**Publish again** on the site's row). A hosted
  site that is not online, because it was taken down or has not gone up yet,
  gets the sentence that says why, and no address is asked for anything. A
  site on the hosting plan that its owner never put on Kiln's hosting is
  checked at its own address, as before. The answer carries `looked_at`, the
  address that was asked (`worker/sitecheck.js`, `worker/cloud.js`).
- **What the editor says is said plainly.** Adding an events list read "Added
  a events — click “+ Add event”, then Publish"; it reads "Added an events
  list. Click “+ Add event”, then Publish.", and a gallery "Added a gallery.
  Click “+ Add photos”, then Publish." In the publish sheet the button beside
  each change said "Drop" and nothing more. It takes that one edit off the
  page and puts that part back as it was, so it is named "Discard this edit"
  and says so when pointed at. A commit message names each part once: "Edit
  index.html: story_img, story_img, story_img, story_img" is "Edit
  index.html: story_img". Every "Committed ✓" is "Saved ✓" with a plain
  sentence after it, such as "Saved ✓ You can close this. Kiln will say when
  it is live." The suggestions dialog says that approving a suggestion
  publishes the suggested change on top of the page as it is now, saved in
  the name of the person who suggested it, and that declining publishes
  nothing. A schedule dialog says "Kiln publishes it at the time you pick,
  give or take five minutes." A scheduled time is said to the minute:
  "Scheduled for 11/12/2026, 8:38 PM ✓ You can close this." And no line in
  the editor's own files touched here has a dash in it any more: each is two
  sentences, or has a comma or a colon. The line by the Kiln button once a
  change is on the site reads "Your page edit: live ✓".

- **Sign out says that you are signed out, and where to sign in again.** After
  Kiln menu > Sign out the page came back with no Kiln button and not a word.
  The person now lands on the site's own sign-in page, whose card reads "You
  are signed out" above the site's name and the same two buttons. A site that
  has turned its sign-in page off (`entry: false`) goes to its home page as
  before, and so does the demo, which signs every visitor in again. It is
  said on the sign-in page, and not by a notice on the site's own pages,
  because that notice would have had to live in the small script every
  visitor of every site loads.

- **An editor on a page they may not change is told so, and told which pages
  they can change.** An invited editor can be given only some pages (say,
  those under `blog/`) or only some parts of pages. On a page outside their
  pages nothing was outlined and Publish did nothing, and the status line
  still read "Signed in as Rosa. Click any outlined text to edit." It now
  reads "Signed in as Rosa. This page is not one you can change. You can
  change: the pages under /blog/." Up to three pages and folders are named,
  then "and 2 more". On a page where only some parts are theirs it reads
  "Signed in as Rosa. You can change the outlined parts of this page.", and
  where no part is, "No part of this page is one you can change." Someone
  whose changes are suggestions reads "suggest changes to" in place of
  "change". The same sentence is there each time the line comes back, after
  a publish and after "live", and the note that stays on a page that is not
  theirs says it too, where it said "Read-only here. Your editing access
  covers: blog/".

- **Saving the site menu changes only what was changed.** "Site menu > Save to
  all pages" wrote every page's menu afresh from each link's words and address
  alone, so a link lost everything else it carried:
  `<a class="is-cta" href="/members-login.html">Members</a>` came back without
  its class on every page and both templates, and a styled button became a
  plain link. The indentation of the first link and of the closing tag changed
  too. Now each page's menu is worked out from that page's own text. A link
  that was already in the menu keeps every attribute it has on that page (its
  class, id, target, rel, aria and data attributes, anything), and only its
  words or its address are written, and only when the person changed them. A
  link that is moved moves whole, with its list item when it has one. A link
  that is removed goes whole. A link that is added is written like its
  neighbours: with the same whitespace before it, inside a list item when the
  others are, and with the class every link of that page shares when they
  share one. The whitespace before the first link, between the links and
  before the closing tag stays as the page had it. A page whose menu comes out
  the same is not written at all, and a save that changes nothing makes no
  change in the history and says so. An address is still made safe before it
  is written, and what is typed as a link's words can never become markup
  (`src/editor/menu-links.js`, `src/editor/menu-save.js`).

- **The Discard button, its question and the line after edits come back give
  the same number.** The menu said "Discard 2 edits", the dialog that followed
  asked "Discard 1 unpublished edit?", and just before that the line had said
  "1 edit restored". The button counted what the publish sheet lists, where a
  new picture and its description are two things, and the other two counted
  the parts of the page that hold an edit. All of them now say the number on
  the Publish button, and so does the question "Done editing" asks. The copy
  of the edits kept in the browser remembers that number, so "Pick up where
  you left off?" says it as well. The Discard button also asks its question
  when the only thing waiting is an uploaded file, where it used to do
  nothing (`src/editor/edit-count.js`).

- **On a phone, a tall block's buttons open where they can be seen.** A tap
  on a block's "more" button opens its buttons in a row at the foot of the
  block. On a tall block, such as a product card with a picture, that row is
  a long way from the button. With the card halfway down the screen the row
  opened below the screen, and the tap seemed to do nothing. Higher up, it
  opened under the editor's own buttons along the bottom of the screen: Undo,
  Redo and Publish, the demo's banner, and the guide's "Now publish it." tip.
  Now the page moves just far enough to show the whole row, clear of all of
  those and of a bar the site keeps at the top, and it stays where it is when
  the row already shows (`src/editor/in-view.js`).
- **"Go back to this" returns the whole page, and says that it did.** In
  History & restore, "Go back to this" promised the whole page as it was then
  and brought back only the parts marked as editable, written into today's
  file as ordinary edits. The page's title, its description and everything
  else in the file stayed as they are now, the change was saved as
  "Edit about.html: -events_mwe9ooml" with the status "Published.", and a
  version that differed only in its title got "The page already matches that
  version." Now the page's whole file goes back to that version, head
  included, as one new change on top of the history that throws nothing away.
  The bar with Cancel and Keep says what goes back that the page cannot show
  (the title, the description, the rest of the file), and still asks when no
  editable part differs. After Keep the Publish button is ready even when no
  part has a row, the publish sheet says the page is being restored and to
  what, the change is saved as "Restore about.html to how it was on Nov 12,
  7:50 PM (via Kiln)" (a named version by its name), and the status line
  afterwards says "Restored this page to how it was on Nov 12, 7:50 PM."
  Edits made after Keep go on top of the old version. Undo after Keep takes
  the waiting restore away, Undo after the publish leaves it waiting again,
  and a reload keeps it with the saved edits. Taking one of its parts out
  again turns it back into ordinary edits, and says so. The dialog now says
  what going back does not bring back: things kept in other files (the site
  menu on other pages, the theme, pictures that were removed from the site's
  files). The demo's history still brings back the editable parts only, and
  its words now say that. A person who may only suggest still sends the
  editable parts, and is told that the rest stays
  (`src/editor/restore-page.js`).
- **The first pass marks buttons, lists in the main text and the logo, and
  leaves forms alone.** On a WordPress shop copied into plain HTML, buttons
  such as "Shop Now" could not be clicked and changed, a list in a post could
  not be edited, the site's logo was not marked as a picture, and a product
  page's review form had "Name", "Email" and "Your email address will not be
  published" marked as if they were the page's own words. The first pass now
  marks a link or button that is plainly a button, by its class (`button`,
  `btn`, `wp-block-button__link`, `elementor-button` and the like) or
  `role="button"`. Its words can be changed, and its address is changed beside
  them, as with any marked link. A list in the main text of a page or post is
  marked as one part, so a line can be changed, added or taken out. The
  pictures in the site's header, the logo among them, are marked like other
  pictures. Nothing inside a form a visitor fills in is marked: no label, no
  note, no submit button. What keeps the handling it had: menus, lists of
  links, sidebars, the footer's lists, the header's words, and every part
  that is already marked. Three kinds of button are left unmarked: one with
  an icon drawn inside it (changing its words could lose the icon), one that
  opens a menu or panel, and one inside a group of repeating blocks.
- **The editor names the parts of a page in words anyone knows.** On a site
  made with a page builder the editor showed names such as "Elementor widg
  featured products" and "Astra shop picture 2", because a part's name was
  made from its class names and held to 14 letters, which cut "widget" in
  half. The first pass now makes no name from a page builder's, a theme's or
  a shop plugin's own classes (Elementor, WordPress blocks, Astra,
  WooCommerce, Divi, Beaver Builder, Squarespace, Wix and others like them).
  On such a page a part is named from its own words ("Featured products
  heading"), a picture from its description ("Yellow shoes picture"), and a
  picture without one from where it is ("Shop picture 2", "Footer picture").
  No name is cut in the middle of a word any more, on any site. Parts that
  were already named keep the name they have, and for those the editor leaves
  the builder's words out of what it shows, so a page marked before this
  reads "Featured products" and "Shop picture 2" as well.

- **A rescued site keeps its fonts and its icons.** A site that asked Google
  Fonts, Bunny Fonts or Font Awesome for its typefaces kept asking them after
  it was copied, and a copy made for a browser the service did not know got
  the oldest kind of font file or none. Rescue now copies the service's style
  sheet and the font files it names into the site like any other file, and it
  asks for them the way a current desktop browser does, so the copy holds the
  small woff2 files. That covers a style sheet linked from the page, one
  asked for early with `rel="preload"`, and one named by `@import` inside
  another style sheet. Fonts that are lent to a paying account (Adobe Fonts,
  Monotype, Font Awesome Pro) may not be copied, so their links stay, and the
  report lists them, and any font file that could not be fetched, under
  "Fonts that still come from a font service" with what to do about each.
  Icons drawn as SVG come back too: themes such as WordPress's Twenty
  Seventeen print `no-svg` on the page and swap it for `svg` with a script,
  and without the script every social icon turned into its name in words.
  Rescue now makes that swap itself.

- **A rescued WooCommerce shop keeps its layout.** The store page and the
  category pages of a copied shop came out squeezed: the products in a narrow
  strip with the result count on top of them, and the small pictures in the
  side column blown up to its full width. The cause was one class. WooCommerce
  writes `woocommerce-no-js` on every page and its script adds
  `woocommerce-js` the moment it runs, and themes write the shop's whole
  layout against the second one (Astra alone has 600 such rules). The copy has
  no scripts, so rescue now adds that class itself, and the pages lay out as
  they did on the old site. Three things on a shop's pages cannot look as they
  did without the shop's scripts, and the report now says so under "This site
  is a shop", with the pages they are on: a product's tabs all show one under
  the other, the price slider shows as two boxes with a number in each, and a
  product's pictures do not swap or zoom when clicked.
- **A rescued copy shows the parts the old site showed with a script.** Many
  sites keep a heading, a picture or a whole section hidden until a script
  fades it in. The copy has no scripts, so those parts stayed invisible: a
  home page lost its main heading, and a shop's product pages lost their
  pictures. Rescue now leaves each of these the way its script would have:
  Elementor's fade-in parts, "animate on scroll" parts (AOS, sal.js), a
  WooCommerce product's pictures (the first one large, the others in a row
  under it), and pictures that load late, whose real address waited in
  `data-lazy-src`, `data-original` or `data-src` behind a stand-in. Parts that
  a site's own style sheet hides (WOW.js, animate.css, "reveal" classes,
  WPBakery, Beaver Builder, Divi) are shown by one small style sheet added to
  the copy, `assets/rescued/shown-without-scripts.css`, whose first lines say
  what it is for. The report has a new line, "Parts made visible", with how
  many there were and on which pages, and asks you to check those pages.
- **Rescue copies a WordPress site that uses plain addresses.** Many WordPress
  sites never turned on "pretty" addresses, so their pages are `?p=14`,
  `?page_id=2`, `?cat=5`, `?author=1`, `?tag=x`, `?m=202401` and `?paged=2`.
  Rescue dropped everything after the question mark, so it copied the home
  page and nothing else, and said nothing about it. Each of these addresses is
  now a page of its own: it is followed, saved as its own file (`/?p=14`
  becomes `p-14/index.html`), and every link to it in every copied page points
  at that file. Any other ending after a question mark (a sort order, a
  filter) is still not followed, and the report now counts those links and
  shows up to five of them. Sign-in and admin addresses (`wp-login.php`,
  `wp-admin`) and feeds are never opened, and the report says they were left
  out.
- **A site that lives in a folder of its host is copied as a site of its
  own.** A copy of `https://host/shop-demo/` used to put every page inside a
  folder named `shop-demo` with the styles outside it, so the folder had no
  home page at its top, and the sitemap of the whole host was read: a shop of
  31 products was told about 8,779 more pages. Now the folder is the top of
  the copy: the home page is `index.html`, links and files agree with that,
  only pages under the folder are tried or counted, and links to the rest of
  the host keep going to the old site. The report says so, and names the
  command that copies the whole host. The link-preview picture of such a site
  is named by its place in the copy, with a line in the report about putting
  the new address in front once the copy is live. An address that is one page
  of a bigger site (`https://host/about/`) is still copied whole, as before.
- **`--menu-shim` works without `--render`.** On a plain copy the button that
  opens the menu on a phone did nothing, because the script that ran it is
  taken out. `--menu-shim` now marks the button and what it opens for
  WordPress block themes, Astra's slide-in menu, Bootstrap and the classic
  WordPress themes, and adds the same small script `--render` uses. Without
  it, the report says the menu does not open and gives the command to run.
- **The rescue report's numbers and words.** The count of forms is the number
  of forms listed. A file the old site had already lost (it answered "not
  found") is listed as already missing, not as one that "will disappear when
  you switch the old site off". The picture named by `msapplication-TileImage`
  is copied like the other head pictures. When the site is a shop, one
  paragraph near the top says that the cart, checkout, filters and stock do
  not come across, and what to do. The log no longer prints two different
  counts of files, and the dry run and the real run describe the next steps
  in the same words.

### Changed

- **The browser check passes on the test demo with nothing left failing.**
  `scripts/ui-check.mjs` had 26 checks that failed on every run against the
  test demo, which made a new failure easy to miss. Its count of requests
  outside the local server no longer includes a stylesheet that the site's own
  page asks for in its own file (the demo's fonts). Everything Kiln's code asks
  for still counts, and the list is no longer emptied when Help or "Put Kiln
  on my site" opens a tab. The guide's first tip may sit on the heading's own
  line, after its words, as the editor has put it since October where there
  are words to read both over and under the heading. A block is brought clear
  of a header the site keeps at the top of the screen before its buttons are
  reached for, because they are hidden under one on purpose.

## [0.6.3] - 2026-11-12

### Fixed

- **Find & replace changes only the words a visitor reads or hears.** The tool
  replaced in the whole text of each file, so replacing "brine" also rewrote
  `href="/blog/the-monday-brine.html"`, and the link pointed at a page that
  does not exist. The same would have happened to a picture's address, a
  class, an id, the names Kiln marks parts with, and anything in a script or a
  style. Now a replacement is written only in the text between tags in the
  body, in the page's title, in the `alt`, `title`, `aria-label` and
  `placeholder` attributes, and in the description and the link-preview words
  in the head (`description`, `og:title`, `og:description`, `twitter:title`,
  `twitter:description`). Every other byte of the file stays as it was. Text
  the file writes with entities is found as it reads (type `Salt & vinegar` to
  find `Salt &amp; vinegar`), and what is typed as the replacement is written
  so that it shows as typed and can never become markup. Capitals count, as
  before: "Tea" does not find "tea". A word split between two elements
  (`<b>br</b>ine`) is not found, and the tool says so when it finds nothing.
  The preview now says for each page how many places would change, and shows
  the first three with the words around them, as they are and as they would
  be. It also says how many other places on the site hold the word in an
  address, a style name or a script and will not be changed, so someone who
  meant to rename a page knows this tool did not do that. The count said
  afterwards is the count of places really changed. As before each page is
  read once, every changed page is saved in one commit or none is, and nothing
  is replaced when a page was published while the preview was open
  (`src/editor/find-replace.js`).

- **The AI tools no longer show for the first seconds after sign-in on a site
  with no AI.** The editor offered them until the service had said it has no
  AI, so the "let AI draft the content" brief in the New page dialog and the ✨
  button were there for a few seconds and then went. They are now offered only
  once the service has said it has AI (`aiConfigured` in its health answer,
  which is asked while the editor starts). Nothing waits for that answer: a
  dialog opened before it has come is drawn without the AI tools. An older
  service, whose health answer does not say, keeps what it had: the tools are
  offered once that answer has come, and are put away the first time a request
  is answered "not set up" (`src/editor/ai-offered.js`).

- **After an ordinary publish the line by the Kiln button moves on from "live
  ✓".** That line is meant to stay half a minute (ten seconds on a phone) and
  then give way to "Signed in as NAME. Your last publish went live at 5:33
  PM." After "New post or page" and after Find & replace it did. After an
  ordinary publish it could stop at "live ✓": when the site showed the change
  while "Published. Undo" still had the line, "live ✓" waited its turn, and
  the timer that brings the resting line had been set before "live ✓" was on
  screen. When it went off it found a newer line and did nothing, so "live ✓"
  was put away and nothing followed it. Now "live ✓" moves on to the resting
  line by itself, thirty seconds after it is really shown, on every path
  (`lineLeaves` in `src/editor/went-live.js`).

## [0.6.2] - 2026-11-12

### Fixed

- **A draft that was resumed and saved again is not thrown away by a later
  publish of something else.** The editor noted only that a draft had been
  resumed in the tab, and any later publish there then counted as the
  publish of that draft. Resume a draft, save it as a draft again, come back,
  press "Later", publish some other change: the draft was marked as
  published, its words never went live, and it was not offered again. A
  publish now uses a draft up only when the draft is still the one that was
  resumed and every part it brought back was among the parts that publish
  wrote. Saving a draft again throws the note away. Otherwise the draft
  stays, and is offered again as the older of the two
  (`src/editor/resumed-draft.js`).

- **An invited editor can make a new page on a site whose starting page has
  a script of its own.** "New post or page" copies the site's starting page
  (`_templates/page.html`, or `_templates/post.html` for a post). Kiln's
  starter site keeps a few lines of script in that file for its phone menu,
  and the service refused any new file from an editor that had a script
  written into it. So on such a site an editor who had been given the New
  page tool could never make a page, and was told only that editors cannot
  add scripts. The owner was never affected. Now a new page from an editor
  may hold what one of the site's own starting pages holds, word for word and
  as many times as that file has it, and nothing more. The starting pages are
  read from the branch the page is being written to, as it stands before the
  write, so a starting page changed in the same save does not count, and a
  change to a starting page is itself held to the rule that an editor cannot
  add a script to a file. A script the starting page does not have, the same
  script twice, or the script with one letter changed is refused as before,
  and so is a script on a new page of a site with no starting pages. A site
  kept in a folder of its repository has its `_templates` folder there, and
  it counts for pages under that folder. The service asks GitHub for the
  starting pages only when a new page would otherwise be refused. The staging
  end-to-end run now makes a page from the test repository's starting page as
  an editor, both ways a page can be written, and checks that the same page
  with one script more is refused. For that the test repository needs a
  `_templates/page.html` with one script written into the page itself
  (`ENVIRONMENTS.md`); the run stops before writing anything when it has none.
- **The dashboard offers "Update Kiln" within ten minutes of a release.**
  The service remembered which editor was released for an hour, so for up to
  an hour after a release the dashboard said a site was up to date while the
  update itself, which reads the release each time, would have brought it up
  at once. It now remembers for ten minutes. The release is still read at
  most once in that time however often a dashboard is opened, and a release
  that cannot be read is still asked again after five minutes. A site on
  Kiln's hosting is brought up to date by itself a day after the service
  first knew of a release, exactly as before: that day is counted from the
  first sight of the release, which reading it more often does not move.
- **A site already on Kiln's hosting can be given the character-set line
  for its page templates.** A site is given `<meta charset="utf-8">` on every
  page that names no character set when it first goes on Kiln's hosting, and
  since 0.6.1 on its page templates too. A site that went up before that was
  never looked at again, so its templates went on making new pages that name
  none. Now the dashboard's button "Add Kiln to this site" (on a site that
  has Kiln, "Check for pages without Kiln") also looks for pages and page
  templates without the line, for a site Kiln hosts. Its preview says how
  many of each would get it, and its one press adds it. The line is a commit
  of its own in the owner's name, as it is when a site first goes up: the
  commit says the one thing it does, and if it cannot be made, Kiln is added
  all the same and the button offers the line again. A page that names a
  character set already and a file with no head are left as they are. A site
  Kiln does not host is asked and told exactly what it was before. `GET` and
  `POST /cloud/sites/prepare` answer with `charset` for a hosted site
  (`state`, `pages`, `page_names`, `templates`, `template_names`, `no_head`,
  and a `sentence` to show as it is), and `state` is `ready` while the line
  is still to add.
- **A page is said to have a saved draft only when somebody saved one.**
  Opening a page could bring up "There's a saved draft of this page" for a
  draft nobody had saved, and the "draft" held the page's OLD words, with
  "Publish it now" beside them. A tester saw it on three pages in one sitting.
  Drafts are kept on a branch of their own, which is made, the first time
  anyone saves a draft, as a copy of the whole site that day. The editor
  offered a draft whenever a page's file on that branch differed from the
  page, so every page published since was offered its own old copy. The
  editor now asks GitHub what last changed the page's file on the drafts
  branch, and offers a draft only when that was somebody saving a draft of
  that page. A copy left over from the day the branch was made is never
  offered, and neither is a draft that was deleted or has been published. It
  is one more request, and only on a page whose copy differs.
- **A draft that is older than the page says so.** When one person saves a
  draft and another then publishes the page, the draft holds older words than
  the page does. It was offered exactly like a new one. Each saved draft now
  records which version of the page it was made from, and the question reads
  "This page has a draft that is older than the page", says who saved it and
  on which day, and says that resuming it puts the older words back for you
  to look over before anything goes live. A draft that is newer than the page
  also says who saved it and when. Drafts saved before this version are still
  offered: for those the editor asks one thing more, when the page was last
  published, and compares the two days.
- **An invited editor can delete a draft.** Only the owner's question had
  "Delete draft", so an editor with the Drafts tool could save a draft and
  never be rid of it. Everyone who can save a draft now has the button. The
  service does not let an editor's sign-in remove a file, so the editor's
  delete writes the page as it is over the draft, in a change that says the
  draft was deleted; the draft is not offered again. Someone without the
  Drafts tool is told who can delete it.
- **Find & replace gets through a large site without being told to wait.**
  The Kiln service counts what each signed-in person asks of it, 120 requests
  to the minute. Find & replace read every page once for its preview and then
  sent every page with a match in a request of its own, so a site of more than
  about 57 pages was told "too much was asked" part-way. The pages now go in
  the one request that makes the change, as the Site menu tool's do: a site of
  N pages takes N + 7 requests where it took up to 2N + 6, so the hundred pages
  it searches at most fit in a minute. It is still one commit, every page or
  none, and what it finds, shows and replaces is what it did before.
- **Find & replace does not put older words back on a page.** The words are
  replaced in the text the preview read. A page that somebody published while
  the preview was on the screen was written back as it had been, with the
  replacement made. Before it replaces, the tool now asks once whether any
  page with a match has changed since. If one has, nothing is replaced, the
  page is named, and you are asked to press "Preview matches" again. A second
  preview also takes the first one's "Replace all" button away with it.
- **The AI tools are not offered where the site has no AI.** AI assist works
  only where the Kiln service holds an AI key. On a site without one, the ✨
  button on the toolbar, "Describe" on a picture and "let AI draft the
  content" on a new page were all still there, and pressing any of them could
  only fail. The editor now listens to what the service says about AI. When
  the owner opens People & access and the service says it has none, the
  owner's own AI buttons go too. The first time any AI tool is answered "AI
  is not set up", the tools are put away for the rest of the visit, and the
  line says so and says who can turn them on. The service now also says
  whether it has AI in its public status answer (`aiConfigured` on
  `/healthz`), so an editor does not see the tools at all on a site without
  it, once the service is updated.

## [0.6.1] - 2026-11-12

### Added

- **A site put on Kiln's hosting is made ready by itself.** On the Kiln
  Cloud + hosting plan, putting a site up for the first time used to copy the
  repository as it stood, and its owner still had three buttons to press. Now
  the service does three things first, each only where it is needed, and each
  as one commit in the owner's name: it adds Kiln to the site (the editor's
  files, the settings file, the sign-in page and the two lines on every
  page), it gives every page that names no character set the line
  `<meta charset="utf-8">` at the top of its head, and it marks a first pass
  of what can be edited. The first copy of the site already holds all three.
  The character set matters because Kiln's hosting serves a page without
  naming one, and a browser may then show accented letters and curly quotes
  as other letters. A page that already names one is left exactly as it is
  (a `<meta charset>`, the older `http-equiv` line, or a byte order mark at
  the top of the file all count), and a page with no head is left alone and
  named. None of this can stop a site from going up. A step that cannot be
  done, because a generator builds the site, the branch is protected, or
  GitHub did not answer, is skipped, and the answer says so in a sentence.
  `POST /cloud/sites/hosting` now answers with `looked_after`, one line for
  each of `kiln`, `charset` and `marks`, saying `done`, `nothing` or
  `not_done`, with the commit where one was made. The same lines are kept
  for thirty days and come back from `GET /cloud/sites/hosting` and
  `/cloud/me`. A step that was not done stays owed for fourteen days. When
  the reason can pass by itself (GitHub or the release did not answer, or the
  repository changed meanwhile), the five-minute job tries again for the
  owner: ten minutes later, then after twice as long each time, six hours at
  the most, eight times in all. A reason only the owner can change, such as
  a protected branch, waits for the owner, and publishing the site again
  then makes the steps. Once nothing is owed, publishing a site that is up
  is only publishing (`worker/lookafter.js`).
- **A hosted site's editor is kept current, with nothing to press.** Every
  five minutes the service looks at up to two hosted sites, and at any one
  site once a day. Where the editor in the repository is older than the
  released one, it replaces Kiln's own files with the released ones, as
  "Update Kiln" does. A newly released editor is taken up only once the
  service has known of it for a full day, so Kiln's own sites always run a
  new editor first. Nobody pressed anything for this change, so the commit
  names no person and GitHub shows it as made by the Kiln app. A site whose
  branch is protected, or that GitHub would not answer for, is logged and
  tried again the next day, and the other sites are still looked at. A site
  that may not be edited any more is left alone.
- **A hosted site that was paid for comes down thirty days after its plan
  ends, and its owner is told twice first.** Until now a site on Kiln Cloud +
  hosting that had been paid for stayed up for good once the payment
  stopped. Now it stays up for thirty days from the day editing stopped
  (the end of the paid time after a cancellation, or the end of the seven
  days of grace after a failed payment), and then the five-minute job takes
  it down. Nothing in the repository is touched. The site's record stays
  and says `plan_ended`, so the dashboard can say why, and subscribing again
  and putting the site up puts it back. The address on the account gets two
  emails for each ending, each once: one when editing has stopped, naming
  the day the site comes down, what keeps it up, and that everything is
  still in the owner's own GitHub repository in case they would rather move
  to another host; and one seven days before that day. A site first seen in
  its last week gets the second one alone. Where there is an address to
  write to, a site never comes down sooner than seven days after that second
  email went: a site found late (the job was off, or the day on its row is
  far in the past) is written to first, with a day a week on, and stays up
  until then. The dashboard is given that same day. The operator is told
  when a hosted site is taken down. A plan that is taken up again in
  time stops all of it: the site stays up and nothing more is sent. A plan
  that ends again later is a new ending, with its own two emails.
  `GET /cloud/sites/hosting` and `/cloud/me` now give `ends_at`
  (milliseconds) for a hosted site that may not be edited any more and is
  still up, whether a plan ended or a free trial ran out. A paid site whose
  record has no day on which editing stopped is never taken down by this:
  it is left up, nothing is sent to its owner, and the operator is told
  once so a person can look. So that there is such a day, a subscription
  that is over for good (Lemon Squeezy's `subscription_expired`) now leaves
  the day editing stopped on the site's row, where it used to clear it.
  Editing is off from that moment exactly as before, and a site whose
  subscription expired before this release has no day and is one the
  operator is told about. A free trial nobody subscribed for still comes
  down three days after it ran out, as before (`worker/cloud.js`
  `hostingEndsAt`, `hostingDownAt` and `noticeEndingHosting`,
  `worker/mail.js`, `worker/hosted.js`).

### Fixed

- **A file that is not a picture is told so, with what to do.** A tester
  renamed a text file to end in `.png` and chose it as a picture. The editor
  said only "Image upload failed", and it said the same for every reason a
  picture could not be added. Now it says "The picture was not added." and
  then the reason. For a file that holds something other than its name
  says: "That file is named like an image, but it holds something else.
  Check the file and try again." For a file over the size limit: the limit.
  For a kind of picture the browser cannot read, such as a HEIC photo or a
  damaged file: "This browser could not open that file as a picture. Save
  it as a JPG or PNG and try again." Trouble that is not about the file,
  such as a sign-in that has ended, is said as that. The same holds for a
  picture put inside a paragraph (`src/editor/picture-not-added.js`).
- **Changing one block of a list no longer removes anything else from the
  list.** A tester changed the title of one card on a home page, and the
  small drawing in each of the three cards (an inline `<svg>`) was deleted
  from the site. The Publish button said "Publish 3 edits" for the one
  change, and the owner's own screen went on showing the drawings. The cause:
  when anything in a list of blocks changed, the editor wrote the whole list
  over what the file held, as its cleaner had left it, and the cleaner keeps
  only the markup it knows. Now the file's own text is what is written. Each
  block on the page is traced to the block of the file it came from, and that
  text is kept exactly, with only what the person changed put into it: the
  inside of the part they typed in, or an attribute a tool set, such as a
  picture's address, a link, or a block's tags. A block that was moved is
  moved as text, a copied block is the file's text of the one it was copied
  from, and a removed block goes. So a drawing, an embed the owner put there,
  an attribute a script reads, and the file's own spacing all come back byte
  for byte, and the commit shows the one change that was made. What a person
  types or pastes is cleaned as before. Where a block cannot be traced to the
  file and the cleaner would take something out of it, nothing is published:
  the editor says "Nothing was published", names the list, and keeps the
  edits. A list brought back whole from a draft or from History is still
  written as that file had it. The number on the Publish button is again the
  number of things the publish sheet lists: one change is one.
- **Text pasted into a paragraph or a heading can no longer break the page.**
  Text copied from a web page went into a paragraph with its heading, its
  own paragraphs, its colors, its classes and its pictures. A browser ends a
  paragraph at the first heading inside it, so on the site the paragraph came
  out empty and too small to click, and the pasted pieces sat outside
  anything the editor could reach. Now a paste into a part that is one
  paragraph, one heading or one line comes in as words, with bold, italic,
  underline and links (the formatting the toolbar itself offers) and nothing
  else. Where a block began or ended there is a line break, the cells of a
  table have a space between them, and a link keeps its address only. What a
  word processor writes as a style is read as the bold or italic it stands
  for. Pressing Enter in such a part is kept as a line break too, where the
  browser used to leave a block inside the paragraph. A richer part, one that
  holds paragraphs, lists and pictures, takes them as before.
- **"Delete draft" works, and a draft that was published is not offered
  again.** Deleting a saved draft answered "the site could not be reached…
  check your connection" every time, on a good connection. The service did
  not tell browsers that they may send it a DELETE request, so the browser
  never sent one. It does now. Deleting a page from the editor was stopped by
  the same thing. An invited editor still cannot delete a file: the service
  refuses that itself, as before. And a draft that is resumed and then
  published is taken off the drafts branch by that publish, so the page does
  not offer its old words again later. If you run the service yourself,
  deploy it again to get this.
- **After Publish, "live ✓" is said when it is true, and it stays where it
  can be read.** The line said a change was live after one good answer from
  the site, and twice a fresh request a few seconds later still got the old
  page, because the copies of a site around the network do not all change at
  the same moment. Now the page has to come back holding the change three
  times in a row, two seconds apart. The line then stays for thirty seconds
  (ten on a phone, where it covers the page) where it used to go after six,
  and the line the editor rests on afterwards goes on saying it: "Signed in
  as … . Your last publish went live at 3:52 PM." Once the line said "Not
  published" about a change that was published: the commit had been made,
  and reading the file back afterwards was turned away by a busy service.
  Nothing that happens after the commit is told as a failed publish any
  more. When the editor cannot watch a change reach the site, it says that it
  cannot tell, and to reload the page or open History to check.
- **A title that is a link stays a link when its words are changed.** On a
  list of posts, each card's title is a heading with one link around all of
  its words, and the heading is the part that can be edited. Selecting the
  title and typing a new one made the browser throw the link away with the
  old words, so the new title was plain words, for visitors too. Now, when a
  heading or paragraph was exactly one link around all of its words and has
  words and no link after editing, the new words go inside the link it had,
  with every attribute the link had, and the status line says so. The link
  stays off when the person took it off (the same words with no link), made
  another link, or turned the part into paragraphs or a list. A part marked
  "Plain text only" is not covered. The first pass still marks the heading,
  not the link: pages that are marked already are never marked again, so only
  the editor can keep their links (`src/editor/keep-link.js`).
- **A page made with "New post or page" can always be edited, and shows its
  accents.** A new page is a copy of the site's starting page. Where that
  starting page had neither Kiln's two script lines nor a line naming its
  character set, the new page had no Kiln button, so its owner could not
  change a word of it, and it showed "Ã©" for "é". Now the page that is
  written always names its character set (`<meta charset="utf-8">`, first in
  its head, when it names none) and always loads Kiln (the settings file and
  the editor before `</body>`, from where this site's pages load them). Each
  is added only where it is missing, and nothing else on the page is touched.
  A site with no starting page, no pattern for a post's card, no blog page or
  no list for posts is now told what is missing and what its owner can do
  today. It used to read "see the docs", or "blog/index.html needs a
  data-cms-list container" (`src/editor/new-page.js`).
- **A new page's address keeps its accented letters, as plain letters.** A
  page called "L'été d'Émile à Noël" got the address `/l-t-d-mile-no-l.html`:
  every accented letter was dropped. It is now `/l-ete-d-emile-a-noel.html`.
  Letters that are not a plain letter with a mark on it are spelled out (ß as
  ss, æ as ae, œ as oe, ø as o, ł as l, þ as th). A title with no letter that
  can be written plainly, such as one in Japanese or Greek, used to get the
  bare address `/page.html` or `/blog/post.html`, which only the first such
  title could have. It now gets one of its own, such as `/page-mwe0s3hw.html`.
  The title on the page is as it was typed (`src/editor/page-address.js`).
- **A picture inside a paragraph can be described.** A stand-alone picture has
  a box for its description on its toolbar and is asked about when it is
  replaced. A picture put inside a paragraph had a small bar with widths and a
  remove button and nothing else, so it went live with no description, and
  the publish sheet could only warn about it. The small bar now has a
  "Describe" button. It opens the same dialog a replaced picture gets, with
  this picture's own words in the box, and pointing at the button says what
  the picture is described as now. The answer is kept with the paragraph,
  like the picture's size. The publish sheet still warns only about a picture
  that is new in that publish (`src/editor/describe-picture.js`).
- **A picture resized by dragging no longer names an original that was never
  saved.** Dragging a picture's corner makes a copy at the new size and names
  the largest version Kiln holds on the picture (`data-kiln-master`), so a
  later drag to a bigger size starts from it. A drag also drops the upload an
  earlier drag queued, so that in-between sizes are not published. For a
  picture put inside a paragraph, or made smaller with a size button, the
  first file queued is the original itself: the first drag named it as the
  original and then dropped it from what Publish saves. The page went live
  pointing at a file that answered 404, and a later drag to a bigger size had
  only the small copy to stretch. The upload a picture names as its original
  is now never dropped, so it is saved by the same publish.
- **A page made with "New post or page" can be edited, and its accents
  read as written, on a site Kiln was added to from the dashboard.** A site
  keeps the templates new pages are made from in `_templates/` (`page.html`,
  `post.html`, `post-card.html`). "Add Kiln to this site" and the
  character-set step on Kiln's hosting passed that folder over, so a new
  page had neither the two lines that load the editor (the Kiln button never
  came up on it, and its owner could not change or delete it from the
  site) nor `<meta charset="utf-8">` (its accented letters, and the dash in
  the template's title, came out as other letters). Now a template that is a
  whole page (it has `<html>`, a `<head>` or a `<body>`) gets the same lines
  as a page, in the same commits. A template that is a piece of a page, such
  as a post card, is left exactly as it is. The preview of what will change
  counts and names templates apart from pages (`templates` beside `pages`
  in the answer of `GET /cloud/sites/prepare`), the commit messages and the
  site checklist say "page templates", and the first pass at what can be
  edited still marks no template. A site that had Kiln added before this is
  offered the two lines for its templates alone, with the same "Add Kiln to
  this site" button on its checklist. The character-set line is given when
  a site is made ready for Kiln's hosting; a site that was made ready before
  this does not get it for its templates until those steps run again. The
  setup tool does the same for the two lines: `npx github:kilncms/kiln#release`
  now lists whole-page templates with the pages that lack the two lines, and
  says which are templates. Pages already made from an old template are not
  changed by this: the two lines can be added to them with the same button.
- **Two people editing one site from one network address are no longer
  refused.** The service counted every request it got from one address on a
  single count of 20 a minute, whoever made it: reading a page to edit it, the
  "who else is here" call every 30 seconds, watching a publish go live, and
  the sign-in routes the count was meant for. One person publishing and
  opening a few pages could use it up alone, and two people on one site, or
  an office behind one address, were told "Too much was asked of the site
  just now" again and again, and "Editing could not start just now" when
  they opened a page. Now a signed-in person's requests are counted for
  their own session, on a roomier count (120 a minute, the new `RL_ROOMY`
  limiter in `worker/wrangler.toml`), and the public `/standing` read is
  counted for the address apart from the sign-in routes. The count for one
  address (100 a minute, as the entry below tells) still holds for signing in, for the dashboard's reading of
  a repository, and for any request that comes with no session, with a
  session that has ended, or with a session id nobody holds: a made-up id is
  looked up, found to be nobody's, and counted for the address. A worker
  with only the first limiter bound counts each session by itself on that
  one, and a worker with neither limits nothing, as before. **Operators:**
  deploy the worker with the new `[[unsafe.bindings]]` block for `RL_ROOMY`
  (it is in all three environments of `worker/wrangler.toml`).
- **Saving the site menu asks half as much of the service, and still
  changes every page or none.** The Site menu tool read every page and then
  sent each changed page by itself before one commit tied them together:
  2N + 6 requests for a site of N pages, which went over the old count of 20
  on any site of more than seven pages and stopped part-way with "too much
  was asked". (Nothing was half-saved: the counter on screen was of pages
  being read.) The pages' new text now goes in the request that builds the
  commit, about a megabyte at a time, so a save is N + 6 requests and three
  of them write, however many pages there are. GitHub's own refusal of a
  burst of writes is no longer in reach either. The dialog now says
  "Reading the site's pages… 4/14" while it reads, in place of "Updating
  menus…".
- **When the service says it was asked too often, it says when to ask
  again.** Its answer is a 429 with `Retry-After: 60`, the same in the body
  (`code: "too_often"`, `retry_after: 60`), and a sentence in place of
  "rate limited, slow down". A page where the editor could not start for
  that reason now says "please wait a minute and then reload the page"
  (it said to reload, which only asked again). And when the editor fails to
  start before any of it is on the page, the page now says so with a Reload
  button: it used to stay as it was, with no word at all.
- **Several people at one address are no longer refused by the service.** The
  service counted 20 requests a minute for one network address, across
  everyone there. One person who has just published makes about 12 of the
  counted requests a minute by themselves (the editor asks where the site
  stands on every page, says who is on the page twice a minute, and follows
  the publish), so a second person at the same address, or a second page
  opened in that minute, was told "Too much was asked of the site just now"
  or found the editor not starting. The address limit is now 100 a minute
  (`worker/wrangler.toml`). This is a stopgap: counting a signed-in person's
  requests against their own sign-in follows.
- **A site drawn by JavaScript is no longer copied as blank pages and called
  done.** `rescue` without `--render` on such a site used to write one empty
  page for every address, print "crawled 50 pages" with a green tick, and tell
  the person to push and deploy. Now a page the server sends with no words on
  it (an empty root element and a script) is noticed as it is read, marked
  "blank" on its progress line, and left out of the copy. The pages that do
  have words on them are still copied. The run ends by saying how many pages
  were blank, that the site draws its pages with JavaScript, and the exact
  command to run instead (`rescue <address> --render`, with the options
  already given), with what `--render` needs installed. When the first page or
  half the pages are blank the run counts as not having worked: it ends with
  exit code 1, the report is headed "This copy is not finished", and the steps
  for pushing and deploying are not offered. When every page is blank nothing
  is written at all. A single blank page on a site of real pages is left out
  and named in the report, and the copy still counts. A short page with a
  heading, a paragraph, a link or a picture is never called blank.
- **`rescue --render` no longer spends most of an hour on addresses that lead
  to another site.** On a site whose sitemap listed 352 addresses that all
  move to another host, it opened a browser for each one, waited about eight
  seconds, showed `[4/50]` the whole time, ignored `--max-pages`, and ended
  with "crawled 3 pages, 352 failed" under a green tick. Four things changed.
  An address that forwards to another site is found out with one plain
  request, before a browser is opened for it. An address that is sent to
  another site by script once the page is open is caught in the browser the
  moment it asks to leave, and the visit ends there without the other site
  being read (in the test, under a second where it took eight). `--max-pages`
  now limits how many addresses are tried, not only how many become pages, for
  the plain copy as well. The progress line counts every address, and a
  skipped one says why on the line below it: it has moved to another site
  (named), the site answered with an error, it is not a page, or it is the
  same page as one already read. When more than half of the addresses tried
  have moved to one other site, the end says so in one sentence that names
  that site and gives the command to copy it. The terminal shows the first ten
  skipped addresses when there are more than twelve, and `RESCUE-REPORT.md`
  lists them all. "Pages that failed" and "redirected off-origin" are gone
  from the wording.
- **The first pass no longer names fields after styling classes.** On a page
  styled with a utility framework such as Tailwind, the first pass at marking
  what can be edited took the start of a field name from the nearest class,
  and produced names like `mx_auto_thursday_november_12` and `gap_10_img`.
  Names now come only from ids and classes that say what a part of the page
  is. A class is passed over when it has a character a hand-written name never
  has (`md:grid-cols-3`, `w-1/2`), is one of the single words frameworks lay
  out with (`flex`, `hidden`, `container`), starts with a property or its
  short form (`mx-auto`, `gap-10`, `text-lg`, `bg-white`), ends in a side or a
  size (`border-t`, `btn-sm`), or starts with a word that is also an ordinary
  word and ends in a number or a setting (`top-0`, `order-2`). The root
  element of an app (`root`, `app`) is passed over too. Ordinary names such as
  `hero`, `card`, `footer`, `intro-block`, `card-1`, `top-bar` and
  `order-form` are used as before, and when nothing around a field has a name
  the field is called `page_…`. Fields that are already marked keep their
  names. The editor uses the same rule for "Make editable", so its built files
  in `dist/` need rebuilding at the next release.
- **`rescue --help` explains rescue.** It used to print the same general help
  as `--help`, which gives rescue six lines and explains none of its options.
  It now prints help of its own: what the command does, where the copy goes
  when `--out` is not given (a new folder `rescued-<site name>` inside the
  folder you are in, with `RESCUE-REPORT.md` in it), one line for each option,
  and what `--render` needs (Chrome, Edge, Brave or Chromium on the computer,
  and `npm install playwright-core` in the folder the command is run in). The
  general help points to it, and so does the usage line printed when no
  address is given. As with every command, asking for help runs nothing and
  writes nothing.
- **`tag` no longer passes over pages in a folder called `public`.** `tag` and
  the setup wizard leave build and tool folders alone, and did so wherever the
  name turned up, so on a copied site the page at `/lists/public` (the file
  `lists/public/index.html`) was never looked at and never mentioned.
  `public`, `assets`, `build`, `out` and `functions` are ordinary words that
  sites use in their addresses, so they are now left out only at the top of
  the site, where a build or a host puts them. `node_modules`, `dist`,
  `_site`, `_templates` and folders whose name starts with a dot are still
  left out at every depth.
- **The rescue report says what the scripts it took out were, and two
  leftovers in the copied pages are gone.** "Scripts stripped: 97" is now
  followed by what they were: how many were the old site's own, how many were
  written into the pages, how many counted visitors and how many came from
  other sites, with the names of those sites, and a sentence saying that a
  visitor counter, chat box, cookie notice or booking widget has to be added
  again on the new site. The picture for link previews (`og:image`,
  `twitter:image`) used to be rewritten to a path with no site name, which the
  services that draw previews cannot use. It now keeps the site's full address
  in front of the copied file, and the report says to change it if the copy
  goes live at another address. The canonical address is left as the full
  address it was, like `og:url`, where it used to be cut down to a path. A
  `<link rel="manifest">` is taken out, because the file it names is not
  copied and every page asked for it and got a 404.
- **The service follows the same folder rule as the setup tool.** When Kiln
  Cloud adds Kiln to a repository or makes a first pass at what can be edited,
  it left out any page with a folder called `public`, `assets`, `build`, `out`
  or `functions` anywhere in its path, as the setup tool did. Those names now
  count only as the first folder of a path, so a page at
  `lists/public/index.html` is looked after like any other
  (`worker/prepare.js`, `isSitePage`).

## [0.6.0] - 2026-11-12

### Added

- **A whole page can be made editable with one press, in the editor.**
  "Make text/images editable" marked a page one click at a time. Its bar now
  also has **Make this whole page editable**, for the site's owner and for an
  invited editor who has that tool. It makes the same cautious first pass as
  `kiln tag` and the dashboard, on the page that is open. The editor's own
  dialog first says how much would be marked (pieces of text, pictures, lists
  of blocks, the menu), that tables, buttons, forms and anything already
  marked are left alone, and that a visitor sees no difference. On a yes it is
  saved at once as one change to that page, in the person's name, by the same
  write Publish makes, and the page reloads when the site has the change. The
  file is read again at the moment of writing, and nothing is written unless
  the pass adds marks and nothing else. After the reload the editor waits, a
  few seconds at most, until the file it reads holds the marks that were
  saved (GitHub can answer with the file as it was for a moment after a
  write). Any part can be made plain again by clicking it in the same mode. With changes waiting for Publish it says to
  publish or discard them first. The button is not offered in the demo, on a
  page built from content files, or to an editor limited to parts of a page
  (`src/editor/whole-page.js`).
- **Kiln can host a site (the Kiln Cloud + hosting plan), by itself.** The
  service copies a repository's files to a Cloudflare account that holds only
  customers' sites, and the site answers at a temporary address at once. The
  first copy sends every file; a later one sends only what changed, so a
  published edit is live in seconds. It publishes again when GitHub says the
  repository changed (the App's push webhook, signed, default branch only),
  and a five-minute job publishes what no notice announced and retries a copy
  that failed. A copy that fails part-way leaves visitors with the site as it
  was. The site's own `_headers`, `_redirects` and `404.html` are honoured;
  hidden files, `node_modules` and `functions/` are not published. The editor
  works at the temporary address. Removing a site takes it down. Hosting is
  off until the service has a token for the hosting account. A hosted site
  whose free days ran out unpaid stays up three more days and then comes
  down (the two trial emails say so); subscribing puts it back
  (`worker/hosting.js`, `worker/hosted.js`, `GET` and `POST
  /cloud/sites/hosting`, `POST /gh/webhook`, migration `0005`).
- **Kiln Cloud can make a first pass at what can be edited, from the
  dashboard.** After Kiln is added, **Mark what can be edited** shows how much
  it would mark (pieces of text, pictures, lists of blocks, the menu, and on
  which pages), and on a yes marks them in one commit in the owner's name. It
  is the same cautious pass `kiln tag` makes: headings, paragraphs, quotes,
  captions, pictures, repeating blocks such as cards, and the site menu.
  Tables, buttons and forms are left alone, and so is anything already
  marked. Each page is checked before it is written: the pass may only add
  marks, and a page where it did anything else is left as it was and named. A
  visitor sees no difference, and any mark can be taken off again in the
  editor (`worker/firstpass.js`, `GET` and `POST /cloud/sites/firstpass`,
  migration `0004`).
- **Kiln Cloud can add Kiln to a site's repository from the dashboard.** A site
  whose pages are plain files no longer needs a terminal: on the site's row,
  **Add Kiln to this site** first shows what would change (which pages get the
  two script tags, which files are added), and on a yes makes that change as
  one commit in the owner's name. Only what is missing is added: a file that
  is already in the repository is never replaced, a page that already loads
  the editor is not touched, and pressing it again after adding a page adds
  the two lines to that page alone. A site built by a generator (Astro and
  the others) is told to use the setup tool, as before. A repository that
  changed meanwhile, or whose branch takes no direct change, is left as it
  was, with the reason (`worker/prepare.js`, `GET` and `POST
  /cloud/sites/prepare`, migration `0003`).
- **Kiln Cloud can update the Kiln editor in a site's repository from the
  dashboard.** When a newer editor is out than the one a site has, its row
  says so and offers **Update Kiln**. Pressing it first shows what would
  change (which of Kiln's files are replaced, and from which version to
  which), and on a yes replaces them with the released ones as one commit in
  the owner's name. This is what `npx github:kilncms/kiln#release update` does
  in a terminal. Only Kiln's own files are written: the pages, the settings
  file and everything else stay as they are. A site with a members area gets
  the current files that guard it as well, unless its settings name another
  sign-in service, and a `_routes.json` that is already there is left alone.
  A repository that changed meanwhile, or whose branch takes no direct change,
  is left as it was, with the reason. The dashboard learns which editor a site
  has from its signed-in editors, and which one is released from the release
  itself, looked up at most once an hour (`worker/update.js`, `GET` and `POST
  /cloud/sites/update`, `editor_build` and `editor_latest` in `/cloud/me`).
- **Kiln Cloud's dashboard can check a site and say what is wrong with it.**
  On each site's row, **Check this site** shows a short list with a yes or a
  no on every line: Kiln can reach the repository, Kiln's files and the two
  script tags are in it, the settings file names this service and this
  repository, the site's address answers, the live site loads Kiln, and the
  sign-in page at `/kiln` answers. Each line is a plain sentence about what
  was found, and a no comes with what to press or do: the install link, the
  row's own **Add Kiln to this site** button, or the settings file opened on
  GitHub. A repository that has Kiln while the live site does not is told
  that the host has not published the change yet, or publishes from another
  repository or branch. A line that cannot be looked at because an earlier
  one failed says "not checked" and why, and is not counted as a no. A site
  built by a generator is reported as it is and pointed to the setup tool.
  The check still answers when the Kiln app is not installed and when editing
  is switched off after a trial, which then is the first line. It changes
  nothing, in the repository or anywhere else. The site's own address is
  asked with care: `https` only, never a numbered or private address, eight
  seconds for each request, at most three redirects and only within the site
  or its `www` form, at most 512 KB read, and no cookies or sign-in details
  sent (`worker/sitecheck.js`, `GET /cloud/sites/check`).

### Fixed

- **The first pass no longer refuses a page with a short heading.** Before a
  page is written, the pass is checked to have added marks and nothing else.
  That check misread two marks a few characters apart, as in
  `<h3>Ana</h3><p>Baker</p>`, and such a page was left alone and named as
  unsafe although only marks had been added. The check now reads each added
  run exactly where it starts. It is also stricter in one place: a bare mark
  run together with the attribute after it is refused. The check moved to
  `src/autotag.js`, beside the pass, so the dashboard and the editor hold to
  the same rule.
- **After a change, the editor reads a page's file as it is now, not a copy
  the browser kept.** For an owner signed in through the service, GitHub's
  answers were passed on with the day the file last changed and no rule about
  keeping them. A browser keeps such an answer for a tenth of the file's age:
  a page nobody had changed for a month was read from that copy for three
  days. After a publish and a reload the editor then worked from the file as
  it was before: parts marked since were not editable, and the check that
  warns when someone else has changed the same part compared against that
  same old copy, so it could stay silent. The service now tells
  the browser to keep nothing that came from GitHub (`Cache-Control:
  no-store` on every `/gh/*` answer, for owners and invited editors), and the
  editor asks past the browser's kept copies in any case, so a copy kept
  before this release is no longer read and a service that has not been
  updated is covered too.
- **The first pass leaves the inside and the outside of anything already
  marked alone.** On a page that was partly marked, it marked paragraphs
  inside a block of text that was already editable, and a heading or a
  paragraph around a link that was already marked, so one editable part sat
  inside another. It turned a group of blocks into a list although someone
  had marked parts inside those blocks by hand. And it made a list of a row
  of short labels with nothing in them it could mark, whose blocks could then
  be copied and moved but never reworded. Now nothing inside a marked part is
  marked, nothing that holds a marked part is marked, a group is made a list
  only when no part of it is marked and each of its blocks holds something
  the pass marks, and a footer that lies inside `<main>` is passed over once.
  This is the pass `kiln tag`, the dashboard and the editor all use
  (`src/autotag.js`).

### Changed

- **The free trial is seven days in all.** The seven days are Kiln's own,
  counted from the day a site is added, with no card. The checkout now tells
  Lemon Squeezy to skip any trial set on the product there, which used to add
  its own days on top once a card was entered.
- **The plan with hosting is called "Kiln Cloud + hosting".** It was called
  "Fully managed". It is Kiln Cloud with the site served from Kiln's
  Cloudflare account on the customer's own domain. The one-time setup service
  is no longer offered.

## [0.5.0] - 2026-11-11

### Added

- **Kiln Cloud writes to the owner when a free trial is about to end.** Three
  short emails, each sent once to the address on the dashboard account: when a
  site is added (what to do next, and the day the trial ends), two days before
  the trial ends, and when it has ended. A trial needs no card, so nobody else
  could remind the owner, and it used to end in silence. The dashboard asks
  for the address and it can be changed or taken away there. Nothing else is
  ever sent. They go through Cloudflare's own sending service
  (`CUSTOMER_MAIL_FROM`); a worker somebody runs themselves sends none.

### Fixed

- **People & access says where the Google sign-in steps are.** On a sign-in
  service somebody runs themselves, with Google sign-in not yet set up, the
  dialog named two settings and pointed at "the README". It now says in plain
  words to add Google sign-in to the sign-in service and names the guide,
  `docs/google-sign-in.md`.
- **An editable part keeps the shape the site gave it.** The editor put square
  4px corners on every editable part, which squared a site's round buttons and
  pills, and added padding while a part was typed in, which made a button
  shrink and a heading jump. It now draws its outline and changes nothing
  else. On a phone, a block's small controls button lets the words under it
  show through until it is pressed.
- **Signing in with GitHub no longer fails on the first try.** GitHub can take
  a second or two before a token it has just issued is accepted, and the
  dashboard asked "who is this?" at once: three sign-ins in four ended on a
  line of JSON. A site owner could be told their own site was not theirs for
  the same reason. Both now ask again for a moment, and a dashboard sign-in
  that still does not finish goes back to the dashboard, which says so.

### Security

- **A site owner’s GitHub sign-in stays on Kiln’s sign-in service.** Until now
  the owner’s browser was handed a GitHub key when they signed in, and any
  script on their site (a widget, or code someone slipped in) could read it and
  use it on every repository that person can change. Now the service keeps the
  key and the browser holds only a sign-in that works through the service, from
  that one site, on that one repository. The service renews the key itself, and
  a sign-in GitHub no longer accepts ends with the usual “sign in again”. Owners
  who are signed in the old way are moved over on their next page load, without
  signing in again. Sites still on older editor files keep working the old way
  until they update them.
- **The site owner’s browser no longer holds a GitHub sign-in.** After signing
  in with GitHub, the browser keeps only a session for this one site
  (`kiln_admin = { session, login, repo, exp }`), and every change, History,
  People & access and every other tool asks through Kiln’s sign-in service,
  as an invited editor’s browser always has. A script on the site can no
  longer read a key that works on the owner’s other repositories. An owner
  signed in the old way is moved over on the next page, without signing in
  again, and Sign out now ends the session on the service too. With a sign-in
  service that has not been updated, the editor carries on the old way.
- **A limit to parts of a page is kept by Kiln’s sign-in service, not only by
  the editing screen.** An editor limited to some parts of a page could change
  any part of it by sending a save straight to the service. Now every save is
  compared with the page as it is: a change outside the editor’s parts is
  refused, and the refusal names the part. This holds for a single save,
  pictures saved with a page, scheduled changes (when made and again when they
  go out) and putting a page back to an older version. Such an editor cannot add
  pages, copy them, or change page settings, the menu or the theme. Editors
  without a limit to parts work as before.
- The content filter library (DOMPurify) is 3.4.17. Versions up to 3.4.16
  carry published advisories, one about cleaning a part of the page in place,
  which is how the editor uses it. The weekly advisory check on GitHub had
  been failing on it since 2026-10-26. The build tools are current too.

### Fixed

- **Paying leaves nobody stranded.** After the payment page a customer is sent
  back to the dashboard, which says thank you and waits for the confirmation.
  Before, they were left on Lemon Squeezy's own page.
- **A checkout offers one plan**: the one the site was added with. The plan on
  record follows the plan that is paid for, and the operator is told when the
  two differed.
- **A site whose free trial or plan has ended says so.** The sign-in page used
  to read "Origin not allowed … ALLOWED_ORIGINS", and the editor "Editing could
  not start just now". Both now say the trial or plan has ended, that the site
  is untouched, and that the owner subscribes in the dashboard. An address
  nobody has added says to add it, with exactly that address. Only someone
  who runs the worker themselves is told about `ALLOWED_ORIGINS`.
- **Undo, Redo and "Drop" bring back a list that holds a link opening in a
  new tab.** The check made before a part is put back on the page (added
  2026-10-22) asked whether DOMPurify's default profile would take anything
  out of it, and the default takes out `target`. So on any list with such a
  link, the public demo's products among them, a removed block never came
  back and Undo said "Undone". The harmless attributes are let through for
  that check, scripts and handlers are judged as before, and Undo and Redo
  now say so if a part could not be put back.
- **Lists and headings only go where they fit.** In a single paragraph or a
  heading, the list buttons and the Style menu say why they cannot be used
  there, where they used to save markup that broke the page. In a rich area a
  new list no longer lands inside the paragraph it came from.
- A new list keeps the cursor where it was.
- A link typed as `example.com` goes to `https://example.com`, and an email
  address becomes a `mailto:` link. A file name such as `about.html` is left
  as typed.
- **A replaced picture asks for its own description**, starting from the old
  one's words. Before, the old description stayed on the new picture.
- **A photo in a gallery made with Kiln can be replaced and described.** It
  had no marker of its own, so a press on it did nothing useful.
- **A press on a picture that cannot be changed here stays on the page** and
  says why. The link around it, often a whole card that opens another site in
  a new tab, is held back. Ctrl or ⌘ and a click still follows it.
- Words typed in a box that is still open survive a reload or a closed tab,
  and are offered back. That holds for a box inside a list too.
- **History reaches every version.** It listed the newest 20 publishes of a
  page and stopped. "Show older versions" loads 20 more each time, down to
  the first, and an older version is brought back like a newer one. A
  section's own history does the same.
- The Kiln button can no longer end up over the site's header. It was measured
  while hidden, which saved a position in the top-left corner.
- On a phone, a block's open control bar stays inside its block. In a card
  laid out top to bottom it grew to the card's full height and caught taps
  meant for the next card.
- `rescue`: a file that was not copied keeps working from its old address, the
  report lists what was left behind and warns that it disappears when the old
  site is switched off, and `http`, `https` and `www.` forms of one host are
  one site. The limits are 20 MB a file and 250 MB a run.
- `doctor` with no terminal and no `--site` stops at once and says which
  option to pass, where it used to wait forever.
- `tag` names only the pages it changed in its advice on undoing.
- The end-to-end test looks again before calling its clean-up a failure:
  GitHub can answer a read with the old state for a moment after a write.

### Changed

- **Pages built from content files (Astro sites) work with a keyboard alone
  too.** Their texts, formatted texts and pictures are in the Tab order with
  the same ring and names as on an HTML site, Enter or Space opens one, Tab
  goes on to its toolbar and then to the next part, and Esc leaves it with
  the keyboard still on it. A part that can't be changed here is reached as
  well and says why, in the words a click shows. Each entry's button and "Add
  an entry" are named buttons. Nothing added for the keyboard is written to a
  content file.
- **The first-visit guide is read out and works from the keyboard.** A screen
  reader hears each tip and the last card as they appear, without the
  keyboard being moved from where the person is typing; the page behind
  stays in reach. "Skip the guide" is a named button in the Tab order, and
  Esc on the guide skips it. Someone who has pressed Tab is told "Press Enter
  on this and type." instead of "Click this and type."; a click or tap brings
  the pointer wording back.
- **The editor can be used with a keyboard alone**, and a screen reader can
  name what it reaches. Every editable part is in the Tab order, Enter opens
  it, Esc leaves it, the toolbars and their buttons have names, and every
  dialog is named by its heading and holds the keyboard while it is open.
  None of what the editor adds for this is published.
- The dashboard says where each site stands in a sentence: the days left in
  the free trial, when editing ends after a cancellation or a failed payment,
  and what turns it back on. Its refusals are full sentences.
- No screen says "alt text": a picture has a description.
- People & access says two things an owner should know where the choice is
  made: a limit to parts of a page is kept only by the editing screen, and
  members-only pages can be read by every invited editor.
- The setup tool's closing steps say to add the site, when the 7 free days
  start, and that no card is needed.
- `new` writes a README into the new site: what the example is, how to look
  at it, how to put it online, and what to change first.
- `--help` lists every `rescue` option.

### Security

- **A sign-in is handed only to an address that belongs to the site it is
  for.** Any Kiln Cloud trial puts its address on the trusted list, and the
  owner's GitHub sign-in and an invited editor's Google sign-in were sent to
  whatever trusted address the link named. A link through auth.kilncms.com
  could therefore carry a site owner's GitHub access, or an editor's session
  for another site, to a stranger's trial address. Now an address registered
  in Kiln Cloud (or mapped by hand) serves its own repository only: a Google
  sign-in for another repository is refused, and a GitHub sign-in is handed
  over only if the person can change that address's repository. Found in the
  2026-10-22 security review; proven by tests that fail on the old code.
- A scheduled publish no longer goes out once its author is made suggest-only
  or comment-only, or loses the scheduling grant.
- An editor session used from outside a browser can no longer publish once
  the site's Cloud plan has ended.
- A scheduled page publish checks its branch name, as a content file's did.
- An unexpected server error no longer returns its internal message.
- **Members pages cannot be reached through an encoded address.** Cloudflare
  Pages decides whether a function runs from the address as written, then
  decodes it to find the file, so `/%6Dembers/` skipped the members gate and
  was served the page (confirmed on kiln-demo.pages.dev, fixed and re-checked
  there). Sites get `functions/_middleware.js`, which sends an encoded address
  into the members area to its plain form, and `_routes.json`, which routes
  only members addresses and addresses with a `%` to functions. `kiln update`
  installs both where it refreshes a members gate.
- **A draft or an earlier version can no longer run code in the owner's
  browser.** The content guard read the inside of `noscript`, `textarea`,
  `xmp`, `noembed`, `noframes`, `title` and `plaintext` as text, so an
  invited editor's draft could hide markup there, which the editor then put
  into the page as markup on "Resume draft". The guard now checks what those
  elements hold as markup, and the editor brings a part back from a draft or
  History only when DOMPurify would remove nothing from it (a refused part is
  named in the status line).
- **"Publish it now" on a draft no longer writes the saved copy of the whole
  page over the live one**, which lost anything published since the draft was
  saved. It stages the draft's parts and opens the publish sheet.
- The server's content guard treats SVG animation elements (`set`, `animate`,
  `animateMotion`, `animateTransform`) as risky: an invited editor cannot add
  one, since it can rewrite a link's address after the page loads; an owner's
  existing ones survive edits elsewhere on the page.

### Fixed

- **After Remove, a site's API tokens and scheduled publishes stay stopped.**
  A removed site left no row, which read as "never on Kiln Cloud", so both
  started working again. Remove now leaves a `cloudgone:` marker (backed up;
  cleared if the site is added again).
- **A former subscriber can subscribe again.** A site whose cancelled
  subscription has run out gets a new checkout; one still paid up is told to
  resume it under Manage billing, which the dashboard now shows for it.
- **When a Cloud plan ends, members already signed in lose access** within
  about five minutes, as editing, tokens and schedules already stopped.
- **Fully managed setup no longer cuts off a domain's existing email.**
  `scripts/managed-onboard.mjs` refuses to turn on forwarding when the domain
  already has mail servers, unless `--replace-mail` is given, and turns off
  Cloudflare's Email Obfuscation, which rewrote pages so Live ✓ never matched.

### Changed

- **When a Kiln Cloud plan ends, a site's API tokens and scheduled publishes
  stop with its editing.** A token is answered `403` with `code: "plan_ended"`
  and a sentence saying why; it is kept, and works again once the plan is
  renewed. A scheduled publish that falls due is held, not published and not
  deleted: renewed within its 14-day expiry, it goes out on the next run. A
  repository with no Cloud site (a self-hosted worker, or a site listed by
  hand) is never affected, and neither is any site while the database cannot
  be read.
- The production worker no longer accepts `localhost` origins.

### Added

- **`kiln rescue` reads WordPress sitemap indexes** (`sitemap.xml`,
  `sitemap_index.xml`, `wp-sitemap.xml`), takes `--max-asset-mb` and
  `--max-total-mb`, strips WordPress head links (pingback, RSD, wlwmanifest,
  shortlink, REST, oEmbed and feed discovery), and ends every report with
  **What freezing cost**: the forms, search boxes, comment threads and
  sign-in links that stopped working, page by page. (Released as
  prod-2026-10-22.)
- **The worker mails the operator** on a new site, an applied billing change
  and trials that expire unpaid (production `NOTIFY` send_email binding,
  `NOTIFY_TO` secret). (Released as prod-2026-10-22.)

- **Formatted text on a site Astro builds.** An entry's body, formatted or
  not, is edited on the page with the same toolbar as a plain HTML site: bold,
  italic, links, lists (nested too), headings, quotes, line breaks. The editor
  reads the entry's Markdown (`POST /source/read`), matches each block on the
  page to its block in the file by what it says, and writes back only what
  changed, in the file's own style: a block nobody touched keeps every byte, a
  changed word rewrites that word, and a reference link, a hard break or a
  wrapped line stays as the file wrote it. Pictures in the text go back as the
  file wrote them (Astro shows its optimised copies at other addresses). A
  table, a code block, raw HTML, and in MDX a component or an expression, stay
  as they render, take no typing and say why when clicked. MDX prose is
  editable; the worker takes an MDX edit only when every import, export,
  component and expression is as it was, with none added. A field stamped
  `{ type: 'markdown' }` is edited the same way, and a YAML block (`|`) stays a
  block. A text that no longer says what the file says (someone changed it
  since the page was built) is not offered until the site has rebuilt. Needs a
  worker whose `/healthz` says `sourceMarkdown`; with an older one a formatted
  text stays read-only, as before.
- **TOML front matter** (`+++`) is read and written like YAML: comments, quoting
  and key order stay. JSON front matter and data files are read and written the
  same way (`src/adapters/json-splice.js`), for the generators to come.
- **Markdown keeps its markup and adds none.** A change to a Markdown body or
  field may keep the scripts, frames and embeds the field already holds (an
  owner's video embed survives an edit to another paragraph) and may add none,
  including a link or a picture whose address would run code (`javascript:`
  and the like), which the old check could not see in Markdown.
- **Pictures and link addresses on a site Astro builds.** A picture stamped
  `kilnSource(entry, 'cover', { type: 'image', alt: 'coverAlt' })` is replaced
  from the device and described from its toolbar. The picture is made
  web-sized (WebP, or JPEG where the browser cannot write WebP), checked
  against the upload limits, put in the folder the field's picture is already
  in (beside the entry for a path `image()` checks, under `public/` for an
  address), committed before the entry, and named in the field in the file's
  own style. A picture inside an entry's text is replaced the same way and only
  its line changes. A link's address (`opts.href`, or `{ type: 'url' }` on an
  `<a>`) is typed in the toolbar beside its words. The worker writes a picture
  path only when the picture is in the repository, and refuses a new picture in
  Markdown that is not there (`/healthz` says `sourceMedia`; with an older
  worker these stay read-only).
- **Entries on a site Astro builds.** `kilnEntry(entry)` marks a card or an
  entry's article, and the editor gives it an Entry button: make it a draft or
  put it on the site, put a draft on the site later with the worker's
  scheduler, move it up or down by the collection's order field, copy it, see
  its History, remove it (asked first in the editor's own box; a commit that
  History undoes). **New post or page** adds an entry from the collection's
  schema: the box asks for the title and each required field, the file is named
  from the title and never written over. **Entries & drafts** lists a
  collection with its drafts first. Drafts follow `draft: true`, or the field
  `kiln-config.js` names (`draftField`, `draftValue`). New worker routes:
  `/source/create`, `/source/remove`, `/source/fields`, `/source/history`, and
  `/schedule` with `source` edits; `/healthz` says `sourceEntries`.
- **History and Page settings on a generated page.** History lists the
  versions of the page's entry file with a preview and **Go back to this**, and
  the entries removed from the page's collections with **Bring it back**. Page
  settings changes the entry's title, description and social picture in its
  front matter. **Schedule for later…** takes staged content-file edits.
- **A field an entry does not have yet** can be added by an edit that asks for
  it (`add: true`), in YAML, TOML or JSON front matter: a draft mark, an
  order, a description.
- **The site's own schema, before the build.** `kiln()` in `astro.config.mjs`
  publishes the collections' schemas at `/kiln-schema.json` at the end of each
  build, from what Astro writes in `.astro/collections/`. The editor reads it
  and refuses, with a sentence, a value the next build would reject (too long,
  not a full web address where the schema wants one, empty where it is
  required, not one of an enum's words). References made by the helpers carry
  the entry's collection (`?c=posts`).

- **The release runs the end-to-end tests itself.** With the two test
  repositories named (`KILN_E2E_REPO`, `KILN_E2E_SOURCE_REPO`),
  `npm run deploy:test` runs both tests on staging after the deploy, and
  `npm run deploy:prod` runs them on staging again before production is
  touched. Without them the output says the tests did not run. The migrations
  step is asked once more when Cloudflare refuses it the first time.
- **`kiln update --worker`** — for self-hosters. Brings the worker the setup
  wizard made (`kiln-worker/`) up to the current version: it lists the files
  that differ, asks, replaces them, adds any dependency the worker now needs,
  and asks again before running `npx wrangler deploy`. After a deploy it reads
  the version back from the worker. `wrangler.toml`, secrets and stored data
  are never touched. Until now the only way was to copy the files by hand.

- **`kiln rescue --render`** — freezes a site that is drawn by JavaScript (what
  Lovable, v0 and Bolt usually build) into HTML that Kiln can edit. Each page is
  opened in a browser already on the machine (Chrome, Edge, Brave, Chromium; or
  `--browser <path>`), left to finish, scrolled to the end so lazy pictures
  load, and saved as it looks. Pages are found from the links on screen,
  `sitemap.xml` and the routes the app moves to. The app's scripts are removed,
  styles that existed only in memory are written into the page, and
  `RESCUE-REPORT.md` lists what stopped working: every form, every control
  that needed script, every page that came out differently on a second visit.
  `--menu-shim` adds one small script so the phone menu still opens, and
  `--try` writes a try-out config so the copy can be served and edited at
  once. `playwright-core` is an optional peer, looked up only for `--render`;
  nothing is downloaded. Rescued pages now also carry Kiln's two script tags.
- **Publish sheet** — every Publish control first shows what will change: each
  edit as before and after in the page's own words (text word by word, pictures
  as two thumbnails, added and removed blocks named), a control to drop one
  edit, a one-line note that becomes the commit message, and warnings that do
  not block (a picture with no description, a link that goes nowhere, an empty
  heading). A bottom sheet on phones; Ctrl/Cmd+Enter publishes. Suggest-only
  editors get the same sheet ending in **Send for review**. **Settings →
  Publish without the preview** turns it off in one browser.
- **Undo after publishing** — the confirmation reads "Published. Undo" for ten
  seconds. Undo is one more ordinary commit that puts the page file back
  exactly as it was, written against the file as it stands, and the edits come
  back as unpublished. If someone else has published to the file since, nothing
  is written and History is offered instead.
- **"From this site"** — replacing a picture now offers the pictures the site's
  repository already holds, beside Upload: names, folders and sizes, a search
  box, the pictures on the current page first. Choosing one commits no new
  file. An editor limited to certain folders sees only pictures in them.
- **Help** in the Kiln menu, the top bar and Search, opening the guide for
  whoever is signed in.
- **First-session guide for invited editors** — the demo's three steps (edit a
  heading, publish it, what happened), shown once to an editor who can publish.

- **Source-mode worker endpoints** — the worker can now edit the content files
  a generator-built site is rendered from, not just finished HTML.
  `POST /source/commit` applies typed, per-field edits to a content file
  through a source adapter (Astro first): frontmatter values are spliced
  surgically (comments, quoting, and key order survive byte-identical), each
  edit is validated for its declared type (date, time, url, boolean, number)
  plus a markup guard on every text value, bad edits are skipped individually
  instead of failing the batch, and a concurrent save re-applies your edits
  once on top — the same merge model HTML publishes use. `POST /source/revert`
  restores a file to its content at any commit, the one-click release valve
  when a bad edit breaks the site's build. `POST /source/duplicate` copies an
  entry to the first free `-copy` sibling ("add another event" in v1).
- **`GET /healthz` capability handshake** — now answers
  `{ ok, modes, adapters, version }` so editors can feature-detect source
  support; an old worker (or old editor) degrades gracefully instead of
  erroring.
- **Wizard: "How is this site built?"** — setup now detects generator-built
  repos (Astro, Eleventy, Hugo, Jekyll signals) from the local tree, shows
  what it found ("Found astro.config.mjs and 63 content files"), and asks the
  mode question in plain language. Choosing source mode writes
  `mode: 'source', adapter: 'astro'` into the generated kiln-config.js and
  prints the remaining source-mode steps (install `@kilncms/astro`, verify the
  host auto-deploys, check the build's Node version). Choosing HTML mode over
  committed build output gets the guard warning: edits to `dist/` are erased
  on the next build. Self-hosted workers generated by the wizard now carry
  `src/adapters/` and the `yaml` dependency (added to existing installs on
  re-run) so they can serve source commits.
- **`kiln doctor` source-mode checks** — warns when a repo looks like a
  generator build but the site is in HTML mode (the silent-data-loss trap),
  and in source mode verifies the worker's `/healthz` advertises source
  support — an older worker warns instead of failing.
- **Source-mode editing in the editor** — pages carrying `data-kiln-source`
  provenance are editable in place, exactly like `data-cms` fields: click the
  text, type, Publish. Edits are grouped by content file and committed one
  file at a time ("Saving 3 changes across 2 content files."), with the honest
  §11 publish states — **Saved → Building… → Published ✓ / Build failed ✕** —
  driven by the commit's real status and deployment polls; a failed build gets
  a banner with one-click **Undo this change** per committed file (reverts to
  the commit's parent). Fields show "Where does this come from?"
  (`events/e.md → title`), a worker without source support renders them
  read-only with a lock and tooltip, malformed provenance warns once and locks
  the field, and an element carrying both `data-cms` and `data-kiln-source`
  edits its source (with a console warning). Undo/redo, the modified markers,
  the Publish count, sandbox previewing, and suggest/review gating all treat
  source edits as first-class. HTML-mode sites that resolve a page inside
  committed build output now get the §7.3 blocking explanation instead of
  silently-erased edits.
- **`@kilncms/astro`** (`integrations/astro/`) — provenance helpers for Astro
  sites: `{...kilnSource(entry, 'title')}` / `{...kilnBody(entry)}` stamp
  `data-kiln-source` on rendered fields, one line per field. Helpers never
  throw, and `KILN_DISABLE=1` strips provenance from a build. The `kiln()`
  integration is a documented no-op in v1; automatic stamping and schema
  export land under the same entry point later.
- **A Publish button beside the pencil** — as soon as there is an unpublished
  edit, a labelled button ("Publish 1 edit", "Publish 3 edits") appears with
  Undo and Redo above the pencil, at every screen size. It runs the same
  publish as the menu item, which stays. Publishing while still typing in a
  field now includes that field.
- **Editable fields show themselves** — when editing starts, every editable
  field shows its outline for a moment and fades back. On touch screens a faint
  outline stays, since there is no hover to find fields with.
  `prefers-reduced-motion` gets the outlines without the fade.
- **A first-run guide in the demo** (sandbox mode only, once per browser,
  skippable) — points at the first heading ("Click this and type."), then at
  Publish ("Now publish it."), then shows a card titled "That was a Git commit"
  with the text before and after and the commit message a real site would get.
- **Keyboard support for the pencil menu** — Enter or Space opens and closes
  it, the arrow keys move through its items, Escape closes it and returns
  focus to the pencil.
- **`templates/_headers`** — new sites get a small `_headers` file from the
  wizard: `X-Content-Type-Options: nosniff`, a referrer policy,
  `frame-ancestors 'self'` (so another site cannot frame the editor) and HSTS.
  An existing `_headers` is never touched. No script-restricting
  Content-Security-Policy is shipped; `docs/for-site-owners.md` explains how to
  add one and what Kiln needs allowed.
- **`scripts/ui-check.mjs`** — a browser check of the first minute of editing
  against a locally served sandbox site, at three screen sizes: Publish is
  visible after one edit, nothing of the editor covers another part of it, the
  page never scrolls sideways. Needs Playwright (`PLAYWRIGHT_DIR`); not part of
  `npm test`.
- **Member sign-ins can be ended** — removing a member, or changing their
  entry, now ends a sign-in they already hold. The members gate asks the
  worker (`POST /members/check`) at most every five minutes whether each
  signed-in member is still on the list; if the worker cannot be reached the
  last answer stands for up to an hour, then the gate closes. Sites set up
  earlier get the new gate with `kiln update` (their worker must be current
  first: `/healthz` reports `memberSessions`), and their members sign in once
  more. `kiln doctor` fails on a site that still has the old gate.
- **A release path** — `npm run deploy:prod` is now `scripts/release.mjs`, the
  only way to production. It refuses, with one sentence saying what to do,
  unless the commit is on `main`, pushed, green in CI, matches `dist/`, and is
  already running on staging; then it applies database migrations, tags
  `prod-YYYY-MM-DD`, deploys, and checks. `--dry-run` changes nothing.
- **Version reporting** — `/healthz` adds `build` (the commit the worker was
  deployed from). `kiln doctor` prints site bundle, worker and latest release
  on one line. `KILN_BUILD_VERSION` fixes the build stamp, so a release
  deploys the bytes it built.
- **Database migrations** — the Kiln Cloud schema lives in
  `worker/migrations/` and is applied with `wrangler d1 migrations apply`.
- **The setup wizard adds the two script tags** — it lists the pages that do
  not load the editor and offers to add the tags before `</body>`. A page that
  already loads `kiln.js` is never touched and a second run changes nothing.
  `kiln doctor` fails when the home page does not load `kiln.js`.
- **`kiln --help`** — one line per command, the options each takes, and the
  five words a newcomer meets. `--help` with a command runs nothing; an unknown
  command prints the help and exits 2; an option a command does not have is
  refused by name; `--version` prints one line.
- **`/healthz?deep=1`** — asks KV, the database and GitHub, and answers 503
  naming the part that failed. A plain `/healthz` is unchanged.
- **Backups** — `scripts/backup-cloud.mjs` copies the Kiln Cloud database and
  the KV keys that cannot be recreated into one owner-only archive outside the
  repository (14 kept); `scripts/restore-kv.mjs` puts KV back and refuses
  production without `--i-mean-production`. A launchd template runs it nightly.
- **`worker/wrangler.example.toml`** — a complete configuration for a
  self-hosted worker, with the three values to change marked.
- **CI on every push** — tests on Node 20 and 22, a rebuild that fails when
  `dist/` does not match the sources, the worker bundled in every
  configuration, `npm audit`, and a markdown link check. A monitor workflow
  checks the production worker and the demo sites every 30 minutes.
- **`docs/PUBLISHING.md`** — the three npm packages are one command from
  publishable; nothing is published yet.

### Changed

- **A repository is its GitHub id, not its name.** The worker now records the
  id of every repository it meets. When a repository is renamed or moved to
  another account and the site's config is corrected, the people list and a
  Kiln Cloud registration move to the new name the first time anyone uses it;
  until then a site that still has the old name keeps working. If the old name
  later answers as a different repository, that repository gets none of the
  people stored for the first one: owner requests under the name are refused
  with the reason. Member sign-in compares repositories by id, so an origin
  registered under the new name accepts a site whose config has the old one.
  `kiln doctor` asks the worker and fails on a rename (private repositories
  included) and on a name that changed hands. Backups include the new records.
- **Everything a site stores follows a renamed repository.** Not the people
  list alone: comment threads, suggestions, scheduled posts, API tokens and
  members' sign-ins move to the new name too, the first time anyone uses it.
  A large site is moved in steps (about a dozen threads a request, about a
  hundred every five minutes by the cron) and nothing is hidden or counted
  twice meanwhile. Editors sign in once more; members stay signed in. A site
  that still has the old name keeps reading and writing the same things. A
  post scheduled before the rename is published once, to the repository it
  was made for. If the old name later answers as a different repository, that
  repository gets none of it: comments, suggestions, schedules and tokens are
  held under the name exactly as the people list was. `kiln doctor` says that
  changing `repo` is safe and what follows. A repository followed by the
  release before this one has the rest follow on its next request.
- **"Latest" means released, everywhere.** The editor's "a newer Kiln editor is
  available" notice now reads the build stamp on the `release` branch, which
  each production release moves, as `kiln doctor` already did. Work on `main`
  that has not been released is no longer offered as an update. The guides and
  every message the tool prints now say `npx github:kilncms/kiln#release`, so
  the tool that is fetched is the released one too.

- **The "Make things editable" grant now does something** — its two tools were
  drawn for the owner only. An editor granted it in People & access sees them
  (not a suggest-only editor or a reviewer, and not on a page outside their
  folders).
- **"+ Add section" dividers on phones** — only the two around the section
  last touched are shown, and at every size a divider hides while it is under
  the Undo, Redo and Publish row, the pencil or the demo banner.
- **`kiln rescue`** follows the first page to the site's real address (a
  builder's subdomain that forwards to the owner's domain), names an error
  page that was answered as a normal one, and `--max-pages 6` (with a space)
  is now read as 6.
- A picture's description is part of what Undo restores.

- **Invited editors can upload a fixed list of file types** — pictures (JPG,
  PNG, GIF, WebP, AVIF, ICO), PDF, Word / Excel / PowerPoint and OpenDocument
  files, fonts, audio and video, up to 15 MB each, and the file's first bytes
  must match its name. Everything else is refused with a plain message, in the
  editor when the file is picked and by the worker on every write path. SVG is
  refused outright. The owner, who commits with a GitHub sign-in, is not
  affected.
- **`.xhtml` pages are no longer editable by invited editors or API tokens** —
  they are parsed as XML, where the HTML content guard cannot vouch for them.
- **Scheduled edits and suggestions from editors are for HTML pages only.**
- **Comments follow an editor's page scope** — an editor limited to some pages
  reads, counts, posts and resolves comment threads on those pages only.
- **`kiln doctor` fails on a renamed or transferred repo** — it used to warn
  and still report "healthy". It also no longer reports Google sign-in as
  configured when the worker does not answer.
- **On phones a block's controls open from one "more" button** per block,
  instead of five buttons on every card.
- **The status line wraps** instead of cutting a long message off, and on a
  phone it leaves after four seconds or on a tap.
- Editor bundle grows to ~484 KB raw / ~146 KB gzip (still loaded only after
  sign-in; the visitor shim is unchanged at ~3 KB gzip).
- **`worker/wrangler.toml`** — production moved under `[env.production]`. The
  top level is a local-development configuration with placeholder ids, so
  `npx wrangler deploy` with no `--env` cannot reach production.
  **Self-hosters who edit this file by hand:** set `name`, the KV id and
  `ALLOWED_ORIGINS` at the top and delete the D1 block; there is no route
  block to delete any more. Sites set up with the wizard are not affected.
- **Bundle propagation is two steps** — `npm run propagate` updates the
  canary (the demo) only. Customer sites are a second, explicit
  `npm run propagate -- --customers`, refused unless the canary's live
  `kiln.js` carries the new build. The run stops at the first failure, sends
  only a released build, never publishes a checkout's own unpushed commits,
  and prints the revert command for every commit it pushes. It is no longer
  part of `deploy:prod`; `deploy:worker` is removed.
- **Kiln Cloud: cancelling keeps editing until the paid period ends** — a
  cancelled subscription used to switch editing off at once. The site now
  edits until the end of the period already paid for. After a failed charge
  (or paused billing) editing continues for 7 days while the card is retried.
  Only an expired subscription ends access outright.
- **Kiln Cloud: removing a site cancels its subscription** — in the same
  request, before the site is removed. If the cancellation cannot be
  confirmed, the site is kept and the answer says to cancel in Manage billing.
- **Tool grants are enforced by the worker** — an editor without the Theme
  grant cannot write a stylesheet, without New post cannot add a page to a
  published branch, without Drafts cannot write to `kiln-drafts`, without
  Schedule cannot schedule, and without Comments cannot comment (a review
  seat still can). These were hidden buttons before; a refused write answers
  403 with `code: "grant_required"`.
- **Presence writes** — an open editor wrote to KV every 30 seconds, enough to
  use up a free Cloudflare account's 1,000 daily writes in one working day and
  stop sign-in. It now writes on arrival, on a page change and every five
  minutes. Someone who leaves is listed for up to six and a half minutes.
- **`scripts/e2e.mjs`** — runs against the staging worker and a marked test
  repository, as invited editors, and puts the repository back as it found
  it. It no longer touches the public demo or the production worker.
- **dompurify 3.4.16** (from 3.4.9, inside the range of published
  advisories), now listed under `dependencies`. wrangler 4.147.

### Fixed

- **On an iPhone a tap elsewhere now folds a block's open control bar away.**
  Safari makes no click for a tap on plain words or empty space, so the bar
  stayed open until a button or a field was tapped. A finger put down and
  lifted in the same place now counts wherever it lands; a swipe does not.
- **On a phone the editor's controls are one row.** Undo and Redo (as icons,
  named for screen readers), Publish and the Kiln button sit side by side at the
  bottom, where they used to be two floating rows over the bottom of the page.
- **Which editor each site runs.** The editor says its build with its presence
  ping; the worker keeps it per repository (`ebuild:<repo>`, written when it
  changes or once a day) and the operator's overview (`/admin/cloud/overview`)
  carries `editor_build` and `editor_seen` for each site.
- **Security headers for sites set up before Kiln wrote them.** `kiln update`
  on a site with no `_headers` file offers Kiln's (asked first); a site's own
  file is never touched.
- **A written procedure for deleting what Kiln keeps**
  ([docs/deleting-data.md](docs/deleting-data.md)): what the worker stores about
  people and sites, what deletes each part, and the steps for an invited person
  and for a whole account.
- **On an Eleventy, Hugo or Jekyll site nothing suggests a source mode that
  does not exist for it.** The editor's "This page is build output" box, the
  setup wizard and `kiln doctor` say that Kiln can't edit that generator's
  content files yet (Astro is the one it edits) and what HTML mode does there,
  instead of telling the owner to switch to source mode.
- `kiln update` on an Astro site whose `src/lib/kiln-astro.mjs` is an older
  copy of Kiln's helper says so and offers the newer one (asked first; a file
  that is not Kiln's is left alone).
- A formatted text from a content file, saved in the browser and brought back
  after a reload, is published as Markdown again (it was sent as plain words),
  and a picture put in it or in a picture field comes back with its file.
- **Undo could leave what it restored invisible, and a publish wrote one
  visit's state into the page file.** The editor copied each field's markup as
  it started, while the site was still animating in. On a site whose headline
  slides in, Undo put back the start of the slide, which cannot be seen, and so
  did "Drop" in the publish sheet and History's "Undo this change" in try-out
  mode, which then published it. A field's HTML was also read off the live
  page, so a publish wrote whatever the site's scripts had put there: an
  animation library's `opacity` and `transform` on a headline's lines, the
  class a fade-in adds to a paragraph.
  - What Undo goes back to is taken when the person begins to change a part (a
    press on it, its toolbar opening, a press on one of a list's buttons), for
    as long as no change to it is waiting. A link's address and a picture's
    address, description and size have a baseline the same way, so a picture
    a lazy loader has put in place is the one Undo returns to.
  - A field is published as the page's file would hold it. An element the file
    has inside the field keeps the file's `class` and `style`, plus what the
    person changed while editing; what a script added is not written, and a
    class or style the file has is not lost when a script takes it off. The
    same holds inside the fields of a list's blocks, and for the size a
    picture is dragged to.
  - Undo, Redo, Esc, "Drop", History's two ways back, a draft and "Pick up
    where you left off?" no longer write a field with `innerHTML`. The
    elements that are there stay, with whatever the site's scripts are doing
    to them; one that was typed away comes back as itself; a new one is given
    what the scripts gave another of its kind. A part that fades in on scroll
    still does after a draft is put back on it.
  - A field counts as unchanged when it reads as its baseline does, so an
    animation that moved on while the field was open is not an edit.
  - Undo of a link's new address, or of a picture's new size, puts the old one
    back on the page; it used to leave the new one there with nothing staged.
  - Try-out mode: a demo stored by the editor that had the fault is mended once
    per page as it opens, so a headline that was stored invisible shows again.
  Not covered: words a script splits into pieces of its own inside a field, a
  class or style a script first sets on an element while it is being edited,
  and the address of an editable picture that a lazy loader also changes.
  Those are published as they are on the page, as before.
- **The publish sheet hid a change, and the number on Publish did not follow
  what was done.** A price changed in a list, then an item added to the same
  list: the sheet said only "Added", and the button stayed at "Publish 2
  edits" through an add, a move and a removal. Every change to a list is named
  now: each item added and removed, a change of order, and each item that was
  changed, by its name, with its words (or its picture) before and after. The
  number on every Publish control, the sheet's title and the menu's badge is
  the number of things the sheet lists.
- **A tap on a copy of an editable part did nothing a person could read.** A
  page often shows one thing twice and only one of the two was marked as
  editable. Where the editor can tell (the same words inside a link to the
  same address as one editable part, or words only one editable part has), a
  click on the unmarked copy says "This copy can't be changed here. The same
  words can, in Products." with **Show me**, and its link is not followed
  (Ctrl or ⌘ and a click still follows it). A picture or a line nobody marked,
  inside a block whose other parts are editable, says so. Nothing is made
  editable that was not, and a link in a `nav`, `header` or `footer` is never
  taken over.
- **The menu, the search panel and the toolbars were see-through** where a
  browser does not draw the blur behind them: the page's own words showed
  sharply through. Their background is solid enough to read on its own.
- **A photograph was stored as PNG by a browser that cannot write WebP**
  (Safari), ten times the size it should be, under a `.webp` name. Such a
  browser writes JPEG now, or PNG for a picture with see-through parts, and the
  file is named for what it is. In try-out mode this is why a normal photo
  would not publish on a phone ("This browser has no room left for the demo").
  The demo also no longer keeps a second, full-size copy of each picture in the
  browser, refuses a picture larger than 1 MB after it is made web-sized with
  its size and the limit, before anything is kept, and "no room" points at
  dropping a picture before "Start over". Undo or Drop of a new picture frees
  the full-size original it brought with it.
- **Undo after removing a list item ran the page to the middle of the list**,
  screens away from the item that had come back. Undo and Redo show the block
  that came back and move the page only as far as it takes to see it.
- **"Removed. Undo" could vanish after a second or two.** In try-out mode the
  first status line's timer was lost while the editor started and went off on
  whatever line was showing four seconds into the visit; and after a publish
  the return of "Signed in as…" replaced a newer line. The line has its ten
  seconds, the same as "Published. Undo".
- **"Start over" and "Delete draft" acted at once.** Each asks first, in the
  editor's own dialog, and says what would be lost.
- **Small things.** "Add event" and "Add person" pressed with an empty form
  say what is missing. Advice about keys ("Esc cancels", the hints under
  Search & jump, "hover for the menu") is shown only where there is a
  keyboard, and choosing a place for a new section has a Cancel button. Search
  & jump searches all of a part's words, not its first 42 characters, shows
  the words around what it found and goes to the item that holds them; lists
  the pages this page links to where there is no repository to list (try-out
  mode); finds words on the page that are in no editable part and says they
  are not editable; and no longer lists a part because its name happens to
  contain the typed letters in order. "Schedule these 1 edit" reads "Schedule
  this edit". A note typed under "What changed?" survives a try-out publish
  that did not fit. The demo calls its visitor "You", not "You · editor". On a
  phone the line of words sits below the site's own header, and at the top of
  the page below its banner, not on the logo. An events list or gallery added
  from the menu has its heading in the site's own heading type and each event
  set apart (on a site with no styles of its own for `.kiln-event`; the
  section is marked `kiln-plain`). People & access says what it means in an
  owner's words, its help text is larger, and the AI assist box is not offered
  when the worker says the site has no AI key (`aiConfigured: false` from
  `/admin/people`; a worker that says nothing leaves the box as it was).
- **The worker says whether it has an AI key.** `GET /admin/people` now
  answers `aiConfigured` beside `googleConfigured`, so People & access does not
  offer "AI assist" on a worker with no `AI_API_KEY`. The key itself is never
  sent. Self-hosters get it with `kiln update --worker`.
- **On a site a generator builds, nothing is written over unasked and nothing
  is offered that cannot be done** (source mode):
  - A field someone else changed since the page was built was written over
    without a question: the owner renames an event, an editor whose page still
    shows the old name publishes another, and the owner's is gone. An edit now
    says what its field showed when the page was read, the worker leaves that
    one edit out when the content file no longer says that, and the editor asks
    **Someone else changed this**, showing Theirs and Yours, with **Keep
    theirs** and **Use mine**. The other edits of the same publish are saved.
    An editor from before this sends nothing about what it read and is saved
    as before; this editor against a worker from before this is saved without
    the question, as before. `/healthz` says `sourceWas: true`.
  - A `url` field took any words ("Get tickets" was saved as an address). It
    takes a web address (`http:`, `https:`), `mailto:`, `tel:`, or a place on
    the site (`/about`, `./about`, `#top`), and the editor says so when the
    field is left.
  - An edited value lost the quotes its line had: `start: '18:00'` became
    `start: 18:30`, which a YAML 1.1 reader takes for the number 1110. A quoted
    line stays quoted, in its own quotes, and on an unquoted line a time and
    any text a reader could take for something else (yes, no, on, off, a
    number with a leading zero, a date) is quoted. Text beginning with `#` was
    written unquoted, which made it a comment and the field empty; it is
    quoted. Inside a bracketed list a value with a comma is quoted.
  - Saving an entry's text removed the blank line after the frontmatter. The
    file stays as it was around the text.
  - Search & jump listed `/public/kiln.html`, the sign-in page under an address
    that does not exist, as the site's only page. It lists the site's real
    pages: from the adapter's routes, the links on the pages and the sitemap,
    each checked against the built site before it is listed. "Search site
    text" searches those pages, and "On this page" lists the fields that can
    be edited.
  - A suggest-only editor could type into a field, was offered "Suggest
    changes", and was then told no. Those fields are read-only for them from
    the start and say why. A comment-only editor was told "Click any outlined
    text to edit." with nothing outlined, and Comments on a generated page
    opened, and every comment written there was then refused (a comment is
    filed under the page's file, and such a page has none): Comments is not
    offered there.
    The first line each person reads says what they can do on that page.
- **A comment-only editor saw a greyed Publish** at the top of the menu, on any
  site, and a "This page" heading over nothing. Neither is shown.
- **On a phone, three bars lay on the status line**: the failed-build banner,
  the box that lists what was not saved, and the bar a History preview shows,
  which was a narrow box over the site's own header. They share one column,
  above the pencil and its buttons, as wide as the screen. The History bar
  read "Keep — then Publish"; it says "Nothing is live yet. Keep it, then
  press Publish.", with Cancel and Keep.
- **The first tip of a first session lay on the paragraph under the heading.**
  It goes beside the heading's words when there is a paragraph under it and no
  room over it. (On a phone, with a heading as wide as the screen at the very
  top of the page, it is under the heading still.)
- **The last two questions asked in the browser's own box** are the editor's:
  a preview link that could not be copied is shown selected in its dialog, and
  making text editable whose words in the page's file differ from those on
  screen is asked in one dialog that shows both.
- **Editing a page a generator built** (source mode), watched in a browser for
  the first time, as an invited editor on pages Astro built:
  - An entry's text was saved as the plain words on the page, so changing one
    word of a description wrote it back without its bold, its links, its list
    and its paragraphs. A text with formatting is now read-only on the page
    and says why; a text that is one plain paragraph is edited in place, and
    what is typed is saved as words.
  - A number or a yes/no could never be saved (the editor sent words, the
    worker takes a number and true or false). A date, a time, a number or a
    web address of the wrong kind was staged without a word and refused at
    Publish with the reason in a tooltip. The line now says how to write it
    when the field is left, and before that when the page shows the value in
    the site's own way.
  - A link stamped with its address was edited by its label, and the label was
    saved as the address. It is read-only, like a picture. Anything the worker
    would turn away for what it is (the site's own files, a folder this person
    was not given) is read-only before anyone types. A click on a read-only
    part says why in the status line, where a phone can see it.
  - The publish sheet, "Pick up where you left off?" and Copy my text named
    fields by pointer ("/Frontmatter/Title"). They say "Title · Spring fair".
  - What a publish left out is listed with its reason in a box of its own; the
    worker's answers are told as sentences ("file type not editable by this
    adapter" was shown as it came).
  - While the host builds, the line reads "Saved. The site is rebuilding with
    your change…". The first-session guide went back to "Click this and type."
    after a publish; it now ends with a card that says saved, not published. A
    reload during the build showed the old page and said nothing; it shows what
    was saved and goes on watching. After a failed build, "Undo this change"
    left words on the page that were neither saved nor unpublished; they come
    back as an unpublished edit.
  - History listed every commit in the repository as the page's versions, and
    each way back ended in "That version could not be read"; Page settings
    showed an empty form that could not be saved. Both now say that they
    cannot show a generated page yet.
- **A published list carried what the site's own scripts had done to it.** A
  block that had faded in was written to the page file with the class the
  fade-in adds, and a list staged while a filter was on carried the filter's
  `display:none`. A list is now published as the file has each block, plus
  what the editor changed: outside the editable fields every attribute is the
  file's (except a block's tags), and on a field only its link, its picture
  and the picture's description and size are taken from the page. Left as they
  are on the page: elements a script added or removed, and words a script
  changed outside a field.
- **History showed a restore side by side in two frames with the scripts
  off**, where a site that fades its sections in showed them blank. "Undo this
  change" and "Go back to this" now show the result on the page itself, with
  Cancel and Keep, as the demo already did.
- **Four more questions were asked in the browser's own box**: deleting a
  comment thread, deleting a page (two boxes), signing out with edits waiting,
  and the note for declining a suggestion. Each is one dialog of the editor's
  own, whose buttons say what they do. Signing out now also asks when the only
  thing waiting is an edit to a content file, an upload or a section.
- **A block's buttons showed on top of a site's sticky header** while the block
  scrolled under it. They are hidden for as long as any part of them is under
  a bar the site keeps at the top of the screen.
- **Undo in a list could make the whole list invisible.** On a site whose
  blocks fade in as they scroll into view, Undo after removing, adding, moving
  or duplicating a block, or after changing a word in one, left the list on
  the page and out of sight, and so did "Drop" in the publish sheet and
  History's preview. The editor wrote the list's earlier HTML back as new
  elements, which the site's own script had never seen and so never showed.
  A list is now written block by block: a block that is on the page stays the
  element it is, a block that was taken off is the one put back, and a block
  that is new takes the classes the site gave the block it stands in for.
- **A block's buttons followed the link when the block was one.** On a card
  that is a link, pressing Move, Duplicate, Tags or Remove also opened the
  card's address in a new tab.
- **Failures were shown as the text of an exception.** "Draft failed: Cannot
  read properties of null (reading 'request')", "Failed: GitHub 422: Reference
  already exists", "Publish failed — see console". Every such place now says
  what was not done and why, in a sentence. The exception goes to the console.
- **The demo's safety net.** In try-out mode (`sandbox: true`): Save as draft
  failed, and now keeps the draft in the visitor's browser and offers it back;
  an edit that was not published was gone after a reload, and is now offered
  back with "Pick up where you left off?"; "Schedule for later" printed the
  worker's "forbidden", and now says what a real site does; and there was no
  History, where there is now one of this browser's publishes, with "Undo this
  change" and "Go back to this" working. New post or page, Page settings, Site
  menu, Find & replace and People & access are shown in the demo's menu, each
  opening its own dialog and saying what a real site does where it would act.
  The ✨ button says what it is beside the button instead of doing nothing
  visible.
- **A saved draft could take the place of "Pick up where you left off?"**, on a
  real site, when a page had both: the question about the draft opened over the
  other one, and the unpublished edits were lost with the next change. The
  draft is now asked about afterwards. Edits thrown away with "Discard & exit"
  are no longer offered back.
- **Removing a block asked in the browser's own box**, which told people the
  way back was to leave the page. It is immediate, with "Removed. Undo".
- **The link button asked in the browser's own box too.** It opens the
  editor's dialog: one box for the address, "Add link" or, with the cursor in a
  link, "Change link" and "Remove link". Enter submits, Escape cancels, and the
  cursor and the selection come back to the field either way. What an address
  may be is unchanged.
- **The demo lost its one link to Kiln when the card after a first publish
  closed.** Once a visitor has published, the demo's pill carries "Put Kiln on
  my site" whenever that card is not on screen, for as long as the demo's
  state lasts.
- **On a phone the saved draft's four choices** were in one row, with "Resume
  draft" on two lines and, on a small phone, "Later" off the edge. They are two
  to a row, each on one line.
- **Developer names shown to the person editing.** The toolbar, the hover
  hint, Search & jump, the publish sheet and "Pick up where you left off?"
  show a readable name made from the field's name ("Hero headline", "Hero
  picture"; the stored name is the label's title). Search & jump no longer
  matches a scatter of letters ("history" found "hero img"). Theme says "The
  site's colors and type sizes" and names its settings in words, with the
  stylesheet's names as small print for the owner.
- **On a phone** the first tip lay on the page's own buttons, the pencil on
  the last items of the menu, and a block's opened buttons on the next block's
  words; none does now. Choosing "Top bar" in Settings no longer leaves the
  first lines of the page under the bar (laptop too), and a full menu no longer
  runs off a small laptop's screen. The first-session guide's last card puts
  itself away after twenty seconds.

- **An editor whose sign-in the worker had ended was left with an editor that
  did not start, and no way back to the sign-in.** A 401 for the stored
  sign-in (someone taken off People and added back, a repository renamed, a
  session the worker no longer has) went to the console; the sign-in stayed in
  the browser, so `/kiln` sent the person back to the same silent page. The
  editor now drops that sign-in and the page says "Your sign-in to edit this
  site has ended, so please sign in again with Google.", with a button to the
  sign-in that returns to the same page. When the worker says the owner has
  something to correct (`code: "repo_changed"`), the sentence says to ask them
  and shows the worker's message. The owner is told the same way, with GitHub,
  when the token cannot be renewed. It reads only what every worker's answer
  carries, so an older self-hosted worker needs no change.
- **Publish with an ended sign-in said "Publish failed — see console".** A
  dialog now says that nothing was published and that the edits are saved in
  this browser. After **Sign in again** they are back on the page without a
  question, and Publish sends them. What the saved copy cannot hold (parts
  made editable, sections added or removed, or everything when the browser
  cannot save) is said before the person leaves, with **Copy my text**. A 403
  keeps the edits too: it says the sign-in does not allow the change, shows
  the answer's reason and offers the copy. The owner's page is no longer
  reloaded under their edits.
- **No answer, a 5xx or a 429 is not a sign-out.** None of them drops a
  sign-in or an edit. On page load, where the editor used to fail without a
  word, the page says editing could not start and that the person is still
  signed in; at Publish the status line says nothing was lost and to try
  again. GitHub's rate limit, and a token that ran out while the worker could
  not be reached, no longer sign the owner out.
- **Source mode: an unpublished edit to a content file was lost on any
  reload.** The copy of unpublished edits the browser keeps now holds them
  beside page edits, and "Pick up where you left off?" offers them back. An
  ended sign-in at Publish (the worker's `/source/commit` answering 401) gets
  the same dialog as a page edit, where it used to say "unauthorized".
- **An ended sign-in was said only on page load and at Publish.** History and
  going back to a version, naming a version, Save as draft, Schedule and its
  cancel, comments, suggestions, the list of the site's pictures, AI assist,
  page settings, the site menu, a new page, find and replace, Theme, People
  and the undo after a publish each showed a line of their own ("Failed:
  GitHub 401", "Comment failed: unauthorized", "Failed: forbidden") or
  nothing. Each now opens the dialog Publish shows, naming what was not done
  ("Nothing was scheduled."); a 403 says the sign-in does not allow it, with
  the answer's reason; no answer, a 5xx and a 429 say nothing was lost and to
  try again. When the editor finds out by itself (asking who else is editing),
  one line in the status bar says so and offers **Sign in again**. Schedules,
  presence and People answer 403 to someone the worker does not know, so a
  403 from those is checked once against the route that answers 401 on every
  worker: an older self-hosted worker needs no change.
- **What was being typed when a sign-in ended went with the panel it was typed
  in.** The dialog now opens over the panel and gives it back as it was. A
  comment, a reply, the note under "What changed?", the time for a schedule
  and the name for a version are also kept in the browser beside the
  unpublished edits, and are back in their boxes after **Sign in again**: the
  comment where it was pinned, the schedule panel open with the time. For
  boxes that cannot be kept (page settings, the site menu, a new page, find
  and replace) the dialog says they will need typing again and puts **Copy my
  text** first. A new page that did not go through keeps its form.
- **A sign-in that ran out by the browser's own clock left the plain site,
  with no word of why the editor was gone.** The next page now says "Your
  sign-in to edit this site has ended, so please sign in again with Google."
  once, in the same card. The sentence is in the editor's bundle; the script
  every visitor loads grows by 82 bytes (36 gzipped) for the marker.
- **For the owner, People said Google sign-in was not set up once the GitHub
  token was eight hours old**, and schedules, comments and suggestions failed
  until a reload. The editor renewed the token for GitHub but not for the
  worker's own routes. It now renews it for those too and sends the request
  again.
- **The setup wizard told Astro owners to `npm install @kilncms/astro`**, a
  package that is not on npm. It now adds the helper to the project as one
  file, `src/lib/kiln-astro.mjs`, and shows the import to use.
- **On an Astro site the setup wizard put Kiln's files where the build never
  looked.** It wrote `assets/` and `kiln.html` at the top of the repository and
  printed a hint. It now writes the editor, the config (`mode: 'source',
  adapter: 'astro'`), the sign-in page and `_headers` under `public/` (or the
  `publicDir` named in `astro.config`), says so, and offers to add the two
  script tags to each template that closes `<body>`, written with `is:inline`
  so Astro does not try to bundle them. Settings from an earlier run are
  copied across and the old copies are named, not deleted. `kiln doctor` reads
  the config from `public/`, and `kiln update` refreshes the editor there
  (it used to stop with "No page here loads kiln.js").
- **The status line went from "Published." back to "Publishing…"** while the
  host was building. The wait now reads "“Your page edit” is going live…
  usually under a minute".
- **After Undo, the guide's last card still said the change was committed.**
  Pressing Undo while "That was a Git commit" (or, for an invited editor,
  "That is published") was on screen left it up. The card now says the edit is
  back, not published, and closes once that edit is published again or
  dropped.
- **On a phone the demo banner covered the pencil and the editing toolbar** —
  the menu could not be opened and the tap that tried hit "Start over". The
  banner is now a one-line pill beside the pencil, and steps aside while the
  toolbar or the menu sheet is open.
- **Clicking the pencil after hovering it closed the menu** that the hover had
  just opened. The click now keeps it open.
- **The status pill never went away** on sites whose own CSS does not reset the
  `hidden` attribute.
- **A block's control bar ran off the left edge of the screen** on a two-column
  phone grid and overlapped its neighbour's. It now stays inside its block.
  Table rows' controls, invisible on touch screens, are visible again.
- **The image resize handle made the page scroll sideways** on a full-width
  image, and could be left behind on the page after its toolbar closed.
- **`kiln update` wrote wherever the page's script tag pointed**, a folder
  above the site included, and made a folder named `https:` for a page that
  loads `kiln.js` from another address. It now writes only inside the site
  and says why when it will not.
- **`kiln update` ran its git commands through a shell** with a folder name
  read from the site's own HTML; a name with a space broke the commit. git now
  gets its arguments directly.
- When input ends while the CLI is waiting for an answer it exits 1 instead of
  a quiet 0.
- `kiln rescue --max-pages 5` (with a space) crawled one page.
- `kiln new` started a site on the editor its template last shipped; it now
  uses the current one.
- One CLI message told users to run `npx kiln doctor`, which is someone else's
  package on npm.
- The two scheduled jobs shared one unguarded call: a failure in the first
  silently skipped the second.

### Security

- **An address a site has left is trusted nowhere.** The hosted worker still
  answered the address one site moved away from, and its built-in map tied
  that old address, not the new one, to the site's repository. A Pages
  address that is given up can be registered by anyone. The old address is
  out of the production origin list and the map names where the site is now.
- **Invited editors could commit SVG, XML and XSL files**, which skip the HTML
  content guard and run script in the site's origin, where the owner's GitHub
  token is stored. Editor writes are now limited to an explicit list of inert
  file types on every write path: the commit proxy, multi-file commits (regular
  files only, no symlinks), scheduled edits, suggestions, API tokens and source
  reverts. A source revert by an editor can no longer bring back a version that
  adds scripts.
- **Editor uploads had no server-side size or content check.** There is now a
  15 MB ceiling, enforced before an oversized body is buffered, and uploads are
  checked by their leading bytes.
- **The AI-assist image fetch followed redirects to private addresses.** Every
  redirect hop is now screened, and the screen covers IPv6, carrier-grade NAT,
  reserved ranges and every spelling of an IPv4 address.
- **Comment threads were readable and writable outside an editor's page
  scope.**
- **Gated members pages and files are now served `private, no-store`** with
  `Vary: Cookie`, so no cache keeps a copy.
- **A branch can only move to a commit the worker checked** — an editor
  session could fast-forward a branch to any commit: another branch's head, or
  one never created through the worker. A branch now moves only to a single
  commit made on top of its current head through that session, and the commit
  is checked again (paths, file types, page content) at that moment. A new
  branch or tag must point at a commit the site already has.
- **Editor sessions cannot delete files** — the "no deletes" rule held for
  single files but not for multi-file commits, where a tree could drop any
  file in the editor's paths. Refused at the tree, the commit and the branch
  update.
- **The Kiln Cloud operator is identified by numeric GitHub id** — set
  `CLOUD_ADMIN_ID`; the login is compared only when no id is configured.
- **A session or a token works only for the repository it was made for** — a
  site that never corrected its config after a rename kept reaching GitHub by
  the old name. If another repository then took that name, with Kiln's App
  installed, the site's editors and API tokens committed into it. Editor
  sessions, members' sign-ins and API tokens now carry the repository's id,
  and every use checks that the name still answers as that repository: one
  more KV read, from the answer the worker already remembers for ten minutes.
  If it answers as another, an editor session gets 401 `session expired`, a
  token gets 403 with `code: "repo_changed"` and a sentence, a member is
  signed out, and a new sign-in is refused with a page that says why. Nothing
  is sent to the other repository. They work again once `repo` is corrected.
  Sessions and tokens from before keep working: tokens and members' sign-ins
  take the id the first time they are used, editor sessions at the next
  sign-in.

## [0.4.0] - 2026-08-19

The review-loop release: the comforts of the walled-garden site builders —
sections, brand controls, comments, suggestions, previews, AI — on a site you
own in git.

### Added

- **Comment pins** (`💬 Comments`) — Figma-style review on the live page: pin a
  comment to any element, threads with @who-said-what, resolve/reopen, a
  sidebar per page, and open-count badges. A **Reviewer preset** in People &
  access creates a true comment-only seat (`mode: review`) — the worker refuses
  every write for those sessions.
- **Suggest mode** — tick *Suggest-only publishing* on an editor and their
  Publish becomes **Suggest changes**: field-level suggestions land in an admin
  review queue with per-field before/after, Approve (conflict-safe re-apply onto
  the current page, suggester keeps authorship) or Decline. Enforced server-side:
  suggest-mode sessions cannot write to the live branch, schedule, or bypass via
  the proxy.
- **Preview links** — one `preview: 'https://{branch}.<project>.pages.dev'`
  config line turns drafts and suggestions into real, shareable branch-preview
  URLs built by your host.
- **Named versions & visual restore** — name any publish (git tags under
  `kiln/`), and every restore now shows a sandboxed side-by-side "Now vs. this
  version" preview before anything is staged.
- **Deploy-aware publish status** — "Live ✓ — view site" driven by your host's
  real deployment status (with content-probe confirmation), and "Build failed —
  open commit" when it isn't.
- **⌘K palette** — jump to any page, field, or tool; site-wide text search with
  in-context snippets, scope-aware for invited editors.
- **Block library + section chrome** — "+ Add section" between sections, fed by
  dev/AI-authored `_blocks/*.html` snippets; editors compose pages only from
  approved, brand-safe sections. Sections with a repeat key get a ✕ remove.
- **Theme panel** — the site's `:root` CSS custom properties become a brand kit:
  color pickers, font menus, size inputs, live preview, byte-exact stylesheet
  commits. No schema; the CSS is the source of truth.
- **AI assist** (BYO key) — Improve / Shorten / Tone / Translate / Custom on any
  field with a before/after preview, one-tap **alt text** for images, and
  "draft the content" on new posts — via a new `/ai/assist` worker endpoint
  (`wrangler secret put AI_API_KEY`). Same sanitizer and commit pipeline as
  human edits; grant-gated per editor.
- **REST API + scoped tokens** — `GET /api/v1/pages`, `GET /api/v1/fields`,
  `PATCH /api/v1/edits` behind owner-minted tokens scoped by path, section
  keys, read-only, and expiry. Every write is sanitized and committed with
  attribution.
- **kiln-mcp** (`mcp/`) — an MCP server over that API: give Claude or any MCP
  client safe, scoped write access to your site; every edit returns its commit.
- **`kiln rescue <url>`** — the escape hatch: crawl your Squarespace / Wix /
  WordPress site into a clean, self-contained static copy (assets localized,
  builder runtime stripped, lazy images fixed) and auto-tag it for Kiln.
- **`kiln new [dir]`** — scaffold a fresh site from a template repo
  (`--from owner/repo`), de-personalized, git-initialized, wizard-ready.
- **Phone-first editing** — the editor reshapes into bottom sheets with
  thumb-sized targets and a keyboard-aware toolbar on phones; desktop unchanged.

### Changed

- Editor bundle grows to ~426 KB raw / ~128 KB gzip (still loaded only after
  sign-in; the visitor shim is unchanged at ~3 KB gzip).
- Suggestion and API commits are authored with the person's or token's name and
  the `kiln-editor`/`kiln-api` noreply address — real emails never enter git
  history.

## [0.3.0] - 2026-07-12

### Added

- **Tag filters** — editors tag any repeat block (🏷 on its hover controls); tagged
  lists show visitors filter pills ("All" plus one per tag).
- **Photo galleries** (`data-kiln-gallery`) — multi-photo upload for editors,
  per-gallery thumbnail size; visitors get a grid and a lightbox with paging,
  captions, keyboard, and swipe.
- **Events with calendar views** (`data-kiln-events`) — structured add/edit form
  (date, time, location, link); visitors switch between List, Month, Week, and Day.
- **`kiln-features.js`** — a small dependency-free visitor runtime powering the three
  features above plus document chips and cards; the boot shim lazy-loads it only on
  pages that use them.
- **Make things editable** (admin) — pick any element on the page and Kiln splices the
  `data-cms` annotations into the repo file itself (text, plain text, image, repeat,
  gallery, events), or removes them again. No hand-editing HTML.
- **Image display size and resampling** — the image toolbar sets display width
  (25–100%) and can re-encode the file at a smaller max dimension; images inside
  rich-text fields get per-image size and remove controls.
- **Inline document upload** — upload a PDF or doc from the text toolbar and insert it
  as a text link, a chip, or a card; files land in the repo (`assets/files/`, or the
  gated `members/files/` on members pages).
- **Multi-editor presence** — people editing the same page see each other; publishing
  warns before overwriting a field someone else changed since you loaded the page
  (different fields still merge cleanly).
- **Per-page and per-section access** — "People & access" gains a page picker and
  optional section scoping per editor; the editor UI greys out everything outside an
  editor's scope and marks out-of-scope pages read-only.
- Editor toolbar is draggable and repositions itself so it never covers the text being
  edited on small screens; Settings (floating button vs top bar) is now visible to
  invited editors, not just admins.

### Fixed

- **Repeat blocks built from tables were destroyed on edit.** Sanitizing a
  `<tbody data-cms-repeat>` flattened rows to bare text (table tags missing from the
  allowlist, and DOMPurify's string mode re-parsing the fragment outside table
  context). Container sanitizing now runs in place on the real node with a wider
  structural allowlist, and a structure-loss guard refuses to stage any edit that
  would flatten a block. Repeat controls are table-aware (the add button parks after
  the table, item controls anchor in the row's last cell).
- **Images inserted inline vanished on "Done".** DOMPurify's default URI allowlist
  stripped `blob:` preview URLs (and sandbox `data:image/…` URLs). Both are now
  explicitly allowed; committed HTML still swaps in the real repo path.

### Changed

- Relicensed from MIT to **GNU AGPL-3.0**: free for any use, including commercial and
  client work; running a modified version as a public network service requires
  sharing your changes.
- Documentation corrections across the README and setup docs.

### Security

- Tightened the commit-proxy allowlist in the `kiln-auth` worker.
- Fixed an attribute-edit XSS in the splice engine.
- Removed magic-link invites entirely. Access is authenticated-only: editors and
  members are added by email and sign in with Google. Added per-editor path scoping
  and default-on rate limiting for the sign-in routes.

## [0.2.0]

Initial public release.

### Added

- **HTML-as-database splice engine** — edits are spliced back into the page's
  own source at exact parse5 source offsets and committed to Git; hand-written
  formatting survives untouched.
- **GitHub App authentication** — per-repo install, 8-hour expiring tokens,
  refresh tokens held server-side in Workers KV.
- **Invited editors & members** — added by email and signed in with Google (no
  GitHub account); editor commits are proxied through the App installation token
  behind a strict, path-scoped allowlist.
- **Members area** — `/members/` pages and files gated at the edge by an
  HMAC-signed cookie, with a Google-verified people allowlist.
