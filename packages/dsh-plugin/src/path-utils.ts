import { isAbsolute, relative } from "node:path";

/**
 * Whether `candidate` lies strictly below `root` after path resolution.
 *
 * `relative()` alone is not enough: "" means the same path, and a result that
 * starts with ".." (or is absolute, for a different drive) means outside.
 * Every bundled-asset and workspace-file containment check uses this one rule.
 */
export function isStrictlyInside(root: string, candidate: string): boolean {
  const inside = relative(root, candidate);
  return inside !== "" && !inside.startsWith("..") && !isAbsolute(inside);
}
