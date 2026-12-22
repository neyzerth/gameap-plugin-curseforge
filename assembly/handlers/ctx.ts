// Resolves and validates the server a request targets: server exists, its game
// is supported, and (for filesystem operations) its node and absolute directory.

import { getServer, getGame, getNode } from "../host/entities";
import { GameSpec, resolveGame } from "../catalog/games";
import { joinPath } from "../core/paths";
import { ErrBox } from "../http/response";

export function parseU64(s: string): i64 {
  if (s.length == 0) {
    return -1;
  }
  let v: u64 = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x30 || c > 0x39) {
      return -1;
    }
    v = v * 10 + (<u64>(c - 0x30));
  }
  return <i64>v;
}

export class ServerCtx {
  serverId: u64;
  nodeId: u64;
  gameCode: string;
  engine: string;
  rootAbs: string;
  game: GameSpec | null;

  constructor(serverId: u64) {
    this.serverId = serverId;
    this.nodeId = 0;
    this.gameCode = "";
    this.engine = "";
    this.rootAbs = "";
    this.game = null;
  }

  // Resolve from the raw {id} path segment. On any failure sets ErrBox and returns null.
  static resolve(serverIdRaw: string, needNode: bool): ServerCtx | null {
    const idSigned = parseU64(serverIdRaw);
    if (idSigned < 0) {
      ErrBox.set(400, "INVALID_INPUT", "invalid server id");
      return null;
    }
    const serverId = <u64>idSigned;

    const server = getServer(serverId);
    if (server === null) {
      ErrBox.set(404, "SERVER_NOT_FOUND", "server not found");
      return null;
    }

    const game = getGame(server.gameId);
    if (game === null) {
      ErrBox.set(404, "GAME_NOT_FOUND", "game not found for server");
      return null;
    }

    const gameSpec = resolveGame(game.code);
    if (gameSpec === null) {
      ErrBox.set(422, "UNSUPPORTED_GAME", "this plugin supports Minecraft and Hytale servers only");
      return null;
    }

    const ctx = new ServerCtx(serverId);
    ctx.gameCode = game.code;
    ctx.engine = game.engine;
    ctx.game = gameSpec;

    if (needNode) {
      const node = getNode(server.dsId);
      if (node === null) {
        ErrBox.set(404, "NODE_NOT_FOUND", "node not found for server");
        return null;
      }
      ctx.nodeId = node.id;
      ctx.rootAbs = joinPath(node.workPath, server.dir);
    }

    return ctx;
  }
}
