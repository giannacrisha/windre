import { spawn } from "node:child_process";

export interface BuildResult { ok: boolean; tail: string[]; code: number | null }

/** Run a shell command in `cwd`, streaming nothing, keeping the last lines for error reports. */
export function runBuild(cmd: string, cwd: string, timeoutMs = 15 * 60 * 1000): Promise<BuildResult> {
  return new Promise((resolve) => {
    const lines: string[] = [];
    let partial = "";
    const keep = (buf: Buffer) => {
      const parts = (partial + buf.toString()).split(/\r?\n/);
      partial = parts.pop() ?? "";
      lines.push(...parts);
      if (lines.length > 200) lines.splice(0, lines.length - 200);
    };
    const child = spawn(cmd, { cwd, shell: true, env: { ...process.env, CI: "1" } });
    const timer = setTimeout(() => child.kill("SIGTERM"), timeoutMs);
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    child.on("error", (e) => lines.push(e.message));
    child.on("close", (code) => {
      clearTimeout(timer);
      if (partial) lines.push(partial);
      resolve({ ok: code === 0, code, tail: lines.slice(-20) });
    });
  });
}
