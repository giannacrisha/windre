import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BrowserContext, Page } from "playwright";

export const INLINE_LIMIT = 400 * 1024;

export interface Resource { body: Buffer; type: string }
export type ResponseCache = Map<string, Resource>;

type Chunk = { css: string; base: string; media?: string } | { href: string; media?: string };

export interface FreezeResult {
  html: string;
  /** bytes each source URL added to the snapshot, for the size report */
  contributions: Map<string, number>;
  assetBytes: number;
}

const FONT_RE = /\.(woff2?|ttf|otf|eot)(\?|#|$)/i;
const EXT: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif",
  "image/avif": "avif", "image/svg+xml": "svg", "video/mp4": "mp4", "video/webm": "webm",
  "audio/mpeg": "mp3", "font/woff2": "woff2", "font/woff": "woff",
};

function guessType(url: string, header = ""): string {
  const h = header.split(";")[0].trim().toLowerCase();
  if (h && h !== "application/octet-stream" && h !== "text/plain") return h;
  const ext = new URL(url).pathname.split(".").pop()?.toLowerCase() ?? "";
  return (
    { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
      avif: "image/avif", svg: "image/svg+xml", woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf",
      otf: "font/otf", mp4: "video/mp4", webm: "video/webm", css: "text/css" } as Record<string, string>
  )[ext] ?? (h || "application/octet-stream");
}

/**
 * Serialize the live DOM of `page` into one self-contained HTML document.
 * Stylesheets, fonts and small images are inlined; larger images go to `assets/`.
 * Scripts are removed and links neutralized, so the result runs no JS and can't navigate.
 */
