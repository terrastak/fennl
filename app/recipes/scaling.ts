import { countFeature } from "../usage/count";
import { useEffect, useRef, useState } from "react";
import type { Recipe } from "../../shared/recipe";
import { panFactor, type Pan } from "../../shared/pans";
import { factorName, type RecipeScale, type ShownLine, type UnitSystem } from "../../shared/scale";
import { usePageNotice } from "../sync/pageNotices";
import { activeSyncClient } from "../sync/useSync";
import { useUnits } from "./units";

// Scaling and units on the recipe page (phase F1). The scale is kept with the recipe for the
// whole household, so a doubled recipe stays doubled on every device until someone puts it back;
// the units belong to the account. Fennl only changes how amounts are shown, never the recipe:
// every number it changed is highlighted, and tapping a line shows the original and the working.

export interface Scaling {
  factor: number;
  units: UnitSystem;
  held: ReadonlySet<string>;
  /** Scaled for another pan (phase F2): the recipe's pan and the person's. */
  pans: { recipe: Pan; yours: Pan } | null;
  /** Shown differently from the recipe as written. */
  active: boolean;
  /** Keep a line at its written amount, or let it scale again. */
  hold: (lineId: string, held: boolean) => void;
  setFactor: (factor: number) => void;
  /** Scale for the person's pan, from the recipe's. */
  setPans: (recipe: Pan, yours: Pan) => void;
  setUnits: (units: UnitSystem) => void;
  /** The scale couldn't be saved for the household (shown on this device only). */
  saveFailed: boolean;
  /** The units couldn't be saved to the account (kept on this device only). */
  unitsFailed: boolean;
}

/** The recipe exactly as written, as Trash shows it. */
export const AS_WRITTEN: Scaling = {
  factor: 1,
  units: "written",
  held: new Set(),
  pans: null,
  active: false,
  hold: () => undefined,
  setFactor: () => undefined,
  setPans: () => undefined,
  setUnits: () => undefined,
  saveFailed: false,
  unitsFailed: false,
};

export const SHOWN_IN: Record<UnitSystem, string> = {
  written: "",
  us: "shown in US units",
  metric: "shown in metric",
};

/** A scale worth keeping, or null for the recipe as written. */
function kept(
  factor: number,
  held: string[],
  pans: RecipeScale["pans"] | null = null,
): RecipeScale | null {
  if (factor === 1 && !pans) return null;
  return pans ? { factor, held, pans } : { factor, held };
}

const sameScale = (a: RecipeScale | null, b: RecipeScale | null) =>
  JSON.stringify(a) === JSON.stringify(b);

/** How the recipe is shown when not as written, for cook mode: "Doubled and shown in metric". */
export function scaleSummary(
  factor: number,
  units: UnitSystem,
  yourPan: string | null = null,
): string {
  const scaled = yourPan
    ? `scaled for your ${yourPan} (${factorName(factor).toLowerCase()})`
    : factor === 1
      ? ""
      : factorName(factor);
  const parts = [scaled, SHOWN_IN[units]].filter(Boolean);
  const said = parts.join(" and ");
  return `${said[0]?.toUpperCase()}${said.slice(1)}`;
}

