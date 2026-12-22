import { describe, it, expect, beforeEach } from "vitest";
import { createHash } from "node:crypto";
import { loadPlugin, HostMock } from "./harness/instantiate.mjs";

const BASE = "https://api.modrinth.com/v2";

function sha1(bytes) {
  return createHash("sha1").update(Buffer.from(bytes)).digest("hex");
}

function jsonBytes(obj) {
  return new TextEncoder().encode(JSON.stringify(obj));
}

// A Modrinth version object with one primary file of `size` bytes.
function versionFixture(id, projectId, filename, size, loaders, gameVersions, deps = []) {
  const content = new Uint8Array(size).map((_, i) => (i * 7) & 0xff);
  return {
    content,
    json: {
      id,
      project_id: projectId,
      name: filename,
      version_number: id + "-num",
      version_type: "release",
      game_versions: gameVersions,
      loaders,
      dependencies: deps,
      files: [
        {
          url: `https://cdn.modrinth.com/data/${projectId}/${filename}`,
          filename,
          primary: true,
          size,
          hashes: { sha1: sha1(content) },
        },
      ],
    },
  };
}

// Build a fetch handler from a routing table plus range support for file URLs.
function fetchRouter(routes) {
  return (req) => {
    const url = req.url.split("?")[0];
    const entry = routes[url] || routes[req.url];
    if (!entry) {
      return { statusCode: 404, body: jsonBytes({ error: "not found" }) };
    }
    if (entry.file) {
      const range = req.headers && req.headers["Range"];
      const total = entry.file;
      if (range) {
        const m = /bytes=(\d+)-(\d+)/.exec(range);
        const start = parseInt(m[1], 10);
        const end = Math.min(parseInt(m[2], 10), total.length - 1);
        return { statusCode: 206, body: total.slice(start, end + 1) };
      }
      return { statusCode: 200, body: total };
    }
    return { statusCode: entry.status || 200, body: entry.body };
  };
}

// Phase 1: catalogue routes answer 503 until an API key is stored.
const API_KEY = "0123456789abcdef0123456789abcdef";

function mcMock() {
  const m = new HostMock()
    .addServer(5, { gameId: "minecraft", dsId: 2, dir: "servers/mc" })
    .addGame("minecraft", "Minecraft")
    .addNode(2, "/srv");
  m.secrets.set("api_key", API_KEY);
  return m;
}

describe("state", () => {
  it("reports the resolved loader and folder", async () => {
    const p = await loadPlugin(mcMock());
    const res = p.http({ path: "/servers/5/state", pathParams: { id: "5" }, query: { loader: "paper" } });
    expect(res.status).toBe(200);
    expect(res.json.loader.value).toBe("paper");
    expect(res.json.loader.project_type).toBe("plugin");
    expect(res.json.loader.folder).toBe("plugins");
    expect(res.json.loader.supported).toBe(true);
    expect(res.json.installed_count).toBe(0);
  });

  it("marks vanilla as unsupported", async () => {
    const p = await loadPlugin(mcMock());
    const res = p.http({ path: "/servers/5/state", pathParams: { id: "5" }, query: { loader: "vanilla" } });
    expect(res.json.loader.supported).toBe(false);
  });

  it("rejects non-minecraft servers", async () => {
    const mock = new HostMock().addServer(9, { gameId: "cstrike" }).addGame("cstrike", "GoldSource").addNode(1, "/srv");
    const p = await loadPlugin(mock);
    const res = p.http({ path: "/servers/9/state", pathParams: { id: "9" }, query: { loader: "paper" } });
    expect(res.status).toBe(422);
    expect(res.json.code).toBe("UNSUPPORTED_GAME");
  });

  it("accepts hytale: implicit loader, version from version.txt", async () => {
    const mock = new HostMock()
      .addServer(10, { gameId: "hytale", dsId: 1, dir: "servers/hy" })
      .addGame("hytale", "hytale")
      .addNode(1, "/srv")
      .putFile(1, "/srv/servers/hy/version.txt", new TextEncoder().encode("0.8.1\n"));
    mock.files.set("1:/srv/servers/hy/mods", { content: new Uint8Array(0), type: 1 });
    const p = await loadPlugin(mock);
    const res = p.http({
      method: "GET",
      path: "/servers/10/state",
      pathParams: { id: "10" },
      query: { loader: "paper" }, // ignored for Hytale
    });
    expect(res.status).toBe(200);
    expect(res.json.game.code).toBe("hytale");
    expect(res.json.loader.value).toBe("hytale");
    expect(res.json.loader.supported).toBe(true);
    expect(res.json.loader.folder).toBe("mods");
    expect(res.json.game_version).toBe("0.8.1");
  });
});