export async function freeze(page: Page, ctx: BrowserContext, cache: ResponseCache, snapshotDir: string): Promise<FreezeResult> {
  const contributions = new Map<string, number>();
  const resolved = new Map<string, string>(); // abs url -> replacement
  let assetBytes = 0;

  async function fetchResource(url: string): Promise<Resource | null> {
    const hit = cache.get(url);
    if (hit) return hit;
    try {
      const r = await ctx.request.get(url, { timeout: 15000 });
      if (!r.ok()) return null;
      const res = { body: await r.body(), type: r.headers()["content-type"] ?? "" };
      cache.set(url, res);
      return res;
    } catch {
      return null;
    }
  }

  async function embed(url: string, opts: { font?: boolean } = {}): Promise<string> {
    if (!/^https?:/i.test(url)) return url;
    const memo = resolved.get(url);
    if (memo !== undefined) return memo;
    let out = "data:,";
    // Fonts the page never requested are unused (other subsets, weights). Drop them rather than bloat the file.
    if (opts.font && !cache.has(url)) {
      resolved.set(url, out);
      return out;
    }
    const res = await fetchResource(url);
    if (res) {
      const type = guessType(url, res.type);
      if (opts.font || res.body.length <= INLINE_LIMIT) {
        out = `data:${type};base64,${res.body.toString("base64")}`;
        contributions.set(url, out.length);
      } else {
        const name = createHash("sha1").update(url).digest("hex").slice(0, 12) + "." + (EXT[type] ?? (new URL(url).pathname.split(".").pop() || "bin"));
        await mkdir(path.join(snapshotDir, "assets"), { recursive: true });
        await writeFile(path.join(snapshotDir, "assets", name), res.body);
        assetBytes += res.body.length;
        contributions.set(url, res.body.length);
        out = `assets/${name}`;
      }
    }
    resolved.set(url, out);
    return out;
  }

  async function replaceAsync(str: string, re: RegExp, fn: (...m: string[]) => Promise<string>) {
    const parts: Promise<string>[] = [];
    str.replace(re, (...m) => (parts.push(fn(...(m as string[]))), ""));
    const done = await Promise.all(parts);
    let i = 0;
    return str.replace(re, () => done[i++]);
  }

  function absolute(u: string, base: string) {
    try { return new URL(u, base).href; } catch { return null; }
  }

  async function processCss(css: string, base: string, depth = 0): Promise<string> {
    css = css.replace(/@charset\s+[^;]+;/gi, "");
    // Pull @imports out first so their already-processed contents are not rewritten twice.
    const imports: Promise<string>[] = [];
    css = css.replace(
      /@import\s+(?:url\(\s*(['"]?)([^'")]+)\1\s*\)|(['"])([^'"]+)\3)\s*([^;]*);/gi,
      (_m, _q1, u1, _q2, u2, media) => {
        imports.push((async () => {
          const url = absolute(u1 || u2, base);
          const res = depth < 5 && url ? await fetchResource(url) : null;
          return res && url ? wrapMedia(await processCss(res.body.toString("utf8"), url, depth + 1), media) : "";
        })());
        return `/*windre-import-${imports.length - 1}*/`;
      },
    );
    const done = await Promise.all(imports);
    const restore = (out: string) => out.replace(/\/\*windre-import-(\d+)\*\//g, (_m, i) => done[+i]);
    // Track @font-face blocks so their urls are treated as fonts even without a font extension.
    return restore(await replaceAsync(css, /(@font-face\s*\{[^}]*\})|url\(\s*(['"]?)(.*?)\2\s*\)/gi, async (m, fontFace, _q, u) => {
      if (fontFace) {
        return replaceAsync(fontFace, /url\(\s*(['"]?)(.*?)\1\s*\)/gi, async (_m2, _q2, fu) => {
          const url = absolute(fu, base);
          return url ? `url("${await embed(url, { font: true })}")` : _m2;
        });
      }
      if (!u || /^(data:|#|about:)/i.test(u)) return m;
      const url = absolute(u, base);
      if (!url) return "url(data:,)";
      return `url("${await embed(url, { font: FONT_RE.test(url) })}")`;
    }));
  }

  // Original stylesheet text is preferred over CSSOM serialization because it keeps vendor
  // prefixes Chromium drops. The page uses it only when its rule count matches the live sheet.
  const cssTexts: Record<string, string> = {};
  for (const [url, r] of cache) if (/text\/css/.test(r.type)) cssTexts[url] = r.body.toString("utf8");

  const collected = await page.evaluate(collectInPage, cssTexts);

  const pieces: string[] = [];
  for (const c of collected.chunks as Chunk[]) {
    if ("href" in c) {
      const res = await fetchResource(c.href);
      if (res) pieces.push(wrapMedia(await processCss(res.body.toString("utf8"), c.href), c.media));
    } else {
      pieces.push(wrapMedia(await processCss(c.css, c.base), c.media));
    }
  }
  const css = pieces.join("\n");

  const map: Record<string, string> = {};
  await Promise.all(collected.urls.map(async (u: string) => (map[u] = await embed(u, { font: FONT_RE.test(u) }))));
  const styleUrls: Record<string, string> = {};
  await Promise.all(collected.styleUrls.map(async (u: string) => (styleUrls[u] = await embed(u))));

  let html = await page.evaluate(serializeInPage, { map: { ...map, ...styleUrls }, css });

  // An image inlined more than once is written to assets/ instead, so its bytes appear once.
  for (const [url, out] of resolved) {
    if (!out.startsWith("data:image/") || out.length < 16 * 1024) continue;
    if (html.indexOf(out) === html.lastIndexOf(out)) continue;
    const res = cache.get(url);
    if (!res) continue;
    const type = guessType(url, res.type);
    const name = createHash("sha1").update(url).digest("hex").slice(0, 12) + "." + (EXT[type] ?? "bin");
    await mkdir(path.join(snapshotDir, "assets"), { recursive: true });
    await writeFile(path.join(snapshotDir, "assets", name), res.body);
    html = html.split(out).join(`assets/${name}`);
    resolved.set(url, `assets/${name}`);
    assetBytes += res.body.length;
    contributions.set(url, res.body.length);
  }
  const inlined = [...contributions].filter(([u]) => resolved.get(u)?.startsWith("data:")).reduce((a, [, n]) => a + n, 0);
  contributions.set("(markup and CSS)", Buffer.byteLength(html) - inlined);
  return { html, contributions, assetBytes };
}

function wrapMedia(css: string, media?: string) {
  media = (media ?? "").trim();
  return media && media !== "all" ? `@media ${media} {\n${css}\n}` : css;
}

/* ---------- functions below run inside the captured page ---------- */

function collectInPage(cssTexts: Record<string, string>) {
  const abs = (u: string | null, base = document.baseURI) => {
    if (!u) return null;
    try { return new URL(u, base).href; } catch { return null; }
  };
  const ruleCount = (text: string) => {
    if (/@import/i.test(text)) return -1;
    try { const s = new CSSStyleSheet(); s.replaceSync(text); return s.cssRules.length; } catch { return -1; }
  };

  type C = { css: string; base: string; media?: string } | { href: string; media?: string };
  function sheetChunks(sheet: CSSStyleSheet, media?: string): C[] {
    const base = sheet.href || document.baseURI;
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { return sheet.href ? [{ href: sheet.href, media }] : []; }
    const own = sheet.ownerNode as HTMLStyleElement | null;
    const original = sheet.href ? cssTexts[sheet.href] : own?.tagName === "STYLE" ? own.textContent : null;
    if (original && ruleCount(original) === rules.length) return [{ css: original, base, media }];
    const out: C[] = [];
    let buf = "";
    for (const r of Array.from(rules)) {
      if (r instanceof CSSImportRule) {
        if (buf) out.push({ css: buf, base, media }), (buf = "");
        const m = r.media.mediaText || media;
        if (r.styleSheet) out.push(...sheetChunks(r.styleSheet, m));
        else { const h = abs(r.href, base); if (h) out.push({ href: h, media: m }); }
      } else buf += r.cssText + "\n";
    }
    if (buf) out.push({ css: buf, base, media });
    return out;
  }

  const chunks: C[] = [];
  for (const s of Array.from(document.styleSheets)) {
    if (s.disabled) continue;
    const node = s.ownerNode as Element | null;
    if (node && node.closest("svg")) continue; // svg <style> stays in place
    chunks.push(...sheetChunks(s, s.media.mediaText));
  }
  for (const s of document.adoptedStyleSheets ?? []) chunks.push(...sheetChunks(s));

  // Capture live state onto attributes so it survives cloning.
  document.querySelectorAll("input").forEach((el) => {
    if (el.type === "checkbox" || el.type === "radio") el.toggleAttribute("checked", el.checked);
    else if (el.type !== "password" && el.type !== "file") el.setAttribute("value", el.value);
  });
  document.querySelectorAll("textarea").forEach((el) => (el.textContent = el.value));
  document.querySelectorAll("option").forEach((el) => el.toggleAttribute("selected", el.selected));
  document.querySelectorAll("img").forEach((el) => el.setAttribute("data-windre-src", el.currentSrc || el.src));
  document.querySelectorAll("canvas").forEach((el) => {
    try { el.setAttribute("data-windre-canvas", el.toDataURL()); } catch { /* tainted */ }
  });
  document.querySelectorAll("iframe, frame, object, embed").forEach((el) => {
    const r = el.getBoundingClientRect();
    el.setAttribute("data-windre-box", `${r.width}x${r.height}`);
  });

  const clone = document.documentElement.cloneNode(true) as HTMLElement;
  const urls = new Set<string>();
  const styleUrls = new Set<string>();

  clone.querySelectorAll("script, noscript, link, base, meta[http-equiv], meta[charset], style").forEach((el) => {
    if (el.tagName === "STYLE" && el.closest("svg")) return;
    el.remove();
  });
  clone.querySelectorAll("[data-windre-box]").forEach((el) => {
    const [w, h] = (el.getAttribute("data-windre-box") || "0x0").split("x");
    const ph = document.createElement("div");
    ph.className = el.className;
    ph.setAttribute("style", `width:${w}px;height:${h}px;background:#eee;`);
    el.replaceWith(ph);
  });
  clone.querySelectorAll("canvas[data-windre-canvas]").forEach((el) => {
    const img = document.createElement("img");
    img.src = el.getAttribute("data-windre-canvas")!;
    img.className = el.className;
    const st = el.getAttribute("style");
    if (st) img.setAttribute("style", st);
    img.width = (el as HTMLCanvasElement).width;
    el.replaceWith(img);
  });
  clone.querySelectorAll("picture source").forEach((el) => el.remove());

  const all = clone.querySelectorAll("*");
  for (const el of Array.from(all)) {
    for (const a of Array.from(el.attributes)) {
      const n = a.name.toLowerCase();
      if (n.startsWith("on") || n === "nonce" || n === "integrity") el.removeAttribute(a.name);
    }
    const style = el.getAttribute("style");
    if (style && /url\(/i.test(style)) {
      style.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (_m, _q, u) => {
        const a = !/^(data:|#)/i.test(u) && abs(u);
        if (a) { styleUrls.add(a); el.setAttribute("style", el.getAttribute("style")!.split(u).join(a)); }
        return "";
      });
    }
  }

  const setUrl = (el: Element, attr: string) => {
    const v = el.getAttribute(attr);
    if (!v || v.startsWith("data:")) return;
    if (attr.endsWith("href") && v.startsWith("#")) return; // in-document svg reference
    const a = abs(v);
    if (a) { el.setAttribute(attr, a); urls.add(a); } else el.removeAttribute(attr);
  };
  clone.querySelectorAll("img").forEach((el) => {
    const live = el.getAttribute("data-windre-src");
    el.removeAttribute("data-windre-src");
    if (live) el.setAttribute("src", live);
    ["srcset", "sizes", "loading", "decoding", "fetchpriority"].forEach((a) => el.removeAttribute(a));
    setUrl(el, "src");
  });
  clone.querySelectorAll("video, audio, source, track, input[type=image]").forEach((el) => {
    setUrl(el, "src");
    setUrl(el, "poster");
    el.removeAttribute("srcset");
  });
  clone.querySelectorAll("image, use, feImage").forEach((el) => {
    setUrl(el, "href");
    setUrl(el, "xlink:href");
  });

  clone.querySelectorAll("a[href], area[href]").forEach((el) => {
    const href = el.getAttribute("href")!;
    const a = abs(href);
    if (!a || /^javascript:/i.test(href)) return el.removeAttribute("href");
    let sameOrigin = false;
    try { sameOrigin = new URL(a).origin === location.origin; } catch { /* mailto etc */ }
    if (sameOrigin) {
      el.removeAttribute("href");
      el.setAttribute("data-windre-link", "");
      el.removeAttribute("target");
    } else {
      el.setAttribute("href", a);
      el.setAttribute("target", "_blank");
      el.setAttribute("rel", "noopener");
    }
  });
  clone.querySelectorAll("form").forEach((el) => el.removeAttribute("action"));
  clone.querySelectorAll("[data-windre-canvas],[data-windre-box]").forEach((el) => {
    el.removeAttribute("data-windre-canvas");
    el.removeAttribute("data-windre-box");
  });

  (window as any).__windreClone = clone;
  return {
    chunks,
    urls: [...urls],
    styleUrls: [...styleUrls],
  };
}

function serializeInPage({ map, css }: { map: Record<string, string>; css: string }) {
  const clone = (window as any).__windreClone as HTMLElement;
  const rewrite = (el: Element, attr: string) => {
    const v = el.getAttribute(attr);
    if (!v || v.startsWith("data:") || v.startsWith("#")) return;
    const r = map[v];
    if (r && r !== "data:,") el.setAttribute(attr, r);
    else el.removeAttribute(attr);
  };
  clone.querySelectorAll("img, video, audio, source, track, input").forEach((el) => {
    rewrite(el, "src");
    rewrite(el, "poster");
  });
  clone.querySelectorAll("image, use, feImage").forEach((el) => {
    rewrite(el, "href");
    rewrite(el, "xlink:href");
  });
  clone.querySelectorAll("[style]").forEach((el) => {
    const s = el.getAttribute("style")!;
    if (!/url\(/i.test(s)) return;
    el.setAttribute("style", s.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (m, _q, u) =>
      /^(data:|#)/i.test(u) ? m : `url("${map[u] ?? "data:,"}")`));
  });

  let head = clone.querySelector("head");
  if (!head) { head = document.createElement("head"); clone.prepend(head); }
  const style = document.createElement("style");
  style.textContent = css;
  head.prepend(style);
  // The guard: a frozen page may load only inline data and its own assets/ folder,
  // never run script, submit a form, or reach any other host.
  const csp = document.createElement("meta");
  csp.httpEquiv = "Content-Security-Policy";
  csp.content = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src data:; media-src 'self' data:; form-action 'none'; base-uri 'none'";
  head.prepend(csp);
  const charset = document.createElement("meta");
  charset.setAttribute("charset", "utf-8");
  head.prepend(charset);
  return "<!DOCTYPE html>\n" + clone.outerHTML;
}
