// Resolves a file's required dependencies (relationType 3) recursively and
// without downloading anything, so the preview endpoint can confirm the full
// set and total size before installing. The shape is the same one the
// Modrinth handler produced — the frontend never changed.
//
// CurseForge relations (file.dependencies):
//   1 Include, 2 Optional, 3 Required, 4 Tool, 5 Incompatible, 6 Embedded.
// Required edges are followed (breadth-first, depth-capped, cycle-guarded).
// The newest compatible file of each required mod is picked (game-version +
// loader filter like the rest of the backend). Optional/incompatible edges
// only surface as warnings when relevant (an incompatible mod that is
// already installed, an optional one for information).

import { CfFile } from "../curseforge/types";
import { CfLoaderSpec, fileMatchesLoaderFile } from "../curseforge/loaders";
import { getFile, listFiles } from "../curseforge/client";
import { InstalledMod, findByProject } from "../store/installed_repo";
import { Budget } from "./budget";
import { fileMatchesVersion } from "./version-check";

const MAX_DEPTH: i32 = 5;
const MAX_DEPS: i32 = 20;
const DEP_RESERVE_MS: i64 = 2_000;

export class ResolvedDep {
  projectId: string = "";
  versionId: string = "";
  versionNumber: string = "";
  filename: string = "";
  url: string = "";
  size: u64 = 0;
  sha1: string = "";
  depth: i32 = 0;
  requiredBy: string = "";
  alreadyInstalled: bool = false;
}

export class DepWarning {
  code: string;
  projectId: string;
  message: string;

  constructor(code: string, projectId: string, message: string) {
    this.code = code;
    this.projectId = projectId;
    this.message = message;
  }
}

export class ResolveResult {
  deps: ResolvedDep[] = [];
  warnings: DepWarning[] = [];
}

class Edge {
  projectId: string;
  depth: i32;
  requiredBy: string;

  constructor(projectId: string, depth: i32, requiredBy: string) {
    this.projectId = projectId;
    this.depth = depth;
    this.requiredBy = requiredBy;
  }
}

// Enqueue required (relationType 3) edges of `file`, and flag incompatible
// ones the server already has installed.
function enqueueRequired(queue: Edge[], file: CfFile, depth: i32, installed: InstalledMod[], result: ResolveResult): void {
  for (let i = 0; i < file.dependencies.length; i++) {
    const d = file.dependencies[i];
    if (d.relationType == 3) {
      queue.push(new Edge(d.modId, depth, file.modId));
    } else if (d.relationType == 5 && findByProject(installed, d.modId) >= 0) {
      result.warnings.push(new DepWarning("INCOMPATIBLE_INSTALLED", d.modId, "an installed mod is incompatible with this one"));
    }
  }
}

// Newest file of `modId` that satisfies loader + game version, or null.
function newestCompatible(modId: string, spec: CfLoaderSpec, gameVersion: string): CfFile | null {
  const list = listFiles(modId, gameVersion, spec.modLoaderType, 0, 50);
  if (list === null) {
    return null;
  }
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    if (fileMatchesLoaderFile(spec, f) && fileMatchesVersion(f, gameVersion)) {
      return f;
    }
  }
  return null;
}

export function resolveRequired(
  root: CfFile,
  spec: CfLoaderSpec,
  gameVersion: string,
  installed: InstalledMod[],
  budget: Budget
): ResolveResult {
  const result = new ResolveResult();
  const visited = new Set<string>();
  const queue = new Array<Edge>();
  enqueueRequired(queue, root, 1, installed, result);

  let head = 0;
  while (head < queue.length) {
    if (result.deps.length >= MAX_DEPS) {
      result.warnings.push(new DepWarning("TOO_MANY_DEPENDENCIES", "", "dependency graph too large; some were skipped"));
      break;
    }
    const edge = queue[head++];

    if (edge.depth > MAX_DEPTH) {
      result.warnings.push(new DepWarning("DEPTH_LIMIT", edge.projectId, "dependency nesting too deep; pruned"));
      continue;
    }
    if (edge.projectId.length == 0) {
      result.warnings.push(new DepWarning("UNRESOLVED_DEPENDENCY", "", "a dependency has no mod reference"));
      continue;
    }
    if (visited.has(edge.projectId)) {
      continue;
    }
    visited.add(edge.projectId);

    if (findByProject(installed, edge.projectId) >= 0) {
      const dep = new ResolvedDep();
      dep.projectId = edge.projectId;
      dep.depth = edge.depth;
      dep.requiredBy = edge.requiredBy;
      dep.alreadyInstalled = true;
      result.deps.push(dep);
      continue;
    }

    if (!budget.allow(DEP_RESERVE_MS)) {
      result.warnings.push(new DepWarning("TIME_BUDGET_EXCEEDED", edge.projectId, "ran out of time resolving dependencies"));
      break;
    }

    const file = newestCompatible(edge.projectId, spec, gameVersion);
    if (file === null) {
      result.warnings.push(new DepWarning("NO_COMPATIBLE_VERSION", edge.projectId, "no compatible version found"));
      continue;
    }

    const dep = new ResolvedDep();
    dep.projectId = file.modId.length != 0 ? file.modId : edge.projectId;
    dep.versionId = file.id;
    dep.versionNumber = file.displayName;
    dep.filename = file.fileName;
    dep.url = file.downloadUrl;
    dep.size = file.fileLength;
    dep.sha1 = file.sha1();
    dep.depth = edge.depth;
    dep.requiredBy = edge.requiredBy;
    result.deps.push(dep);

    enqueueRequired(queue, file, edge.depth + 1, installed, result);
  }

  return result;
}

// Fetch one file through the typed client (used by handlers that only need
// the record, e.g. metadata for the distribution check).
export function fetchFileRecord(modId: string, fileId: string): CfFile | null {
  return getFile(modId, fileId);
}
