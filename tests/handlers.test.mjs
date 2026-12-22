import { describe, it, expect, beforeEach } from "vitest";
import { loadPlugin, HostMock } from "./harness/instantiate.mjs";
import {
  CF_BASE,
  sha1,
  jsonBytes,
  fileFixture,
  modFixture,
  searchFixture,
  filesFixture,
  categoriesFixture,
  fetchRouter,
} from "./harness/cf-fixtures.mjs";

// Fase 1: catalogue routes answer 503 until an API key is stored.
const API_KEY = "0123456789abcdef0123456789abcdef";

function mcMock() {
  const m = new HostMock()
    .addServer(5, { gameId: "minecraft", dsId: 2, dir: "servers/mc" })
    .addGame("minecraft", "Minecraft")
    .addNode(2, "/srv");
  m.secrets.set("api_key", API_KEY);
  return m;
}

function hyMock() {
  const m = new HostMock()
    .addServer(10, { gameId: "hytale", dsId: 1, dir: "servers/hy" })
    .addGame("hytale", "hytale")
    .addNode(1, "/srv")
    .putFile(1, "/srv/servers/hy/version.txt", new TextEncoder().encode("0.8.1\n"));
  m.secrets.set("api_key", API_KEY);
  return m;
}

// A single Fabric file + its mod, the workhorse of the install tests.
const testMod = fileFixture({
  id: 1001,
  modId: 2002,
  filename: "testmod-1.0.0.jar",
  size: 2048,
  gameVersions: ["1.20.1", "Fabric"],
  downloadUrl: "https://edge.forgecdn.net/files/testmod-1.0.0.jar",
});
const testModRecord = modFixture({ id: 2002, name: "Test Mod", slug: "testmod", latestFiles: [testMod.json] });

describe("state", () => {
  it("reports the resolved loader, CurseForge ids and folder", async () => {
    const p = await loadPlugin(mcMock());
    const res = p.http({ path: "/servers/5/state", pathParams: { id: "5" }, query: { loader: "neoforge" } });
    expect(res.status).toBe(200);
    expect(res.json.loader.value).toBe("neoforge");
    expect(res.json.loader.project_type).toBe("mod");
    expect(res.json.loader.folder).toBe("mods");
    expect(res.json.loader.supported).toBe(true);
    expect(res.json.loader.cf_game_id).toBe(432);
    expect(res.json.loader.cf_class_id).toBe(6);
    expect(res.json.loader.mod_loader_type).toBe(6);
    expect(res.json.installed_count).toBe(0);
    expect(res.json.api_key_configured).toBe(true);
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
    const mock = hyMock();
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
    expect(res.json.loader.cf_game_id).toBe(70216);
    expect(res.json.loader.cf_class_id).toBe(9137);
    expect(res.json.loader.mod_loader_type).toBe(0);
    expect(res.json.game_version).toBe("0.8.1");
  });
});

