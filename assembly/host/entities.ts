import { GetServerRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/servers/GetServerRequest";
import { GetServerResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/servers/GetServerResponse";
import { GetGameRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/games/GetGameRequest";
import { GetGameResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/games/GetGameResponse";
import { GetNodeRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodes/GetNodeRequest";
import { GetNodeResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodes/GetNodeResponse";
import { Server } from "@gameap/proto-as/assembly/proto/gameap/Server";
import { Game } from "@gameap/proto-as/assembly/proto/gameap/Game";
import { Node } from "@gameap/proto-as/assembly/proto/gameap/Node";
import { host_servers_get_server, host_games_get_game, host_nodes_get_node } from "./imports";
import { encodeReq, decodeResp } from "./call";

export function getServer(id: u64): Server | null {
  const req = new GetServerRequest(id);
  const bytes = encodeReq<GetServerRequest>(req, GetServerRequest.encode);
  const resp = decodeResp<GetServerResponse>(
    host_servers_get_server(<u32>bytes.dataStart, <u32>bytes.length),
    GetServerResponse.decode
  );
  if (resp === null || !resp.found) {
    return null;
  }
  return resp.server;
}

export function getGame(code: string): Game | null {
  const req = new GetGameRequest(code);
  const bytes = encodeReq<GetGameRequest>(req, GetGameRequest.encode);
  const resp = decodeResp<GetGameResponse>(
    host_games_get_game(<u32>bytes.dataStart, <u32>bytes.length),
    GetGameResponse.decode
  );
  if (resp === null || !resp.found) {
    return null;
  }
  return resp.game;
}

export function getNode(id: u64): Node | null {
  const req = new GetNodeRequest(id);
  const bytes = encodeReq<GetNodeRequest>(req, GetNodeRequest.encode);
  const resp = decodeResp<GetNodeResponse>(
    host_nodes_get_node(<u32>bytes.dataStart, <u32>bytes.length),
    GetNodeResponse.decode
  );
  if (resp === null || !resp.found) {
    return null;
  }
  return resp.node;
}
