import { createHash } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser } from "playwright";
import { currentMonth, isImageSource, loadConfig, type VersionConfig, type WindreConfig } from "./config.js";
import { freeze, type ResponseCache } from "./freeze.js";
import { adaptCommand, detectPM } from "./pm.js";
import { runBuild } from "./build.js";
import { serveStatic } from "./serve.js";

export const VIEWPORT = { width: 1440, height: 900 };
const SIZE_WARN = 3 * 1024 * 1024;
const MAX_CANVAS = 16000;

type Entry = Record<string, unknown> & { id: string; date: string; label: string; kind: "frozen" | "image" | "live" };
interface Failure { id: string; date: string; reason: string; detail?: string[] }

const fmtBytes = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.round(n / 1024)}KB`);

export async function capture(cwd: string, opts: { force?: boolean; configFile: string }) {
  const config = await loadConfig(opts.configFile);
  const outDir = path.resolve(cwd, config.outputDir);
  await mkdir(path.join(outDir, "snapshots"), { recursive: true });
  await copyWidget(outDir);

  const entries: Entry[] = [];
  const failures: Failure[] = [];
  let browser: Browser | null = null;
  const getBrowser = async () => (browser ??= await launch());

  try {
    for (const [i, v] of config.versions.entries()) {
      const id = `v${i + 1}`;
      const dir = path.join(outDir, "snapshots", id);
      const key = createHash("sha1").update(JSON.stringify([v.source, v.date, v.build, v.out])).digest("hex");
      const metaFile = path.join(dir, "meta.json");
      const tag = `${id} (${v.date})`;

      if (!opts.force && existsSync(metaFile)) {
        const meta = JSON.parse(await readFile(metaFile, "utf8"));
        if (meta.key === key) {
          console.log(`- ${tag}: already captured, skipping. Use --force to redo.`);
          entries.push({ ...meta.entry, label: v.label ?? "" });
          continue;
        }
      }

      console.log(`- ${tag}: ${v.source}`);
      await rm(dir, { recursive: true, force: true });
      await mkdir(dir, { recursive: true });
      try {
        const entry = await captureVersion(id, v, cwd, dir, getBrowser);
        await writeFile(metaFile, JSON.stringify({ key, entry }, null, 2));
        entries.push(entry);
        console.log(`  done`);
      } catch (e) {
        const f = e instanceof CaptureFailure ? e.failure : { reason: (e as Error).message };
        failures.push({ id, date: v.date, ...f });
        await rm(dir, { recursive: true, force: true });
        console.log(`  FAILED: ${f.reason}`);
        if (f.detail?.length) console.log(f.detail.map((l) => "    | " + l).join("\n"));
        console.log(`  Tip: if this repo no longer builds, point \`source\` at a screenshot (e.g. ./manual/${id}.png) instead.`);
      }
    }
  } finally {
    await (browser as Browser | null)?.close();
  }

  entries.push({ id: "current", label: config.current.label, date: currentMonth(), kind: "live", url: config.current.url });
  const manifest = { version: 1, generatedAt: new Date().toISOString(), captureViewport: VIEWPORT, sound: config.sound, entries };
  await writeFile(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  console.log(`\nWrote ${path.relative(cwd, outDir)}/manifest.json with ${entries.length} entries.`);
  if (failures.length) {
    console.log(`\n${failures.length} version(s) failed and were left out:`);
    for (const f of failures) console.log(`  - ${f.id} (${f.date}): ${f.reason}`);
    console.log(
      "\nTo include a version that will not build, take a full-page screenshot of it (from the Wayback Machine, an old" +
        "\nscreenshot, or anywhere else), save it in your project, and set that version's `source` to the image path," +
        '\nfor example "source": "./manual/v1.png". Then run `npx windre capture` again.',
    );
    process.exitCode = 1;
  }
}

class CaptureFailure extends Error {
  constructor(public failure: { reason: string; detail?: string[] }) { super(failure.reason); }
}