describe("catalog search (CurseForge)", () => {
  it("maps a CurseForge search envelope onto the frontend contract and sends x-api-key", async () => {
    const mock = mcMock();
    let seen = null;
    mock.fetchHandler = (req) => {
      seen = req;
      return { statusCode: 200, body: jsonBytes(searchFixture(testModRecord)) };
    };
    const p = await loadPlugin(mock);
    const res = p.http({
      path: "/servers/5/catalog/search",
      pathParams: { id: "5" },
      query: { loader: "fabric", q: "testmod", game_version: "1.20.1" },
    });
    expect(res.status).toBe(200);
    expect(res.json.total_hits).toBe(1);
    expect(res.json.offset).toBe(0);
    expect(res.json.limit).toBe(20);
    const hit = res.json.hits[0];
    expect(hit.project_id).toBe("2002");
    expect(hit.slug).toBe("testmod");
    expect(hit.title).toBe("Test Mod");
    expect(hit.author).toBe("Tester");
    expect(hit.downloads).toBe(4242);
    expect(hit.icon_url).toBe("https://media.forgecdn.net/avatars/thumb.png");
    expect(hit.project_type).toBe("mod");
    expect(hit.website_url).toContain("curseforge.com/minecraft/mc-mods/testmod");

    // Upstream request: CurseForge search with the stored key as header.
    expect(seen.url).toContain(`${CF_BASE}/mods/search`);
    expect(seen.url).toContain("gameId=432");
    expect(seen.url).toContain("classId=6");
    expect(seen.url).toContain("gameVersion=1.20.1");
    expect(seen.url).toContain("modLoaderType=4"); // Fabric
    expect(seen.url).toContain("searchFilter=testmod");
    expect(seen.headers["x-api-key"]).toBe(API_KEY);
  });

  it("caches identical searches (second hit does not refetch)", async () => {
    const mock = mcMock();
    let fetchCount = 0;
    mock.fetchHandler = () => {
      fetchCount++;
      return { statusCode: 200, body: jsonBytes(searchFixture(testModRecord)) };
    };
    const p = await loadPlugin(mock);
    const first = p.http({ path: "/servers/5/catalog/search", pathParams: { id: "5" }, query: { loader: "fabric", q: "testmod" } });
    expect(first.status).toBe(200);
    const second = p.http({ path: "/servers/5/catalog/search", pathParams: { id: "5" }, query: { loader: "fabric", q: "testmod" } });
    expect(second.status).toBe(200);
    expect(second.json.total_hits).toBe(1);
    expect(fetchCount).toBe(1);
  });

  it("filters by numeric category_id and ignores junk values", async () => {
    const mock = mcMock();
    let seenUrl = "";
    mock.fetchHandler = (req) => {
      seenUrl = decodeURIComponent(req.url);
      return { statusCode: 200, body: jsonBytes(searchFixture(testModRecord)) };
    };
    const p = await loadPlugin(mock);
    const res = p.http({
      path: "/servers/5/catalog/search",
      pathParams: { id: "5" },
      query: { loader: "fabric", category_id: ["423", "406", "abc", "12x", "-5"] },
    });
    expect(res.status).toBe(200);
    expect(seenUrl).toContain("categoryId=423");
    expect(seenUrl).toContain("categoryId=406");
    expect(seenUrl).not.toContain("categoryId=abc");
    expect(seenUrl).not.toContain("categoryId=12");
    expect(seenUrl).not.toContain("categoryId=-5");
  });

  it("rejects an unknown loader", async () => {
    const p = await loadPlugin(mcMock());
    const res = p.http({ path: "/servers/5/catalog/search", pathParams: { id: "5" }, query: { loader: "bogus" } });
    expect(res.status).toBe(400);
    expect(res.json.code).toBe("INVALID_INPUT");
  });

  it("hytale: version.txt version never filters the catalogue (regression)", async () => {
    // Regression: Hytale's version.txt ("0.8.3") is not a CurseForge
    // gameVersion (files say "Early Access"), so sending it as
    // game_version emptied the catalogue. The backend must drop it.
    const mock = hyMock();
    let seenUrl = "";
    mock.fetchHandler = (req) => {
      seenUrl = decodeURIComponent(req.url);
      return { statusCode: 200, body: jsonBytes(searchFixture(testModRecord)) };
    };
    const p = await loadPlugin(mock);
    const res = p.http({
      path: "/servers/10/catalog/search",
      pathParams: { id: "10" },
      query: { loader: "hytale", game_version: "0.8.3" },
    });
    expect(res.status).toBe(200);
    expect(res.json.total_hits).toBe(1);
    expect(seenUrl).toContain("gameId=70216");
    expect(seenUrl).toContain("classId=9137");
    expect(seenUrl).not.toContain("gameVersion=0.8.3");
    expect(seenUrl).not.toContain("modLoaderType=");
  });

  it("answers 503 SETUP_REQUIRED without an API key and never fetches", async () => {
    const mock = new HostMock()
      .addServer(5, { gameId: "minecraft", dsId: 2, dir: "servers/mc" })
      .addGame("minecraft", "Minecraft")
      .addNode(2, "/srv");
    let fetched = false;
    mock.fetchHandler = () => {
      fetched = true;
      return { statusCode: 200, body: jsonBytes(searchFixture(testModRecord)) };
    };
    const p = await loadPlugin(mock);
    const res = p.http({ path: "/servers/5/catalog/search", pathParams: { id: "5" }, query: { loader: "fabric" } });
    expect(res.status).toBe(503);
    expect(res.json.code).toBe("SETUP_REQUIRED");
    expect(fetched).toBe(false);
  });
});

