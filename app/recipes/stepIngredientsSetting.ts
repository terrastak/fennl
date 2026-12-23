import { useEffect, useSyncExternalStore } from "react";
import { isStepIngredients, type StepIngredientsChoice } from "../../shared/stepAmounts";
import { useSession } from "../auth/client";

// How a recipe's steps show the ingredients they use (U70, owner's choices 2026-12-23): off (a
// tap on a step's number opens them), under each step, or in its text. Chosen once, beside
// Directions, for every recipe. The choice belongs to the account, so it follows the person to
// every device; this device keeps a copy so it still holds with no connection.

const cacheKey = "fennl:step-ingredients";

function cached(): StepIngredientsChoice | null {
  try {
    const value = localStorage.getItem(cacheKey);
    return isStepIngredients(value) ? value : null;
  } catch {
    return null;
  }
}

function keep(choice: StepIngredientsChoice): void {
  try {
    localStorage.setItem(cacheKey, choice);
  } catch {
    // Not kept; the account's choice comes back with the next session.
  }
}

async function save(choice: StepIngredientsChoice): Promise<boolean> {
  try {
    const res = await fetch("/api/account/step-ingredients", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ choice }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// Just chosen, and by whom: shared by everything on the page, so a linked recipe shown in place
// changes with the recipe itself.
let chosen: { userId: string; choice: StepIngredientsChoice } | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The account's choice, and a way to change it. */
export function useStepIngredients(): [
  StepIngredientsChoice,
  (choice: StepIngredientsChoice) => void,
] {
  const { data: session, refetch } = useSession();
  const now = useSyncExternalStore(subscribe, () => chosen);
  const userId = session?.user.id ?? "";
  const account = session?.user.stepIngredients;
  const choice =
    (now?.userId === userId ? now.choice : null) ??
    (isStepIngredients(account) ? account : null) ??
    cached() ??
    "off";

  const choose = (next: StepIngredientsChoice) => {
    chosen = { userId, choice: next };
    keep(next);
    for (const listener of listeners) listener();
    void save(next).then((saved) => {
      if (saved) void refetch();
    });
  };
  useEffect(() => {
    if (isStepIngredients(account)) keep(account);
  }, [account]);
  return [choice, choose];
}