describe("search proxy", () => {
  it("passes through Modrinth bytes and caches", async () => {
    const mock = mcMock();
    const payload = jsonBytes({ hits: [{ project_id: "x" }], total_hits: 1 });
    let fetchCount = 0;
    mock.fetchHandler = (req) => {
      fetchCount++;
      expect(req.url).toContain("/search");
      expect(decodeURIComponent(req.url)).toContain("project_type:mod");
      expect(decodeURIComponent(req.url)).toContain("categories:fabric");
      return { statusCode: 200, body: payload };
    };
    const p = await loadPlugin(mock);
    const first = p.http({ path: "/servers/5/modrinth/search", pathParams: { id: "5" }, query: { loader: "fabric", q: "sodium" } });
    expect(first.status).toBe(200);
    expect(first.headers["X-Cache"]).toBe("MISS");
    expect(first.json.total_hits).toBe(1);

    const second = p.http({ path: "/servers/5/modrinth/search", pathParams: { id: "5" }, query: { loader: "fabric", q: "sodium" } });
    expect(second.headers["X-Cache"]).toBe("HIT");
    expect(fetchCount).toBe(1);
  });

  it("rejects an unknown loader", async () => {
    const p = await loadPlugin(mcMock());
    const res = p.http({ path: "/servers/5/modrinth/search", pathParams: { id: "5" }, query: { loader: "bogus" } });
    expect(res.status).toBe(400);
  });

  it("adds selected categories as a separate OR facet group and drops unsafe slugs", async () => {
    const mock = mcMock();
    let seenUrl = "";
    mock.fetchHandler = (req) => {
      seenUrl = decodeURIComponent(req.url);
      return { statusCode: 200, body: jsonBytes({ hits: [], total_hits: 0 }) };
    };
    const p = await loadPlugin(mock);
    const res = p.http({
      path: "/servers/5/modrinth/search",
      pathParams: { id: "5" },
      query: { loader: "fabric", categories: ["adventure", "magic", 'foo"bar', "a]b"] },
    });
    expect(res.status).toBe(200);
    // Content categories form their own OR-group, kept separate from the loader group.
    expect(seenUrl).toContain('["categories:adventure","categories:magic"]');
    expect(seenUrl).toContain('["categories:fabric"]');
    expect(seenUrl).toContain('["project_type:mod"]');
    // Unsafe slugs that would break the facet JSON are rejected, not embedded.
    expect(seenUrl).not.toContain("foo");
    expect(seenUrl).not.toContain("a]b");
  });

  it("proxies the categories tag endpoint", async () => {
    const mock = mcMock();
    const payload = jsonBytes([{ icon: "", name: "adventure", project_type: "mod", header: "categories" }]);
    let seenUrl = "";
    mock.fetchHandler = (req) => {
      seenUrl = req.url;
      return { statusCode: 200, body: payload };
    };
    const p = await loadPlugin(mock);
    const res = p.http({ path: "/servers/5/modrinth/tags/categories", pathParams: { id: "5" } });
    expect(res.status).toBe(200);
    expect(seenUrl).toContain("/tag/category");
    expect(res.json[0].name).toBe("adventure");
  });
});

