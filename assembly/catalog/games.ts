// The multigame table: everything that differs between one supported game and
// another lives here — the CurseForge game/class ids, where its mods go and
// how its version is read — so adding a game is one row plus fixtures/tests,
// never an `if (engine == "minecraft")` scattered through the handlers.
//
// The two games differ in one more axis: Minecraft has a mod loader (the
// server's `mod` variable selects one), Hytale has none — its class carries
// no loader filter and the loader in the API contract is implicit ("hytale").

export const enum VersionMode {
  ServerVar = 0, // version comes from the server's `version` var (Minecraft)
  VersionFile = 1, // version is read from a file in the server dir (Hytale)
}

// Whether the server's version string can filter the CurseForge catalogue.
// Minecraft's `version` var matches CurseForge gameVersions verbatim
// ("1.21.1"), so it filters. Hytale's version.txt ("0.8.3") does not: files
// there are labelled "Early Access", so filtering by it empties the catalogue.
export function catalogueFiltersByVersion(game: GameSpec | null): bool {
  return game !== null && game.loaderAware;
}

export class GameSpec {
  code: string; // panel game code: "minecraft" | "hytale"
  cfGameId: i32; // CurseForge game id (432 Minecraft, 70216 Hytale)
  modsClassId: i32; // CurseForge class for mods (6 Minecraft, 9137 Hytale)
  folder: string; // install folder relative to the server dir ("mods")
  versionMode: i32; // VersionMode
  versionFile: string; // e.g. "version.txt"; only for VersionMode.VersionFile
  loaderAware: bool; // true only for Minecraft (server `mod` var picks the loader)

  constructor(code: string, cfGameId: i32, modsClassId: i32, folder: string, versionMode: i32, versionFile: string, loaderAware: bool) {
    this.code = code;
    this.cfGameId = cfGameId;
    this.modsClassId = modsClassId;
    this.folder = folder;
    this.versionMode = versionMode;
    this.versionFile = versionFile;
    this.loaderAware = loaderAware;
  }
}

const GAMES: GameSpec[] = [
  new GameSpec("minecraft", 432, 6, "mods", VersionMode.ServerVar, "", true),
  new GameSpec("hytale", 70216, 9137, "mods", VersionMode.VersionFile, "version.txt", false),
];

// Resolve a panel game code (case-insensitive) to its spec, or null when the
// game is not supported by this plugin.
export function resolveGame(code: string): GameSpec | null {
  const c = code.toLowerCase();
  for (let i = 0; i < GAMES.length; i++) {
    if (GAMES[i].code == c) {
      return GAMES[i];
    }
  }
  return null;
}

export function isSupportedGame(code: string): bool {
  return resolveGame(code) !== null;
}
