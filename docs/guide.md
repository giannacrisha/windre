# Add Windre to your site

This guide walks through the whole setup, from finding your old versions to deploying. It takes about twenty minutes the first time, most of it spent deciding which versions to show.

You need Node 20 or newer, git, and your current site's repo on your computer.

## 1. Pick your versions

Windre shows up to four past versions plus your live site. Pick the ones that look most different from each other. A visitor scrubbing the ruler should see the site change, so two versions that differ only in copy are worth one slot.

For each version, write down two things:

- **When it was live**, as a year and month. A rough month is fine; the ruler only shows months.
- **Where it lives now.** Step 2 covers every place it might be.

Your old versions don't have to come from the same repo, or from any repo. One can be a commit in your current repo, another a folder in an archive repo, another a screenshot.

## 2. Gather each version into one folder

Make a folder in your site's repo to hold the old copies, and keep it out of git. Only the captured output gets committed, so these copies stay on your computer.

```bash
mkdir .windre
```

```bash
echo ".windre/" >> .gitignore
```

Then get each version into its own subfolder of `.windre/`, named after its date. Find your case below.

### It's an older commit of your current repo

Find the commit from that era:

```bash
git log --reverse --date=short --format="%h %ad %s"
```

Copy the files from that commit, without touching your working tree:

```bash
mkdir .windre/2024-03 && git archive 7aba9a2 | tar -x -C .windre/2024-03
```

Replace `7aba9a2` with your commit. `git archive` writes the files as they were at that commit, with no history and no effect on your branch.

### It's in another repo

Clone the old repo anywhere outside your site, then copy out the commit you want. This works for public and private repos you can access.

```bash
git clone --filter=blob:none --no-checkout https://github.com/you/old-site /tmp/old-site
```

```bash
mkdir .windre/2022-05 && git -C /tmp/old-site archive HEAD | tar -x -C .windre/2022-05
```

Use a commit hash instead of `HEAD` for an earlier state of that repo. `--filter=blob:none` skips downloading file contents you don't need, so a large repo clones quickly.

### It's a subfolder of another repo

Some people keep old sites in one archive repo, with one folder per site. Clone it as above, then add `:folder` after the commit to copy just that folder's contents:

```bash
git clone --filter=blob:none --no-checkout https://github.com/you/archive /tmp/archive
```

```bash
mkdir .windre/2021-06 && git -C /tmp/archive archive HEAD:mock-web-main | tar -x -C .windre/2021-06
```

The files land directly in `.windre/2021-06`, so `index.html` ends up at `.windre/2021-06/index.html`.

A repo you uploaded later carries the upload date, not the date the site was live. Check the old site's own footer or copyright line for the real year.

### You'd rather not use git commands

On the repo's GitHub page, choose **Code**, then **Download ZIP**. Unzip it and move the site's folder into `.windre/`. For an older commit, open the commit on GitHub, choose **Browse files**, then download the ZIP from there.

### It's a folder on your computer

Skip the copy. In step 3 you can point `source` at the folder wherever it is, such as `../old-portfolio`.

### It only exists online, or the code won't run

Take a full-page screenshot and use the image as the version. This covers sites that only survive on the Wayback Machine, sites whose build is broken, and sites that draw everything with JavaScript (a Three.js scene, a canvas, a single-page app that shows a spinner until its code runs).

In Chrome, open the page at a desktop width, open DevTools, press `Cmd+Shift+P` (or `Ctrl+Shift+P`), and run **Capture full size screenshot**. Save it as `.windre/2023-01.png`. An image version scrolls in the overlay like a page.

## 3. Write the config

Install Windre into your site and run the setup prompts:

```bash
npm install -D github:giannacrisha/windre
```

```bash
npx windre init
```

`init` asks for each version's source, date and label, oldest first, and writes `windre.config.json`. You can also write the file yourself:

```json
{
  "outputDir": "public/windre",
  "current": { "label": "Now", "url": "/" },
  "versions": [
    { "date": "2021-06", "source": ".windre/2021-06", "label": "a STEM student" },
    { "date": "2024-03", "source": ".windre/2024-03", "label": "the first hand-coded site" },
    { "date": "2024-08", "source": ".windre/2024-08.png", "label": "the stay-tuned page" },
    { "date": "2026-03", "source": ".windre/2026-03.png", "label": "the 3D journal" }
  ]
}
```

