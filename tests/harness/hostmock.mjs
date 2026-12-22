// Scriptable in-memory implementations of the gameap-* host modules, plus call
// recording. Each handler receives a decoded request object and returns a plain
// object to be encoded as the response, or null for an empty response.

import { S, enc, dec } from "./proto.mjs";

const FILE_TYPE_DIR = 1;
const FILE_TYPE_FILE = 2;

export class HostMock {
  constructor() {
    this.servers = new Map(); // id -> {gameId, dsId, dir, name}
    this.games = new Map(); // code -> {code, engine}
    this.nodes = new Map(); // id -> {id, workPath}
    this.storage = new Map(); // key -> Uint8Array
    this.cache = new Map(); // key -> Uint8Array
    this.files = new Map(); // `${nodeId}:${path}` -> {content, type}
    this.secrets = new Map(); // key -> string (encrypted store stand-in)
    this.secretsFail = false; // simulate a missing/misconfigured encrypted store
    this.grants = ["files", "manage_servers"]; // permissions granted to this plugin
    this.fetchHandler = null; // (req) => {statusCode, headers, body, error}
    this.calls = []; // {module, fn, req}
    this.logs = [];
  }

  record(module, fn, req) {
    this.calls.push({ module, fn, req });
  }

  callsFor(module, fn) {
    return this.calls.filter((c) => c.module === module && c.fn === fn);
  }

  // ---- fixtures ----
  addServer(id, { gameId = "minecraft", dsId = 1, dir = "servers/mc", name = "MC" } = {}) {
    this.servers.set(BigInt(id), { id: BigInt(id), gameId, dsId: BigInt(dsId), dir, name });
    return this;
  }
  addGame(code, engine) {
    this.games.set(code, { code, engine });
    return this;
  }
  addNode(id, workPath) {
    this.nodes.set(BigInt(id), { id: BigInt(id), workPath });
    return this;
  }
  putFile(nodeId, path, content = new Uint8Array(0), type = FILE_TYPE_FILE) {
    this.files.set(`${nodeId}:${path}`, { content, type });
    return this;
  }

  // ---- host module dispatch ----
  handle(module, fn, reqBytes) {
    switch (`${module}.${fn}`) {
      case "gameap-log.log":
        return this.log(reqBytes);
      case "gameap-cache.get":
        return this.cacheGet(reqBytes);
      case "gameap-cache.set":
        return this.cacheSet(reqBytes);
      case "gameap-storage.get":
        return this.storageGet(reqBytes);
      case "gameap-storage.set":
        return this.storageSet(reqBytes);
      case "gameap-storage.delete":
        return this.storageDelete(reqBytes);
      case "gameap-secrets.get":
        return this.secretGet(reqBytes);
      case "gameap-secrets.set":
        return this.secretSet(reqBytes);
      case "gameap-secrets.delete":
        return this.secretDelete(reqBytes);
      case "gameap-secrets.list_keys":
        return this.secretListKeys(reqBytes);
      case "gameap-host.get_grants":
        return this.getGrants(reqBytes);
      case "gameap-host.get_host_info":
        return this.getHostInfo(reqBytes);
      case "gameap-http.fetch":
        return this.httpFetch(reqBytes);
      case "gameap-servers.get_server":
        return this.getServer(reqBytes);
      case "gameap-games.get_game":
        return this.getGame(reqBytes);
      case "gameap-nodes.get_node":
        return this.getNode(reqBytes);
      case "gameap-nodefs.read_dir":
        return this.readDir(reqBytes);
      case "gameap-nodefs.mk_dir":
        return this.mkDir(reqBytes);
      case "gameap-nodefs.move":
        return this.moveFile(reqBytes);
      case "gameap-nodefs.upload":
        return this.upload(reqBytes);
      case "gameap-nodefs.remove":
        return this.remove(reqBytes);
      case "gameap-nodefs.get_file_info":
        return this.getFileInfo(reqBytes);
      case "gameap-nodefs.download":
        return this.download(reqBytes);
      default:
        throw new Error(`unmocked host call ${module}.${fn}`);
    }
  }

  log(bytes) {
    const req = dec(S.sdkLog.LogRequestSchema, bytes);
    this.logs.push({ level: req.level, message: req.message });
    this.record("gameap-log", "log", req);
    return enc(S.sdkLog.LogResponseSchema, {});
  }

  cacheGet(bytes) {
    const req = dec(S.sdkCache.CacheGetRequestSchema, bytes);
    this.record("gameap-cache", "get", req);
    const v = this.cache.get(req.key);
    return enc(S.sdkCache.CacheGetResponseSchema, v ? { value: v, found: true } : { found: false });
  }
  cacheSet(bytes) {
    const req = dec(S.sdkCache.CacheSetRequestSchema, bytes);
    this.record("gameap-cache", "set", req);
    this.cache.set(req.key, req.value);
    return enc(S.sdkCache.CacheSetResponseSchema, { success: true });
  }

