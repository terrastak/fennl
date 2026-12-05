import { useEffect, useState, useSyncExternalStore } from "react";
import {
  LIST_VIEW_DEFAULTS,
  parseListViewDefaults,
  type ListView,
  type ListViewDefaults,
} from "../../shared/listView";
import { useSession } from "../auth/client";
import { useWide } from "../shell/useWide";

// Cards or a list (U43, owner's choices 2026-12-05). The switch at the end of the list's bar sets
// it on this device only; a device remembers what it last used, separately for its larger and
// phone-sized layouts (a window made narrow is phone-sized). A device that hasn't chosen yet uses
// the account's default for its size (Settings › Recipes), which follows the account; this
// device keeps a copy so it still holds with no connection.

const deviceKey = (wide: boolean) => `fennl:list-view-${wide ? "wide" : "narrow"}`;
const defaultsKey = "fennl:list-view-defaults";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not kept; the choice lasts while the page is open.
  }
}

// Every list on the page hears a change made by the switch.
const listeners = new Set<() => void>();
function subscribe(changed: () => void) {
  listeners.add(changed);
  const storage = (event: StorageEvent) => {
    if (event.key?.startsWith("fennl:list-view")) changed();
  };
  window.addEventListener("storage", storage);
  return () => {
    listeners.delete(changed);
    window.removeEventListener("storage", storage);
  };
}

/** The account's defaults, and a way to change them (false when it couldn't be saved). */
export function useListViewDefaults(): [
  ListViewDefaults,
  (next: ListViewDefaults) => Promise<boolean>,
] {
  const { data: session, refetch } = useSession();
  const [chosen, setChosen] = useState<ListViewDefaults | null>(null);
  const account = session?.user.listViews;
  const known = session ? parseListViewDefaults(account) : null;
  const cached = read(defaultsKey);
  const defaults =
    chosen ?? known ?? (cached ? parseListViewDefaults(cached) : null) ?? LIST_VIEW_DEFAULTS;
  useEffect(() => {
    if (session) write(defaultsKey, JSON.stringify(parseListViewDefaults(account)));
    for (const changed of listeners) changed();
  }, [session, account]);

  const choose = async (next: ListViewDefaults) => {
    setChosen(next);
    write(defaultsKey, JSON.stringify(next));
    for (const changed of listeners) changed();
    try {
      const res = await fetch("/api/account/list-views", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ views: next }),
      });
      if (res.ok) void refetch();
      return res.ok;
    } catch {
      return false;
    }
  };
  return [defaults, choose];
}

/** Cards or the list on this device at its size, and the switch's way to change it. */
export function useListView(): [ListView, (view: ListView) => void] {
  const wide = useWide();
  const [defaults] = useListViewDefaults();
  const stored = useSyncExternalStore(
    subscribe,
    () => read(deviceKey(wide)),
    () => null,
  );
  const view: ListView =
    stored === "cards" || stored === "list" ? stored : wide ? defaults.wide : defaults.narrow;
  const choose = (next: ListView) => {
    write(deviceKey(wide), next);
    for (const changed of listeners) changed();
  };
  return [view, choose];
}
