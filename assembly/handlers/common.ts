// Shared request-body parsing and InstalledMod construction for the mutation
// handlers.

import { JVal } from "../json/parser";
import { LoaderSpec, resolveLoader } from "../modrinth/loaders";
import { isValidProjectRef } from "../core/paths";
import { ErrBox } from "../http/response";

export class ModRequest {
  spec: LoaderSpec;
  gameVersion: string;
  projectId: string;
  versionId: string;

  constructor(spec: LoaderSpec, gameVersion: string, projectId: string, versionId: string) {
    this.spec = spec;
    this.gameVersion = gameVersion;
    this.projectId = projectId;
    this.versionId = versionId;
  }
}

// Parse the loader/game_version/project_id/version_id fields common to install,
// update and preview. Sets ErrBox and returns null on invalid input.
export function parseModRequest(body: JVal): ModRequest | null {
  const spec = resolveLoader(body.getStr("loader", ""));
  if (spec === null) {
    ErrBox.set(400, "INVALID_INPUT", "unknown loader");
    return null;
  }
  if (!spec.supported) {
    ErrBox.set(422, "LOADER_UNSUPPORTED", "vanilla servers have no mod loader");
    return null;
  }
  const projectId = body.getStr("project_id", "");
  if (!isValidProjectRef(projectId)) {
    ErrBox.set(400, "INVALID_INPUT", "invalid project_id");
    return null;
  }
  const gameVersion = body.getStr("game_version", "");
  const versionId = body.getStr("version_id", "");
  return new ModRequest(spec, gameVersion, projectId, versionId);
}
