// Plugin settings that do not belong to a server: currently just the
// CurseForge API key, kept in the encrypted gameap-secrets store. Nothing here
// ever logs the key; the UI only ever sees a masked hint ("…last4").

import { secretGet, secretSet, secretDelete } from "./host/secrets";
import { getGrants } from "./host/hostinfo";

export const SECRET_API_KEY: string = "api_key";

export const CF_BASE_URL: string = "https://api.curseforge.com/v1";

// True when the operator granted this plugin the "secrets" permission (live
// from the panel DB via gameap-host). Enforcement being off means calls pass
// anyway, but the UI needs to say so when the grant is missing.
export function hasSecretsGrant(): bool {
  const grants = getGrants();
  for (let i = 0; i < grants.length; i++) {
    if (grants[i] == "secrets") {
      return true;
    }
  }
  return false;
}

export function getApiKey(): string {
  const v = secretGet(SECRET_API_KEY);
  return v === null ? "" : v;
}

export function hasApiKey(): bool {
  return getApiKey().length != 0;
}

// "…" + last 4 chars, for the settings UI. Empty when no key is stored.
export function apiKeyHint(): string {
  const k = getApiKey();
  if (k.length == 0) {
    return "";
  }
  if (k.length <= 4) {
    return "…" + k;
  }
  return "…" + k.substr(k.length - 4);
}

// Minimal sanity: no whitespace, at least 16 chars (CurseForge keys are 32 hex
// chars, but be permissive — the verify endpoint is the real check).
export function looksLikeApiKey(k: string): bool {
  if (k.length < 16) {
    return false;
  }
  for (let i = 0; i < k.length; i++) {
    const c = k.charCodeAt(i);
    if (c == 0x20 || c == 0x09 || c == 0x0a || c == 0x0d) {
      return false;
    }
  }
  return true;
}

export function setApiKey(key: string): bool {
  return secretSet(SECRET_API_KEY, key);
}

export function clearApiKey(): bool {
  return secretDelete(SECRET_API_KEY);
}
