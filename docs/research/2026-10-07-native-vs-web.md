# Native app or web app? (2026-10-07)

The owner asked whether Fennl should have been a native app instead of a web app. This is the reasoning, so the question doesn't have to be re-argued from scratch later. It is a discussion, not a test: nothing here was measured, and the Apple rules below are from general knowledge and are **Unverified**.

## Answer

**Stay with the web app.** Native only wins on a few specific points, and the beta should show whether any of them actually hurt. If they do, add a native wrapper later rather than rewriting.

## Why the web fits Fennl

- **The usual web weakness is already handled.** The cloud is the source of truth and the browser copy is a disposable cache (`CLAUDE.md`, "Core principle"). Browser storage eviction costs a re-download and nothing else. SQLite on OPFS was tested on real devices and worked (`2026-10-07-storage-trial.md`).
- **Billing.** Stripe keeps about 97% of each subscription. A native iOS app generally has to sell subscriptions through Apple's in-app purchase, which takes 15 to 30%. Apple's rules on linking out to a web payment page have changed a lot, so don't count on them (Unverified). The household plan credit and split logic is custom Stripe code and would be much harder through Apple's billing.
- **One codebase** on Workers, D1 and Better Auth. Native means Swift and Kotlin, or a cross-platform framework, plus app-store review on every release. That is heavy for a project with one owner who isn't a coder.
- **Beta distribution.** Testers open a link. Native needs TestFlight and Play Console setup.
- **Chrome extension import** is the headline web import path and only exists on the web.

## What native would give, and what it costs

| Native advantage | Matters for Fennl? |
| --- | --- |
| Share-sheet import from the phone | **Yes, the biggest loss.** An installed web app on iOS can't receive shared links. Already deferred until after the beta (`CLAUDE.md`, "Beta scope"). |
| App Store discovery and "it's a real app" perception | Some. A web app depends on Fennl's own marketing. |
| Storage that is never evicted, background sync | Mostly covered by cloud-first. Matters most for Premium offline editing, where an unsynced outbox could be lost. Mitigation: encourage installing to the home screen, where storage is kept (C4). |
| Push notifications | Little needed before the post-beta meal planner. |
| Screen stays on in cook mode | **Not a native advantage.** The Wake Lock API works in current Safari and Chrome. |

## If native becomes necessary

The data model (client UUIDs, tombstones, cloud as source of truth, cache that can be rebuilt) is what a native shell needs too. The cheapest route is wrapping the web app (for example with Capacitor) to get a store listing, share-sheet import and reliable storage without a rewrite. The catch is that a store build brings in the in-app purchase rules above, so the billing question has to be settled first.

## Signals to watch in the beta

Reopen this question if testers repeatedly report any of:

- Wanting to send a recipe to Fennl from their phone's share button.
- Lost or missing local data on iPhone or in browser tabs, beyond a re-download.
- Not trusting or not finding Fennl because it isn't in an app store.
- Premium offline edits getting lost before they sync.

Without that feedback, there is no evidence yet that the web choice is wrong.

## Update 2026-12-14: an App Store app for iPhone and iPad

The owner reopened the question after looking at what an iPhone user has to do today: "People want to download and go. Not spend time configuring." **Decided (owner's choice 2026-12-14): an App Store app for iPhone and iPad before the public launch**, the same web app packaged inside it; the invite-only beta stays on the web. Planned as `spec.md` Stage I item 15. Android stays on the web app for now (Open).

What tipped it, from the code as it stands:

- **Getting it:** no App Store button; Add to Home Screen sits in Safari's Share menu, and Fennl has to explain it (`app/timers/TimerNotifications.tsx`).
- **Two sign-ins:** the Home Screen copy and Safari keep their own, so someone signed in on one is a stranger on the other.
- **Links:** a link tapped in Messages or email always opens in Safari, never the Home Screen copy. This matters for every emailed link, Family invites, and the later "send a recipe to a friend" (G4), which otherwise works on the web: the phone's share menu, a link that adds it to the friend's Fennl, or a page or PDF for someone without Fennl.
- **Timer alerts** on a locked iPhone work only from the Home Screen copy (`app/timers/timerAlerts.ts`).
- **The Safari extension** already has to come as an App Store app; it can live inside the real one.

Not reasons: speed. Search on an iPhone took 1 to 6 ms at 20,000 recipes (`2026-10-07-storage-trial.md`), the app's files are kept on the device, and the scanner already takes full photos with torch and zoom. One real slowness was found and can be fixed on the web: opening Fennl asks the internet for its start page first (`app/offline/sw.js`), so a weak signal can delay the first screen by several seconds.

Apple's App Review Guidelines, read 2026-12-14 (developer.apple.com/app-store/review/guidelines):

- **4.2 Minimum Functionality:** "Your app should include features, content, and UI that elevate it beyond a repackaged website." Apps built from web code aren't banned; a website in a frame is. Fennl's offline database, scanner, cook mode and timers, plus the app-only features above, are what meet it. Developers report inconsistent reviewers, so plan for a round or two of back and forth.
- **2.5.2:** apps may not "download, install, or execute code which introduces or changes features or functionality of the app". So the app's files go inside it, and new features reach the iPhone app only through Apple's review.
- **Payments (Unverified, still changing):** a 27% fee on payments made through a link to the developer's site (2024); link-outs allowed in the US after a court order (2025); an appeals court letting Apple charge a fee on them again (December 2025), the amount not yet clear. Settle before Stage I's billing is designed.
