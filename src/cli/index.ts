#!/usr/bin/env node
import path from "node:path";
import { CONFIG_FILE, ConfigError } from "./config.js";

const HELP = `windre: time travel for your personal site

Usage:
  npx windre init                Create windre.config.json
  npx windre capture [--force]   Freeze every version into the output folder

Options:
  --force          Recapture versions that already have a snapshot
  --config <file>  Use a config file other than ./${CONFIG_FILE}
`;

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const cwd = process.cwd();
  const ci = args.indexOf("--config");
  const configFile = path.resolve(cwd, ci >= 0 && args[ci + 1] ? args[ci + 1] : CONFIG_FILE);

  if (cmd === "init") {
    const { init } = await import("./init.js");
    await init(cwd);
  } else if (cmd === "capture") {
    const { capture } = await import("./capture.js");
    await capture(cwd, { force: args.includes("--force"), configFile });
  } else {
    console.log(HELP);
    if (cmd && cmd !== "--help" && cmd !== "-h") process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e instanceof ConfigError ? e.message : `windre: ${(e as Error).stack ?? e}`);
  process.exitCode = 1;
});
