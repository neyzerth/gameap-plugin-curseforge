// Instantiates the debug wasm with mocked gameap-* host modules, a fake WASI clock
// and env.abort, and exposes typed callers for the plugin ABI.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { S, enc, dec } from "./proto.mjs";
import { HostMock } from "./hostmock.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const WASM_PATH = resolve(here, "..", "..", "build", "curseforge.debug.wasm");

const ERR_BIT = 0x80000000;

export async function loadPlugin(mock = new HostMock()) {
  const bytes = readFileSync(WASM_PATH);
  const module = new WebAssembly.Module(bytes);

  let instance = null;
  const memory = () => new Uint8Array(instance.exports.memory.buffer);
  const view = () => new DataView(instance.exports.memory.buffer);

  // Fake clock: monotonic advances a little each read; realtime is fixed.
  const clock = { monotonicNs: 1_000_000_000n, realtimeNs: 1_700_000_000_000_000_000n };

  function guestReturn(respBytes) {
    if (!respBytes || respBytes.length === 0) {
      return 0n;
    }
    const ptr = instance.exports.malloc(respBytes.length);
    memory().set(respBytes, ptr);
    return (BigInt(ptr) << 32n) | BigInt(respBytes.length >>> 0);
  }

  function hostImport(module_, fn) {
    return (ptr, size) => {
      const req = memory().slice(ptr, ptr + size);
      const resp = mock.handle(module_, fn, req);
      return guestReturn(resp);
    };
  }

  const imports = {};
  for (const imp of WebAssembly.Module.imports(module)) {
    imports[imp.module] = imports[imp.module] || {};
    if (imp.module.startsWith("gameap-")) {
      imports[imp.module][imp.name] = hostImport(imp.module, imp.name);
    }
  }
  imports["env"] = {
    abort: (msgPtr, filePtr, line, col) => {
      throw new Error(`wasm abort at ${line}:${col}`);
    },
    "console.log": () => {},
  };
  imports["wasi_snapshot_preview1"] = {
    clock_time_get: (id, precision, resultPtr) => {
      const ns = id === 0 ? clock.realtimeNs : clock.monotonicNs;
      clock.monotonicNs += 1_000_000n; // 1ms per read
      view().setBigUint64(resultPtr, ns, true);
      return 0;
    },
    fd_write: () => 0,
    proc_exit: () => {
      throw new Error("proc_exit");
    },
    random_get: () => 0,
    environ_sizes_get: () => 0,
    environ_get: () => 0,
  };

  instance = await WebAssembly.instantiate(module, imports);

  function callRaw(name, reqBytes) {
    let ptr = 0;
    let len = 0;
    if (reqBytes && reqBytes.length > 0) {
      len = reqBytes.length;
      ptr = instance.exports.malloc(len);
      memory().set(reqBytes, ptr);
    }
    const packed = instance.exports[name](ptr, len);
    const rptr = Number(packed >> 32n);
    const rawSize = Number(packed & 0xffffffffn);
    const isError = (rawSize & ERR_BIT) !== 0;
    const rsize = rawSize & ~ERR_BIT;
    const out = rsize > 0 ? memory().slice(rptr, rptr + rsize) : new Uint8Array(0);
    if (rptr !== 0) {
      instance.exports.free(rptr);
    }
    if (ptr !== 0) {
      instance.exports.free(ptr);
    }
    return { isError, bytes: out };
  }

  function apiVersion() {
    return instance.exports.plugin_service_api_version();
  }

  function getInfo() {
    return dec(S.plugin.PluginInfoSchema, callRaw("plugin_service_get_info", null).bytes);
  }

  function getHttpRoutes() {
    return dec(S.plugin.GetHTTPRoutesResponseSchema, callRaw("plugin_service_get_http_routes", null).bytes);
  }

  function getServerAbilities() {
    return dec(S.plugin.GetServerAbilitiesResponseSchema, callRaw("plugin_service_get_server_abilities", null).bytes);
  }

  function getSubscribedEvents() {
    return dec(S.plugin.GetSubscribedEventsResponseSchema, callRaw("plugin_service_get_subscribed_events", null).bytes);
  }

  function getFrontendBundle() {
    return dec(S.plugin.GetFrontendBundleResponseSchema, callRaw("plugin_service_get_frontend_bundle", null).bytes);
  }

  function handleEvent(eventObj) {
    const reqBytes = enc(S.plugin.EventSchema, eventObj);
    return dec(S.plugin.EventResultSchema, callRaw("plugin_service_handle_event", reqBytes).bytes);
  }

  // http({method, path, query:{k:[v]}, pathParams:{k:v}, body:obj|string})
  function http({ method = "GET", path = "/", query = {}, pathParams = {}, body = null } = {}) {
    const queryParams = {};
    for (const [k, v] of Object.entries(query)) {
      queryParams[k] = { values: Array.isArray(v) ? v : [String(v)] };
    }
    let bodyBytes = new Uint8Array(0);
    if (body != null) {
      const text = typeof body === "string" ? body : JSON.stringify(body);
      bodyBytes = new TextEncoder().encode(text);
    }
    const reqBytes = enc(S.plugin.HTTPRequestSchema, {
      method,
      path,
      headers: {},
      pathParams,
      queryParams,
      body: bodyBytes,
    });
    const res = callRaw("plugin_service_handle_http_request", reqBytes);
    const resp = dec(S.plugin.HTTPResponseSchema, res.bytes);
    const text = new TextDecoder().decode(resp.body);
    let json = null;
    try {
      json = text.length ? JSON.parse(text) : null;
    } catch (_e) {
      json = null;
    }
    return { status: resp.statusCode, headers: resp.headers, text, json, bytes: resp.body };
  }

  function testSha1(data) {
    const res = callRaw("__test_sha1", data);
    return new TextDecoder().decode(res.bytes);
  }

  function testCfParse(bytes) {
    const res = callRaw("__test_cf_parse", bytes);
    return JSON.parse(new TextDecoder().decode(res.bytes));
  }

  function testCfLoader(name) {
    const res = callRaw("__test_cf_loader", new TextEncoder().encode(name));
    return JSON.parse(new TextDecoder().decode(res.bytes));
  }

  function testCfGame(code) {
    const res = callRaw("__test_cf_game", new TextEncoder().encode(code));
    return JSON.parse(new TextDecoder().decode(res.bytes));
  }

  function testHtmlText(html) {
    const res = callRaw("__test_html_text", new TextEncoder().encode(html));
    return new TextDecoder().decode(res.bytes);
  }

  function testCfFingerprint(bytes) {
    const res = callRaw("__test_cf_fingerprint", bytes);
    return JSON.parse(new TextDecoder().decode(res.bytes)).fingerprint;
  }

  function testCfFingerprintStream(bytes) {
    const res = callRaw("__test_cf_fingerprint_stream", bytes);
    return JSON.parse(new TextDecoder().decode(res.bytes));
  }

  return {
    mock,
    instance,
    apiVersion,
    getInfo,
    getHttpRoutes,
    getServerAbilities,
    getSubscribedEvents,
    getFrontendBundle,
    handleEvent,
    http,
    testSha1,
    testCfParse,
    testCfLoader,
    testCfGame,
    testHtmlText,
    testCfFingerprint,
    testCfFingerprintStream,
    callRaw,
  };
}

export { HostMock };