describe("install / toggle / reconcile / uninstall", () => {
  let mock;
  let p;
  const v = versionFixture("VER1", "AABBCCDD", "testmod-1.0.0.jar", 2048, ["fabric"], ["1.20.1"]);

  beforeEach(async () => {
    mock = mcMock();
    mock.fetchHandler = fetchRouter({
      [`${BASE}/version/VER1`]: { body: jsonBytes(v.json) },
      [`https://cdn.modrinth.com/data/AABBCCDD/testmod-1.0.0.jar`]: { file: v.content },
    });
    p = await loadPlugin(mock);
  });

  it("installs a specific version and records it", async () => {
    const res = p.http({
      method: "POST",
      path: "/servers/5/mods/install",
      pathParams: { id: "5" },
      body: { loader: "fabric", game_version: "1.20.1", project_id: "AABBCCDD", version_id: "VER1" },
    });
    expect(res.status).toBe(201);
    expect(res.json.root.filename).toBe("testmod-1.0.0.jar");

    const uploads = mock.callsFor("gameap-nodefs", "upload");
    expect(uploads.length).toBe(1);
    expect(uploads[0].req.path).toBe("/srv/servers/mc/mods/testmod-1.0.0.jar");
    expect(uploads[0].req.permissions).toBe(0o644);
    expect(Buffer.from(uploads[0].req.content)).toEqual(Buffer.from(v.content));

    const kv = JSON.parse(new TextDecoder().decode(mock.storage.get("server:5:installed")));
    expect(kv).toHaveLength(1);
    expect(kv[0].project_id).toBe("AABBCCDD");
    expect(kv[0].filename).toBe("testmod-1.0.0.jar");
    expect(kv[0].sha1).toBe(sha1(v.content));
    expect(kv[0].enabled).toBe(true);
  });

  it("refuses to reinstall an installed project", async () => {
    const body = { loader: "fabric", game_version: "1.20.1", project_id: "AABBCCDD", version_id: "VER1" };
    p.http({ method: "POST", path: "/servers/5/mods/install", pathParams: { id: "5" }, body });
    const again = p.http({ method: "POST", path: "/servers/5/mods/install", pathParams: { id: "5" }, body });
    expect(again.status).toBe(409);
    expect(again.json.code).toBe("ALREADY_INSTALLED");
  });

  it("toggles a mod by renaming and reconciles disk state", async () => {
    const body = { loader: "fabric", game_version: "1.20.1", project_id: "AABBCCDD", version_id: "VER1" };
    p.http({ method: "POST", path: "/servers/5/mods/install", pathParams: { id: "5" }, body });

    const off = p.http({ method: "POST", path: "/servers/5/mods/AABBCCDD/toggle", pathParams: { id: "5", project: "AABBCCDD" }, body: { enabled: false } });
    expect(off.status).toBe(200);
    expect(off.json.enabled).toBe(false);
    const moves = mock.callsFor("gameap-nodefs", "move");
    expect(moves[0].req.source).toBe("/srv/servers/mc/mods/testmod-1.0.0.jar");
    expect(moves[0].req.destination).toBe("/srv/servers/mc/mods/testmod-1.0.0.jar.disabled");

    const list = p.http({ path: "/servers/5/mods", pathParams: { id: "5" }, query: { loader: "fabric" } });
    expect(list.json.mods).toHaveLength(1);
    expect(list.json.mods[0].enabled).toBe(false);
    expect(list.json.mods[0].missing).toBe(false);
  });

  it("uninstalls and clears the record", async () => {
    const body = { loader: "fabric", game_version: "1.20.1", project_id: "AABBCCDD", version_id: "VER1" };
    p.http({ method: "POST", path: "/servers/5/mods/install", pathParams: { id: "5" }, body });

    const res = p.http({ method: "DELETE", path: "/servers/5/mods/AABBCCDD", pathParams: { id: "5", project: "AABBCCDD" } });
    expect(res.status).toBe(200);
    expect(res.json.removed).toBe(true);
    expect(res.json.files_removed).toContain("testmod-1.0.0.jar");
    const kv = JSON.parse(new TextDecoder().decode(mock.storage.get("server:5:installed")));
    expect(kv).toHaveLength(0);
  });

  it("reports unmanaged jars on disk", async () => {
    mock.putFile(2, "/srv/servers/mc/mods/rogue.jar", new Uint8Array([1, 2, 3]));
    const list = p.http({ path: "/servers/5/mods", pathParams: { id: "5" }, query: { loader: "fabric" } });
    expect(list.json.unmanaged.map((u) => u.filename)).toContain("rogue.jar");
  });
});

