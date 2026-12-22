import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { loadPlugin, HostMock } from "./harness/instantiate.mjs";
import { CF_BASE, sha1, jsonBytes, fileFixture, modFixture } from "./harness/cf-fixtures.mjs";

// CurseForge fingerprint (MurmurHash2, whitespace-filtered): the identity
// unmanaged-file adoption relies on. The vector below is a real Hytale jar
// (BetterMap 1.3.11) whose fingerprint CurseForge confirms — the bytes
// themselves are not committed, only the expected value.
describe("curseforge fingerprint", () => {
  it("matches the published vector for empty input", async () => {
    const p = await loadPlugin();
    // Empty filtered stream: h = 1 ^ 0 = 1, finalizer only. (Sent as a single
    // whitespace byte: the harness cannot pass a zero-length buffer through
    // the ABI, and " " filters to the same empty stream.)
    expect(p.testCfFingerprint(new Uint8Array([32]))).toBe(1540447798);
  });

  it("ignores whitespace bytes", async () => {
    const p = await loadPlugin();
    const a = new TextEncoder().encode("abcd\nefgh\tijk ");
    const b = new TextEncoder().encode("abcdefghijk");
    expect(p.testCfFingerprint(a)).toBe(p.testCfFingerprint(b));
  });

  it("verifies against the real BetterMap jar when present locally", async () => {
    const jarPath = "/srv/gameap/plebes/plebatale/mods/BetterMap-1.3.11.jar";
    if (!existsSync(jarPath)) {
      return; // local-only vector; CI skips
    }
    const p = await loadPlugin();
    const bytes = readFileSync(jarPath);
    expect(p.testCfFingerprint(bytes)).toBe(3449005860);
  });

  it("two-pass windowed streaming equals one-shot for any input", async () => {
    const p = await loadPlugin();
    const cases = [
      new TextEncoder().encode("abcd\nefgh\tijk "),
      new TextEncoder().encode("a"),
      new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13, 32, 255, 254]),
      new Uint8Array(1027).map((_, i) => (i * 31) & 0xff),
    ];
    for (const bytes of cases) {
      const out = p.testCfFingerprintStream(bytes);
      expect(out.streamed).toBe(out.one_shot);
    }
  });
});

