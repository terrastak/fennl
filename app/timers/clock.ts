// The timer clock's pure parts (U38, owner's choices 2026-12-04).

/**
 * How far + and − move a timer (U38, owner's choice 2026-12-04): a minute, or five once it's an
 * hour or more (− only once it's over an hour, so 1:00:00 goes down to 59:00).
 */
export function nudgeStep(seconds: number, up: boolean): number {
  return (up ? seconds >= 3600 : seconds > 3600) ? 300 : 60;
}

/** "25 min", "2 hr", "2 hr 30 min", "45 sec": a suggested time on its button. */
export function shortDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const words = [h ? `${h} hr` : "", m ? `${m} min` : "", s ? `${s} sec` : ""].filter(Boolean);
  return words.join(" ") || "0 min";
}
