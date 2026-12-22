// GET /servers/{id}/state — loader detection summary and installed count. Drives
// the header strip and the "vanilla has no loader" notice in the frontend.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { ServerCtx } from "./ctx";
import { pathParam, queryFirst } from "../http/request";
import { jsonResponse } from "../http/response";
import { JsonWriter } from "../json/writer";
import { resolveLoader } from "../modrinth/loaders";
import { loadInstalled } from "../store/installed_repo";
import { getFileInfo } from "../host/nodefs";
import { joinPath } from "../core/paths";
import { PLUGIN_VERSION } from "../constants";
import { hasApiKey } from "../settings";

export function handleState(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const ctx = ServerCtx.resolve(pathParam(params, "id"), true);
  if (ctx === null) {
    return null;
  }

  const installed = loadInstalled(ctx.serverId);
  const spec = resolveLoader(queryFirst(req, "loader"));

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
