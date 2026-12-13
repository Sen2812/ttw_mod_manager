import * as fs from "fs";
import * as path from "path";

/** Pick the first candidate whose builtin-features/ folder exists. */
export function resolveBuiltinFeaturesResourcesRoot(candidates: string[]): string {
  for (const root of candidates) {
    if (root && fs.existsSync(path.join(root, "builtin-features"))) return root;
  }
  return candidates.find(Boolean) ?? "";
}
