/**
 * Runs the project's own wrangler, without going through a shell.
 *
 * This existed because of a real failure. The scripts here called `npx
 * wrangler ...` with `shell: true` on Windows, which is the one platform where
 * that matters: Node has no way to pass an argument list to cmd.exe, so it
 * joins the arguments into a single command line and does not quote them.
 * `--command "ALTER TABLE action_log ADD COLUMN actor TEXT;"` arrived as nine
 * separate arguments, wrangler read `--command` as `ALTER`, and the migration
 * failed with "Unknown arguments: TABLE, action_log, ADD". On macOS and Linux
 * the same code worked, which is how it shipped.
 *
 * The shell was only ever there because `npx` on Windows is `npx.cmd`, and a
 * batch file cannot be executed without one -- Node refuses outright since the
 * fix for CVE-2024-27980. So npx is skipped: wrangler's entry point is a plain
 * .js file, and Node can run that directly on every platform. No shell means
 * the argument list is passed through as given, spaces, semicolons, quotes and
 * all, and the path to the project may contain spaces too.
 */
import { spawnSync, type SpawnSyncOptions } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

/** Resolved from the project being operated on, not from this file's location. */
function wranglerEntry(): string {
  const resolve = createRequire(path.join(process.cwd(), "package.json"));
  // The package's own manifest, since the bin script is not an entry point and
  // cannot be resolved directly.
  const manifest = resolve.resolve("wrangler/package.json");
  return path.join(path.dirname(manifest), "bin", "wrangler.js");
}

export function runWrangler(
  args: string[],
  options: SpawnSyncOptions = {},
): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, [wranglerEntry(), ...args], {
    ...options,
    shell: false,
  });
}
