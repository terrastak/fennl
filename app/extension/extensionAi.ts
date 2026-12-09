import { useState } from "react";
import { isExtensionAi, type ExtensionAi } from "../../shared/extension";
import { useSession } from "../auth/client";

// What Fennl's browser button does with a page that would use one of the month's AI imports
// (U55 part 5, owner's choices 2026-12-09): ask first, always read it, or never. Kept with the
// account (`user.extension_ai`), read by the extension through /api/extension/me.

async function saveExtensionAi(choice: ExtensionAi): Promise<boolean> {
  try {
    const res = await fetch("/api/account/extension-ai", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ choice }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** The account's choice, and a way to change it (false when it couldn't be saved). */
export function useExtensionAi(): [ExtensionAi, (choice: ExtensionAi) => Promise<boolean>] {
  const { data: session, refetch } = useSession();
  const [chosen, setChosen] = useState<ExtensionAi | null>(null);
  const account = session?.user.extensionAi;
  const choice = chosen ?? (isExtensionAi(account) ? account : "ask");
  const choose = async (next: ExtensionAi) => {
    setChosen(next);
    const saved = await saveExtensionAi(next);
    if (saved) void refetch();
    return saved;
  };
  return [choice, choose];
}
