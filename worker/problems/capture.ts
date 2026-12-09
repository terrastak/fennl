import type { Hono } from "hono";
import { kindOf, pageOf } from "../../shared/problems";
import { inBackground } from "../account/events";
import { database } from "../db/client";
import { recordProblem, sendDueProblemEmails } from "./record";

/**
 * Problems (H4): a request the server couldn't answer (a 500) is recorded for Records › Problems,
 * with the error it threw where there was one and who was signed in, and logged for Cloudflare's
 * Workers Issues. Installed once, on the app, before its routes.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function captureServerProblems(app: Hono<any>, release: string) {
  const thrown = new WeakMap<Request, unknown>();
  app.onError((error, c) => {
    thrown.set(c.req.raw, error);
    console.error(error);
    return c.json({ error: "server_error" }, 500);
  });
  app.use("*", async (c, next) => {
    await next();
    if (c.res.status !== 500) return;
    const error = thrown.get(c.req.raw);
    const signedIn = (c.get as (key: string) => { userId?: string } | undefined)("signedIn");
    const env = c.env as Env;
    await inBackground(
      c,
      (async () => {
        const db = database(env.DB);
        await recordProblem(db, {
          source: "server",
          title:
            error instanceof Error
              ? kindOf(`${error.name}: ${error.message}`)
              : "The server answered with an error",
          place: `${c.req.method} ${pageOf(new URL(c.req.url).pathname)}`,
          release,
          detail: error instanceof Error ? (error.stack ?? error.message) : null,
          userId: signedIn?.userId ?? null,
        });
        await sendDueProblemEmails(db, env);
      })(),
      "Problem not recorded",
    );
  });
}
