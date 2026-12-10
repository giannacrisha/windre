# windre handoff

State as of 2026-12-06. v0.1.0 works end to end. It has been tested against the fixture sites in `example/` only, not against a real old repo yet.

## Status

| Area | State |
| --- | --- |
| Config schema, loader, validation | Done |
| `init` prompt flow | Done. Works both interactively and with piped input. |
| Capture: static folder, image, build step | Done |
| Freeze (inlining, script strip, link neutralization) | Done. Verified on fixtures. |
| Widget: overlay, minimize, layers, crossfade, scaling | Done |
| Scrubber | Done. Ruler style, see below. |
| Keyboard, focus trap, a11y, reduced motion, mobile stepper | Done |
| React wrapper (`windre/react`) | Built. Not tested in a real React app. |
| README | Done |
| Smoke test (`npm test`) | Chromium, Firefox, WebKit |
| GitHub remote | `giannacrisha/windre`. CI builds, captures the example, smoke-tests three engines, and deploys the demo to Pages. |
| npm publish | Not done |

## Run it

```bash
npm install && npm run build
```

```bash
cd example/site && node ../../dist/cli/index.js capture
```

```bash
npx serve public
```

Then open the site and click the clock in the header. In the cloud container where this was built, the bundled Playwright version had no matching browser, so capture needed `WINDRE_CHROMIUM_PATH=/opt/pw-browsers/chromium`. On a normal machine, run `npx playwright install chromium` instead.

## Layout

- `src/cli/index.ts`: arg parsing and dispatch (`init`, `capture`, `--force`, `--config`).
- `src/cli/config.ts`: schema and validation. The max of 5 entries includes `current`.
- `src/cli/init.ts`: prompts. Also holds the clock snippet and the script tag printer.
- `src/cli/capture.ts`: per-version pipeline, manifest, size warning, failure summary, PNG to WebP conversion (done with Chromium's canvas, so no image library is needed).
- `src/cli/freeze.ts`: the hard part. `collectInPage` clones the DOM and gathers stylesheets and URLs. Node then fetches and inlines resources, and `serializeInPage` rewrites the clone and adds the CSP.
- `src/cli/build.ts`, `pm.ts`, `serve.ts`: build runner, lockfile detection and npm-command rewriting, and a static server on an ephemeral port.
- `src/widget/core.ts`: the entire widget, with `boot(base)` returning the API. `index.ts` is the IIFE entry and finds its base URL from `document.currentScript`.
- `src/widget/widget.css`: loaded into the shadow root (it is fetched, not linked).
- `site/`: the Pages landing page. Its own type and color, kept apart from the author's portfolio: Anybody (condensed, heavy), Schibsted Grotesk and Martian Mono from Google Fonts, on paper and ink with a safelight red. The hero stacks `site/img/v1.jpg` to `v3.jpg` (1440x900 crops of the example's posters at half scale, committed so the hero stays light) in depth like the widget; hovering a ruler tick brings that version forward with pure CSS (`:has` sets `--a`), and clicking it calls `windre.goTo(id)`. Regenerate the thumbnails if the example's old sites change. `npx serve` breaks frozen-page assets through its clean-URL redirect; use a plain static server to preview.
- `scripts/build.mjs`: tsc for the CLI, esbuild for the widget IIFE and React ESM. It prints the gzip size (currently about 6.9KB JS and 1.7KB CSS).

## Decisions that differ from the original spec

1. **CSP meta instead of `<base href="about:blank">`.** An `about:blank` base breaks the relative `assets/` paths used for large images. The CSP (`default-src 'none'`, with only `'self'` and `data:` allowed for images, fonts and media) makes the browser block every other host, which is a stronger guarantee.
2. **Pane aspect = viewport aspect** (16:10 on a 1440x900 screen). The live iframe renders at the visitor's own width, so the first frame of the minimize animation is pixel-identical. Frozen versions always render at 1440 wide, scaled to fit.
3. **Trigger binding uses one delegated click listener** on `document`, not per-element binding. A `MutationObserver` remains to give non-button triggers `role="button"` and `tabindex`.
4. **Playwright is a regular dependency** so `npx windre capture` just works. It is never shipped to the browser.
5. **The manifest and CSS are fetched on idle**, and only if a trigger exists. They are also fetched on first click.
6. **Scrubber redesigned on request** to match the timeline at pengzhe.ng. It shows one tick per month from the oldest version to now, with tall ticks for versions, a red tick as the handle (amber until the site redesign), and a floating label (date, label, poster) over the hovered or active tick. The tick count is clamped to 41-121, and dates are no longer printed under each stop. The original spec had evenly spaced stops with dates underneath.
7. **Images inlined more than once are moved to `assets/`.** This cut the 2024 fixture from 2.2MB to 1.4MB.
8. **The close button sits just above the pane's top-right corner** on desktop so it doesn't cover page content. It is inside the pane on mobile.
9. **Version changes are a depth move, not a crossfade.** A flat crossfade double-exposed two sharp pages for about 100ms. Newer layers sit in front and dissolve toward the viewer (scale up, blur, fast fade); older ones sit behind (scaled down, darkened). The same `depth(d)` function drives dragging and stepping.
10. **Sound effects, on by default.** `src/widget/sfx.ts` synthesizes everything with Web Audio (no assets). The open whoosh starts on the click itself to hide the wait for the live iframe. `"sound": false` in the config removes it, and visitors can mute it.

## Known gaps and caveats

- **Not yet verified against a real two-year-old repo.** Spec build-order step 3 asks for this. It is the most important next test.
- External links in frozen pages do not open. The spec's sandbox has no `allow-popups`, and that was kept on purpose.
- On phones, frozen pages keep their 1440 layout inside a tall virtual viewport, so `100vh` heroes render very tall.
- Only `/` is captured. Sites built with a base path need their output served from `/`.
- Shadow DOM content (web components) is not serialized.
- Firefox passes the smoke test and was checked visually. WebKit runs in CI only (smoke test, no visual check). Real Safari on iOS has not been tried.
- The live iframe's required `allow-scripts allow-same-origin` sandbox logs a Chrome console warning on every open.

## Tested (headless Chromium, `example/`)

- Freezing: zero `<script>` tags left, no external requests, fonts trimmed to the ones actually loaded, adopted stylesheets and JS-rendered DOM kept, hover CSS works.
- Failures: a failing build is reported with its last output lines and a Node version hint, the run continues, and failures are summarized at the end. More than 5 versions fails with a clear error. Re-running skips captured versions.
- Widget basics: open and close, scroll restored, focus returns to the trigger, `aria-expanded` and `aria-controls` are set.
- Input: arrow keys, Home and End, Tab trap, Esc (including from inside a frozen iframe), backdrop click, wheel scrolls the iframe and not the host.
- Scrubbing: drag crossfade, snap on release, `goTo()`.
- Robustness: the live iframe does not recurse, a missing or broken manifest keeps the widget silent, and zero CLS on load.
- Modes: mobile stepper, and reduced motion swaps instantly.

## Next steps

1. Run `capture` against a real old portfolio repo and fix whatever the freeze step misses.
2. Test `windre/react` in a real React or Next app.
3. Check the widget visually in real Safari, desktop and iOS.
4. Optional: let the owner choose whether external links in frozen pages can open.
5. Publish to npm.
