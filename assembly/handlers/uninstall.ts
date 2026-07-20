// DELETE /servers/{id}/mods/{project} — remove a mod's file(s) and its KV record.
// Dependencies that were installed only for this mod are reported as orphaned so the
// frontend can offer cleanup; they are not auto-removed.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { ServerCtx } from "./ctx";
import { pathParam } from "../http/request";
import { ApiError, errorResponse, jsonResponse } from "../http/response";
import { JsonWriter } from "../json/writer";
import { InstalledMod, loadInstalled, saveInstalled, findByProject } from "../store/installed_repo";
import { targetPaths, removeVariants } from "../core/installer";
import { isValidProjectRef } from "../core/paths";

export function handleUninstall(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const ctx = ServerCtx.resolve(pathParam(params, "id"), true);
  if (ctx === null) {
    return null;
  }
  const project = pathParam(params, "project");
  if (!isValidProjectRef(project)) {
    return errorResponse(new ApiError(400, "INVALID_INPUT", "invalid project id"));
  }

  const installed = loadInstalled(ctx.serverId);
  const idx = findByProject(installed, project);
  if (idx < 0) {
    return errorResponse(new ApiError(404, "NOT_INSTALLED", "mod is not installed"));
  }
  const entry = installed[idx];

  const paths = targetPaths(ctx, entry.folder, entry.filename);
  const removed = removeVariants(ctx, paths, entry.filename);

  // Reload the latest list right before the transform so a concurrent install/toggle
  // that ran while this request was downloading is not overwritten. Match the target
  // by projectId (its index may have shifted in the fresh list).
  const latest = loadInstalled(ctx.serverId);

  // Drop this project from the dependency lists of remaining entries and collect
  // those that become orphaned (installed only as a dependency of this project).
  const orphaned = new Array<string>();
  const remaining = new Array<InstalledMod>();
  for (let i = 0; i < latest.length; i++) {
    const m = latest[i];
    if (m.projectId == entry.projectId) {
      continue;
    }
    if (m.installedAsDependency) {
      const nextDeps = new Array<string>();
      for (let j = 0; j < m.dependencyOf.length; j++) {
        if (m.dependencyOf[j] != entry.projectId) {
          nextDeps.push(m.dependencyOf[j]);
        }
      }
      m.dependencyOf = nextDeps;
      if (nextDeps.length == 0) {
        orphaned.push(m.projectId);
      }
    }
    remaining.push(m);
  }

  if (!saveInstalled(ctx.serverId, remaining)) {
    return errorResponse(new ApiError(500, "STORAGE_WRITE_FAILED", "files removed but the record could not be updated"));
  }

  const w = new JsonWriter();
  w.beginObj();
  w.key("removed");
  w.bool(true);
  w.key("project_id");
  w.str(entry.projectId);
  w.key("files_removed");
  w.beginArr();
  for (let i = 0; i < removed.length; i++) {
    w.str(removed[i]);
  }
  w.endArr();
  w.key("orphaned_dependencies");
  w.beginArr();
  for (let i = 0; i < orphaned.length; i++) {
    w.str(orphaned[i]);
  }
  w.endArr();
  w.endObj();
  return jsonResponse(200, w.toBytes());
}