  storageGet(bytes) {
    const req = dec(S.sdkStorage.StorageGetRequestSchema, bytes);
    this.record("gameap-storage", "get", req);
    const v = this.storage.get(req.key);
    return enc(S.sdkStorage.StorageGetResponseSchema, v ? { payload: v, found: true } : { found: false });
  }
  storageSet(bytes) {
    const req = dec(S.sdkStorage.StorageSetRequestSchema, bytes);
    this.record("gameap-storage", "set", req);
    this.storage.set(req.key, req.payload);
    return enc(S.sdkStorage.StorageSetResponseSchema, { success: true });
  }
  storageDelete(bytes) {
    const req = dec(S.sdkStorage.StorageDeleteRequestSchema, bytes);
    this.record("gameap-storage", "delete", req);
    this.storage.delete(req.key);
    return enc(S.sdkStorage.StorageDeleteResponseSchema, { success: true });
  }

  secretFail() {
    return this.secretsFail ? { error: "gameap-secrets requires ENCRYPTION_KEY to be configured" } : null;
  }

  secretGet(bytes) {
    const req = dec(S.sdkSecrets.SecretGetRequestSchema, bytes);
    this.record("gameap-secrets", "get", req);
    const fail = this.secretFail();
    if (fail) return enc(S.sdkSecrets.SecretGetResponseSchema, { found: false, ...fail });
    const v = this.secrets.get(req.key);
    return enc(S.sdkSecrets.SecretGetResponseSchema, v !== undefined ? { value: v, found: true } : { found: false });
  }
  secretSet(bytes) {
    const req = dec(S.sdkSecrets.SecretSetRequestSchema, bytes);
    this.record("gameap-secrets", "set", req);
    const fail = this.secretFail();
    if (fail) return enc(S.sdkSecrets.SecretSetResponseSchema, { success: false, ...fail });
    this.secrets.set(req.key, req.value);
    return enc(S.sdkSecrets.SecretSetResponseSchema, { success: true });
  }
  secretDelete(bytes) {
    const req = dec(S.sdkSecrets.SecretDeleteRequestSchema, bytes);
    this.record("gameap-secrets", "delete", req);
    const fail = this.secretFail();
    if (fail) return enc(S.sdkSecrets.SecretDeleteResponseSchema, { success: false, ...fail });
    this.secrets.delete(req.key);
    return enc(S.sdkSecrets.SecretDeleteResponseSchema, { success: true });
  }
  secretListKeys(bytes) {
    const req = dec(S.sdkSecrets.SecretListKeysRequestSchema, bytes);
    this.record("gameap-secrets", "list_keys", req);
    const fail = this.secretFail();
    if (fail) return enc(S.sdkSecrets.SecretListKeysResponseSchema, { keys: [], ...fail });
    const prefix = req.keyPrefix || "";
    const keys = [...this.secrets.keys()].filter((k) => k.startsWith(prefix));
    return enc(S.sdkSecrets.SecretListKeysResponseSchema, { keys });
  }

  getGrants(bytes) {
    const req = dec(S.sdkHost.GetGrantsRequestSchema, bytes);
    this.record("gameap-host", "get_grants", req);
    return enc(S.sdkHost.GetGrantsResponseSchema, { permissions: this.grants });
  }
  getHostInfo(bytes) {
    const req = dec(S.sdkHost.GetHostInfoRequestSchema, bytes);
    this.record("gameap-host", "get_host_info", req);
    return enc(S.sdkHost.GetHostInfoResponseSchema, {
      panelVersion: "4.5.11-test",
      pluginApiVersion: 1,
      modules: ["gameap-secrets", "gameap-host", "gameap-storage", "gameap-http"],
      instanceId: "test-instance",
    });
  }

  httpFetch(bytes) {
    const req = dec(S.sdkHttp.HTTPFetchRequestSchema, bytes);
    this.record("gameap-http", "fetch", req);
    let res = { statusCode: 200, headers: {}, body: new Uint8Array(0), error: "" };
    if (this.fetchHandler) {
      const out = this.fetchHandler(req) || {};
      res = Object.assign(res, out);
    }
    return enc(S.sdkHttp.HTTPFetchResponseSchema, res);
  }

