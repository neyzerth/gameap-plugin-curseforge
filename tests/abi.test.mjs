import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { loadPlugin, HostMock } from "./harness/instantiate.mjs";

describe("ABI surface", () => {
  it("reports api version 1", async () => {
    const p = await loadPlugin();
    expect(p.apiVersion()).toBe(1n);
  });

  it("returns plugin info with the stable id", async () => {
    const p = await loadPlugin();
    const info = p.getInfo();
    expect(info.id).toBe("curseforge");
    expect(info.name).toBe("CurseForge");
    expect(info.apiVersion).toBe("1");
  });

  it("declares the permissions it actually uses", async () => {
    // The panel grants only declared permissions on install (PluginInfo.
    // required_permissions), then refuses undeclared calls — currently
    // enforcement is off, but the install warning listed these three.
    const p = await loadPlugin();
    const info = p.getInfo();
    expect(info.requiredPermissions).toEqual(["files", "secrets", "listen_events"]);
  });

  it("declares admin-only authenticated routes, except the public icon proxy", async () => {
    const p = await loadPlugin();
    const routes = p.getHttpRoutes().routes;
    expect(routes.length).toBe(18);
    const iconPath = "/servers/{id}/modrinth/icon";
    for (const r of routes) {
      if (r.path === iconPath) {
        expect(r.requiresAuth).toBe(false);
        expect(r.adminOnly).toBe(false);
      } else {
        expect(r.requiresAuth).toBe(true);
        expect(r.adminOnly).toBe(true);
      }
    }
    const state = routes.find((r) => r.path === "/servers/{id}/state");
    expect(state.methods).toEqual(["GET"]);
    // Plugin-wide settings (admin-only): key status/store/remove + verify probe.
    for (const [path, methods] of [
      ["/settings", ["GET"]],
      ["/settings", ["PUT"]],
      ["/settings", ["DELETE"]],
      ["/settings/verify", ["POST"]],
    ]) {
      const r = routes.find((x) => x.path === path && x.methods.includes(methods[0]));
      expect(r, `${methods[0]} ${path}`).toBeTruthy();
      expect(r.requiresAuth).toBe(true);
      expect(r.adminOnly).toBe(true);
    }
  });

  it("exposes the manage server ability", async () => {
    const p = await loadPlugin();
    const abilities = p.getServerAbilities().abilities;
    expect(abilities.map((a) => a.name)).toContain("manage");
  });

  it("subscribes to server deletion events", async () => {
    const p = await loadPlugin();
    const events = p.getSubscribedEvents().events;
    expect(events).toContain(122); // EVENT_TYPE_SERVER_DELETED
  });

  it("returns 404 JSON for an unknown route", async () => {
    const p = await loadPlugin();
    const res = p.http({ method: "GET", path: "/nope" });
    expect(res.status).toBe(404);
    expect(res.json.code).toBe("NOT_FOUND");
  });

  it("computes correct sha1 via the test export", async () => {
    const p = await loadPlugin();
    const data = new TextEncoder().encode("abc");
    expect(p.testSha1(data)).toBe(createHash("sha1").update("abc").digest("hex"));
    const big = new Uint8Array(1_000_000).map((_, i) => i & 0xff);
    expect(p.testSha1(big)).toBe(createHash("sha1").update(Buffer.from(big)).digest("hex"));
  });

  it("cleans up KV on server deletion", async () => {
    const mock = new HostMock();
    mock.storage.set("server:7:installed", new TextEncoder().encode("[]"));
    const p = await loadPlugin(mock);
    p.handleEvent({ type: 122, payload: { case: "serverEvent", value: { server: { id: 7n } } } });
    const del = mock.callsFor("gameap-storage", "delete");
    expect(del.length).toBe(1);
    expect(del[0].req.key).toBe("server:7:installed");
  });
});
