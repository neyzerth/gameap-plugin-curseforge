# CurseForge — GameAP plugin

English | [Русский](README.ru.md)

Browse, install, update and manage game mods from
[CurseForge](https://www.curseforge.com) directly from the GameAP. The plugin adds a
**CurseForge** tab to the game server page for **Minecraft** and **Hytale** servers.

The backend is a single `wasm32-wasip1` module written in AssemblyScript; the frontend
is a Vue 3 bundle embedded inside that module. The whole plugin ships as one `.wasm`
file.

This is a personal fork of [`gameap/plugin-minecraft-modrinth`](https://github.com/gameap/plugin-minecraft-modrinth)
(MIT), retargeted at the CurseForge Core API and generalized to several games. The
frontend JSON contract is unchanged from the original; only the catalogue client and
the game table changed.

## Requirements — a CurseForge API key

CurseForge requires a personal API key (free, no approval process):

1. Create an account or sign in at [console.curseforge.com](https://console.curseforge.com).
2. Go to the **API keys** section.
3. Copy your key (format `$2a$10$…`) and paste it in the panel under
   **Admin → CurseForge Config** (the plugin's own settings page), then **Save** and
   **Verify**.

The key is stored encrypted in the panel's plugin secrets (`gameap-secrets`, requires
the `secrets` permission and a configured `ENCRYPTION_KEY` on the panel). It is never
checked into the repo and never baked into the `.wasm`; the UI only ever shows a
masked hint (`…last4`).

> The token from `legacy.curseforge.com/account/api-tokens` is a *different*
> credential (for uploading to your own projects) and will not work here.

Without a key, catalogue routes answer `503 SETUP_REQUIRED` and the tab shows a setup
notice instead of calling CurseForge.

## Installation

Upload the `.wasm` from a release (or build it yourself, see Development) under
**Admin → Plugins → Upload**. The plugin declares `files`, `secrets` and
`listen_events`; grant `files` and `secrets` in the plugin's permissions dialog if the
panel lists them as derived-but-undeclared. Then set the API key as above.

The tab is shown only for `minecraft` and `hytale` servers (`checkGame.codes`) and
requires the `plugin:curseforge:manage` server ability.

## Features

- **Catalogue search** against CurseForge (`/mods/search`), filtered by game, class,
  loader and game version where applicable, with a content-category filter (real
  numeric category ids), pagination and sort (relevance / downloads / updated / name).
- **Project details** — summary, long description (author HTML stripped to plain text
  server-side), categories, author, download count, screenshot gallery, and a link to
  the CurseForge page.
- **Install** the latest compatible file or a specific one, with the version list
  showing release type, game versions, loaders and declared dependencies.
- **Dependencies** — `RequiredDependency` relations (relationType 3) are resolved
  recursively and, after a confirmation that shows the full set and total download
  size, installed before the root mod. Optional/incompatible relations are reported,
  never auto-installed.
- **Distribution-blocked mods** — when an author disabled third-party download
  (`allowModDistribution=false` or the download-url endpoint answering 403), install
  fails with a clear `422 DISTRIBUTION_FORBIDDEN` and a link to the CurseForge page
  instead of a broken download.
- **Update** an installed mod to a newer compatible file (state-preserving replace:
  the enabled/disabled state survives).
- **Enable / disable** a mod without deleting it (`name.jar` ↔ `name.jar.disabled`;
  same for `.zip`).
- **Uninstall**, with orphaned-dependency reporting.

## Reconciliation and adoption

The installed list comes from the plugin's KV record, cross-checked against the real
files on disk (missing files are flagged; present-but-unrecorded files are listed as
unmanaged). Unmanaged files up to **10 MB** are identified against CurseForge by
content fingerprint (MurmurHash2, `POST /fingerprints/{gameId}`) and adopted into the
managed list — so mods installed by hand still show up as managed, with their real
name, icon, version and sha1. Files larger than 10 MB stay unmanaged. An
unrecognised file is negative-cached for 6 h so it is not re-read on every load.

## How loader and version are detected (per game)

Everything that differs between games lives in one table
(`assembly/catalog/games.ts`): CurseForge `gameId`/`classId`, install folder, and how
the game version is read.

| Game (panel `code`) | CurseForge `gameId` | Mods `classId` | Folder | Version source |
|---|---|---|---|---|
| `minecraft` | 432 | 6 (mods) / 5 (server plugins) | `mods/` / `plugins/` | server `version` var |
| `hytale` | 70216 | 9137 | `mods/` | `version.txt` in the server dir |

For Minecraft the loader comes from the server's `mod` variable (sent by the frontend,
since the host does not expose server vars to plugins) and maps to a CurseForge
`modLoaderType` + loader names, which the backend always re-validates per file:

| `mod` variable | CurseForge loader | Class | Folder |
|---|---|---|---|
| `fabric` | Fabric (4) | 6 | `mods/` |
| `quilt` | Quilt (5) | 6 | `mods/` |
| `forge`, `cauldron` | Forge (1) / Cauldron (2) | 6 | `mods/` |
| `neoforge` | NeoForge (6) | 6 | `mods/` |
| `paper`, `purpur`, `spigot`, `craftbukkit`, `folia`, `bungeecord`, `velocity`, `waterfall` | — (class 5) | 5 | `plugins/` |
| `vanilla` | — (unsupported) | — | — |

Hytale has no loader concept: the loader is implicit (`hytale`), no version filter is
applied (its files are labelled `Early Access`, never the `version.txt` value), and the
folder is `mods/`.

Vanilla Minecraft servers show a notice instead of the catalogue. The install folder
and class are always chosen by the backend from these tables, never taken from the
request.

## Requirements and limits

Mod files larger than **64 MB** are rejected with a clear message (upload them via the
file manager instead). Install/adoption downloads are chunked (8 MB HTTP Range
requests) because the host caps each fetch at 10 MB. Every downloaded file is verified
against the size and sha1 CurseForge publishes.

Known limitations:

- **No modpacks** (CurseForge class 4471) yet.
- **Adoption is capped at 10 MB** per file (single host read); larger unmanaged files
  stay listed as unmanaged.
- Jars of ~4–7 MB can fail to **upload** to the node on hosts whose daemon caps gRPC
  messages at 4 MiB (a known daemon limitation, not the plugin's) — upload those via
  the panel file manager instead.

## Development

The repository is laid out as two halves:

- `assembly/` — the AssemblyScript backend (ABI, host wrappers, router, handlers,
  CurseForge client, catalogue game table, JSON, storage).
- `frontend/` — the Vue 3 + Naive UI frontend, built to `frontend/dist/plugin.js` and
  embedded into the wasm at build time.

It expects two sibling checkouts, matching the `file:` dependencies:

```
workspace/
├── gameap-plugin-curseforge/   (this repo)
├── gameap-api/                  (gameap/gameap @ panel tag — provides web/plugin-sdk)
└── gameap-proto/                (gameap/gameap-proto — provides the proto packages)
```

See `docs/DEPENDENCIAS.md` for the proto quirks (the panel's `secrets`/`host`/`nodefs`
bindings are regenerated from the pinned panel tag; `gameap-proto@main` alone is not
enough).

Build and test:

```bash
make check        # asc type-check (backend)
make test         # backend wasm harness tests + frontend unit tests
make build        # frontend -> embed -> curseforge.wasm
```

Build the frontend first whenever Vue changes — the backend build embeds
`frontend/dist/plugin.js` at compile time.

The backend tests instantiate the built wasm with mocked `gameap-*` host modules and
drive it through the real protobuf ABI (see `tests/harness/`); the frontend tests are
plain vitest unit tests.

## Releasing

`.github/workflows/build.yml` runs on push/PR/release: it syncs protos from the pinned
panel tag, builds frontend and backend, runs all tests, and uploads `curseforge.wasm`
as a workflow artifact. On a published GitHub release it also attaches the wasm to the
release. No signing key, no `plugins.gameap.dev` publishing — this is a personal fork,
not the official Modrinth plugin.

## License

MIT. Forked from `gameap/plugin-minecraft-modrinth` (MIT, GameAP contributors); see
that repository for the original work.
