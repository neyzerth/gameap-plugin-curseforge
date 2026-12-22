// GET /servers/{id}/state — loader detection summary and installed count. Drives
// the header strip and the "vanilla has no loader" notice in the frontend.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { ServerCtx } from "./ctx";
import { pathParam, queryFirst } from "../http/request";
import { jsonResponse } from "../http/response";
import { JsonWriter } from "../json/writer";
import { VersionMode } from "../catalog/games";
import { CfLoaderSpec, resolveCfLoaderForGame } from "../curseforge/loaders";
import { loadInstalled } from "../store/installed_repo";
import { getFileInfo, download } from "../host/nodefs";
import { joinPath } from "../core/paths";
import { PLUGIN_VERSION } from "../constants";
import { hasApiKey } from "../settings";

// Read a small text file from the server dir (Hytale's version.txt). Returns
// "" when the file is missing/unreadable. Newlines are trimmed; download()
// caps the body host-side, and version files are a few bytes.
function readServerText(nodeId: u64, path: string): string {
  const resp = download(nodeId, path);
  if (resp === null || resp.error.length != 0 || resp.content === null) {
    return "";
  }
  const buf = resp.content;
  let s = String.UTF8.decode(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  // Trim trailing CR/LF/space from the single-line version string.
  while (s.length > 0) {
    const c = s.charCodeAt(s.length - 1);
    if (c == 0x0a || c == 0x0d || c == 0x20 || c == 0x09) {
      s = s.substr(0, s.length - 1);
    } else {
      break;
    }
  }
  while (s.length > 0) {
    const c = s.charCodeAt(0);
    if (c == 0x0a || c == 0x0d || c == 0x20 || c == 0x09) {
      s = s.substr(1);
    } else {
      break;
    }
  }
  return s;
}

function writeLoader(w: JsonWriter, spec: CfLoaderSpec, gameId: i32): void {
  w.beginObj();
  w.key("value");
  w.str(spec.loader);
  w.key("supported");
  w.bool(spec.supported);
  w.key("project_type");
  w.str(spec.classId == 5 ? "plugin" : "mod");
  w.key("folder");
  w.str(spec.folder);
  w.key("modrinth_loaders");
  w.beginArr();
  for (let i = 0; i < spec.loaderNames.length; i++) {
    w.str(spec.loaderNames[i]);
  }
  w.endArr();
  w.key("cf_game_id");
  w.int(gameId);
  w.key("cf_class_id");
  w.int(spec.classId);
  w.key("mod_loader_type");
  w.int(spec.modLoaderType);
  w.key("game_versions");
  w.beginArr();
  for (let i = 0; i < spec.loaderNames.length; i++) {
    w.str(spec.loaderNames[i]);
  }
  w.endArr();
  w.endObj();
}

export function handleState(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const ctx = ServerCtx.resolve(pathParam(params, "id"), true);
  if (ctx === null) {
    return null;
  }

  const installed = loadInstalled(ctx.serverId);
  const gameSpec = ctx.game;
  if (gameSpec === null) {
    return null;
  }

  const w = new JsonWriter();
  w.beginObj();
  w.key("server_id");
  w.uint(ctx.serverId);
  w.key("node_id");
  w.uint(ctx.nodeId);
  w.key("game");
  w.beginObj();
  w.key("code");
  w.str(ctx.gameCode);
  w.key("engine");
  w.str(ctx.engine);
  w.endObj();
  w.key("plugin_version");
  w.str(PLUGIN_VERSION);
  w.key("installed_count");
  w.int(installed.length);
  w.key("api_key_configured");
  w.bool(hasApiKey());

  if (!gameSpec.loaderAware) {
    // Hytale: loader is implicit — there is no `mod` server var to resolve.
    // Version comes from version.txt in the server dir (may be empty).
    const version = gameSpec.versionMode == VersionMode.VersionFile
      ? readServerText(ctx.nodeId, joinPath(ctx.rootAbs, gameSpec.versionFile))
      : "";
    const info = getFileInfo(ctx.nodeId, joinPath(ctx.rootAbs, gameSpec.folder));
    const spec = resolveCfLoaderForGame(gameSpec.code, "");
    if (spec !== null) {
      w.key("loader");
      writeLoader(w, spec, gameSpec.cfGameId);
    } else {
      w.key("loader");
      w.nul();
    }
    w.key("game_version");
    w.str(version);
    w.key("folder_exists");
    w.bool(info !== null && info.found);
    w.endObj();
    return jsonResponse(200, w.toBytes());
  }

  const spec = resolveCfLoaderForGame(gameSpec.code, queryFirst(req, "loader"));
  if (spec !== null) {
    w.key("loader");
    writeLoader(w, spec, gameSpec.cfGameId);

    if (spec.supported) {
      const info = getFileInfo(ctx.nodeId, joinPath(ctx.rootAbs, spec.folder));
      w.key("folder_exists");
      w.bool(info !== null && info.found);
    }
  } else {
    w.key("loader");
    w.nul();
  }

  w.endObj();
  return jsonResponse(200, w.toBytes());
}
