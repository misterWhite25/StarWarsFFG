// During Foundry's initial module import the game may not exist yet.
// Resolve the installed folder even with a route prefix. Node tools use the fallback.
const installedId = import.meta.url?.match(/\/systems\/([^/]+)\/modules\/system-id\.mjs(?:[?#]|$)/)?.[1];
export const SYSTEM_ID = globalThis.game?.system?.id ?? installedId ?? "starwarsffg-steelers";
export const SYSTEM_PATH = `systems/${SYSTEM_ID}`;
export const SYSTEM_SOCKET = `system.${SYSTEM_ID}`;
