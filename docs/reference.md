# windre reference

## CLI

```
npx windre init                Create windre.config.json
npx windre capture [--force]   Freeze every version into the output folder

--force          Recapture versions that already have a snapshot
--config <file>  Use a config file other than ./windre.config.json
```

| Env var | Meaning |
| --- | --- |
| `WINDRE_CHROMIUM_PATH` | Use this Chromium binary instead of Playwright's own. |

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
| `build` / `out` | Optional. When set, `build` runs inside `source`, and the `out` folder is what gets captured. If the lockfile belongs to pnpm, yarn, or bun, windre swaps the `npm` commands for that package manager. |
| `nodeVersion` | Advisory. It only shows up in the error message when a build fails. |
| `sound` | Optional, default `true`. Set `false` to remove the sound effects and the mute button. |

**When a repo won't build anymore**, take a full-page screenshot of the old site (from the Wayback Machine, an old screen recording, wherever), then set that version's `source` to the image path. It shows up as a scrollable image.

## What `capture` does

For each version, `capture` runs the build if there is one, serves the output on localhost, and opens it in headless Chromium at 1440x900. It waits for the network, fonts, and lazy images, and then freezes the page:

- Stylesheets get inlined into one `<style>` block, in their original order. That includes `@import`ed sheets, cross-origin sheets like Google Fonts, CSS-in-JS rules, and adopted stylesheets.
- Fonts are inlined as base64. Only the fonts the page actually downloaded are kept.
- Images under 400KB are inlined. Bigger ones, and any image used more than once, go to `assets/`.
- Every script and inline handler is removed. Same-origin links lose their `href` and get `data-windre-link`. External links get `target="_blank" rel="noopener"`.
- A Content-Security-Policy meta tag is added. It lets the page load only its own inline data and its own `assets/` folder. The browser blocks every other request.

It also saves a full-page `poster.webp`, shown while a snapshot loads and as a fallback. `capture` skips versions that are already captured unless you pass `--force`. A failed build never stops the run: failures are listed at the end, with instructions for the image fallback. If a snapshot is over 3MB, `capture` warns you and names the files responsible.

Sample run against the bundled example:

```
- v1 (2023-05): ./manual/v1.png
  done
- v2 (2024-09): ../old-sites/2024-static
  done
- v3 (2025-06): ../old-sites/2025-built
  building: npm ci && npm run build
  done
- v4 (2026-02): ../old-sites/2026-broken
  building: npm run build
  FAILED: build failed (exit 1): npm run build. This version expects Node 16; you are on 24.14.1. Try `nvm use 16`.

Wrote public/windre/manifest.json with 4 entries.
```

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

- **Trigger.** Any `[data-windre]` element works, including ones a framework renders later. Non-button triggers get `role="button"` and `tabindex="0"`. While the overlay is open, the trigger gets `aria-expanded` and `aria-controls`, and focus goes back to it on close.
- **API.** `window.windre.open()`, `.close()`, `.toggle()`, `.goTo("v2")`, `.destroy()`.
- **Keys.** `Esc` closes, including when focus is inside a frozen page. Arrow keys step through versions. `Home` and `End` jump to the oldest and newest.
- **Scrubber.** A centered ruler with one tick per month, from your oldest version to now. Versions are the tall ticks, and the amber tick marks where you are. With a mouse, the cursor hides over the ruler and the amber tick follows the pointer, moving the page through the versions as it goes; when the pointer leaves or clicks, it settles on the nearest version. On touch, drag the amber tick the same way. Only the current version and its two neighbors are mounted, and each shows its poster until it loads.
- **Motion.** Versions are stacked in depth. Stepping back pushes the current page toward you, blurring and clearing it, while the older one brightens up from behind. Stepping forward reverses it. Dragging moves continuously through the same depth, and the handle bounces when it lands. On open, the ruler grows outward from your current version.
- **Sound.** Synthesized with Web Audio, with no audio files: a press and a whoosh on open, a settle as the page lands in its frame, a detent for every month tick the handle crosses, and a pitched tone on each version, lower the further back you go. There is a whoosh back on close. A speaker button next to the close button mutes it, and the choice is stored in `localStorage` under `windre-sound`. Touch devices that support it get an 8ms vibration when a version lands.
- **Accessibility.** The overlay is a modal dialog with a focus trap. The rail is a `role="slider"` whose value text reads like "Jun 2025, first Astro rebuild". `prefers-reduced-motion` turns every transition into an instant swap. Sound still plays unless muted.
- **Mobile.** Below 768px, the pane goes nearly full-screen and the rail becomes a prev/next stepper.
- **Isolation.** All widget UI lives in a shadow root, so your CSS and the widget's CSS never touch. Nothing is added to the page until the trigger is used, so there is no layout shift.

### React

```tsx
import { Windre } from "windre/react";

<Windre base="/windre/" />
<button data-windre aria-label="View past versions of this site">…</button>
```

`windre/react` wraps the same core and also exports the API calls.

## Behaviors worth knowing

- The live site in the pane is a real iframe of your current page with `?windre=off` added. That flag, plus a check for being inside a frame, stops the widget from mounting inside itself.
- The pane uses your screen's own aspect ratio, so the first frame of the shrink animation matches the page you were looking at. Past versions always render at their 1440px desktop layout, scaled to fit.
- Frozen pages are sandboxed without `allow-popups`, so external links in them won't open. To allow it, add `allow-popups allow-popups-to-escape-sandbox` to the frozen iframe sandbox in `src/widget/core.ts`.
