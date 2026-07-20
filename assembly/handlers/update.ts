// POST /servers/{id}/mods/update — replace an installed mod with a newer version.
// The new file is uploaded to a temp name, the old variants removed, then the temp
// moved into place, so an interrupted update never corrupts the live file. The
// enabled/disabled state is preserved.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { ServerCtx } from "./ctx";
import { pathParam, parseBodyObj } from "../http/request";
import { ApiError, errorResponse, jsonResponse } from "../http/response";
import { JsonWriter } from "../json/writer";
import { parseModRequest } from "./common";
import { resolveTargetVersion } from "./resolve";
import { InstalledMod, loadInstalled, saveInstalled, findByProject } from "../store/installed_repo";
import { downloadVerified, MAX_FILE_SIZE } from "../core/download";
import { targetPaths, ensureFolder, placeFile, removeVariants } from "../core/installer";
import { sanitizeFileName, joinPath, TMP_SUFFIX } from "../core/paths";
import { moveFile } from "../host/nodefs";
import { Budget, Clock } from "../core/budget";

export function handleUpdate(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const budget = new Budget();
  const ctx = ServerCtx.resolve(pathParam(params, "id"), true);
  if (ctx === null) {
    return null;
  }
  const body = parseBodyObj(req);
  if (body === null) {
    return null;
  }
  const mr = parseModRequest(body);
  if (mr === null) {
    return null;
  }

  const installed = loadInstalled(ctx.serverId);
  const idx = findByProject(installed, mr.projectId);
  if (idx < 0) {
    return errorResponse(new ApiError(404, "NOT_INSTALLED", "mod is not installed"));
  }
  const entry = installed[idx];

  const version = resolveTargetVersion(mr.projectId, mr.versionId, mr.spec, mr.gameVersion);
  if (version === null) {
    return null;
  }
  if (version.id == entry.versionId) {
    return errorResponse(new ApiError(409, "ALREADY_INSTALLED", "already on the requested version"));
  }

  const file = version.pickPrimaryFile();
  if (file === null || file.url.length == 0) {
    return errorResponse(new ApiError(422, "UNSUPPORTED_FILE_TYPE", "version has no downloadable file"));
  }
  const newFilename = sanitizeFileName(file.filename);
  if (newFilename.length == 0) {
    return errorResponse(new ApiError(422, "UNSUPPORTED_FILE_TYPE", "mod file is not a valid .jar"));
  }
  if (file.size > MAX_FILE_SIZE) {
    return errorResponse(new ApiError(413, "MOD_TOO_LARGE", "file exceeds the 64 MB limit"));
  }

  const outcome = downloadVerified(file.url, file.size, file.sha1, budget);
  const dlErr = outcome.err;
  if (dlErr !== null) {
    return errorResponse(dlErr);
  }

  const paths = targetPaths(ctx, entry.folder, newFilename);
  const folderErr = ensureFolder(ctx, paths.folderAbs);
  if (folderErr !== null) {
    return errorResponse(folderErr);
  }

  // Preserve disabled state: the on-disk name keeps the .disabled suffix if the mod
  // was disabled, but the canonical KV filename is always the enabled name.
  const finalAbs = entry.enabled ? paths.enabledAbs : paths.disabledAbs;
  const tmpAbs = joinPath(paths.folderAbs, newFilename + TMP_SUFFIX);

  const placeErr = placeFile(ctx, tmpAbs, outcome.bytes!);
  if (placeErr !== null) {
    return errorResponse(placeErr);
  }

  const oldPaths = targetPaths(ctx, entry.folder, entry.filename);
  removeVariants(ctx, oldPaths, entry.filename);

  const mv = moveFile(ctx.nodeId, tmpAbs, finalAbs);
  if (mv === null || !mv.success) {
    return errorResponse(new ApiError(502, "NODE_OPERATION_FAILED", "failed to move the updated file into place; a temp file may remain: " + newFilename + TMP_SUFFIX));
  }

  const prevVersionId = entry.versionId;
  const prevVersionNumber = entry.versionNumber;
  const prevFilename = entry.filename;

  entry.versionId = version.id;
  entry.versionNumber = version.versionNumber;
  entry.name = version.name.length != 0 ? version.name : entry.name;
  entry.filename = newFilename;
  entry.size = file.size;
  entry.sha1 = file.sha1;
  entry.gameVersion = mr.gameVersion.length != 0 ? mr.gameVersion : entry.gameVersion;
  entry.updatedAt = Clock.unixSeconds();

  if (!saveInstalled(ctx.serverId, installed)) {
    return errorResponse(new ApiError(500, "STORAGE_WRITE_FAILED", "file updated but the record could not be persisted"));
  }

  const w = new JsonWriter();
  w.beginObj();
  w.key("mod");
  writeEntry(w, entry);
  w.key("previous");
  w.beginObj();
  w.key("version_id");
  w.str(prevVersionId);
  w.key("version_number");
  w.str(prevVersionNumber);
  w.key("filename");
  w.str(prevFilename);
  w.endObj();
  w.endObj();
  return jsonResponse(200, w.toBytes());
}

function writeEntry(w: JsonWriter, m: InstalledMod): void {
  w.beginObj();
  w.key("project_id");
  w.str(m.projectId);
  w.key("name");
  w.str(m.name);
  w.key("version_id");
  w.str(m.versionId);
  w.key("version_number");
  w.str(m.versionNumber);
  w.key("filename");
  w.str(m.filename);
  w.key("enabled");
  w.bool(m.enabled);
  w.key("size");
  w.uint(m.size);
  w.endObj();
}
