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

function version(id, projectId, filename, size, deps = []) {
  const content = new Uint8Array(size).map((_, i) => (i * 3 + id.length) & 0xff);
  return {
    content,
    json: {
      id,
      project_id: projectId,
      name: filename,
      version_number: id,
      version_type: "release",
      game_versions: ["1.20.1"],
      loaders: ["fabric"],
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

function mcMock() {
  return new HostMock()
    .addServer(5, { gameId: "minecraft", dsId: 2, dir: "servers/mc" })
    .addGame("minecraft", "Minecraft")
    .addNode(2, "/srv");
}

// Root mod requires a library mod (declared by version id on the dependency edge).
const root = version("ROOTV", "R00TPROJ", "root-1.0.jar", 1024, [
  { project_id: "LIBPROJ0", version_id: "LIBV", dependency_type: "required" },
]);
const lib = version("LIBV", "LIBPROJ0", "lib-2.0.jar", 512, []);

function router() {
  return (req) => {
    const url = req.url.split("?")[0];
    if (url === `${BASE}/version/ROOTV`) return { statusCode: 200, body: jsonBytes(root.json) };
    if (url === `${BASE}/version/LIBV`) return { statusCode: 200, body: jsonBytes(lib.json) };
    if (url === `${BASE}/projects`)
      return {
        statusCode: 200,
        body: jsonBytes([
          { id: "R00TPROJ", slug: "root", title: "Root Mod", icon_url: "", project_type: "mod" },
          { id: "LIBPROJ0", slug: "lib", title: "Library Mod", icon_url: "", project_type: "mod" },
        ]),
      };
    if (url === root.json.files[0].url) return { statusCode: 200, body: root.content };
    if (url === lib.json.files[0].url) return { statusCode: 200, body: lib.content };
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
      body: { loader: "fabric", game_version: "1.20.1", project_id: "R00TPROJ", version_id: "ROOTV" },
    });
    expect(res.status).toBe(200);
    expect(res.json.root.project_id).toBe("R00TPROJ");
    expect(res.json.dependencies).toHaveLength(1);
    expect(res.json.dependencies[0].project_id).toBe("LIBPROJ0");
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
        project_id: "R00TPROJ",
        version_id: "ROOTV",
        install_dependencies: true,
        dependency_version_ids: ["LIBV"],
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
    const libEntry = kv.find((m) => m.project_id === "LIBPROJ0");
    expect(libEntry.installed_as_dependency).toBe(true);
    expect(libEntry.dependency_of).toContain("R00TPROJ");
  });
});
