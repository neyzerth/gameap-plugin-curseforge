// Plugin lifecycle: metadata, initialization, event subscriptions, HTTP routes,
// abilities and the embedded frontend bundle. HTTP dispatch lives in router.ts.

import { PluginInfo } from "@gameap/proto-as/assembly/proto/gameap/plugin/PluginInfo";
import { InitializeResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/InitializeResponse";
import { ShutdownResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/ShutdownResponse";
import { Result } from "@gameap/proto-as/assembly/proto/gameap/plugin/Result";
import { GetSubscribedEventsResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/GetSubscribedEventsResponse";
import { GetHTTPRoutesResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/GetHTTPRoutesResponse";
import { GetServerAbilitiesResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/GetServerAbilitiesResponse";
import { ServerAbility } from "@gameap/proto-as/assembly/proto/gameap/plugin/ServerAbility";
import { GetFrontendBundleResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/GetFrontendBundleResponse";
import { Event } from "@gameap/proto-as/assembly/proto/gameap/plugin/Event";
import { EventType } from "@gameap/proto-as/assembly/proto/gameap/plugin/EventType";
import { EventResult } from "@gameap/proto-as/assembly/proto/gameap/plugin/EventResult";

import {
  PLUGIN_ID,
  PLUGIN_NAME,
  PLUGIN_VERSION,
  PLUGIN_DESCRIPTION,
  PLUGIN_AUTHOR,
  API_VERSION,
  ABILITY_MANAGE,
} from "./constants";
import { httpRoutes } from "./router";
import { frontendBundle, frontendStyles } from "./generated/bundle_decode";
import { storageDelete } from "./host/storage";
import { installedKey } from "./store/installed_repo";

export function getInfo(): PluginInfo {
  return new PluginInfo(
    PLUGIN_ID,
    PLUGIN_NAME,
    PLUGIN_VERSION,
    PLUGIN_DESCRIPTION,
    PLUGIN_AUTHOR,
    "MIT",
    "https://github.com/neyzerth/gameap-plugin-curseforge",
    // Declared permissions. The panel grants only these on install, so they
    // must cover every gated host module this plugin imports:
    // gameap-nodefs (files), gameap-secrets (secrets) and the event
    // subscription below (listen_events). Read-only imports (servers/games/
    // nodes/http/cache/storage/log/host) need no grant.
    ["files", "secrets", "listen_events"],
    API_VERSION
  );
}

export function initialize(): InitializeResponse {
  return new InitializeResponse(new Result(true, "", ""));
}

export function shutdown(): ShutdownResponse {
  return new ShutdownResponse(new Result(true, "", ""));
}

export function subscribedEvents(): GetSubscribedEventsResponse {
  const events: EventType[] = [
    EventType.EVENT_TYPE_SERVER_DELETED,
    EventType.EVENT_TYPE_SERVER_POST_DELETE,
  ];
  return new GetSubscribedEventsResponse(events);
}

export function handleEvent(event: Event): EventResult {
  // Drop a deleted server's installed-mods record so stale keys do not accumulate.
  if (
    event.type == EventType.EVENT_TYPE_SERVER_DELETED ||
    event.type == EventType.EVENT_TYPE_SERVER_POST_DELETE
  ) {
    const payload = event.serverEvent;
    if (payload !== null && payload.server !== null) {
      storageDelete(installedKey(payload.server!.id));
    }
  }
  return new EventResult(true, false, "", new Map<string, string>());
}

export function getHttpRoutes(): GetHTTPRoutesResponse {
  return new GetHTTPRoutesResponse(httpRoutes());
}

export function serverAbilities(): GetServerAbilitiesResponse {
  const abilities: ServerAbility[] = [
    new ServerAbility(ABILITY_MANAGE, "Manage game mods from CurseForge"),
  ];
  return new GetServerAbilitiesResponse(abilities);
}

export function frontendBundleResponse(): GetFrontendBundleResponse {
  const js = frontendBundle();
  const css = frontendStyles();
  return new GetFrontendBundleResponse(js, js.length > 0, css, css.length > 0);
}
