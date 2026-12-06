# Windre

[![CI](https://github.com/giannacrisha/windre/actions/workflows/ci.yml/badge.svg)](https://github.com/giannacrisha/windre/actions/workflows/ci.yml)

A drop-in time-travel widget for personal sites. Visitors click a trigger you design, the live page shrinks into a black frame, and a scrubber at the bottom lets them wind back through up to five versions of your site.

Each past version is a frozen copy of your old site's main page, captured once from an old repo. It still scrolls, its hover states still work, and it runs no JavaScript. Nothing old is ever served at a live URL.

**[Live demo](https://giannacrisha.github.io/windre/)**: click the clock in the header.

## Setup

```bash
npx windre init
```

```bash
npx windre capture
```

Then paste one script tag before `</body>`:

```html
<script src="/windre/widget.js" defer></script>
```

and put `data-windre` on any element you want as the trigger:

```html
<button data-windre aria-label="View past versions of this site">
  <!-- your own icon, your own styles -->
</button>
```

That's all. Windre never adds a button of its own. `init` prints a plain clock SVG to start from, which you're expected to restyle or swap out.

Capture needs Chromium for Playwright. If it's missing, run `npx playwright install chromium`, or point `WINDRE_CHROMIUM_PATH` at a Chromium binary you already have.

## Config

`init` writes `windre.config.json` to your project root:

```json
{
  "outputDir": "public/windre",
  "current": { "label": "Now", "url": "/" },
  "versions": [
    { "date": "2024-09", "source": "./manual/v1.png" },
    { "date": "2025-06", "source": "../old-site-static", "label": "first hand-written CSS" },
    {
      "date": "2026-02",
      "source": "../portfolio-astro",
      "label": "GiPT launch",
      "build": "npm ci && npm run build",
      "out": "dist",
      "nodeVersion": "20"
    }
  ]
}
```

| Field | Notes |
| --- | --- |
| `outputDir` | Where `capture` writes. Use `static/windre` for SvelteKit or Hugo. |
| `versions` | Oldest to newest. At most 4, since the live site counts as the 5th. |
| `date` | `YYYY-MM`. The widget formats it in the visitor's locale, like `Sep 2024`. |
| `label` | Optional. Never shown on the rail, only in the hover caption and screen reader text. |
| `source` | A repo folder, a folder of static files, or an image. |
| `build` / `out` | Optional. When set, `build` runs inside `source`, and the `out` folder is what gets captured. If the lockfile belongs to pnpm, yarn, or bun, Windre swaps the `npm` commands for that package manager. |
| `nodeVersion` | Advisory. It only shows up in the error message when a build fails. |

**When a repo won't build anymore**, take a full-page screenshot of the old site (from the Wayback Machine, an old screen recording, wherever), then set that version's `source` to the image path. It shows up as a scrollable image.

## What `capture` does

For each version, `capture` runs the build if there is one, serves the output on localhost, and opens it in headless Chromium at 1440x900. It waits for the network, fonts, and lazy images, and then freezes the page:

- Stylesheets get inlined into one `<style>` block, in their original order. That includes `@import`ed sheets, cross-origin sheets like Google Fonts, CSS-in-JS rules, and adopted stylesheets.
- Fonts are inlined as base64. Only the fonts the page actually downloaded are kept, so unused subsets and weights don't add weight.
- Images under 400KB are inlined. Bigger ones, and any image used more than once, go to `assets/`.
- Every script and inline handler is removed. Same-origin links lose their `href` and get `data-windre-link`. External links get `target="_blank" rel="noopener"`.
- A Content-Security-Policy meta tag is added. It lets the page load only its own inline data and its own `assets/` folder. The browser blocks everything else, including any request to another host.

It also saves a full-page `poster.webp`, which is used for the hover thumbnail and as a fallback. `capture` is idempotent, so versions that are already captured get skipped unless you pass `--force`. A failed build never stops the run. Failures are listed at the end, with instructions for the image fallback. If a snapshot is over 3MB, `capture` warns you and names the files responsible.

Output:

```
public/windre/
  manifest.json
  widget.js
  widget.css
  snapshots/v1/index.html, poster.webp, assets/
```

If you delete `public/windre/`, your site works exactly as it did before. If the manifest is missing or broken, the widget stays silent.

## Widget

- **Trigger.** Any `[data-windre]` element works, including ones rendered later by a framework. Non-button triggers get `role="button"` and `tabindex="0"` so keyboards can reach them. While the overlay is open, the trigger gets `aria-expanded` and `aria-controls`. Focus goes back to it on close.
- **API.** `window.windre.open()`, `.close()`, `.toggle()`, `.goTo("v2")`.
- **Keys.** `Esc` closes, including when focus is inside a frozen page. Arrow keys step through versions, and `Home`/`End` jump to the oldest and newest.
- **Scrubber.** A compact, centered ruler with one tick per month, from your oldest version to now. Versions are the tall ticks, and the amber tick marks where you are. Hover anywhere to see that month floating above the ruler. Hovering a version tick shows its label and a poster preview. Drag the amber tick to crossfade continuously between neighboring versions. On release it snaps to the nearest one. Only the current version and its two neighbors are mounted, and each one shows its poster until it loads, so you never see a loading state.
- **Accessibility.** The overlay is a modal dialog with a focus trap. The rail is a `role="slider"` whose value text reads like "Jun 2025, first Astro rebuild". `prefers-reduced-motion` turns every transition into an instant swap.
- **Mobile.** Below 768px, the pane goes nearly full-screen and the rail becomes a prev/next stepper.
- **Isolation.** All widget UI lives in a shadow root, so your site's CSS can't reach it, and its CSS can't reach your site. Nothing gets added to the page until the trigger is used, so the widget causes zero layout shift.

### React

```tsx
import { Windre } from "windre/react";

<Windre base="/windre/" />
<button data-windre aria-label="View past versions of this site">…</button>
```

`windre/react` wraps the same core. It also exports `windre.open()` and the other API calls.

## Behaviors worth knowing

- The live site in the pane is a real iframe of your current page with `?windre=off` added. That flag, plus a check for being inside a frame, stops the widget from mounting inside itself.
- The pane uses your screen's own aspect ratio, which is 16:10 on a 1440x900 laptop. That way the first frame of the shrink animation matches the page you were just looking at, pixel for pixel. Past versions always render at their 1440px desktop layout, scaled to fit.
- Frozen pages are sandboxed without `allow-popups`, so external links in them won't open. If you want them to, add `allow-popups allow-popups-to-escape-sandbox` to the frozen iframe sandbox in `core.ts`.
- On phones, past versions keep their desktop layout. That means a `100vh` hero can render taller than it did on desktop.
- Only the main page (`/`) of each version gets captured. A site built with a base path (like `/portfolio/`) needs its output served from `/`.

## Example

`example/` has three fake old sites: a static 2024 site with a local font and an erroring script, a 2025 site with a build step, Google Fonts, and client-rendered content, and a 2026 repo whose build fails on purpose. It also includes a host page with a trigger.

```bash
npm install && npm run build
```

```bash
cd example/site && node ../../dist/cli/index.js capture
```

```bash
npx serve public
```

## Development

`npm run build` compiles the CLI with `tsc` and bundles the widget into a single IIFE with esbuild (about 5KB gzipped, with zero runtime dependencies). Node 20+.

`npm test` runs an end-to-end smoke test (open, step, Home, Esc, focus return) against the captured example in Chromium, Firefox and WebKit. Capture the example first, and install the browsers with `npx playwright install`. CI runs the same test on every push and deploys `example/site/public` to GitHub Pages.