describe("catalog tags and project (CurseForge)", () => {
  it("proxies categories, filtering out class roots", async () => {
    const mock = mcMock();
    const cats = categoriesFixture([
      { id: 6, gameId: 432, name: "Mods", slug: "mc-mods", iconUrl: "https://media.forgecdn.net/a.png", isClass: true, classId: 6, parentCategoryId: 6 },
      { id: 423, gameId: 432, name: "Adventure and RPG", slug: "adventure", iconUrl: "https://media.forgecdn.net/b.png", isClass: false, classId: 6, parentCategoryId: 6 },
    ]);
    let seenUrl = "";
    mock.fetchHandler = (req) => {
      seenUrl = req.url;
      return { statusCode: 200, body: jsonBytes(cats) };
    };
    const p = await loadPlugin(mock);
    const res = p.http({ path: "/servers/5/catalog/tags/categories", pathParams: { id: "5" }, query: { loader: "fabric" } });
    expect(res.status).toBe(200);
    expect(seenUrl).toContain(`${CF_BASE}/categories`);
    expect(seenUrl).toContain("gameId=432");
    expect(seenUrl).toContain("classId=6");
    expect(res.json).toHaveLength(1);
    expect(res.json[0].id).toBe("423");
    expect(res.json[0].name).toBe("adventure");
    expect(res.json[0].header).toBe("categories");
    expect(res.json[0].project_type).toBe("mod");
  });

  it("lists project files mapped onto the version shape", async () => {
    const mock = mcMock();
    mock.fetchHandler = fetchRouter({
      [`${CF_BASE}/mods/2002/files`]: { body: jsonBytes(filesFixture([testMod.json])) },
    });
    const p = await loadPlugin(mock);
    const res = p.http({
      path: "/servers/5/catalog/projects/2002/versions",
      pathParams: { id: "5", project: "2002" },
      query: { loader: "fabric", game_version: "1.20.1" },
    });
    expect(res.status).toBe(200);
    expect(res.json).toHaveLength(1);
    const v = res.json[0];
    expect(v.id).toBe("1001");
    expect(v.project_id).toBe("2002");
    expect(v.version_number).toBe("testmod-1.0.0.jar");
    expect(v.version_type).toBe("release");
    expect(v.game_versions).toEqual(["1.20.1", "Fabric"]);
    expect(v.loaders).toEqual(["Fabric"]);
    expect(v.files[0].filename).toBe("testmod-1.0.0.jar");
    expect(v.files[0].size).toBe(2048);
    expect(v.files[0].hashes.sha1).toBe(sha1(testMod.content));
  });

  it("returns project details with gallery, website link and plain-text body", async () => {
    const mock = mcMock();
    mock.fetchHandler = fetchRouter({
      [`${CF_BASE}/mods/2002`]: { body: jsonBytes({ data: { ...testModRecord, screenshots: [{ id: 7, title: "Shot", description: "", thumbnailUrl: "https://media.forgecdn.net/t.png", url: "https://media.forgecdn.net/s.png" }] } }) },
      [`${CF_BASE}/mods/2002/description`]: { body: jsonBytes({ data: "<p>Long <b>body</b> &amp; more</p><script>alert(1)</script>" }) },
    });
    const p = await loadPlugin(mock);
    const res = p.http({ path: "/servers/5/catalog/projects", pathParams: { id: "5" }, query: { ids: ["2002"] } });
    expect(res.status).toBe(200);
    expect(res.json).toHaveLength(1);
    expect(res.json[0].id).toBe("2002");
    expect(res.json[0].title).toBe("Test Mod");
    expect(res.json[0].followers).toBe(0);
    expect(res.json[0].license).toBeNull();
    expect(res.json[0].gallery[0].url).toBe("https://media.forgecdn.net/s.png");
    expect(res.json[0].website_url).toContain("curseforge.com/minecraft/mc-mods/testmod");
    // Long description arrives as plain text: tags stripped, script gone.
    expect(res.json[0].body).toBe("Long body & more");
    expect(res.text).not.toContain("<script");
    expect(res.text).not.toContain("alert(1)");
  });
});

