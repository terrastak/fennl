import { and, eq, isNull, lt } from "drizzle-orm";
import { timerPush } from "../../shared/timerAlerts";
import { database, type Database } from "../db/client";
import { pushSubscription, timerAlert } from "../db/schema";
import { pushKey, sendPush } from "./webPush";

// Sending timer alerts when they're due (U10). Starting a timer puts a message on the
// TIMER_ALERTS queue (wrangler.jsonc), delayed until shortly before the timer ends; the queue then
// hands it to this Worker's queue handler, which waits out the rest and sends the push. A message
// carries the end time it was made for, so one from before a +1 min, or for a timer since
// stopped, finds nothing to do.
//
// Why early: Cloudflare Queues hands over a delayed message several seconds after its delay
// (6 to 9 seconds on the live app, 2026-12-12), so a message due when the timer ends made every
// alert that late. Due EARLY_SECONDS before, the handler waits for the end itself.

/** A queue message: which timer, and the end time it's for. */
export interface TimerAlertMessage {
  userId: string;
  timerId: string;
  endsAt: number;
  /** Fennl's address, which the push service is told as whom to contact. */
  origin: string;
}

/** The longest a queue message can wait (Cloudflare Queues: 24 hours). */
const MAX_DELAY_SECONDS = 24 * 60 * 60;
/** How long before the timer ends a message is due, to allow for the queue handing it over late. */
const EARLY_SECONDS = 30;
/** A message that arrives at most this long before the end waits for it; earlier, it waits on the
 * queue again (a timer longer than a message can wait). More than EARLY_SECONDS, so a message the
 * queue hands over on time, or a little early, is never sent round again. */
const LONGEST_WAIT_MS = 60_000;
/** How long the push service keeps trying to reach a phone that's off or out of signal. */
const ALERT_TTL_SECONDS = 10 * 60;

export async function scheduleTimerAlert(
  env: Env,
  message: TimerAlertMessage,
  now = Date.now(),
): Promise<void> {
  const delaySeconds = Math.min(
    MAX_DELAY_SECONDS,
    Math.max(0, Math.floor((message.endsAt - now) / 1000) - EARLY_SECONDS),
  );
  await env.TIMER_ALERTS.send(message, { delaySeconds });
}

/** "sent", or why not. */
export type AlertOutcome = "sent" | "not_due" | "nothing_to_send" | "no_browser" | "failed";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** One queue message: wait for the timer's end, then send the alert if the timer still ends then. */
export async function deliverTimerAlert(
  env: Env,
  message: TimerAlertMessage,
  now = Date.now(),
  wait: (ms: number) => Promise<void> = pause,
): Promise<AlertOutcome> {
  const left = message.endsAt - now;
  // Longer than a queue message can wait: wait again for the rest.
  if (left > LONGEST_WAIT_MS) {
    await scheduleTimerAlert(env, message, now);
    return "not_due";
  }
  // Due early on purpose: wait for the end here. Stopped or moved meanwhile, the claim below
  // finds nothing.
  if (left > 0) {
    await wait(left);
    now += left;
  }
  const db = database(env.DB);
  // Claimed in one statement, so a message sent twice for the same end can't alert twice.
  const claimed = await db
    .update(timerAlert)
    .set({ sentAt: new Date(now) })
    .where(
      and(
        eq(timerAlert.userId, message.userId),
        eq(timerAlert.id, message.timerId),
        eq(timerAlert.endsAt, new Date(message.endsAt)),
        isNull(timerAlert.sentAt),
        isNull(timerAlert.cancelledAt),
      ),
    )
    .returning()
    .get();
  if (!claimed) return "nothing_to_send";

  const browser = await db
    .select()
    .from(pushSubscription)
    .where(
      and(
        eq(pushSubscription.userId, message.userId),
        eq(pushSubscription.deviceId, claimed.deviceId),
      ),
    )
    .get();
  const key = await pushKey(env.PUSH_PRIVATE_KEY);
  if (!browser || !key) return "no_browser";

  const subject = message.origin.startsWith("https:") ? message.origin : "mailto:dev@localhost";
  const result = await sendPush(browser, timerPush(claimed.id, claimed), key, subject, {
    ttlSeconds: ALERT_TTL_SECONDS,
  });
  if (result === "gone") {
    // The browser turned alerts off, or its subscription ended: forget it.
    await db
      .delete(pushSubscription)
      .where(
        and(
          eq(pushSubscription.userId, browser.userId),
          eq(pushSubscription.deviceId, browser.deviceId),
          eq(pushSubscription.endpoint, browser.endpoint),
        ),
      );
    return "no_browser";
  }
  if (result === "failed") {
    // Not sent: free it for the retry.
    await db
      .update(timerAlert)
      .set({ sentAt: null })
      .where(and(eq(timerAlert.userId, claimed.userId), eq(timerAlert.id, claimed.id)));
    return "failed";
  }
  return "sent";
}

/** The queue handler: each message on its own, all at once, so each waits for its own timer's end
 * (one after another, a later timer's wait would make an earlier one's alert late). A failed send
 * is tried again a few seconds on. */
export async function deliverTimerAlerts(
  batch: MessageBatch<TimerAlertMessage>,
  env: Env,
): Promise<void> {
  await Promise.all(
    batch.messages.map(async (message) => {
      try {
        const outcome = await deliverTimerAlert(env, message.body);
        if (outcome === "failed") message.retry({ delaySeconds: 3 });
        else message.ack();
      } catch (error) {
        console.error("Couldn't send a timer alert", error);
        message.retry({ delaySeconds: 3 });
      }
    }),
  );
}

/** Alerts a day past their end are of no more use (the hourly job). */
export async function removeOldTimerAlerts(db: Database, now = Date.now()): Promise<number> {
  const removed = await db
    .delete(timerAlert)
    .where(lt(timerAlert.endsAt, new Date(now - 24 * 60 * 60 * 1000)))
    .returning({ id: timerAlert.id })
    .all();
  return removed.length;
}