The `versions` list is the whole choice: whatever you list is what visitors see, in date order. To swap one later, edit the list and capture again.

Set `outputDir` to a folder your framework serves as-is:

| Framework | `outputDir` |
| --- | --- |
| Astro, Next.js, Vite, Gatsby, Eleventy with passthrough copy | `public/windre` |
| SvelteKit, Hugo | `static/windre` |
| Jekyll, plain HTML | `windre` |

If a version needs a build step, add `build` and `out` to it. `init` fills these in when it finds a `package.json` with a build script:

```json
{ "date": "2025-06", "source": "../portfolio-astro", "build": "npm ci && npm run build", "out": "dist" }
```

Old builds often need an old Node version. If one fails, `capture` says which version it expected. Switch with `nvm use 16` and run capture again, or use a screenshot for that version.

## 4. Capture

Capture uses Playwright's Chromium. Install it once:

```bash
npx playwright install chromium
```

```bash
npx windre capture
```

For each version, `capture` opens it at 1440x900, waits for fonts and images, and saves a frozen copy with every script removed. It skips versions it already captured, so running it again is cheap. Add `--force` to redo them all.

Read the output. A version can fail without stopping the rest, and the summary at the end says what to do. A snapshot over 3MB gets a warning naming its largest files; usually that's a big hero image or a font, and a screenshot of that version is often much smaller.

Commit what it wrote:

```bash
git add windre.config.json public/windre
```

## 5. Add the trigger and the script

Windre adds no button of its own. Put `data-windre` on any element in your nav or footer, and load the script once on every page:

```html
<button data-windre aria-label="View past versions of this site">
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
       stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>
  </svg>
</button>
<script src="/windre/widget.js" defer></script>
```

Style the button like the rest of your nav. In Astro, put the script tag in your base layout with `is:inline` so Astro serves it as-is.

## 6. Check your security headers

If your site sends a Content-Security-Policy or frame headers, the overlay needs a few things allowed. Frozen pages are served from your own site, so your headers apply to them too.

| Header | Needs |
| --- | --- |
| `X-Frame-Options` | `SAMEORIGIN`, not `DENY`. The live layer is your page in an iframe. |
| `frame-ancestors`, `frame-src` | `'self'` |
| `font-src` | `'self' data:`. Frozen pages embed their fonts. |
| `img-src` | `'self' data:` |
| `style-src` | `'self' 'unsafe-inline'`. Frozen pages carry their CSS inline. |

If something is blocked, the browser console names the directive.

## 7. Deploy and try it

Deploy as usual, then open your live site, click the trigger, and drag along the ruler. Try it on your phone too: below 768px the ruler becomes a pair of arrows.

Things worth checking on the deployed site:

- **Analytics.** The live layer reloads your page inside the overlay with `?windre=off`, so each open can count as an extra pageview. Filter that query string out if it matters to you.
- **Keyboard shortcuts.** While the overlay is open, Windre keeps keys from reaching your page, so your own shortcuts won't fire underneath it.

## Updating later

When you retire your current design, add it as a version: copy it into `.windre/` with `git archive`, add it to the list (removing the oldest if you're at four), and run `npx windre capture`. Only the changed entries get recaptured.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| A version shows a loading screen or a blank page | It draws with JavaScript, which capture removes. Use a screenshot. |
| A build fails | Read the Node version in the error, switch with `nvm`, or use a screenshot. |
| The snapshot is huge | Replace that version with a screenshot, or shrink the images in its folder before capturing. |
| Fonts look wrong in a frozen page | Your CSP blocks `data:` fonts. See step 6. |
| The live layer is blank | Your site sends `X-Frame-Options: DENY` or `frame-ancestors 'none'`. See step 6. |
| Nothing happens on click | Check that `/windre/manifest.json` loads. If it's missing, the widget stays silent on purpose. |

Every option and API call is in the [reference](reference.md).