describe("chunked download", () => {
  it("assembles a multi-chunk file via Range and verifies sha1", async () => {
    const size = 20 * 1024 * 1024; // 3 chunks: 8 + 8 + 4
    const v = versionFixture("VBIG", "BIGPROJ0", "big-1.0.jar", size, ["fabric"], ["1.20.1"]);
    const mock = mcMock();
    let rangeRequests = 0;
    const router = fetchRouter({
      [`${BASE}/version/VBIG`]: { body: jsonBytes(v.json) },
      [`https://cdn.modrinth.com/data/BIGPROJ0/big-1.0.jar`]: { file: v.content },
    });
    mock.fetchHandler = (req) => {
      if (req.headers && req.headers["Range"]) rangeRequests++;
      return router(req);
    };
    const p = await loadPlugin(mock);
    const res = p.http({
      method: "POST",
      path: "/servers/5/mods/install",
      pathParams: { id: "5" },
      body: { loader: "fabric", game_version: "1.20.1", project_id: "BIGPROJ0", version_id: "VBIG" },
    });
    expect(res.status).toBe(201);
    expect(rangeRequests).toBe(3);
    const uploads = mock.callsFor("gameap-nodefs", "upload");
    expect(Buffer.from(uploads[0].req.content).length).toBe(size);
    expect(sha1(uploads[0].req.content)).toBe(sha1(v.content));
  });

  it("rejects when the source ignores Range and truncates", async () => {
    const size = 20 * 1024 * 1024;
    const v = versionFixture("VTRUNC", "TRUNCED0", "trunc.jar", size, ["fabric"], ["1.20.1"]);
    const mock = mcMock();
    mock.fetchHandler = (req) => {
      const url = req.url.split("?")[0];
      if (url.endsWith("/version/VTRUNC")) return { statusCode: 200, body: jsonBytes(v.json) };
      // Ignores Range: always returns a 10 MB truncated body with status 200.
      return { statusCode: 200, body: v.content.slice(0, 10 * 1024 * 1024) };
    };
    const p = await loadPlugin(mock);
    const res = p.http({
      method: "POST",
      path: "/servers/5/mods/install",
      pathParams: { id: "5" },
      body: { loader: "fabric", game_version: "1.20.1", project_id: "TRUNCED0", version_id: "VTRUNC" },
    });
    expect(res.status).toBe(502);
    expect(res.json.code).toBe("RANGE_NOT_SUPPORTED");
    expect(mock.callsFor("gameap-nodefs", "upload").length).toBe(0);
  });
});