describe("install / toggle / reconcile / uninstall", () => {
  let mock;
  let p;

  beforeEach(async () => {
    mock = mcMock();
    mock.fetchHandler = fetchRouter({
      [`${CF_BASE}/mods/2002/files/1001`]: { body: jsonBytes({ data: testMod.json }) },
      [`${CF_BASE}/mods/2002`]: { body: jsonBytes({ data: testModRecord }) },
      "https://edge.forgecdn.net/files/testmod-1.0.0.jar": { file: testMod.content },
    });
    p = await loadPlugin(mock);
  });

  it("installs a specific version and records it", async () => {
    const res = p.http({
      method: "POST",
      path: "/servers/5/mods/install",
      pathParams: { id: "5" },
      body: { loader: "fabric", game_version: "1.20.1", project_id: "2002", version_id: "1001" },
    });
    expect(res.status).toBe(201);
    expect(res.json.root.filename).toBe("testmod-1.0.0.jar");

    const uploads = mock.callsFor("gameap-nodefs", "upload");
    expect(uploads.length).toBe(1);
    expect(uploads[0].req.path).toBe("/srv/servers/mc/mods/testmod-1.0.0.jar");
    expect(uploads[0].req.permissions).toBe(0o644);
    expect(Buffer.from(uploads[0].req.content)).toEqual(Buffer.from(testMod.content));

    const kv = JSON.parse(new TextDecoder().decode(mock.storage.get("server:5:installed")));
    expect(kv).toHaveLength(1);
    expect(kv[0].project_id).toBe("2002");
    expect(kv[0].filename).toBe("testmod-1.0.0.jar");
    expect(kv[0].sha1).toBe(sha1(testMod.content));
    expect(kv[0].enabled).toBe(true);
    expect(kv[0].version_id).toBe("1001");
  });

  it("resolves the download URL via the endpoint when the file carries none", async () => {
    const noUrl = fileFixture({
      id: 1002,
      modId: 2002,
      filename: "testmod-1.0.1.jar",
      size: 2048,
      gameVersions: ["1.20.1", "Fabric"],
      downloadUrl: null,
    });
    const mock2 = mcMock();
    let hitEndpoint = false;
    const base = fetchRouter({
      [`${CF_BASE}/mods/2002/files/1002`]: { body: jsonBytes({ data: noUrl.json }) },
      [`${CF_BASE}/mods/2002`]: { body: jsonBytes({ data: testModRecord }) },
      "https://edge.forgecdn.net/files/testmod-1.0.1.jar": { file: noUrl.content },
    });
    mock2.fetchHandler = (req) => {
      if (req.url.includes("/files/1002/download-url")) {
        hitEndpoint = true;
        return { statusCode: 200, body: jsonBytes({ data: "https://edge.forgecdn.net/files/testmod-1.0.1.jar" }) };
      }
      return base(req);
    };
    const p2 = await loadPlugin(mock2);
    const res = p2.http({
      method: "POST",
      path: "/servers/5/mods/install",
      pathParams: { id: "5" },
      body: { loader: "fabric", game_version: "1.20.1", project_id: "2002", version_id: "1002" },
    });
    expect(res.status).toBe(201);
    expect(hitEndpoint).toBe(true);
  });

  it("refuses install when the author disabled distribution", async () => {
    const mock3 = mcMock();
    mock3.fetchHandler = fetchRouter({
      [`${CF_BASE}/mods/2002/files/1001`]: { body: jsonBytes({ data: testMod.json }) },
      [`${CF_BASE}/mods/2002`]: { body: jsonBytes({ data: { ...testModRecord, allowModDistribution: false } }) },
    });
    const p3 = await loadPlugin(mock3);
    const res = p3.http({
      method: "POST",
      path: "/servers/5/mods/install",
      pathParams: { id: "5" },
      body: { loader: "fabric", game_version: "1.20.1", project_id: "2002", version_id: "1001" },
    });
    expect(res.status).toBe(422);
    expect(res.json.code).toBe("DISTRIBUTION_FORBIDDEN");
    expect(mock3.callsFor("gameap-nodefs", "upload").length).toBe(0);
  });

  it("refuses to reinstall an installed project", async () => {
    const body = { loader: "fabric", game_version: "1.20.1", project_id: "2002", version_id: "1001" };
    p.http({ method: "POST", path: "/servers/5/mods/install", pathParams: { id: "5" }, body });
    const again = p.http({ method: "POST", path: "/servers/5/mods/install", pathParams: { id: "5" }, body });
    expect(again.status).toBe(409);
    expect(again.json.code).toBe("ALREADY_INSTALLED");
  });

  it("toggles a mod by renaming and reconciles disk state", async () => {
    const body = { loader: "fabric", game_version: "1.20.1", project_id: "2002", version_id: "1001" };
    p.http({ method: "POST", path: "/servers/5/mods/install", pathParams: { id: "5" }, body });

    const off = p.http({ method: "POST", path: "/servers/5/mods/2002/toggle", pathParams: { id: "5", project: "2002" }, body: { enabled: false } });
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
    const body = { loader: "fabric", game_version: "1.20.1", project_id: "2002", version_id: "1001" };
    p.http({ method: "POST", path: "/servers/5/mods/install", pathParams: { id: "5" }, body });

    const res = p.http({ method: "DELETE", path: "/servers/5/mods/2002", pathParams: { id: "5", project: "2002" } });
    expect(res.status).toBe(200);
    expect(res.json.removed).toBe(true);
    expect(res.json.files_removed).toContain("testmod-1.0.0.jar");
    const kv = JSON.parse(new TextDecoder().decode(mock.storage.get("server:5:installed")));
    expect(kv).toHaveLength(0);
  });

  it("reports unmanaged jars (and zips) on disk without adopting them", async () => {
    mock.putFile(2, "/srv/servers/mc/mods/rogue.jar", new Uint8Array([1, 2, 3]));
    mock.putFile(2, "/srv/servers/mc/mods/rogue.zip", new Uint8Array([1, 2, 3]));
    const list = p.http({ path: "/servers/5/mods", pathParams: { id: "5" }, query: { loader: "fabric" } });
    expect(list.json.unmanaged.map((u) => u.filename)).toContain("rogue.jar");
    expect(list.json.unmanaged.map((u) => u.filename)).toContain("rogue.zip");
    // Adoption reads each candidate once; these tiny jars match nothing on
    // CurseForge (the mock 404s the fingerprint lookup) and stay unmanaged.
    expect(mock.callsFor("gameap-nodefs", "download").length).toBeGreaterThan(0);
  });
});

