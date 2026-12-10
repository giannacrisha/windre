// Builds the GitHub Pages site into _site/: the landing page from site/, the guide and
// reference from docs/*.md, and the captured example from example/site/public/windre.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { marked } from "marked";

const OUT = "_site";
const REPO = "https://github.com/giannacrisha/windre";
const pages = [
  { md: "docs/guide.md", dir: "guide", nav: "guide", title: "Guide" },
  { md: "docs/reference.md", dir: "docs", nav: "reference", title: "Reference" },
];

const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, "").replace(/&#?\w+;|[^\w\s-]/g, "").trim().replace(/\s+/g, "-");
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

marked.use({
  renderer: {
    heading({ tokens, depth }) {
      const text = this.parser.parseInline(tokens);
      return `<h${depth} id="${slug(text)}">${text}</h${depth}>\n`;
    },
  },
});

const nav = (here) => `<header class="top">
  <a class="mark" href="../">Windre</a>
  <nav aria-label="Site">
    ${pages.map((p) => `<a href="../${p.dir}/"${p.nav === here ? ' aria-current="page"' : ""}>${p.nav}</a>`).join("\n    ")}
    <a href="${REPO}">github</a>
  </nav>
</header>`;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);
cpSync("site", OUT, { recursive: true });
cpSync("docs/demo.png", `${OUT}/demo.png`);
if (existsSync("example/site/public/windre/manifest.json")) cpSync("example/site/public/windre", `${OUT}/windre`, { recursive: true });
else console.warn("No captured example in example/site/public/windre: the landing page demo will not open.");

for (const p of pages) {
  const md = readFileSync(p.md, "utf8")
    .replace(/\]\(reference\.md\)/g, "](../docs/)")
    .replace(/\]\(guide\.md\)/g, "](../guide/)");
  const body = marked.parse(md);
  const h1 = body.match(/<h1[^>]*>(.*?)<\/h1>/)?.[1] ?? p.title;
  const toc = [...body.matchAll(/<h2 id="([^"]+)">(.*?)<\/h2>/g)]
    .map(([, id, t]) => `<li><a href="#${id}">${t}</a></li>`).join("\n        ");
  mkdirSync(`${OUT}/${p.dir}`, { recursive: true });
  writeFileSync(`${OUT}/${p.dir}/index.html`, `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(h1.replace(/<[^>]+>/g, ""))} · Windre</title>
  <meta name="description" content="Windre lets visitors scrub back through old versions of your personal site.">
  <link rel="stylesheet" href="../style.css">
</head>
<body class="doc">
  <a class="skip" href="#main">skip to content</a>
  ${nav(p.nav)}
  <div class="doc-grid">
    <aside class="toc" aria-label="On this page">
      <p>On this page</p>
      <ol>
        ${toc}
      </ol>
    </aside>
    <main id="main" class="prose">
${body}
      <p class="edit"><a href="${REPO}/blob/main/${p.md}">Edit this page on GitHub</a></p>
    </main>
  </div>
</body>
</html>
`);
}
console.log(`Wrote ${OUT}/ (landing, ${pages.map((p) => p.dir).join(", ")})`);
