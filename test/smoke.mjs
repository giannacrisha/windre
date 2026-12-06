// End-to-end smoke test of the widget against the captured example site: open, step, mute, Home, Esc.
// Usage: node test/smoke.mjs [chromium|firefox|webkit ...]   (run `capture` in example/site first)
import path from "node:path";
import { existsSync } from "node:fs";
import * as pw from "playwright";
import { serveStatic } from "../dist/cli/serve.js";

const root = path.resolve("example/site/public");
if (!existsSync(path.join(root, "windre/manifest.json"))) {
  console.error("No manifest. Run: cd example/site && node ../../dist/cli/index.js capture");
  process.exit(1);
}
const engines = process.argv.slice(2).length ? process.argv.slice(2) : ["chromium", "firefox", "webkit"];
const server = await serveStatic(root);
let failed = 0;

for (const name of engines) {
  const errors = [];
  const browser = await pw[name].launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(server.url);
    await page.waitForFunction(() => window.windre);

    const trigger = page.locator("[data-windre]");
    await trigger.click();
    const open = page.locator("#windre-root .windre-overlay.windre-open");
    await open.waitFor();
    if ((await trigger.getAttribute("aria-expanded")) !== "true") throw new Error("aria-expanded not set");

    const slider = page.locator("#windre-root [role=slider]");
    const now = Number(await slider.getAttribute("aria-valuenow"));
    await page.keyboard.press("ArrowLeft");
    if (Number(await slider.getAttribute("aria-valuenow")) !== now - 1) throw new Error("ArrowLeft did not step back");
    await page.locator("#windre-root .windre-stage.windre-loaded").first().waitFor({ timeout: 10000 });

    const mute = page.locator("#windre-root .windre-mute");
    if ((await mute.getAttribute("aria-pressed")) !== "false") throw new Error("sound should start on");
    await mute.click();
    if ((await mute.getAttribute("aria-pressed")) !== "true") throw new Error("mute did not toggle");
    if ((await page.evaluate(() => localStorage.getItem("windre-sound"))) !== "off") throw new Error("mute not remembered");
    await mute.click();
    await slider.focus();

    await page.keyboard.press("Home");
    if ((await slider.getAttribute("aria-valuenow")) !== "0") throw new Error("Home did not jump to oldest");

    await page.keyboard.press("Escape");
    await page.locator("#windre-root").waitFor({ state: "detached", timeout: 3000 });
    if ((await page.evaluate(() => document.activeElement?.hasAttribute("data-windre"))) !== true) {
      throw new Error("focus did not return to the trigger");
    }
    if (errors.length) throw new Error("page errors: " + errors.join("; "));
    console.log(`ok   ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${e.message}`);
  } finally {
    await browser.close();
  }
}
await server.close();
process.exit(failed ? 1 : 0);
