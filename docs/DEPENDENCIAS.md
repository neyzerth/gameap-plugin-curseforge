# Dependencias de workspace (fuera del fork)

Este fork construye contra dos checkouts hermanos, pineados:

| Checkout | Repo | Ref | Uso |
|---|---|---|---|
| `../gameap-api` | `gameap/gameap` | tag `v4.5.11` | `web/plugin-sdk` (paquete JS del frontend) |
| `../gameap-proto` | `gameap/gameap-proto` | `main` **localmente resincronizado** (ver abajo) | `@gameap/proto` (JS) y `@gameap/proto-as` (AssemblyScript) |

Layout en la máquina: `~/projects/gameap-ws/` (tres repos hermanos).

## `gameap-secrets` y los protos

El panel v4.5.11 expone el módulo host `gameap-secrets` (`Get/Set/Delete/ListKeys`, permiso `secrets`),
pero `gameap-proto@main` no lo trae generado ni el `.proto` sincronizado. Solución (reproducible):

```bash
cd ../gameap-proto
GAMEAP_API_DIR=../gameap-api scripts/sync-protos.sh   # byte-idéntico desde v4.5.11; trae secrets/, ssh/, host/
PATH=/usr/local/go/bin:$PATH make generate          # go run buf@v1.72.0 generate
cd js && npm ci && npm run build                    # @gameap/proto
```

Notas:
- `scripts/sync-protos.sh` sincroniza todo `pkg/plugin/sdk` y `pkg/proto` desde el panel pineado.
  Las diferencias contra lo ya commiteado en `gameap-proto` son de whitespace y campos nuevos;
  el código generado de referencia (`assemblyscript/...`) se regenera completo.
- `go run … buf generate` completo falla en el plugin local `as-proto-gen` con `Assertion failed`
  (desincuentro `google-protobuf` de buf v1.72 / as-proto-gen 1.3 / Node 22). El plugin **es**
  por carpetas (`--path proto/pkg/plugin/sdk/storage` funciona). Compensación usada al crear el fork:
  inputs parciales de `make generate`. Pendiente: reproducir el `buf generate` completo en CI si se
  arregla la versión del generador (ver T0.5 del plan); mientras, el CI hace el sync contra el tag
  pineado y el build usa los tipos generados commiteados en este checkout. Un PR a `gameap/gameap-proto`
  quedaría abierto como tarea T0.6.
- Cuando exista una release de `gameap-proto` con `secrets` commiteado, este fork dejará de necesitar
  el resync local (sólo el `npm ci` del paquete).
noop ci trigger
