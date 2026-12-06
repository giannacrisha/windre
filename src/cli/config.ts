import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

export const MAX_ENTRIES = 5; // including `current`
export const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif)$/i;
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export interface VersionConfig {
  label?: string;
  date: string;
  source: string;
  build?: string;
  out?: string;
  nodeVersion?: string;
}

export interface WindreConfig {
  outputDir: string;
  current: { label: string; url: string };
  versions: VersionConfig[];
  /** Interface sound effects. Visitors can still mute them; false removes them. */
  sound: boolean;
}

export const CONFIG_FILE = "windre.config.json";

export class ConfigError extends Error {}

export async function loadConfig(file: string): Promise<WindreConfig> {
  if (!existsSync(file)) {
    throw new ConfigError(`No ${path.basename(file)} found. Run \`npx windre init\` first.`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(file, "utf8"));
  } catch (e) {
    throw new ConfigError(`${file} is not valid JSON: ${(e as Error).message}`);
  }
  return validateConfig(raw);
}

export function validateConfig(raw: unknown): WindreConfig {
  const errors: string[] = [];
  const obj = (raw ?? {}) as Record<string, unknown>;

  const outputDir = obj.outputDir ?? "public/windre";
  if (typeof outputDir !== "string" || !outputDir) errors.push("`outputDir` must be a non-empty string.");

  const cur = (obj.current ?? {}) as Record<string, unknown>;
  const current = {
    label: typeof cur.label === "string" ? cur.label : "Now",
    url: typeof cur.url === "string" && cur.url ? cur.url : "/",
  };

  const versions: VersionConfig[] = [];
  if (!Array.isArray(obj.versions)) {
    errors.push("`versions` must be an array (oldest to newest).");
  } else {
    if (obj.versions.length + 1 > MAX_ENTRIES) {
      errors.push(
        `Windre supports at most ${MAX_ENTRIES} versions including \`current\`, so \`versions\` can hold ${MAX_ENTRIES - 1}. Found ${obj.versions.length}.`,
      );
    }
    obj.versions.forEach((v: any, i: number) => {
      const where = `versions[${i}]`;
      if (!v || typeof v !== "object") return errors.push(`${where} must be an object.`);
      if (typeof v.source !== "string" || !v.source) errors.push(`${where}.source is required.`);
      if (typeof v.date !== "string" || !DATE_RE.test(v.date)) {
        errors.push(`${where}.date must be "YYYY-MM" (got ${JSON.stringify(v.date)}).`);
      }
      for (const k of ["label", "build", "out", "nodeVersion"] as const) {
        if (v[k] !== undefined && typeof v[k] !== "string") errors.push(`${where}.${k} must be a string.`);
      }
      if (v.out && !v.build) errors.push(`${where}.out is set but \`build\` is not.`);
      versions.push({
        label: v.label ?? "",
        date: v.date,
        source: v.source,
        build: v.build || undefined,
        out: v.out || undefined,
        nodeVersion: v.nodeVersion || undefined,
      });
    });
    for (let i = 1; i < versions.length; i++) {
      if (versions[i].date < versions[i - 1].date) {
        errors.push(`\`versions\` must be ordered oldest to newest: ${versions[i - 1].date} comes before ${versions[i].date}.`);
      }
    }
  }

  const sound = obj.sound ?? true;
  if (typeof sound !== "boolean") errors.push("`sound` must be true or false.");

  if (errors.length) throw new ConfigError("Invalid windre.config.json:\n  - " + errors.join("\n  - "));
  return { outputDir: outputDir as string, current, versions, sound: sound as boolean };
}

export function isImageSource(source: string) {
  return IMAGE_EXT.test(source);
}

export function currentMonth(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
