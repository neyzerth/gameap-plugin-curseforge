// Admin-only plugin settings: the CurseForge API key. Stored encrypted in
// gameap-secrets; responses only ever carry a masked hint. The verify call is
// the cheapest games list probe (pageSize=1).

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { parseBodyObj } from "../http/request";
import { ErrBox, jsonResponse } from "../http/response";
import { JsonWriter } from "../json/writer";
import { fetch } from "../host/http";
import {
  CF_BASE_URL,
  apiKeyHint,
  clearApiKey,
  getApiKey,
  hasApiKey,
  hasSecretsGrant,
  looksLikeApiKey,
  setApiKey,
} from "../settings";

function settingsJson(): HTTPResponse {
  const w = new JsonWriter();
  w.beginObj();
  w.key("api_key_set");
  w.bool(hasApiKey());
  w.key("api_key_hint");
  w.str(apiKeyHint());
  w.key("secrets_grant");
  w.bool(hasSecretsGrant());
  w.endObj();
  return jsonResponse(200, w.toBytes());
}

export function handleGetSettings(_req: HTTPRequest): HTTPResponse | null {
  return settingsJson();
}

export function handlePutSettings(req: HTTPRequest): HTTPResponse | null {
  const body = parseBodyObj(req);
  if (body === null) {
    return null;
  }
  const key = body.getStr("api_key", "").trim();
  if (!looksLikeApiKey(key)) {
    ErrBox.set(400, "INVALID_INPUT", "api_key looks invalid (min. 16 chars, no spaces)");
    return null;
  }
  if (!setApiKey(key)) {
    ErrBox.set(502, "SECRET_SET_FAILED", "could not store the API key in the encrypted secrets store");
    return null;
  }
  return settingsJson();
}

export function handleDeleteSettings(_req: HTTPRequest): HTTPResponse | null {
  clearApiKey();
  return settingsJson();
}

export function handleVerifySettings(_req: HTTPRequest): HTTPResponse | null {
  const key = getApiKey();
  if (key.length == 0) {
    ErrBox.set(503, "SETUP_REQUIRED", "CurseForge API key is not configured");
    return null;
  }
  const headers = new Map<string, string>();
  headers.set("x-api-key", key);
  headers.set("Accept", "application/json");
  const resp = fetch("GET", CF_BASE_URL + "/games?index=0&pageSize=1", headers, 10);
  let ok = false;
  let status = "unreachable";
  if (resp !== null) {
    if (resp.statusCode == 200) {
      ok = true;
      status = "ok";
    } else if (resp.statusCode == 401 || resp.statusCode == 403) {
      status = "invalid_key";
    } else {
      status = "upstream_error";
    }
  }
  const w = new JsonWriter();
  w.beginObj();
  w.key("ok");
  w.bool(ok);
  w.key("status");
  w.str(status);
  w.endObj();
  return jsonResponse(200, w.toBytes());
}
