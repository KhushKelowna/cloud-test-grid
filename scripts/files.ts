import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** Every file called `name` under `root`, at any depth. An absent root has none. */
export function findFiles(root: string, name: string): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root).flatMap((entry) => {
    const path = join(root, entry);
    if (statSync(path).isDirectory()) return findFiles(path, name);
    return entry === name ? [path] : [];
  });
}