/** The recipe's scale and the account's units, and ways to change them. */
export function useScaling(recipe: Recipe | null): Scaling {
  const stored = recipe?.scale ?? null;
  // A choice that hasn't come back from the household's copy yet, or couldn't be saved.
  const [local, setLocal] = useState<RecipeScale | null | undefined>(undefined);
  const [saveFailed, setSaveFailed] = useState(false);
  const [units, chooseUnits] = useUnits();
  const [unitsFailed, setUnitsFailed] = useState(false);
  const storedKey = JSON.stringify(stored);

  const [seen, setSeen] = useState(storedKey);
  if (seen !== storedKey) {
    // The household's copy changed (this choice arrived, or someone else's): show that.
    setSeen(storedKey);
    setLocal(undefined);
    setSaveFailed(false);
  }

  const scale = local !== undefined ? local : stored;
  const factor = scale?.factor ?? 1;
  const held = scale?.held ?? [];
  const pans = scale?.pans ?? null;

  const push = async (next: RecipeScale | null) => {
    if (!recipe) return;
    setSaveFailed(false);
    try {
      await activeSyncClient()?.save({
        kind: "recipe",
        id: recipe.id,
        fields: {},
        scale: next,
        changedAt: Date.now(),
      });
    } catch {
      setSaveFailed(true);
    }
  };

  const apply = async (next: RecipeScale | null) => {
    if (!recipe || sameScale(next, scale)) return;
    if (saveFailed && sameScale(next, stored)) {
      // Back to the household's own scale after one that couldn't be saved: nothing to save, and
      // nothing left to say.
      setLocal(undefined);
      setSaveFailed(false);
      return;
    }
    setLocal(next);
    await push(next);
  };

  // A choice that couldn't be saved (Free without a connection) is tried again once the
  // connection is back, so its notice doesn't stay while the frame says "Saved to cloud".
  const latest = useRef({ saveFailed, local, unitsFailed, units, push, chooseUnits });
  useEffect(() => {
    latest.current = { saveFailed, local, unitsFailed, units, push, chooseUnits };
  });
  useEffect(() => {
    const client = activeSyncClient();
    if (!client) return;
    const connected = () => ["saved", "syncing"].includes(client.getStatus().phase);
    let was = connected();
    const stop = client.subscribeStatus(() => {
      const now = connected();
      if (now && !was) {
        const failed = latest.current;
        if (failed.saveFailed && failed.local !== undefined) void failed.push(failed.local);
        if (failed.unitsFailed) {
          setUnitsFailed(false);
          void failed.chooseUnits(failed.units).then((saved) => setUnitsFailed(!saved));
        }
      }
      was = now;
    });
    return () => {
      stop();
    };
  }, []);

  const hold = (lineId: string, keep: boolean) => {
    const rest = held.filter((id) => id !== lineId);
    void apply(kept(factor, keep ? [...rest, lineId] : rest, pans));
  };

  return {
    factor,
    units,
    held: new Set(held),
    pans,
    active: factor !== 1 || units !== "written" || pans !== null,
    hold,
    // "As written" puts the pan back too; another factor keeps the pans, so the bake-time note
    // can say the batter is now deeper or shallower.
    setFactor: (next) => {
      if (next !== 1) countFeature("scale");
      void apply(kept(next, held, next === 1 ? null : pans));
    },
    setPans: (from, yours) => {
      const f = panFactor(from, yours);
      if (f) void apply(kept(f.factor, held, { recipe: from, yours }));
    },
    setUnits: (next) => {
      setUnitsFailed(false);
      void chooseUnits(next).then((saved) => setUnitsFailed(!saved));
    },
    saveFailed,
    unitsFailed,
  };
}

/** A shown line's words. */
export const lineText = (line: ShownLine) => line.pieces.map((p) => p.text).join("");

const SCALE_NOT_SAVED =
  "This scale couldn’t be saved for your household, so it shows on this device only for now.";
const UNITS_NOT_SAVED =
  "Your choice of units couldn’t be saved to your account, so it’s kept on this device only for now.";

/**
 * A scale or units choice that couldn't be saved, said with the notices at the bottom of the window
 * while it lasts. Nothing else is said on the page when a recipe is scaled: the highlighted amounts
 * and the chosen quick amount show it, and "Adjust" the rest (U29, owner's choice 2026-11-30: the
 * line under the amounts made the page jump, so it went).
 */
export function useScaleProblems(scaling: Scaling) {
  usePageNotice(
    scaling.saveFailed
      ? {
          key: "scale-not-saved",
          text: SCALE_NOT_SAVED,
          whilePaused: "A scale you choose shows on this device only until then.",
        }
      : null,
  );
  usePageNotice(
    scaling.unitsFailed
      ? {
          key: "units-not-saved",
          text: UNITS_NOT_SAVED,
          whilePaused: "Your choice of units is kept on this device only until then.",
        }
      : null,
  );
}
