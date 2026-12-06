import { useEffect, useState } from "react";
import { useSession } from "../auth/client";

// Sharper photos from the web for recipes imported from Paprika (U44): on unless turned off, in
// Settings › Recipes. The choice belongs to the account, so it follows the person to every device;
// this device keeps a copy so it holds with no connection.

const cacheKey = "fennl:sharper-photos-off";

/** This device's copy of the choice: true when turned off, null when it has none. */
export function sharperPhotosOffHere(): boolean | null {
  try {
    const value = localStorage.getItem(cacheKey);
    return value === "1" ? true : value === "0" ? false : null;
  } catch {
    return null;
  }
}

function keep(off: boolean): void {
  try {
    localStorage.setItem(cacheKey, off ? "1" : "0");
  } catch {
    // Not kept; the account's choice comes back with the next session.
  }
}

async function save(on: boolean): Promise<boolean> {
  try {
    const res = await fetch("/api/account/sharper-photos", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ on }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Whether sharper photos are on, and a way to change it (false when it couldn't be saved). */
export function useSharperPhotos(): [boolean, (on: boolean) => Promise<boolean>] {
  const { data: session, refetch } = useSession();
  const [chosen, setChosen] = useState<boolean | null>(null);
  const account = session?.user.sharperPhotosOff;
  const off =
    (chosen === null ? null : !chosen) ??
    (typeof account === "boolean" ? account : null) ??
    sharperPhotosOffHere() ??
    false;

  const choose = async (on: boolean) => {
    setChosen(on);
    keep(!on);
    const saved = await save(on);
    if (saved) void refetch();
    return saved;
  };
  useEffect(() => {
    if (typeof account === "boolean") keep(account);
  }, [account]);
  return [!off, choose];
}