  getServer(bytes) {
    const req = dec(S.sdkServers.GetServerRequestSchema, bytes);
    this.record("gameap-servers", "get_server", req);
    const s = this.servers.get(req.id);
    if (!s) return enc(S.sdkServers.GetServerResponseSchema, { found: false });
    return enc(S.sdkServers.GetServerResponseSchema, {
      server: { id: s.id, gameId: s.gameId, dsId: s.dsId, dir: s.dir, name: s.name },
      found: true,
    });
  }
  getGame(bytes) {
    const req = dec(S.sdkGames.GetGameRequestSchema, bytes);
    this.record("gameap-games", "get_game", req);
    const g = this.games.get(req.code);
    if (!g) return enc(S.sdkGames.GetGameResponseSchema, { found: false });
    return enc(S.sdkGames.GetGameResponseSchema, { game: { code: g.code, engine: g.engine }, found: true });
  }
  getNode(bytes) {
    const req = dec(S.sdkNodes.GetNodeRequestSchema, bytes);
    this.record("gameap-nodes", "get_node", req);
    const n = this.nodes.get(req.id);
    if (!n) return enc(S.sdkNodes.GetNodeResponseSchema, { found: false });
    return enc(S.sdkNodes.GetNodeResponseSchema, { node: { id: n.id, workPath: n.workPath }, found: true });
  }

  readDir(bytes) {
    const req = dec(S.sdkNodefs.ReadDirRequestSchema, bytes);
    this.record("gameap-nodefs", "read_dir", req);
    const prefix = `${req.nodeId}:${req.path}/`;
    const files = [];
    let dirExists = this.files.has(`${req.nodeId}:${req.path}`);
    for (const [k, v] of this.files) {
      if (k.startsWith(prefix)) {
        const name = k.slice(prefix.length);
        if (!name.includes("/")) {
          files.push({ name, size: BigInt(v.content.length), type: v.type });
          dirExists = true;
        }
      }
    }
    if (!dirExists) {
      return enc(S.sdkNodefs.ReadDirResponseSchema, { error: "directory not found" });
    }
    return enc(S.sdkNodefs.ReadDirResponseSchema, { files });
  }
  mkDir(bytes) {
    const req = dec(S.sdkNodefs.MkDirRequestSchema, bytes);
    this.record("gameap-nodefs", "mk_dir", req);
    this.files.set(`${req.nodeId}:${req.path}`, { content: new Uint8Array(0), type: FILE_TYPE_DIR });
    return enc(S.sdkNodefs.MkDirResponseSchema, { success: true });
  }
  moveFile(bytes) {
    const req = dec(S.sdkNodefs.MoveRequestSchema, bytes);
    this.record("gameap-nodefs", "move", req);
    const src = `${req.nodeId}:${req.source}`;
    const dst = `${req.nodeId}:${req.destination}`;
    const f = this.files.get(src);
    if (!f) return enc(S.sdkNodefs.MoveResponseSchema, { success: false, error: "source missing" });
    this.files.delete(src);
    this.files.set(dst, f);
    return enc(S.sdkNodefs.MoveResponseSchema, { success: true });
  }
  upload(bytes) {
    const req = dec(S.sdkNodefs.UploadRequestSchema, bytes);
    this.record("gameap-nodefs", "upload", req);
    this.files.set(`${req.nodeId}:${req.path}`, { content: req.content, type: FILE_TYPE_FILE });
    return enc(S.sdkNodefs.UploadResponseSchema, { success: true });
  }
  remove(bytes) {
    const req = dec(S.sdkNodefs.RemoveRequestSchema, bytes);
    this.record("gameap-nodefs", "remove", req);
    this.files.delete(`${req.nodeId}:${req.path}`);
    return enc(S.sdkNodefs.RemoveResponseSchema, { success: true });
  }
  getFileInfo(bytes) {
    const req = dec(S.sdkNodefs.GetFileInfoRequestSchema, bytes);
    this.record("gameap-nodefs", "get_file_info", req);
    const f = this.files.get(`${req.nodeId}:${req.path}`);
    if (!f) return enc(S.sdkNodefs.GetFileInfoResponseSchema, { found: false });
    return enc(S.sdkNodefs.GetFileInfoResponseSchema, {
      file: { name: req.path, size: BigInt(f.content.length), type: f.type },
      found: true,
    });
  }
  download(bytes) {
    const req = dec(S.sdkNodefs.DownloadRequestSchema, bytes);
    this.record("gameap-nodefs", "download", req);
    const f = this.files.get(`${req.nodeId}:${req.path}`);
    if (!f) return enc(S.sdkNodefs.DownloadResponseSchema, { error: "file not found" });
    const offset = req.offset ? Number(req.offset) : 0;
    const length = req.length ? Number(req.length) : 0;
    const total = f.content.length;
    if (offset >= total && total > 0) {
      return enc(S.sdkNodefs.DownloadResponseSchema, { content: new Uint8Array(0), offset: BigInt(offset), totalSize: BigInt(total) });
    }
    const end = length > 0 ? Math.min(total, offset + length) : total;
    const window = offset === 0 && end === total ? f.content : f.content.slice(offset, end);
    return enc(S.sdkNodefs.DownloadResponseSchema, {
      content: window,
      offset: BigInt(offset),
      totalSize: BigInt(total),
    });
  }
}
