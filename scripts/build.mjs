import { build } from "esbuild";
import { execSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { gzipSync } from "node:zlib";

rmSync("dist", { recursive: true, force: true });
execSync("npx tsc -p tsconfig.json", { stdio: "inherit" }); // CLI + type declarations
mkdirSync("dist/widget", { recursive: true });

await build({
  entryPoints: ["src/widget/index.ts"], outfile: "dist/widget/widget.js",
  bundle: true, format: "iife", minify: true, target: "es2019", legalComments: "none",
});
await build({
  entryPoints: ["src/widget/widget.css"], outfile: "dist/widget/widget.css", minify: true,
});
await build({
  entryPoints: ["src/react/index.ts"], outfile: "dist/react/index.js",
  bundle: true, format: "esm", target: "es2019", external: ["react"],
});

const js = readFileSync("dist/widget/widget.js");
const css = readFileSync("dist/widget/widget.css");
const kb = (b) => (b.length / 1024).toFixed(1) + "KB";
console.log(`widget.js ${kb(js)} (${kb(gzipSync(js))} gz), widget.css ${kb(css)} (${kb(gzipSync(css))} gz)`);