// Adoption flow: a jar already in mods/ with no KV record is identified by
// fingerprint and becomes a managed mod (so the catalogue marks it
// installed and toggle/update/uninstall work on it).
describe("unmanaged adoption by fingerprint", () => {
  const API_KEY = "0123456789abcdef0123456789abcdef";

  function mcMock() {
    const m = new HostMock()
      .addServer(5, { gameId: "minecraft", dsId: 2, dir: "servers/mc" })
      .addGame("minecraft", "Minecraft")
      .addNode(2, "/srv");
    m.secrets.set("api_key", API_KEY);
    return m;
  }

  const jar = fileFixture({
    id: 5001,
    modId: 5002,
    filename: "existing-1.0.jar",
    size: 1500,
    gameVersions: ["1.20.1", "Fabric"],
    downloadUrl: "https://edge.forgecdn.net/files/existing-1.0.jar",
  });
  const jarRecord = modFixture({ id: 5002, name: "Existing Mod", slug: "existing", latestFiles: [jar.json] });

  it("adopts a jar found by fingerprint, preserving existing records", async () => {
    const mock = mcMock();
    // A managed record already present, so adoption must preserve it.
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
    mock.putFile(2, "/srv/servers/mc/mods/existing-1.0.jar", jar.content);
    let seenFp = null;
    mock.fetchHandler = (req) => {
      const url = req.url;
      if (url.startsWith(`${CF_BASE}/fingerprints/`)) {
        seenFp = req;
        return { statusCode: 200, body: jsonBytes({ data: { exactMatches: [{ file: jar.json, latestFile: jar.json }] } }) };
      }
      if (url === `${CF_BASE}/mods/5002`) return { statusCode: 200, body: jsonBytes({ data: jarRecord }) };
      return { statusCode: 404, body: jsonBytes({ error: "nf" }) };
    };
    const p = await loadPlugin(mock);

    const list = p.http({ path: "/servers/5/mods", pathParams: { id: "5" }, query: { loader: "fabric" } });
    expect(list.status).toBe(200);
    expect(list.json.unmanaged).toHaveLength(0);

    const adopted = list.json.mods.find((m) => m.project_id === "5002");
    expect(adopted).toBeTruthy();
    expect(adopted.name).toBe("Existing Mod");
    expect(adopted.filename).toBe("existing-1.0.jar");
    expect(adopted.version_id).toBe("5001");
    expect(adopted.enabled).toBe(true);
    expect(adopted.missing).toBe(false);

    // The fingerprint POST went to the game's endpoint with the key header.
    expect(seenFp).toBeTruthy();
    expect(seenFp.url).toContain(`${CF_BASE}/fingerprints/432`);
    expect(seenFp.headers["x-api-key"]).toBe(API_KEY);
    expect(seenFp.method).toBe("POST");

    const kv = JSON.parse(new TextDecoder().decode(mock.storage.get("server:5:installed")));
    const ids = kv.map((r) => r.project_id).sort();
    expect(ids).toEqual(["5002", "KEEPME01"]);
    const rec = kv.find((r) => r.project_id === "5002");
    expect(rec.sha1).toBe(sha1(jar.content));
    expect(rec.version_id).toBe("5001");
  });

  it("adopts a disabled jar with enabled=false, recording the enabled name", async () => {
    const mock = mcMock();
    mock.putFile(2, "/srv/servers/mc/mods/existing-1.0.jar.disabled", jar.content);
    mock.fetchHandler = (req) => {
      if (req.url.startsWith(`${CF_BASE}/fingerprints/`))
        return { statusCode: 200, body: jsonBytes({ data: { exactMatches: [{ file: jar.json, latestFile: jar.json }] } }) };
      if (req.url === `${CF_BASE}/mods/5002`) return { statusCode: 200, body: jsonBytes({ data: jarRecord }) };
      return { statusCode: 404, body: jsonBytes({ error: "nf" }) };
    };
    const p = await loadPlugin(mock);

    const list = p.http({ path: "/servers/5/mods", pathParams: { id: "5" }, query: { loader: "fabric" } });
    const adopted = list.json.mods.find((m) => m.project_id === "5002");
    expect(adopted.enabled).toBe(false);
    expect(adopted.missing).toBe(false);
    expect(adopted.filename).toBe("existing-1.0.jar");
    expect(list.json.unmanaged).toHaveLength(0);
  });

  it("leaves an unrecognised jar unmanaged and negative-caches it", async () => {
    const mock = mcMock();
    mock.putFile(2, "/srv/servers/mc/mods/mystery.jar", new Uint8Array([1, 2, 3, 4]));
    mock.fetchHandler = () => ({ statusCode: 200, body: jsonBytes({ data: { exactMatches: [] } }) });
    const p = await loadPlugin(mock);

    const first = p.http({ path: "/servers/5/mods", pathParams: { id: "5" }, query: { loader: "fabric" } });
    expect(first.json.unmanaged.map((u) => u.filename)).toContain("mystery.jar");
    const afterFirst = mock.callsFor("gameap-nodefs", "download").length;
    expect(afterFirst).toBe(2); // two passes (count + hash) over the one window

    const second = p.http({ path: "/servers/5/mods", pathParams: { id: "5" }, query: { loader: "fabric" } });
    expect(second.json.unmanaged.map((u) => u.filename)).toContain("mystery.jar");
    // The negative cache means the file is not re-downloaded on the next load.
    expect(mock.callsFor("gameap-nodefs", "download").length).toBe(afterFirst);
  });

  it("adopts a jar larger than one window, read window-by-window", async () => {
    // 12 MB span: past the old single-read 10 MB cap, and past one 8 MB
    // window, so adoption must page through it (two passes).
    const bigJar = fileFixture({
      id: 6001,
      modId: 6002,
      filename: "big-existing.jar",
      size: 12 * 1024 * 1024,
      gameVersions: ["1.20.1", "Fabric"],
      downloadUrl: "https://edge.forgecdn.net/files/big-existing.jar",
    });
    const bigRecord = modFixture({ id: 6002, name: "Big Existing", slug: "big-existing", latestFiles: [bigJar.json] });
    const mock = mcMock();
    mock.putFile(2, "/srv/servers/mc/mods/big-existing.jar", bigJar.content);
    let windowed = false;
    mock.fetchHandler = (req) => {
      if (req.url.startsWith(`${CF_BASE}/fingerprints/`))
        return { statusCode: 200, body: jsonBytes({ data: { exactMatches: [{ file: bigJar.json, latestFile: bigJar.json }] } }) };
      if (req.url === `${CF_BASE}/mods/6002`) return { statusCode: 200, body: jsonBytes({ data: bigRecord }) };
      return { statusCode: 404, body: jsonBytes({ error: "nf" }) };
    };
    const p = await loadPlugin(mock);

    const list = p.http({ path: "/servers/5/mods", pathParams: { id: "5" }, query: { loader: "fabric" } });
    expect(list.status).toBe(200);
    const adopted = list.json.mods.find((m) => m.project_id === "6002");
    expect(adopted).toBeTruthy();
    expect(adopted.name).toBe("Big Existing");
    expect(adopted.filename).toBe("big-existing.jar");
    expect(list.json.unmanaged).toHaveLength(0);

    // Two passes over two windows each (12 MB / 8 MB): at least 4 nodefs
    // download calls, and at least one carried a nonzero offset.
    const downloads = mock.callsFor("gameap-nodefs", "download");
    expect(downloads.length).toBeGreaterThanOrEqual(4);
    windowed = downloads.some((d) => d.req.offset && Number(d.req.offset) > 0);
    expect(windowed).toBe(true);

    const kv = JSON.parse(new TextDecoder().decode(mock.storage.get("server:5:installed")));
    const rec = kv.find((r) => r.project_id === "6002");
    expect(rec.sha1).toBe(sha1(bigJar.content));
  });

  it("stays responsive with many large unmanaged jars (deadline regression)", { timeout: 120_000 }, async () => {
    // Regression (0.5.1): 14 unmanaged jars up to 45MB, adopt 4 per call at
    // most and re-check the budget inside each window, so the handler
    // always answers well inside the host's 30s guest deadline instead of
    // getting the plugin disabled (settings included). The remaining
    // jars adopt on later loads.
    const mock = mcMock();
    const N = 14;
    for (let i = 0; i < N; i++) {
      mock.putFile(2, `/srv/servers/mc/mods/many-${i}.jar`, new Uint8Array(12 * 1024 * 1024));
    }
    mock.fetchHandler = (req) => {
      if (req.url.startsWith(`${CF_BASE}/fingerprints/`))
        return { statusCode: 200, body: jsonBytes({ data: { exactMatches: [] } }) };
      return { statusCode: 404, body: jsonBytes({ error: "nf" }) };
    };
    const p = await loadPlugin(mock);

    const list = p.http({ path: "/servers/5/mods", pathParams: { id: "5" }, query: { loader: "fabric" } });
    expect(list.status).toBe(200);
    // Every jar is still listed as unmanaged (no matches in this mock),
    // but the response came back instead of running unbounded.
    expect(list.json.unmanaged).toHaveLength(N);
    // NOTE: wall-clock here is the harness's own CPU (no host deadline in
    // the mock, and the guest budget clock is fake), so elapsed time is
    // not asserted — what matters is the work bound below: at most
    // MAX_ADOPT_PER_CALL (4) files hashed = 2 passes x 2 windows each.
    const downloads = mock.callsFor("gameap-nodefs", "download");
    expect(downloads.length).toBeLessThanOrEqual(16);
  });

  it("does not read jars larger than the identify cap", async () => {
    const mock = mcMock();
    mock.putFile(2, "/srv/servers/mc/mods/huge.jar", new Uint8Array(64 * 1024 * 1024 + 1));
    mock.fetchHandler = () => {
      throw new Error("must not fingerprint an oversized jar");
    };
    const p = await loadPlugin(mock);

    const list = p.http({ path: "/servers/5/mods", pathParams: { id: "5" }, query: { loader: "fabric" } });
    expect(list.json.unmanaged.map((u) => u.filename)).toContain("huge.jar");
    expect(mock.callsFor("gameap-nodefs", "download").length).toBe(0);
  });
});
