import { storageOrNull } from "./theme.ts";

// Help → Advanced: the switch and the names of your own parts. They stay on this device, next to "My apps", or travel in
// a share link: "#stack=moblin,own-receiver:My%20SRT%20proxy,obs-studio&adv=1" (parseHash reads the ids).
const SWITCH = "howtoirl.advanced";
const NAMES = "howtoirl.ownnames";
export const LONGEST_NAME = 40;
export type OwnNames = Record<string, string>;
export interface Advanced {
  on: boolean;
  names: OwnNames;
}

export const isOwn = (id: string) => /^own-[a-z]+$/.test(id);

// Half an emoji at the end would make encodeURIComponent throw, and then "Share link" does nothing.
const cut = (name: string) => name.trim().slice(0, LONGEST_NAME).replace(/[\ud800-\udbff]$/, "");
function clean(names: object): OwnNames {
  const out: OwnNames = {};
  for (const [id, name] of Object.entries(names))
    if (isOwn(id) && typeof name === "string" && cut(name)) out[id] = cut(name);
  return out;
}

// Storage can be off or full; then the switch and the names last until the page closes.
export function readAdvanced(): Advanced {
  const storage = storageOrNull();
  try {
    return {
      on: storage?.getItem(SWITCH) === "1",
      names: clean(Object(JSON.parse(storage?.getItem(NAMES) ?? "{}"))),
    };
  } catch {
    return { on: false, names: {} };
  }
}
export function saveAdvanced({ on, names }: Advanced) {
  const storage = storageOrNull();
  const keep = (key: string, value: string) =>
    value ? storage?.setItem(key, value) : storage?.removeItem(key);
  try {
    keep(SWITCH, on ? "1" : "");
    keep(NAMES, Object.keys(names).length ? JSON.stringify(names) : "");
  } catch {}
}

export function stackHash(ids: string[], { on, names }: Advanced): string {
  const items = ids.map((id) => (names[id] ? `${id}:${encodeURIComponent(names[id])}` : id));
  return "#stack=" + items.join(",") + (on ? "&adv=1" : "");
}
export function parseAdvanced(hash: string): Advanced {
  const names: [string, string][] = [];
  for (const item of (/[#&?]stack=([^&]*)/.exec(hash)?.[1] ?? "").split(",")) {
    const [id, name = ""] = item.split(":");
    try {
      names.push([id, decodeURIComponent(name)]);
    } catch {}
  }
  return { on: /[#&?]adv=1(?!\w)/.test(hash), names: clean(Object.fromEntries(names)) };
}
