import { describe, it, expect, beforeEach } from "vitest";
import { loadPlugin, HostMock } from "./harness/instantiate.mjs";
import { CF_BASE, jsonBytes, fileFixture, modFixture, filesFixture } from "./harness/cf-fixtures.mjs";

const API_KEY = "0123456789abcdef0123456789abcdef";

function mcMock() {
  const m = new HostMock()
    .addServer(5, { gameId: "minecraft", dsId: 2, dir: "servers/mc" })
    .addGame("minecraft", "Minecraft")
    .addNode(2, "/srv");
  m.secrets.set("api_key", API_KEY);
  return m;
}

// Root mod requires a library mod (relationType 3) and optionally bundles
// another (relationType 2, which must NOT be auto-installed).
const root = fileFixture({
  id: 4001,
  modId: 4002,
  filename: "root-1.0.jar",
  size: 1024,
  gameVersions: ["1.20.1", "Fabric"],
  deps: [
    [4004, 3], // library: required
    [4006, 2], // bundled: optional
  ],
  downloadUrl: "https://edge.forgecdn.net/files/root-1.0.jar",
});
const lib = fileFixture({
  id: 4003,
  modId: 4004,
  filename: "lib-2.0.jar",
  size: 512,
  gameVersions: ["1.20.1", "Fabric"],
  downloadUrl: "https://edge.forgecdn.net/files/lib-2.0.jar",
});
const rootRecord = modFixture({ id: 4002, name: "Root Mod", slug: "root", latestFiles: [root.json] });
const libRecord = modFixture({ id: 4004, name: "Library Mod", slug: "lib", latestFiles: [lib.json] });

function router() {
  return (req) => {
    const url = req.url.split("?")[0];
    if (url === `${CF_BASE}/mods/4002/files/4001`) return { statusCode: 200, body: jsonBytes({ data: root.json }) };
    if (url === `${CF_BASE}/mods/4002`) return { statusCode: 200, body: jsonBytes({ data: rootRecord }) };
    if (url.endsWith("/mods/4004/files")) return { statusCode: 200, body: jsonBytes(filesFixture([lib.json])) };
    if (url === `${CF_BASE}/mods/4004`) return { statusCode: 200, body: jsonBytes({ data: libRecord }) };
    if (url === root.json.downloadUrl) return { statusCode: 200, body: root.content };
    if (url === lib.json.downloadUrl) return { statusCode: 200, body: lib.content };
    return { statusCode: 404, body: jsonBytes({ error: "nf" }) };
  };
}

describe("dependency resolution", () => {
  let mock;
  let p;
  beforeEach(async () => {
    mock = mcMock();
    mock.fetchHandler = router();
    p = await loadPlugin(mock);
  });

  it("previews required dependencies with names and total size", async () => {
    const res = p.http({
      method: "POST",
      path: "/servers/5/mods/preview-install",
      pathParams: { id: "5" },
      body: { loader: "fabric", game_version: "1.20.1", project_id: "4002", version_id: "4001" },
    });
    expect(res.status).toBe(200);
    expect(res.json.root.project_id).toBe("4002");
    expect(res.json.root.name).toBe("Root Mod");
    expect(res.json.dependencies).toHaveLength(1);
    expect(res.json.dependencies[0].project_id).toBe("4004");
    expect(res.json.dependencies[0].version_id).toBe("4003");
    expect(res.json.dependencies[0].name).toBe("Library Mod");
    expect(res.json.total_download_size).toBe(1024 + 512);
    expect(res.json.root.already_installed).toBe(false);
  });

  it("installs dependencies before the root", async () => {
    const res = p.http({
      method: "POST",
      path: "/servers/5/mods/install",
      pathParams: { id: "5" },
      body: {
        loader: "fabric",
        game_version: "1.20.1",
        project_id: "4002",
        version_id: "4001",
        install_dependencies: true,
        dependency_version_ids: ["4003"],
      },
    });
    expect(res.status).toBe(201);
    expect(res.json.installed).toHaveLength(2);

    const uploads = mock.callsFor("gameap-nodefs", "upload");
    expect(uploads.map((u) => u.req.path)).toEqual([
      "/srv/servers/mc/mods/lib-2.0.jar",
      "/srv/servers/mc/mods/root-1.0.jar",
    ]);

    const kv = JSON.parse(new TextDecoder().decode(mock.storage.get("server:5:installed")));
    expect(kv).toHaveLength(2);
    const libEntry = kv.find((m) => m.project_id === "4004");
    expect(libEntry.installed_as_dependency).toBe(true);
    expect(libEntry.dependency_of).toContain("4002");
  });

  it("installs nothing extra when the preview was stale (ids do not match)", async () => {
    // A stale preview names a file the server-side resolution never produces:
    // the install must fall back to the full resolved chain, not error out.
    const res = p.http({
      method: "POST",
      path: "/servers/5/mods/install",
      pathParams: { id: "5" },
      body: {
        loader: "fabric",
        game_version: "1.20.1",
        project_id: "4002",
        version_id: "4001",
        install_dependencies: true,
        dependency_version_ids: ["999999"],
      },
    });
    expect(res.status).toBe(201);
    expect(res.json.installed).toHaveLength(2);
  });
});
