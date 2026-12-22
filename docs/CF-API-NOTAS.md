# Notas de la API de CurseForge (verificadas el 2026-12-22 con la key del panel)

Base: `https://api.curseforge.com/v1`, auth: header `x-api-key` (key de
`console.curseforge.com`; formato `$2a$10$…`, ~60 chars — **no** el token UUID de
`legacy.curseforge.com/account/api-tokens`).

## IDs confirmados

| Juego | `gameId` | Clases relevantes |
|---|---|---|
| Minecraft | **432** | Mods **6**, Bukkit/other **5**, Modpacks **4471**, Resource Packs **12**, Shaders **6552** |
| Hytale | **70216** | Mods **9137** (raíz `isClass:true` en `/categories?gameId=70216`), Worlds, Prefabs, Bootstrap, Translations |

- Categorías: `GET /categories?gameId={id}&classId={id}&pageSize=50` (¡no
  `/games/{id}/categories` — eso da 404!). La raíz de clase se distingue con
  `isClass: true` / `parentCategoryId == id`.
- `GET /games` devuelve 37 juegos (paginado: 50/página).

## Search (con quirk de rate-limit)

`GET /mods/search?gameId=…&classId=…&gameVersion=…&modLoaderType=…&pageSize=…&index=…&searchFilter=…&sortField=…&sortOrder=…`

- `classId` en Minecraft: **6** = mods, **5** = plugins de servidor (paper/spigot/
///bukkit), **4471** = modpacks. Sin `classId` mezcla de todo.
- **Quirk (rate limit por cuenta)**: tras varias búsquedas seguidas, algunas
  combinaciones devuelven `403 "API Key missing or invalid"` de forma
  intermitente (p. ej. `classId=6&gameVersion&modLoaderType` con
  `searchFilter=a` falló 2 de 3 veces, pero con `searchFilter=sodium` pasó).
  Mitigación en el cliente: cachear respuestas y reintentar una vez tras 1 s;
  nunca tratar 403 de search como “key inválida” (verificar contra `/games`).
- `sortField`: 1 Featured, 2 Popularity, 3 LastUpdated, 6 TotalDownloads.
- Paginación: máx 50/página, tope 10 000 (`index + pageSize ≤ 10000`).
- `modLoaderType` puede ir solo con `gameVersion` (requisito de la API).

## Archivos (forma real, fixture `search-*.json`)

- `gameVersions`: Minecraft incluye loader y lados, p. ej.
  `["Client","1.21.1","NeoForge","Server"]`; Hytale solo `["Early Access"]`.
- `sortableGameVersions`: `{gameVersionName, gameVersionPadded, gameVersion,
  gameVersionReleaseDate, gameVersionTypeId}` — en Hytale `gameVersion:""`,
  `gameVersionTypeId:65437`.
- `hashes`: `[{value, algo:1 /* sha1 */}, {value, algo:2 /* md5 */}]`.
- `downloadUrl`: presente en Minecraft (CDN `edge.forgecdn.net`);
  **`null` en el primer archivo de Hytale** → hay que usar
  `GET /mods/{modId}/files/{fileId}/download-url` (y tratar 403 como
  “el autor desactiva distribución a terceros”).
- `dependencies`: `[{modId, relationType}]` (3 required, 2 optional,
  5 incompatible, 4 tool, 6 embedded, 1 include — verificar con fixtures de
  la Fase 3).
- `fileFingerprint`: presente (fingerprint CurseForge para Fase 6).
- `allowModDistribution` viene en el mod; si es `false`, el endpoint de
  download-url responde 403.

## Fixtures

`tests/fixtures/cf/*.json` (capturadas el 2026-12-22, **sin** key ni headers):
`games`, `game-minecraft`, `game-hytale`, `categories-minecraft`,
`categories-hytale`, `search-mc-neoforge`, `search-hytale`, `search-mc-top`.
