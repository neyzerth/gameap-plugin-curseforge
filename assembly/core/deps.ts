// Recursive resolution of a version's required dependencies, breadth-first with a
// depth limit, a total cap and a cycle guard. Optional and incompatible edges are
// ignored. Nothing is downloaded here; the result feeds the preview and install
// endpoints.

import { ModrinthVersion } from "../modrinth/types";
import { LoaderSpec, loadersOverlap } from "../modrinth/loaders";
import { getVersion, listVersions } from "../modrinth/client";
import { InstalledMod, findByProject } from "../store/installed_repo";
import { Budget } from "./budget";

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
  versionId: string;
  depth: i32;
  requiredBy: string;

  constructor(projectId: string, versionId: string, depth: i32, requiredBy: string) {
    this.projectId = projectId;
    this.versionId = versionId;
    this.depth = depth;
    this.requiredBy = requiredBy;
  }
}

function enqueueRequired(queue: Edge[], version: ModrinthVersion, depth: i32): void {
  for (let i = 0; i < version.dependencies.length; i++) {
    const d = version.dependencies[i];
    if (d.dependencyType == "required") {
      queue.push(new Edge(d.projectId, d.versionId, depth, version.projectId));
    }
  }
}

export function resolveRequired(
  root: ModrinthVersion,
  spec: LoaderSpec,
  gameVersion: string,
  installed: InstalledMod[],
  budget: Budget
): ResolveResult {
  const result = new ResolveResult();
  const visited = new Set<string>();
  const queue = new Array<Edge>();
  enqueueRequired(queue, root, 1);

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
      result.warnings.push(new DepWarning("UNRESOLVED_DEPENDENCY", "", "a dependency has no project reference"));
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

    let version: ModrinthVersion | null = null;
    if (edge.versionId.length != 0) {
      version = getVersion(edge.versionId);
    } else {
      const list = listVersions(edge.projectId, spec, gameVersion);
      if (list !== null && list.length > 0) {
        version = list[0];
      }
    }
    if (version === null) {
      result.warnings.push(new DepWarning("NO_COMPATIBLE_VERSION", edge.projectId, "no compatible version found"));
      continue;
    }
    if (!loadersOverlap(spec, version.loaders)) {
      result.warnings.push(new DepWarning("INCOMPATIBLE", edge.projectId, "dependency is not compatible with this loader"));
      continue;
    }
    const file = version.pickPrimaryFile();
    if (file === null || file.url.length == 0) {
      result.warnings.push(new DepWarning("NO_FILE", edge.projectId, "dependency version has no downloadable file"));
      continue;
    }

    const dep = new ResolvedDep();
    dep.projectId = version.projectId.length != 0 ? version.projectId : edge.projectId;
    dep.versionId = version.id;
    dep.versionNumber = version.versionNumber;
    dep.filename = file.filename;
    dep.url = file.url;
    dep.size = file.size;
    dep.sha1 = file.sha1;
    dep.depth = edge.depth;
    dep.requiredBy = edge.requiredBy;
    result.deps.push(dep);

    enqueueRequired(queue, version, edge.depth + 1);
  }

  return result;
}