async function captureVersion(id: string, v: VersionConfig, cwd: string, dir: string, getBrowser: () => Promise<Browser>): Promise<Entry> {
  const source = path.resolve(cwd, v.source);
  if (!existsSync(source)) throw new CaptureFailure({ reason: `source not found: ${source}` });
  const base = { id, label: v.label ?? "", date: v.date };

  if (isImageSource(source)) {
    const name = "image" + path.extname(source).toLowerCase();
    await copyFile(source, path.join(dir, name));
    const rel = `snapshots/${id}/${name}`;
    return { ...base, kind: "image", image: rel, poster: rel };
  }
  if (!statSync(source).isDirectory()) throw new CaptureFailure({ reason: `source is neither a folder nor an image: ${source}` });

  let root = source;
  if (v.build) {
    const cmd = adaptCommand(v.build, detectPM(source));
    console.log(`  building: ${cmd}`);
    const res = await runBuild(cmd, source);
    if (!res.ok) {
      const nodeHint = v.nodeVersion && !process.versions.node.startsWith(v.nodeVersion + ".")
        ? ` This version expects Node ${v.nodeVersion}; you are on ${process.versions.node}. Try \`nvm use ${v.nodeVersion}\`.`
        : "";
      throw new CaptureFailure({ reason: `build failed (exit ${res.code}): ${cmd}.${nodeHint}`, detail: res.tail });
    }
    root = path.join(source, v.out ?? "dist");
    if (!existsSync(root)) throw new CaptureFailure({ reason: `build succeeded but output folder "${v.out ?? "dist"}" does not exist` });
  }
  if (!existsSync(path.join(root, "index.html"))) throw new CaptureFailure({ reason: `no index.html in ${root}` });

  const server = await serveStatic(root);
  const browser = await getBrowser();
  const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2, serviceWorkers: "block" });
  try {
    const page = await ctx.newPage();
    const cache: ResponseCache = new Map();
    const pending: Promise<void>[] = [];
    page.on("response", (r) => {
      if (r.status() >= 300) return;
      pending.push(r.body().then((body) => void cache.set(r.url(), { body, type: r.headers()["content-type"] ?? "" }), () => {}));
    });

    await page.goto(server.url, { waitUntil: "networkidle", timeout: 60000 });
    await page.evaluate(() => document.fonts.ready.then(() => {}));
    await page.evaluate(async () => {
      const step = Math.max(400, innerHeight * 0.75);
      for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
        scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 120));
      }
      scrollTo(0, document.documentElement.scrollHeight);
      await new Promise((r) => setTimeout(r, 200));
      scrollTo(0, 0);
    });
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(500);
    await Promise.all(pending);
    // Entrance animations would otherwise be caught mid-fade in the poster. Infinite ones throw on finish and keep running.
    await page.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch {} }));

    const documentHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    const png = await page.screenshot({ fullPage: true, type: "png" });
    await writeFile(path.join(dir, "poster.webp"), await toWebp(browser, png));

    const { html, contributions, assetBytes } = await freeze(page, ctx, cache, dir);
    await writeFile(path.join(dir, "index.html"), html);

    const total = Buffer.byteLength(html) + assetBytes;
    if (total > SIZE_WARN) {
      console.log(`  WARNING: snapshot is ${fmtBytes(total)} (over ${fmtBytes(SIZE_WARN)}). Largest contributors:`);
      [...contributions].sort((a, b) => b[1] - a[1]).slice(0, 5)
        .forEach(([u, n]) => console.log(`    ${fmtBytes(n).padStart(7)}  ${u.replace(server.url, "/")}`));
    }
    return {
      ...base, kind: "frozen",
      html: `snapshots/${id}/index.html`, poster: `snapshots/${id}/poster.webp`, documentHeight,
    };
  } finally {
    await ctx.close();
    await server.close();
  }
}

/** Convert a PNG to WebP with Chromium's own encoder, so the CLI needs no image library. */
async function toWebp(browser: Browser, png: Buffer): Promise<Buffer> {
  const page = await browser.newPage();
  try {
    const dataUrl: string = await page.evaluate(async ({ b64, max }) => {
      const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
      const bmp = await createImageBitmap(blob);
      const s = Math.min(1, max / bmp.height);
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * s);
      c.height = Math.round(bmp.height * s);
      c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
      return c.toDataURL("image/webp", 0.8);
    }, { b64: png.toString("base64"), max: MAX_CANVAS });
    return Buffer.from(dataUrl.split(",")[1], "base64");
  } finally {
    await page.close();
  }
}

async function launch(): Promise<Browser> {
  let pw: typeof import("playwright");
  try {
    pw = await import("playwright");
  } catch {
    throw new Error("Playwright is not installed. Run `npm i -D playwright`.");
  }
  const executablePath = process.env.WINDRE_CHROMIUM_PATH || undefined;
  try {
    return await pw.chromium.launch({ executablePath });
  } catch (e) {
    const msg = (e as Error).message;
    if (/Executable doesn't exist/i.test(msg)) {
      throw new Error("Chromium for Playwright is missing. Run `npx playwright install chromium`, or set WINDRE_CHROMIUM_PATH to a Chromium binary.");
    }
    throw e;
  }
}

async function copyWidget(outDir: string) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const f of ["widget.js", "widget.css"]) {
    await copyFile(path.join(here, "..", "widget", f), path.join(outDir, f));
  }
}

export type { WindreConfig };
