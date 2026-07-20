// ABI export surface. Each export decodes its protobuf request (empty request for a
// zero-size call), delegates to the plugin logic, and packs the encoded response for
// the host. All dispatch and business logic lives elsewhere.

import { Protobuf } from "as-proto/assembly";
import { packOwned, viewBytes } from "./abi/memory";
import { malloc, free } from "./abi/allocator";

import { PluginInfo } from "@gameap/proto-as/assembly/proto/gameap/plugin/PluginInfo";
import { InitializeResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/InitializeResponse";
import { ShutdownResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/ShutdownResponse";
import { GetSubscribedEventsResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/GetSubscribedEventsResponse";
import { GetHTTPRoutesResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/GetHTTPRoutesResponse";
import { GetServerAbilitiesResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/GetServerAbilitiesResponse";
import { GetFrontendBundleResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/GetFrontendBundleResponse";
import { Event } from "@gameap/proto-as/assembly/proto/gameap/plugin/Event";
import { EventResult } from "@gameap/proto-as/assembly/proto/gameap/plugin/EventResult";
import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";

import {
  getInfo,
  initialize,
  shutdown,
  subscribedEvents,
  handleEvent,
  getHttpRoutes,
  serverAbilities,
  frontendBundleResponse,
} from "./plugin";
import { dispatch } from "./router";

export { malloc, free };

export function plugin_service_api_version(): u64 {
  return 1;
}

export function plugin_service_get_info(_ptr: u32, _size: u32): u64 {
  return packOwned(Protobuf.encode<PluginInfo>(getInfo(), PluginInfo.encode));
}

export function plugin_service_initialize(_ptr: u32, _size: u32): u64 {
  return packOwned(Protobuf.encode<InitializeResponse>(initialize(), InitializeResponse.encode));
}

export function plugin_service_shutdown(_ptr: u32, _size: u32): u64 {
  return packOwned(Protobuf.encode<ShutdownResponse>(shutdown(), ShutdownResponse.encode));
}

export function plugin_service_get_subscribed_events(_ptr: u32, _size: u32): u64 {
  return packOwned(Protobuf.encode<GetSubscribedEventsResponse>(subscribedEvents(), GetSubscribedEventsResponse.encode));
}

export function plugin_service_get_http_routes(_ptr: u32, _size: u32): u64 {
  return packOwned(Protobuf.encode<GetHTTPRoutesResponse>(getHttpRoutes(), GetHTTPRoutesResponse.encode));
}

export function plugin_service_get_server_abilities(_ptr: u32, _size: u32): u64 {
  return packOwned(Protobuf.encode<GetServerAbilitiesResponse>(serverAbilities(), GetServerAbilitiesResponse.encode));
}

export function plugin_service_get_frontend_bundle(_ptr: u32, _size: u32): u64 {
  return packOwned(Protobuf.encode<GetFrontendBundleResponse>(frontendBundleResponse(), GetFrontendBundleResponse.encode));
}

export function plugin_service_handle_event(ptr: u32, size: u32): u64 {
  const event = size == 0 ? new Event() : Protobuf.decode<Event>(viewBytes(ptr, size), Event.decode, <i32>size);
  return packOwned(Protobuf.encode<EventResult>(handleEvent(event), EventResult.encode));
}

export function plugin_service_handle_http_request(ptr: u32, size: u32): u64 {
  const req = size == 0 ? new HTTPRequest() : Protobuf.decode<HTTPRequest>(viewBytes(ptr, size), HTTPRequest.decode, <i32>size);
  return packOwned(Protobuf.encode<HTTPResponse>(dispatch(req), HTTPResponse.encode));
}
