// GET /servers/{id}/state — loader detection summary and installed count. Drives
// the header strip and the "vanilla has no loader" notice in the frontend.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { ServerCtx } from "./ctx";
import { pathParam, queryFirst } from "../http/request";
import { jsonResponse } from "../http/response";
import { JsonWriter } from "../json/writer";
import { resolveGame, VersionMode } from "../catalog/games";
import { resolveLoader, LoaderSpec } from "../modrinth/loaders";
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


export function handleState(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const ctx = ServerCtx.resolve(pathParam(params, "id"), true);
  if (ctx === null) {
    return null;
  }

  const installed = loadInstalled(ctx.serverId);
  const gameSpec = resolveGame(ctx.gameCode);
  let spec: LoaderSpec | null = null;
  if (gameSpec === null || gameSpec.code != "hytale") {
    spec = resolveLoader(queryFirst(req, "loader"));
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

  if (gameSpec !== null && gameSpec.code == "hytale") {
    // Hytale: loader is implicit — there is no `mod` server var to resolve.
    // Version comes from version.txt in the server dir (may be empty).
    const version = readServerText(ctx.nodeId, joinPath(ctx.rootAbs, gameSpec.versionFile));
    const info = getFileInfo(ctx.nodeId, joinPath(ctx.rootAbs, gameSpec.folder));
    w.key("loader");
    w.beginObj();
    w.key("value");
    w.str("hytale");
    w.key("supported");
    w.bool(true);
    w.key("project_type");
    w.str("mod");
    w.key("folder");
    w.str(gameSpec.folder);
    w.key("modrinth_loaders");
    w.beginArr();
    w.endArr();
    w.endObj();
    w.key("game_version");
    w.str(version);
    w.key("folder_exists");
    w.bool(info !== null && info.found);
    w.endObj();
    return jsonResponse(200, w.toBytes());
  }

  if (spec !== null) {
    w.key("loader");
    w.beginObj();
    w.key("value");
    w.str(spec.loader);
    w.key("supported");
    w.bool(spec.supported);
    w.key("project_type");
    w.str(spec.projectType);
    w.key("folder");
    w.str(spec.folder);
    w.key("modrinth_loaders");
    w.beginArr();
    for (let i = 0; i < spec.facetLoaders.length; i++) {
      w.str(spec.facetLoaders[i]);
    }
    w.endArr();
    w.endObj();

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
