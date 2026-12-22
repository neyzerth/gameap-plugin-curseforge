import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { loadPlugin } from "./harness/instantiate.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const fx = (name) => readFileSync(resolve(here, "fixtures", "cf", name));

describe("curseforge parsers (real API fixtures)", () => {
  it("parses a Minecraft search envelope", async () => {
    const p = await loadPlugin();
    const out = p.testCfParse(fx("search-mc-neoforge.json"));
    expect(out.kind).toBe("search");
    expect(out.count).toBeGreaterThan(0);
    expect(out.total).toBe(88);
    expect(out.mod_id).toBe("1810917");
    expect(out.mod_name).toBe("Glowing Trims");
    expect(out.class_id).toBe(6);
    expect(out.author).toBe("Lumenforge");
    expect(out.categories).toContain("Cosmetic");
    expect(out.file_id).toBe("9654572");
    expect(out.sha1).toBe("749d98ced31392959cb28dc120e8240b645ecec8");
    expect(out.download_url).toContain("edge.forgecdn.net");
    expect(out.game_versions).toEqual(["Client", "1.21.1", "NeoForge", "Server"]);
    expect(out.loader_names).toEqual(["NeoForge"]);
  });

  it("parses a Hytale search envelope (downloadUrl null, Early Access)", async () => {
    const p = await loadPlugin();
    const out = p.testCfParse(fx("search-hytale.json"));
    expect(out.kind).toBe("search");
    expect(out.class_id).toBe(9137);
    expect(out.file_id).toBe("7490567");
    expect(out.download_url).toBe("");
    expect(out.game_versions).toEqual(["Early Access"]);
    expect(out.loader_names).toEqual(["Early Access"]);
  });

  it("parses a single mod envelope", async () => {
    const p = await loadPlugin();
    const out = p.testCfParse(fx("mod-minecraft.json"));
    expect(out.kind).toBe("mod");
    expect(out.id).toBe("1810917");
    expect(out.slug).toBe("glowing-trims");
    expect(out.class_id).toBe(6);
    expect(out.game_id).toBe(432);
    expect(out.website_url).toContain("curseforge.com/minecraft/mc-mods/glowing-trims");
    expect(out.allow_distribution).toBe(true);
  });

  it("parses a single file envelope (hashes, size, release type)", async () => {
    const p = await loadPlugin();
    const out = p.testCfParse(fx("file-minecraft.json"));
    expect(out.kind).toBe("file");
    expect(out.id).toBe("9654572");
    expect(out.mod_id).toBe("1810917");
    expect(out.sha1).toBe("749d98ced31392959cb28dc120e8240b645ecec8");
    expect(out.size).toBe(96703);
    expect(out.release_type).toBe(1);
    expect(out.deps).toEqual([]);
  });

  it("parses a game envelope and categories (class roots present)", async () => {
    const p = await loadPlugin();
    const game = p.testCfParse(fx("game-hytale.json"));
    expect(game.kind).toBe("game");
    expect(game.id).toBe(70216);
    expect(game.name).toBe("Hytale");

    const mcCats = p.testCfParse(fx("categories-minecraft.json"));
    expect(mcCats.kind).toBe("categories");
    expect(mcCats.count).toBe(148);
    expect(mcCats.roots).toBe(9); // 5 Bukkit, 6 Mods, 12 Resource Packs, 17 Worlds, 4471 Modpacks...

    const hyCats = p.testCfParse(fx("categories-hytale.json"));
    expect(hyCats.kind).toBe("categories");
    expect(hyCats.first_id).toBe(9137);
    expect(hyCats.first_name).toBe("Mods");
  });
});

describe("curseforge loader mapping", () => {
  it("maps Minecraft loaders to class/type/folder", async () => {
    const p = await loadPlugin();
    expect(p.testCfLoader("neoforge")).toMatchObject({
      known: true, supported: true, class_id: 6, mod_loader_type: 6, folder: "mods",
    });
    expect(p.testCfLoader("fabric")).toMatchObject({ class_id: 6, mod_loader_type: 4 });
    expect(p.testCfLoader("forge")).toMatchObject({ class_id: 6, mod_loader_type: 1 });
    expect(p.testCfLoader("quilt")).toMatchObject({ class_id: 6, mod_loader_type: 5 });
    expect(p.testCfLoader("paper")).toMatchObject({ class_id: 5, mod_loader_type: 0, folder: "plugins" });
    expect(p.testCfLoader("purpur")).toMatchObject({ class_id: 5, folder: "plugins" });
    expect(p.testCfLoader("vanilla")).toMatchObject({ known: true, supported: false });
    expect(p.testCfLoader("bogus")).toEqual({ known: false });
  });

  it("matches files by gameVersions (NeoForge yes, Fabric/Hytale no)", async () => {
    const p = await loadPlugin();
    const neo = p.testCfLoader("neoforge");
    expect(neo.matches_neoforge_file).toBe(true);
    expect(neo.matches_fabric_file).toBe(false);
    expect(neo.matches_hytale_file).toBe(false);

    const paper = p.testCfLoader("paper");
    expect(paper.matches_hytale_file).toBe(true); // class-5 plugins carry no loader name
  });
});

describe("game table", () => {
  it("resolves minecraft and hytale, rejects others", async () => {
    const p = await loadPlugin();
    expect(p.testCfGame("minecraft")).toMatchObject({
      supported: true, cf_game_id: 432, mods_class_id: 6, version_mode: 0,
    });
    expect(p.testCfGame("HYTALE")).toMatchObject({
      supported: true, cf_game_id: 70216, mods_class_id: 9137, version_mode: 1, version_file: "version.txt",
    });
    expect(p.testCfGame("sotf")).toEqual({ supported: false });
    expect(p.testCfGame("cstrike")).toEqual({ supported: false });
  });
});
