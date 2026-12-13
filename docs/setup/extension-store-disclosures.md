# Fennl's button: what to tell each store

Ready-to-paste answers for the forms each browser's store asks you to fill in when you publish Fennl's browser extension (U55 part 5). Saved for when the listings are made. Every answer matches what the extension does as of version 0.8.2 (`extension/`); if the extension changes, check this document against it before submitting.

Written on 2026-12-10 from these pages, read that day:

- Chrome: [Fill out the privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy), [Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use), [Review process](https://developer.chrome.com/docs/webstore/review-process)
- Edge: [Publish an extension](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension) (updated 2026-11-23), [Developer policies](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies) (updated 2026-08-13)
- Firefox: [Built-in data consent](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/) (updated 2026-10-18), [Add-on policies](https://extensionworkshop.com/documentation/publish/add-on-policies/) (updated 2026-12-01), [Source code submission](https://extensionworkshop.com/documentation/publish/source-code-submission/), [Submitting an add-on](https://extensionworkshop.com/documentation/publish/submitting-an-add-on/)
- Apple: [App privacy details](https://developer.apple.com/app-store/app-privacy-details/), [App Review Guidelines 4.4.2](https://developer.apple.com/app-store/review/guidelines/) (updated 2026-10-16)

Things marked **(not on the page, check when filling)** are field names the pages show only in pictures; if the form's words differ, tell me what you see.

## What the extension does (the facts every answer rests on)

- **Single purpose:** import recipes into the person's Fennl recipe box.
- **What it reads, and when:**
  1. The page you're on, only when you click Fennl's button (or press its shortcut). It takes a copy of the page as shown, minus scripts and styles, and sends it with the page's address to Fennl.
  2. A page whose link you give Fennl (pasted or dropped on Fennl's Import page, or "Import to Fennl" on a link's right-click menu): it opens the page in a background tab, copies it the same way, closes the tab and sends it to Fennl.
  3. A Google Doc whose link you give Fennl: it downloads the doc as a Word file with your own Google sign-in in that browser and hands it to Fennl's page.
  4. The photos of recipes you import, downloaded in your browser from the recipe's site (some sites refuse servers), then sent to Fennl.
  5. Sharper photos for recipes you imported from another recipe app: while the browser is open, every minute it asks Fennl which of your recipes' photos a site refused to Fennl's server, downloads those photos (or the recipe's page, to find the photo) and sends them to Fennl.
- **What it never does:** read pages you don't ask it to; keep or send your browsing history; read passwords or form fields; show ads; use analytics or trackers; load code from the internet (everything it runs is in the package); talk to anyone but Fennl's own server (and the sites of the recipes you import, to download them).
- **When it's removed:** the browser opens Fennl's page saying so (`/extension-removed`, through `runtime.setUninstallURL`), which only notes on that browser that the button was removed, so Fennl's Import page can say so; nothing is sent about it.
- **What it keeps on your device:** its connection to your Fennl account (a key Fennl gave it, never your password) and a few settings.
- **Where data goes:** only to Fennl's server (`https://beta.fennl.app`), run by Terrastak LLC. Fennl's privacy policy covers what happens there: <https://beta.fennl.app/privacy>.

## Chrome Web Store (Developer Dashboard › Privacy)

**Single purpose description**

> Fennl's button imports recipes into your Fennl recipe box: the recipe page you're on, recipe links you give Fennl, and those recipes' photos.

**Permission justification** (one box per permission)

- **activeTab:**
  > Lets the extension read the recipe page you're on, only when you click Fennl's button or press its shortcut, so it can send that page to your Fennl recipe box.
- **scripting:**
  > Runs one function in the tab you chose to import, which copies the page as shown (minus scripts and styles) so Fennl can read the recipe. It never changes the page.
- **storage:**
  > Keeps the extension's connection to your Fennl account (a key Fennl issued, never your password) and its settings on your device.
- **alarms:**
  > Wakes the extension once a minute while the browser is open to fetch sharper photos for recipes you imported from another recipe app, when the recipe's website refused Fennl's server.
- **contextMenus:**
  > Adds "Import to Fennl" to the right-click menu on links, so you can import a recipe link without opening it.
- **Host permission (all sites, `https://*/*` and `http://*/*`):** (if the form asks for host permissions separately; otherwise add it to the single-purpose box)
  > Fennl's button reads only pages you ask it to import. It needs access to any site because: (1) when you give Fennl a recipe link, the extension opens that page in a background tab, copies it and closes it, which activeTab can't do for a tab you didn't click; (2) many recipe sites refuse photo downloads from servers, so the extension downloads the photos of recipes you import in your browser; (3) a Google Doc link you give Fennl is downloaded with your own Google sign-in; (4) sharper photos for recipes you imported from another app come from those recipes' own websites. Recipes live on any site, so no shorter list is possible. The extension never reads pages on its own and never collects browsing history.
- **Host permission (Fennl's own address, `https://beta.fennl.app/*`):**
  > Connects the extension to your Fennl account and lets Fennl's own pages ask it to import links you give them.

**Are you using remote code?** No, I am not using remote code.

**Data usage: what user data do you collect?** (category names from memory, not on the page, check when filling)

- **Website content:** Yes (the recipe pages and photos you import).
- **Web history:** Yes, only the addresses of the recipe pages you choose to import, sent with the page. (Tick it: Chrome counts a page's address as web history, and saying no while sending it would contradict the listing.)
- **Authentication information:** No. (The extension holds a key Fennl issued it, not your credentials; it never sees passwords.)
- **Personally identifiable information:** No. (It shows your name and email from Fennl, but collects none.)
- Health, financial and payment, personal communications, location, user activity: No.

**Certifications:** tick all three: not sold to third parties; not used or transferred for purposes unrelated to the single purpose; not used or transferred to determine creditworthiness or for lending.

**Privacy policy URL:** `https://beta.fennl.app/privacy` (the live app's address when you submit; it will change if the app's address does).

**Limited Use statement (my suggestion, your choice):** Chrome's Limited Use page asks for a public statement that your use of data follows its rules. I suggest one sentence in the privacy policy's section 3: "Fennl's use of information received through its browser extension adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements." Say if you'd like it added.

## Microsoft Edge Add-ons (Partner Center)

The **Privacy** page asks the same questions as Chrome (Single Purpose Description, Permission justification per permission, remote code, Data usage, Privacy Policy URL): use the Chrome answers above, word for word. Edge's policies add only that the privacy policy should refer to Edge rather than other browsers; Fennl's policy says "browser extension" throughout, which covers it.

- **Properties › Website:** `https://beta.fennl.app` · **Support contact detail:** `support@fennl.app`
- **Submit › Notes for certification:**
  > Fennl's button needs a Fennl account. Test account: <email> / <password> (make a spare account with Premium for the reviewers before submitting). To test: sign in at https://beta.fennl.app; the extension connects by itself. Open any recipe page (for example a Serious Eats recipe) and click Fennl's button: the recipe opens saved in Fennl. Right-click a recipe link and choose "Import to Fennl" to import a link.

## Firefox Add-ons (addons.mozilla.org)

**Data the extension declares (in its own settings, which Firefox shows at install).** Firefox requires this of every new extension since November 3, 2025, and it only works on Firefox 140 and later. Fennl's Firefox build declares (`scripts/build-extension.mjs`):

- **required:** `websiteContent` (the recipe pages and photos you import) and `browsingActivity` (the addresses of those pages).

**Source code.** Firefox asks for the code from before it was bundled. Fennl's code is public on GitHub, so:

- Answer **Yes** to "Do you need to submit source code?" and upload a .zip of the repository at the commit you built from (GitHub: the repository page › **Code** › **Download ZIP**, on that commit).
- **Notes for Reviewers** (also put in the source zip as `BUILD-EXTENSION.md` if they ask):
  > Built with Node 24 and npm 11 on Ubuntu 24.04 from the repository root: `npm ci`, then `FENNL_ORIGIN=https://beta.fennl.app node scripts/build-extension.mjs`. The Firefox package is the folder `dist-extension-firefox/` (also zipped as `fennl-extension-<version>-firefox.zip`). Source: `extension/` and the shared code it imports from `shared/`; bundled by Vite (package-lock.json pins every version). The extension talks only to https://beta.fennl.app. Test account: <email> / <password>.

- **Describe Add-on:** Support email `support@fennl.app`; Support website `https://beta.fennl.app`; Privacy policy: tick it, and paste the policy's address or text.

## Apple App Store (Safari: App Store Connect › App Privacy)

Apple's label covers the app and its Safari extension. Everything Fennl's extension sends is used for the app's own functions, linked to the person's Fennl account, never for tracking.

| Data type | Collected | Linked to the person | Tracking | Purpose |
| --- | --- | --- | --- | --- |
| User Content › Photos or Videos | Yes (photos of recipes you import) | Yes | No | App Functionality |
| User Content › Other User Content | Yes (the recipe pages you import) | Yes | No | App Functionality |
| Browsing History | Yes (only the addresses of recipe pages you import) | Yes | No | App Functionality |
| Everything else (Contact Info, Identifiers, Usage Data, Diagnostics, Location, Financial, Health…) | No: the extension doesn't send them | | | |

- **Privacy Policy URL (required):** `https://beta.fennl.app/privacy`.
- **Review Guideline 4.4.2** says a Safari extension "should not claim access to more websites than strictly necessary": in **App Review Information › Notes**, paste the Chrome host-permission justification above, with the test account.

## Before each submission

1. Build the release: GitHub runs it on every change to `main` (Actions › CI › the newest run › Artifacts: **fennl-chrome-extension**, **fennl-firefox-extension**, **fennl-safari-extension**).
2. Check the extension's permissions in `extension/manifest.json` still match the justifications here.
3. Make the reviewers' test account (a spare account with Premium) and put its details in the notes.
4. Tell me when a listing is live, so Fennl's connect page can offer that store (`EXTENSION_STORES` in `shared/extension.ts`).
