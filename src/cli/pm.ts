import { existsSync } from "node:fs";
import path from "node:path";

export type PM = "npm" | "pnpm" | "yarn" | "bun";

export function detectPM(dir: string): PM {
  const has = (f: string) => existsSync(path.join(dir, f));
  if (has("pnpm-lock.yaml")) return "pnpm";
  if (has("yarn.lock")) return "yarn";
  if (has("bun.lockb") || has("bun.lock")) return "bun";
  return "npm";
}

/** Rewrite npm verbs in a build command to the package manager the lockfile asks for. */
export function adaptCommand(cmd: string, pm: PM): string {
  if (pm === "npm") return cmd;
  const install = pm === "yarn" ? "yarn install --frozen-lockfile" : `${pm} install --frozen-lockfile`;
  return cmd
    .replace(/\bnpm (ci|install|i)\b/g, install)
    .replace(/\bnpm run\b/g, `${pm} run`);
}

export function defaultBuild(dir: string) {
  const pm = detectPM(dir);
  if (pm === "npm" && !existsSync(path.join(dir, "package-lock.json"))) return "npm install && npm run build";
  return adaptCommand("npm ci && npm run build", pm);
}
