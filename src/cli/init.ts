import { createInterface } from "node:readline/promises";
import { existsSync, readFileSync, statSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { CONFIG_FILE, MAX_ENTRIES, isImageSource, validateConfig, type VersionConfig } from "./config.js";
import { defaultBuild } from "./pm.js";

const OUT_GUESSES = ["dist", "build", "out", "_site", "public"];

export const CLOCK_SNIPPET = `<button data-windre aria-label="View past versions of this site">
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
       stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>
  </svg>
</button>`;

export function scriptTag(outputDir: string) {
  const pub = outputDir.replace(/\\/g, "/").replace(/^(\.\/)?(public|static)\//, "");
  return `<script src="/${pub}/widget.js" defer></script>`;
}

export async function init(cwd: string) {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
  // An async iterator, unlike rl.question, keeps lines that arrive early (piped or pasted input).
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (q: string, def = "") => {
    process.stdout.write(def ? `${q} (${def}): ` : `${q}: `);
    const r = await lines.next();
    if (!process.stdin.isTTY) process.stdout.write("\n");
    return (r.done ? "" : String(r.value).trim()) || def;
  };

  try {
    const file = path.join(cwd, CONFIG_FILE);
    if (existsSync(file) && !/^y/i.test(await ask(`${CONFIG_FILE} exists. Overwrite? y/N`, "N"))) return;

    const outputDir = await ask("Output folder", existsSync(path.join(cwd, "static")) && !existsSync(path.join(cwd, "public")) ? "static/windre" : "public/windre");
    const label = await ask("Label for the live site", "Now");
    const url = await ask("URL of the live page", "/");

    console.log(`\nAdd past versions one at a time, oldest first. Up to ${MAX_ENTRIES - 1}. Leave the source blank to finish.`);
    console.log("A source can be a repo folder, a folder of static files, or an image (.png, .jpg, .webp).\n");

    const versions: VersionConfig[] = [];
    while (versions.length < MAX_ENTRIES - 1) {
      const n = versions.length + 1;
      const source = await ask(`Version ${n} source`);
      if (!source) break;
      const abs = path.resolve(cwd, source);
      if (!existsSync(abs)) console.log(`  Note: ${abs} does not exist yet.`);

      let date = "";
      for (let tries = 0; !/^\d{4}-(0[1-9]|1[0-2])$/.test(date); tries++) {
        if (tries) console.log("  Use YYYY-MM, for example 2024-09.");
        if (tries > 5) throw new Error("No valid date given.");
        date = await ask(`Version ${n} date, YYYY-MM`);
      }
      const v: VersionConfig = { label: await ask(`Version ${n} label, optional`), date, source };

      const isDir = existsSync(abs) && statSync(abs).isDirectory();
      if (!isImageSource(source) && isDir && existsSync(path.join(abs, "package.json"))) {
        const pkg = JSON.parse(readFileSync(path.join(abs, "package.json"), "utf8"));
        if (pkg.scripts?.build) {
          v.build = await ask(`Version ${n} build command`, defaultBuild(abs));
          v.out = await ask(`Version ${n} build output folder`, OUT_GUESSES.find((d) => existsSync(path.join(abs, d))) ?? "dist");
          const node = pkg.engines?.node ?? "";
          const nv = await ask(`Version ${n} Node version, optional`, String(node).replace(/[^\d.]/g, "").split(".")[0] ?? "");
          if (nv) v.nodeVersion = nv;
        }
      }
      versions.push(v);
    }

    const config = validateConfig({ outputDir, current: { label, url }, versions });
    await writeFile(file, JSON.stringify(config, null, 2) + "\n");

    console.log(`\nWrote ${CONFIG_FILE}. Next, run \`npx windre capture\`.\n`);
    console.log("1. Paste this before </body>:\n");
    console.log("   " + scriptTag(outputDir) + "\n");
    console.log("2. Put data-windre on any element you want as the trigger. A starter, restyle or replace it:\n");
    console.log(CLOCK_SNIPPET.replace(/^/gm, "   ") + "\n");
  } finally {
    rl.close();
  }
}
