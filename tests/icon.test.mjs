import { describe, it, expect } from "vitest";
import { loadPlugin, HostMock } from "./harness/instantiate.mjs";

function mcMock() {
  return new HostMock()
    .addServer(5, { gameId: "minecraft", dsId: 2, dir: "servers/mc" })
    .addGame("minecraft", "Minecraft")
    .addNode(2, "/srv");
}

const ICON = "https://media.forgecdn.net/avatars/29/69/256/256/icon.jpeg";

describe("icon proxy", () => {
  it("proxies a ForgeCDN image without the API key and caches it", async () => {
    const mock = mcMock();
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]); // fake JPEG-ish
    let fetches = 0;
    let seenHeaders = null;
    mock.fetchHandler = (req) => {
      fetches++;
      seenHeaders = req.headers;
      expect(req.url).toBe(ICON);
      return { statusCode: 200, body: bytes };
    };
    const p = await loadPlugin(mock);

    const first = p.http({ path: "/servers/5/modrinth/icon", pathParams: { id: "5" }, query: { url: ICON } });
    expect(first.status).toBe(200);
    expect(first.headers["Content-Type"]).toBe("image/jpeg");
    expect(first.headers["Cache-Control"]).toContain("max-age");
    expect(first.headers["X-Cache"]).toBe("MISS");
    expect(Buffer.from(first.bytes)).toEqual(Buffer.from(bytes));
    // The image CDN is public: the key must never leave towards it.
    expect(seenHeaders && seenHeaders["x-api-key"]).toBeUndefined();

    const second = p.http({ path: "/servers/5/modrinth/icon", pathParams: { id: "5" }, query: { url: ICON } });
    expect(second.headers["X-Cache"]).toBe("HIT");
    expect(fetches).toBe(1);
  });

  it("rejects a non-ForgeCDN url (no open proxy)", async () => {
    const mock = mcMock();
    let fetches = 0;
    mock.fetchHandler = () => {
      fetches++;
      return { statusCode: 200, body: new Uint8Array(0) };
    };
    const p = await loadPlugin(mock);
    const res = p.http({ path: "/servers/5/modrinth/icon", pathParams: { id: "5" }, query: { url: "https://evil.example.com/x.png" } });
    expect(res.status).toBe(400);
    expect(res.json.code).toBe("INVALID_INPUT");
    expect(fetches).toBe(0);
  });

  it("derives content-type from the extension", async () => {
    const mock = mcMock();
    mock.fetchHandler = () => ({ statusCode: 200, body: new Uint8Array([1]) });
    const p = await loadPlugin(mock);
    const png = p.http({ path: "/servers/5/modrinth/icon", pathParams: { id: "5" }, query: { url: "https://media.forgecdn.net/a/b.png" } });
    expect(png.headers["Content-Type"]).toBe("image/png");
  });

  it("accepts the www.forgecdn.net host as well", async () => {
    const mock = mcMock();
    mock.fetchHandler = () => ({ statusCode: 200, body: new Uint8Array([1]) });
    const p = await loadPlugin(mock);
    const res = p.http({ path: "/servers/5/modrinth/icon", pathParams: { id: "5" }, query: { url: "https://www.forgecdn.net/a/b.png" } });
    expect(res.status).toBe(200);
  });
});