describe("unmanaged adoption by hash", () => {
  const adopt = versionFixture("VSOD", "SODIUM01", "sodium-fabric-0.5.jar", 1500, ["fabric"], ["1.20.1"]);
  const adoptHash = sha1(adopt.content);

  // A managed record already present, so adoption must preserve it (reload-merge).
  function seedKeeper(mock) {
    mock.putFile(2, "/srv/servers/mc/mods/keeper.jar", new Uint8Array([9, 9, 9]));
    mock.storage.set(
      "server:5:installed",
      jsonBytes([
        {
          project_id: "KEEPME01",
          filename: "keeper.jar",
          folder: "mods",
          name: "Keeper",
          version_id: "VKEEP",
          version_number: "1.0",
          loader: "fabric",
          game_version: "1.20.1",
          size: 3,
          enabled: true,
        },
      ])
    );
  }

  it("identifies an unmanaged jar and adopts it, keeping existing records", async () => {
    const mock = mcMock();
    seedKeeper(mock);
    mock.putFile(2, "/srv/servers/mc/mods/sodium-fabric-0.5.jar", adopt.content);
    mock.fetchHandler = fetchRouter({
      [`${BASE}/version_file/${adoptHash}`]: { body: jsonBytes(adopt.json) },
      [`${BASE}/projects`]: {
        body: jsonBytes([
          { id: "SODIUM01", slug: "sodium", title: "Sodium", icon_url: "https://cdn.modrinth.com/x.png", project_type: "mod" },
        ]),
      },
    });
    const p = await loadPlugin(mock);

    const list = p.http({ path: "/servers/5/mods", pathParams: { id: "5" }, query: { loader: "fabric" } });
    expect(list.status).toBe(200);
    expect(list.json.unmanaged).toHaveLength(0);

    const sodium = list.json.mods.find((m) => m.project_id === "SODIUM01");
    expect(sodium).toBeTruthy();
    expect(sodium.name).toBe("Sodium");
    expect(sodium.filename).toBe("sodium-fabric-0.5.jar");
    expect(sodium.enabled).toBe(true);
    expect(sodium.missing).toBe(false);

    // The pre-existing managed record survives the adoption write.
    const kv = JSON.parse(new TextDecoder().decode(mock.storage.get("server:5:installed")));
    const ids = kv.map((r) => r.project_id).sort();
    expect(ids).toEqual(["KEEPME01", "SODIUM01"]);
    const rec = kv.find((r) => r.project_id === "SODIUM01");
    expect(rec.sha1).toBe(adoptHash);
    expect(rec.version_id).toBe("VSOD");
  });

  it("adopts a disabled jar with enabled=false, recording the enabled name", async () => {
    const mock = mcMock();
    mock.putFile(2, "/srv/servers/mc/mods/sodium-fabric-0.5.jar.disabled", adopt.content);
    mock.fetchHandler = fetchRouter({
      [`${BASE}/version_file/${adoptHash}`]: { body: jsonBytes(adopt.json) },
      [`${BASE}/projects`]: { body: jsonBytes([{ id: "SODIUM01", title: "Sodium", project_type: "mod" }]) },
    });
    const p = await loadPlugin(mock);

    const list = p.http({ path: "/servers/5/mods", pathParams: { id: "5" }, query: { loader: "fabric" } });
    const sodium = list.json.mods.find((m) => m.project_id === "SODIUM01");
    expect(sodium.enabled).toBe(false);
    expect(sodium.missing).toBe(false);
    expect(sodium.filename).toBe("sodium-fabric-0.5.jar");
    expect(list.json.unmanaged).toHaveLength(0);
  });

  it("leaves an unrecognised jar unmanaged and negative-caches it", async () => {
    const mock = mcMock();
    mock.putFile(2, "/srv/servers/mc/mods/mystery.jar", new Uint8Array([1, 2, 3, 4]));
    mock.fetchHandler = fetchRouter({}); // every lookup 404s
    const p = await loadPlugin(mock);

    const first = p.http({ path: "/servers/5/mods", pathParams: { id: "5" }, query: { loader: "fabric" } });
    expect(first.json.unmanaged.map((u) => u.filename)).toContain("mystery.jar");
    const afterFirst = mock.callsFor("gameap-nodefs", "download").length;
    expect(afterFirst).toBe(1);

    const second = p.http({ path: "/servers/5/mods", pathParams: { id: "5" }, query: { loader: "fabric" } });
    expect(second.json.unmanaged.map((u) => u.filename)).toContain("mystery.jar");
    // The negative cache means the file is not re-downloaded on the next load.
    expect(mock.callsFor("gameap-nodefs", "download").length).toBe(afterFirst);
  });

  it("does not read jars larger than the identify cap", async () => {
    const mock = mcMock();
    mock.putFile(2, "/srv/servers/mc/mods/huge.jar", new Uint8Array(10 * 1024 * 1024 + 1));
    mock.fetchHandler = fetchRouter({});
    const p = await loadPlugin(mock);

    const list = p.http({ path: "/servers/5/mods", pathParams: { id: "5" }, query: { loader: "fabric" } });
    expect(list.json.unmanaged.map((u) => u.filename)).toContain("huge.jar");
    expect(mock.callsFor("gameap-nodefs", "download").length).toBe(0);
  });
});
