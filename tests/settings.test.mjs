import { describe, it, expect } from "vitest";
import { loadPlugin, HostMock } from "./harness/instantiate.mjs";

const API_KEY = "0123456789abcdef0123456789abcdef"; // 32 hex chars, looks like a CurseForge key

function mcMock() {
  return new HostMock()
    .addServer(5, { gameId: "minecraft", dsId: 2, dir: "servers/mc" })
    .addGame("minecraft", "Minecraft")
    .addNode(2, "/srv");
}

describe("settings: encrypted CurseForge API key", () => {
  it("starts unset: hint empty, grant reported from the host", async () => {
    const mock = mcMock();
    mock.grants = ["files", "secrets"];
    const p = await loadPlugin(mock);
    const res = p.http({ method: "GET", path: "/settings" });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ api_key_set: false, api_key_hint: "", secrets_grant: true });
  });

  it("round-trips put -> get hint -> delete and never echoes the key", async () => {
    const mock = mcMock();
    mock.grants = ["files", "secrets"];
    const p = await loadPlugin(mock);

    const put = p.http({ method: "PUT", path: "/settings", body: { api_key: API_KEY } });
    expect(put.status).toBe(200);
    expect(put.json.api_key_set).toBe(true);
    expect(put.json.api_key_hint).toBe("…cdef");
    expect(put.text).not.toContain(API_KEY);

    // The key lives only in the encrypted store mock.
    expect(mock.secrets.get("api_key")).toBe(API_KEY);
    expect(mock.storage.has("api_key")).toBe(false);

    const del = p.http({ method: "DELETE", path: "/settings" });
    expect(del.status).toBe(200);
    expect(del.json.api_key_set).toBe(false);
    expect(mock.secrets.has("api_key")).toBe(false);
  });

  it("rejects short/blank keys", async () => {
    const mock = mcMock();
    const p = await loadPlugin(mock);
    for (const bad of ["", "short", "has spaces in it too long"]) {
      const res = p.http({ method: "PUT", path: "/settings", body: { api_key: bad } });
      expect(res.status).toBe(400);
      expect(res.json.code).toBe("INVALID_INPUT");
    }
    expect(mock.secrets.size).toBe(0);
  });

  it("reports a failed store write when the secret backend is unavailable", async () => {
    const mock = mcMock();
    mock.secretsFail = true;
    const p = await loadPlugin(mock);
    const res = p.http({ method: "PUT", path: "/settings", body: { api_key: API_KEY } });
    expect(res.status).toBe(502);
    expect(res.json.code).toBe("SECRET_SET_FAILED");
  });

  it("verify probes CurseForge with x-api-key and maps 200/403", async () => {
    const mock = mcMock();
    mock.secrets.set("api_key", API_KEY);
    let seen = null;
    mock.fetchHandler = (req) => {
      seen = req;
      return { statusCode: 200, body: new TextEncoder().encode('{"data":[]}') };
    };
    const p = await loadPlugin(mock);

    const ok = p.http({ method: "POST", path: "/settings/verify" });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ ok: true, status: "ok" });
    expect(seen.url).toContain("api.curseforge.com/v1/games");
    expect(seen.headers["x-api-key"]).toBe(API_KEY);
    expect(ok.text).not.toContain(API_KEY);

    mock.fetchHandler = () => ({ statusCode: 403, body: new TextEncoder().encode("{}") });
    const bad = p.http({ method: "POST", path: "/settings/verify" });
    expect(bad.json).toMatchObject({ ok: false, status: "invalid_key" });
  });

  it("verify without a key answers 503 SETUP_REQUIRED and does not fetch", async () => {
    const mock = mcMock();
    let fetched = false;
    mock.fetchHandler = () => {
      fetched = true;
      return { statusCode: 200 };
    };
    const p = await loadPlugin(mock);
    const res = p.http({ method: "POST", path: "/settings/verify" });
    expect(res.status).toBe(503);
    expect(res.json.code).toBe("SETUP_REQUIRED");
    expect(fetched).toBe(false);
  });

  it("catalogue routes answer 503 SETUP_REQUIRED until a key is stored", async () => {
    const mock = mcMock();
    mock.fetchHandler = () => {
      throw new Error("must not fetch CurseForge without a key");
    };
    const p = await loadPlugin(mock);
    const res = p.http({
      method: "GET",
      path: "/servers/5/catalog/search",
      pathParams: { id: "5" },
      query: { loader: "fabric", q: "sodium" },
    });
    expect(res.status).toBe(503);
    expect(res.json.code).toBe("SETUP_REQUIRED");

    // State still works and reports the missing key explicitly.
    const state = p.http({
      method: "GET",
      path: "/servers/5/state",
      pathParams: { id: "5" },
      query: { loader: "fabric" },
    });
    expect(state.status).toBe(200);
    expect(state.json.api_key_configured).toBe(false);
    expect(state.json.loader.value).toBe("fabric");
  });
});
