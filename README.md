# windre

Let visitors scrub back through old versions of your personal site, from one script tag and a trigger you design.

[**Try the live demo →**](https://giannacrisha.github.io/windre/) · [Guide](https://giannacrisha.github.io/windre/guide/) · [Reference](https://giannacrisha.github.io/windre/docs/)

[![CI](https://github.com/giannacrisha/windre/actions/workflows/ci.yml/badge.svg)](https://github.com/giannacrisha/windre/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) ![Node 20+](https://img.shields.io/badge/node-%3E%3D20-339933) ![Widget size](https://img.shields.io/badge/widget-7KB%20gzipped-informational)

---

![The windre overlay: the live page shrunk into a dark frame, showing a frozen 2025 version, with a month ruler below it](docs/demo.png)

## Quickstart

1. Install windre into your site's repo. It is not on npm yet, so install from GitHub:

   ```bash
   npm install -D github:giannacrisha/windre
   ```

2. Answer a few prompts about your old versions. This writes `windre.config.json`:

   ```bash
   npx windre init
   ```

3. Freeze every old version into `public/windre/`. Capture uses Playwright's Chromium, so install it first if you don't have it:

   ```bash
   npx playwright install chromium
   ```

   ```bash
   npx windre capture
   ```

4. Add the script before `</body>`, and put `data-windre` on whatever element should open it:

   ```html
   <button data-windre aria-label="View past versions of this site">
     <!-- your own icon, your own styles -->
   </button>
   <script src="/windre/widget.js" defer></script>
   ```

Old versions living in another repo, a subfolder of an archive repo, or only on the Wayback Machine? The [step-by-step guide](docs/guide.md) shows how to gather each one, with the exact commands.

That's it. Click your trigger: the live page shrinks into a frame, and the ruler at the bottom winds back through up to four past versions. windre never adds a button of its own. `init` prints a plain clock SVG you can start from.

## Why it exists

Old portfolio sites are worth showing, and they are hard to keep running. Their builds rot, their dependencies disappear, and keeping them deployed at a subdomain means maintaining code you have moved on from. windre captures each old version once, as a static frozen page, and serves it from your current site.

## How it works

```
old repo ──build──▶ localhost ──headless Chromium──▶ frozen index.html + poster.webp
                                                     (CSS and fonts inlined, scripts removed, CSP added)
your site + widget.js ──click [data-windre]──▶ overlay with live iframe + frozen iframes + month ruler
```

`capture` builds each old repo (or serves a static folder, or takes an image), opens it at 1440x900, and serializes the rendered DOM. Every stylesheet and the fonts the page used are inlined, every script is stripped, and a Content-Security-Policy blocks any request to another host. The frozen copy still scrolls and its hover states still work, and it runs no JavaScript.

The widget is about 7KB gzipped with no dependencies. Its sound effects are synthesized with Web Audio as they play, so there are no audio files to download. It renders inside a shadow root and adds nothing to the page until the trigger is used.

The tradeoff: a frozen page is a snapshot of one viewport width and one route. You keep how the old site looked, and you give up its interactivity and every page except `/`.

## Compared with other options

| | windre | Wayback Machine link | Old builds at subdomains | Screenshot gallery |
| --- | --- | --- | --- | --- |
| Stays on your site | Yes | No | Yes | Yes |
| Scrolls, hover works | Yes | Yes | Yes | No |
| Old code keeps running | No, frozen once | No | Yes, and you maintain it | No |
| Works if the old build is broken | Use an image fallback | Only if it was archived | No | Yes |
| Requests to other hosts | Blocked by CSP | Yes | Whatever the old site made | No |

## Reference

The [guide](docs/guide.md) walks through a full setup. The full CLI, config fields, capture pipeline, widget API and React wrapper are in [docs/reference.md](docs/reference.md). The short version:

| | |
| --- | --- |
| Commands | `windre init`, `windre capture [--force] [--config <file>]` |
| Config | `windre.config.json`: `outputDir`, `current`, and up to 4 `versions`, each with `date`, `source`, and optional `label`, `build`, `out` |
| Sources | A repo folder with a build step, a folder of static files, or an image |
| API | `window.windre.open()`, `.close()`, `.toggle()`, `.goTo(id)`, `.destroy()` |
| Keys | `Esc` closes, arrows step, `Home` and `End` jump |
| Sound | On by default. Visitors get a mute button, and their choice is remembered. `"sound": false` in the config removes it. |
| React | `import { Windre } from "windre/react"` |

## What this does not do

- Capture more than the main page (`/`) of each version. A site built with a base path needs its output served from `/`.
- Run old JavaScript. Menus, carousels and anything client-side are frozen in their loaded state.
- Open external links from frozen pages. The sandbox has no `allow-popups`; you can add it in `src/widget/core.ts`.
- Reflow old versions for phones. They keep their 1440px layout, so `100vh` heroes render tall.
- Serialize Shadow DOM content from web components.
- Show more than five versions, counting the live site.

Tested in Chromium, Firefox and WebKit through an automated smoke test on every push. Real Safari on iOS has not been checked yet.

## Development

```bash
npm install && npm run build
```

```bash
cd example/site && node ../../dist/cli/index.js capture
```

```bash
npm test
```

`npm run site` builds the GitHub Pages site into `_site/`: the landing page from `site/`, the guide and reference from `docs/`, and the captured example. `example/` has three fake old sites (a static 2024 site, a 2025 site with a build step and Google Fonts, a 2026 repo whose build fails on purpose) and a host page. `npm test` opens it in Chromium, Firefox and WebKit and checks open, step, `Home`, `Esc` and focus return; install the browsers with `npx playwright install`. CI runs the same steps and deploys the example to GitHub Pages. Node 20+.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
