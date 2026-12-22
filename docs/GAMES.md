# Adding a game

Everything that differs between supported games lives in one table,
`assembly/catalog/games.ts`. Adding a game is one row there, one loader policy, and
the fixtures/tests that prove it — never an `if (engine == "…")` scattered through
the handlers.

## 1. Confirm the CurseForge ids

With a valid key (see the README), capture the real envelopes and save them under
`tests/fixtures/cf/` (sanitized: no header, no key):

```bash
K="$CF_KEY"  # export a console.curseforge.com key; never commit it
curl -s -H "x-api-key: $K" "https://api.curseforge.com/v1/games/{gameId}" \
  > tests/fixtures/cf/game-{slug}.json
curl -s -H "x-api-key: $K" "https://api.curseforge.com/v1/categories?gameId={gameId}" \
  > tests/fixtures/cf/categories-{slug}.json
curl -s -H "x-api-key: $K" "https://api.curseforge.com/v1/mods/search?gameId={gameId}&classId={modsClassId}&pageSize=5&index=0" \
  > tests/fixtures/cf/search-{slug}.json
```

Confirm in the JSON (and note in `docs/CF-API-NOTAS.md`):

- `gameId` and the mods `classId` (the class root carries `isClass: true`).
- Whether a server-plugin class exists (e.g. Minecraft's class 5) and which classes
  the game actually has.
- How files label themselves in `gameVersions` (loader names? version strings?
  placeholders like Hytale's `"Early Access"`?) and whether `downloadUrl` is present
  or `null`.
- The `allowModDistribution` behaviour of the top mods.

## 2. One row in the table

```ts
new GameSpec(code, cfGameId, modsClassId, folder, versionMode, versionFile, loaderAware)
```

| Field | Meaning |
|---|---|
| `code` | panel `game.code` the slot's `checkGame` admits (e.g. `"minecraft"`) |
| `cfGameId` | CurseForge game id (432, 70216, …) |
| `modsClassId` | CurseForge class for the game's mods (6, 9137, …) |
| `folder` | install folder relative to the server dir (`"mods"`) |
| `versionMode` | `VersionMode.ServerVar` (version var) or `VersionMode.VersionFile` (read a file) |
| `versionFile` | file to read for `VersionFile` (e.g. `"version.txt"`), else `""` |
| `loaderAware` | `true` only when the server's `mod` var selects a loader |

`ServerCtx` resolves the `GameSpec` once (`ctx.ts`), and `resolveSpec(game, rawLoader)`
in `handlers/resolve.ts` turns it into the effective loader spec for every handler:

- loader-aware games: the frontend's `loader` value is resolved (unknown → 400,
  vanilla → 422 `LOADER_UNSUPPORTED`);
- other games: the raw value is ignored and the implicit spec is returned.

`catalogueFiltersByVersion(game)` (currently `return game.loaderAware`) is the single
gate for "may the server's version string filter the catalogue". It is applied in
three places — search query, version listing, and `parseModRequest` — so a game whose
version string does not match CurseForge labels verbatim (Hytale's `version.txt`
value vs the `"Early Access"` file label) must set `loaderAware: false` (or extend
the gate) and never filter. Filtering by a non-matching version empties the catalogue.

## 3. Loader policy (only if `loaderAware`)

`assembly/curseforge/loaders.ts` is the single source of truth mapping the panel
`mod` variable to CurseForge: `classId` (6 mods / 5 server plugins), `modLoaderType`
(1 Forge, 2 Cauldron, 4 Fabric, 5 Quilt, 6 NeoForge, 0 any), the loader names
CurseForge puts inside `file.gameVersions`, and the install folder. The class and
folder always come from here, never from the request.

Non-loader-aware games resolve through `resolveCfLoaderForGame(gameCode, raw)` to
their implicit spec (today: Hytale → `("hytale", 9137, 0, [], "mods")`).

## 4. Frontend gate

`frontend/src/index.ts` admits games via `checkGame: { codes: [...] }` on the
`server-tabs` slot. Add the new `code` there; nothing else in the Vue side is
game-specific except what `/state` already reports (loader value, `game_version`).

## 5. Tests

- Parser fixtures (`tests/curseforge.test.mjs`): the new envelopes must parse
  (kind detection in `assembly/index_debug.ts` is shape-based — file vs mod vs
  search vs categories vs game by distinctive keys).
- Game table (`tests/curseforge.test.mjs`, `handlers.test.mjs` state): the code
  resolves with the right `cfGameId`/`modsClassId`/`folder`/`versionMode`, and
  `/state` reports the implicit loader + version file for non-loader-aware games.
- Catalogue regression: search for the new game with whatever `game_version` the
  frontend would send, and assert the upstream URL carries **no** `gameVersion=`
  (and no `modLoaderType=`) when the game's version must not filter.

## Current table

| Code | cfGameId | Mods class | Folder | Version | Loader-aware |
|---|---|---|---|---|---|
| `minecraft` | 432 | 6 (plugins: 5) | `mods/` (`plugins/`) | `version` var | yes |
| `hytale` | 70216 | 9137 | `mods/` | `version.txt` | no (implicit `hytale`) |
