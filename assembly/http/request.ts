// Accessors for query parameters and JSON request bodies.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { QueryParamValues } from "@gameap/proto-as/assembly/proto/gameap/plugin/QueryParamValues";
import { JVal, parseJson } from "../json/parser";
import { ErrBox } from "./response";

export function queryFirst(req: HTTPRequest, name: string): string {
  const q = req.queryParams;
  if (q === null || !q.has(name)) {
    return "";
  }
  const v = q.get(name);
  if (v === null || v.values.length == 0) {
    return "";
  }
  return v.values[0];
}

export function queryHas(req: HTTPRequest, name: string): bool {
  const q = req.queryParams;
  return q !== null && q.has(name);
}

// All values for a query key. The host splits comma-containing values into
// separate entries, so `ids=a,b` and `ids=a&ids=b` both arrive as ["a","b"].
export function queryAll(req: HTTPRequest, name: string): string[] {
  const q = req.queryParams;
  if (q === null || !q.has(name)) {
    return [];
  }
  const v = q.get(name);
  if (v === null) {
    return [];
  }
  return v.values;
}

export function pathParam(params: Map<string, string>, name: string): string {
  return params.has(name) ? params.get(name) : "";
}

// Parse a JSON object body. On empty or malformed input sets a 400 and returns null.
export function parseBodyObj(req: HTTPRequest): JVal | null {
  const body = req.body;
  if (body === null || body.length == 0) {
    ErrBox.set(400, "INVALID_INPUT", "request body is required");
    return null;
  }
  const v = parseJson(body);
  if (v === null || !v.isObj()) {
    ErrBox.set(400, "INVALID_INPUT", "request body must be a JSON object");
    return null;
  }
  return v;
}
