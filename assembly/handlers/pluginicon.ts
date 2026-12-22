// The plugin's own mark, served as SVG for surfaces that fetch an icon URL
// (the admin Plugins list only reads icon_url from the store hub; a plugin
// uploaded as a file gets the puzzle fallback there). The viewBox carries
// padding around the tight 395x251 artwork so the glyph renders at roughly
// the same optical size as the 24x24 Font Awesome icons next to it in the
// menu/tab (GIcon keeps height fixed and scales width by aspect, so a
// tight wide mark looks oversized against square icons).
import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";

export const PLUGIN_ICON_SVG: string =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-40 -40 475 331"><path fill="#fff" d="M332 251H153s25-32 91-54c0 0-89-11-159 54l15-55s60-33 61-74-84-45-96-45H34V38L0 0h271v30h124s0 27-93 50c0 0-48 12-49 43-7 31 62 75 62 75"/></svg>';

export function handlePluginIcon(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const headers = new Map<string, string>();
  headers.set("Content-Type", "image/svg+xml");
  headers.set("Cache-Control", "public, max-age=86400");
  const body = Uint8Array.wrap(String.UTF8.encode(PLUGIN_ICON_SVG));
  return new HTTPResponse(200, headers, body);
}
