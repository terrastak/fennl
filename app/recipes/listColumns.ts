import { useEffect, useState } from "react";
import { parseListColumns, type ListColumns } from "../../shared/listColumns";
import { useSession } from "../auth/client";

// The recipe list's columns on a larger screen (U43 part 2): kept with the account, so they follow
// the person to every computer; this device keeps a copy so they still show with no connection.

const cacheKey = "fennl:list-columns";

function cached(): ListColumns | null {
  try {
    const value = localStorage.getItem(cacheKey);
    return value ? parseListColumns(value) : null;
  } catch {
    return null;
  }
}

function keep(columns: ListColumns): void {
  try {
    localStorage.setItem(cacheKey, JSON.stringify(columns));
  } catch {
    // Not kept; the account's choice comes back with the next session.
  }
}

async function save(columns: ListColumns): Promise<boolean> {
  try {
    const res = await fetch("/api/account/list-columns", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ columns }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** The person's columns, and a way to change them (false when it couldn't be saved). */
export function useListColumns(): [ListColumns, (next: ListColumns) => Promise<boolean>] {
  const { data: session, refetch } = useSession();
  const [chosen, setChosen] = useState<ListColumns | null>(null);
  const account = session?.user.listColumns;
  const known = session ? parseListColumns(account) : null;
  const columns = chosen ?? known ?? cached() ?? parseListColumns(null);

  const choose = async (next: ListColumns) => {
    setChosen(next);
    keep(next);
    const saved = await save(next);
    if (saved) void refetch();
    return saved;
  };
  useEffect(() => {
    if (session) keep(parseListColumns(account));
  }, [session, account]);
  return [columns, choose];
}