describe("chunked download", () => {
  it("assembles a multi-chunk file via Range and verifies sha1", async () => {
    const size = 20 * 1024 * 1024; // 3 chunks: 8 + 8 + 4
    const big = fileFixture({
      id: 3001,
      modId: 3002,
      filename: "big-1.0.jar",
      size,
      gameVersions: ["1.20.1", "Fabric"],
      downloadUrl: "https://edge.forgecdn.net/files/big-1.0.jar",
    });
    const bigRecord = modFixture({ id: 3002, name: "Big", slug: "big", latestFiles: [big.json] });
    const mock = mcMock();
    let rangeRequests = 0;
    const router = fetchRouter({
      [`${CF_BASE}/mods/3002/files/3001`]: { body: jsonBytes({ data: big.json }) },
      [`${CF_BASE}/mods/3002`]: { body: jsonBytes({ data: bigRecord }) },
      "https://edge.forgecdn.net/files/big-1.0.jar": { file: big.content },
    });
    mock.fetchHandler = (req) => {
      if (req.headers && (req.headers["Range"] || req.headers["range"])) rangeRequests++;
      return router(req);
    };
    const p = await loadPlugin(mock);
    const res = p.http({
      method: "POST",
      path: "/servers/5/mods/install",
      pathParams: { id: "5" },
      body: { loader: "fabric", game_version: "1.20.1", project_id: "3002", version_id: "3001" },
    });
    expect(res.status).toBe(201);
    expect(rangeRequests).toBe(3);
    const uploads = mock.callsFor("gameap-nodefs", "upload");
    expect(Buffer.from(uploads[0].req.content).length).toBe(size);
    expect(sha1(uploads[0].req.content)).toBe(sha1(big.content));
  });

  it("rejects when the source ignores Range and truncates", async () => {
    const size = 20 * 1024 * 1024;
    const trunc = fileFixture({
      id: 3003,
      modId: 3004,
      filename: "trunc.jar",
      size,
      gameVersions: ["1.20.1", "Fabric"],
      downloadUrl: "https://edge.forgecdn.net/files/trunc.jar",
    });
    const truncRecord = modFixture({ id: 3004, name: "Trunc", slug: "trunc", latestFiles: [trunc.json] });
    const mock = mcMock();
    mock.fetchHandler = (req) => {
      const url = req.url.split("?")[0];
      if (url.endsWith("/mods/3004/files/3003")) return { statusCode: 200, body: jsonBytes({ data: trunc.json }) };
      if (url.endsWith("/mods/3004")) return { statusCode: 200, body: jsonBytes({ data: truncRecord }) };
      // Ignores Range: always returns a 10 MB truncated body with status 200.
      return { statusCode: 200, body: trunc.content.slice(0, 10 * 1024 * 1024) };
    };
    const p = await loadPlugin(mock);
    const res = p.http({
      method: "POST",
      path: "/servers/5/mods/install",
      pathParams: { id: "5" },
      body: { loader: "fabric", game_version: "1.20.1", project_id: "3004", version_id: "3003" },
    });
    expect(res.status).toBe(502);
    expect(res.json.code).toBe("RANGE_NOT_SUPPORTED");
    expect(mock.callsFor("gameap-nodefs", "upload").length).toBe(0);
  });
});
