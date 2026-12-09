import type { Departure } from "../sync/dbProtocol";

// Someone left the family while this person stays in it (G1 part 4, mockup "Someone left the
// family"): the sync notes who and how many recipes went with them, and the app says so once
// (FamilyNotice.tsx). Kept on the device, per person, until it's been seen. Someone the person
// removed themselves isn't told back to them.

const KEY = (userId: string) => `fennl:family-departed:${userId}`;
const REMOVED = (userId: string) => `fennl:family-removed:${userId}`;

function read<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    const value: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(value) ? (value as T[]) : [];
  } catch {
    return [];
  }
}

function write(key: string, value: unknown[]) {
  try {
    if (value.length === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Not kept: nothing is said.
  }
}

/** Who left, from a sync, to say once; anyone the person removed themselves is left out. */
export function noteDepartures(userId: string, departed: Departure[]) {
  if (departed.length === 0) return;
  const removed = new Set(read<string>(REMOVED(userId)));
  const told = departed.filter((d) => !removed.has(d.userId));
  write(
    REMOVED(userId),
    [...removed].filter((id) => !departed.some((d) => d.userId === id)),
  );
  if (told.length === 0) return;
  const kept = read<Departure>(KEY(userId)).filter((d) => !told.some((t) => t.userId === d.userId));
  write(KEY(userId), [...kept, ...told]);
}

/** The person removed someone themselves: no notice about it. */
export function removedByMe(userId: string, removedId: string) {
  write(REMOVED(userId), [...read<string>(REMOVED(userId)), removedId]);
}

/** Who left that the person hasn't been told about yet. */
export function departures(userId: string): Departure[] {
  return read<Departure>(KEY(userId));
}

/** Told: forgotten. */
export function forgetDepartures(userId: string) {
  write(KEY(userId), []);
}
