// protobuf-es schema handles and encode/decode helpers for the test harness.

import { create, toBinary, fromBinary } from "@bufbuild/protobuf";
import * as plugin from "@gameap/proto/plugin/proto/plugin_pb.js";
import * as sdkHttp from "@gameap/proto/plugin/sdk/http/http_pb.js";
import * as sdkNodefs from "@gameap/proto/plugin/sdk/nodefs/nodefs_pb.js";
import * as sdkStorage from "@gameap/proto/plugin/sdk/storage/storage_pb.js";
import * as sdkCache from "@gameap/proto/plugin/sdk/cache/cache_pb.js";
import * as sdkServers from "@gameap/proto/plugin/sdk/servers/servers_pb.js";
import * as sdkGames from "@gameap/proto/plugin/sdk/games/games_pb.js";
import * as sdkNodes from "@gameap/proto/plugin/sdk/nodes/nodes_pb.js";
import * as sdkLog from "@gameap/proto/plugin/sdk/log/log_pb.js";
import * as sdkSecrets from "@gameap/proto/plugin/sdk/secrets/secrets_pb.js";
import * as sdkHost from "@gameap/proto/plugin/sdk/host/host_pb.js";
import * as serverPb from "@gameap/proto/proto/server_pb.js";
import * as gamePb from "@gameap/proto/proto/game_pb.js";
import * as nodePb from "@gameap/proto/proto/node_pb.js";

export const S = {
  plugin,
  sdkHttp,
  sdkNodefs,
  sdkStorage,
  sdkCache,
  sdkServers,
  sdkGames,
  sdkNodes,
  sdkLog,
  sdkSecrets,
  sdkHost,
  serverPb,
  gamePb,
  nodePb,
};

export function enc(schema, obj) {
  return toBinary(schema, create(schema, obj));
}

export function dec(schema, bytes) {
  return fromBinary(schema, bytes);
}

export { create, toBinary, fromBinary };
