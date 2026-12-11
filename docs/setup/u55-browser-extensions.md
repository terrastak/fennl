# Fennl's button in every browser

How to add Fennl's browser extension ("Fennl's button") to Chrome, Edge, Firefox and Safari on your computer to try it, and what's left for the stores. There's no code to write. Since version 0.6.0 (U55 part 5) the same extension is built for every browser, asks for its permission once when it's added, and connects to your account by itself.

Written on 2026-12-09 from these pages, read that day:

- Edge: [learn.microsoft.com, "Sideload an extension"](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading)
- Firefox: [extensionworkshop.com, "Temporary installation in Firefox"](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)
- Safari: Apple's [Running your Safari web extension](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension), [Packaging a web extension for Safari](https://developer.apple.com/documentation/safariservices/packaging-a-web-extension-for-safari), [Developer settings](https://developer.apple.com/documentation/safari-developer-tools/developer-settings) and [Packaging and distributing Safari web extensions with App Store Connect](https://developer.apple.com/documentation/safariservices/packaging-and-distributing-safari-web-extensions-with-app-store-connect)
- Chrome: as in `docs/setup/e5-chrome-extension.md` (Chrome's own pages, checked 2026-10-12)

Steps marked **(from memory, unverified)** weren't on those pages. If any screen looks different from these steps, tell me what you see.

## Step 1: Download it (every browser)

Each time a change reaches `main`, GitHub builds the extension for `beta.fennl.app`, once for each kind of browser.

1. On GitHub, open the `fennl` repository and click the **Actions** tab.
2. In the left sidebar, click **CI**.
3. Click the newest run for `main` (its name is the last change's title).
4. In the **Artifacts** section, click the one for your browser:
   - **fennl-chrome-extension** for Chrome and Edge
   - **fennl-firefox-extension** for Firefox
   - **fennl-safari-extension** for Safari
5. Your browser downloads a .zip file. Unzip it into a folder you'll keep, for example `Documents/Fennl for Safari` (on a Mac, Safari often unzips it for you in Downloads; move that folder). The browser uses the folder from then on, so don't delete it.

## Chrome

As in `docs/setup/e5-chrome-extension.md`, Part A: `chrome://extensions`, turn on **Developer mode**, **Load unpacked**, choose the folder. For a newer version, replace the folder's contents and click the reload arrow on Fennl's card.

Updating from 0.5.x to 0.6.0: Chrome turns the extension off and asks you to accept its new permission (every site, which you already allowed as "Allow photos from any site"). Accept it on Fennl's card in `chrome://extensions`.

## Edge

1. Click the **Extensions** button to the right of the address bar (or **Settings and more** (…) › **Extensions**), then **Manage extensions**.
2. Turn on the **Developer mode** toggle.
3. Click **Load unpacked**, choose the folder from Step 1 (the one with `manifest.json` in it) and click **Select Folder**.
4. Click the **Extensions** button, then **Fennl** (the pin keeps it in the toolbar).

It stays until you remove it. For a newer version, replace the folder's contents and click **Reload** on Fennl's card.

## Firefox

1. Type `about:debugging` in the address bar and press Return.
2. Click **This Firefox**.
3. Click **Load Temporary Add-on…** and choose any file inside the folder from Step 1 (`manifest.json`, say).

Firefox removes it when Firefox quits; add it again the same way. A temporary add-on isn't asked for its permission when it's added, so the first link or photo from another site shows **Allow it** in Fennl; click it once.

## Safari on your Mac

There are two ways. **Way 1** needs nothing but Safari and is the quickest to try, but Safari forgets the extension each time it quits. **Way 2** uses Xcode once, so the extension stays installed; you only tick one box each time Safari starts. Neither needs Apple's paid developer program.

### Way 1: no Xcode (quickest)

1. Open Safari. In the menu bar, choose **Safari › Settings…**.
2. Click the **Advanced** tab and tick **Show features for web developers**.
3. Click the **Developer** tab (it appears once step 2 is done) and tick **Allow unsigned extensions**. Safari may ask for your Mac's password.
4. On the same tab, click **Add Temporary Extension…**, choose the folder from Step 1 (or its .zip) and click **Select**.
5. Safari switches to the **Extensions** tab, with Fennl under its temporary extensions. Tick the box next to **Fennl** if it isn't ticked.
6. Carry on at "Connect and try it" below.

Safari removes a temporary extension when Safari quits, or after 24 hours, and **Allow unsigned extensions** turns itself off when Safari quits. Next time, repeat steps 3 to 5.

### Way 2: with Xcode (stays installed)

Xcode is Apple's app for building apps. Here it only wraps Fennl's extension in a small Mac app, which is how Safari installs extensions. You'll use Terminal once, then two buttons in Xcode.

**Once:**

1. Do Step 1 above, and keep the folder somewhere permanent, for example `Documents/Fennl for Safari`. Xcode keeps using this folder.
2. Open **Terminal** (in Applications › Utilities, or press ⌘ Space and type Terminal).
3. Type this, all on one line, then press Return. It assumes the folder is `Documents/Fennl for Safari`; if yours is elsewhere, change that part.

   ```
   xcrun safari-web-extension-packager ~/Documents/"Fennl for Safari" --project-location ~/Documents/"Fennl Safari app" --app-name Fennl --bundle-identifier app.fennl.extension --macos-only
   ```

   **(from memory, unverified)** If Terminal says it's "unable to find utility", type `sudo xcode-select -s /Applications/Xcode.app`, press Return, enter your Mac's password (nothing shows as you type), then run the line above again. If Terminal asks you to agree to Xcode's licence or to install extra parts, agree (it may ask for your Mac's password). The tool then lists its choices and asks you to confirm: press Return. It may print warnings about parts Safari doesn't support; send them to me, but they don't stop it.

4. Xcode opens with the new project. In the bar across the top of Xcode's window, next to the ▶ (Run) and ■ (Stop) buttons, check the menu shows **Fennl** (the Mac app).
5. Click **▶** (or choose **Product › Run** in the menu bar). Xcode builds it and opens a small Fennl window. You can close that window.
   - **(from memory, unverified)** If Xcode stops with a red message about signing or a "development team": in the left column click the blue **Fennl** project icon at the top, then under **Targets** click **Fennl**, open the **Signing & Capabilities** tab, and set **Team** to **None** (or **Add an Account…** with your Apple ID). If it then shows **Signing Certificate**, choose **Sign to Run Locally**. Do the same for the target **Fennl Extension**, then click ▶ again. Send me a screenshot if it still won't build.
6. In Safari, do Way 1's steps 1 to 3 (**Show features for web developers**, then **Allow unsigned extensions**). Apple says an extension built without the paid program isn't signed, so Safari only shows it while that box is ticked.
7. Choose **Safari › Settings…**, click the **Extensions** tab and tick the box next to **Fennl**.
8. Carry on at "Connect and try it" below.

**Each time you open Safari:** **Safari › Settings…** › **Developer** › tick **Allow unsigned extensions**. That's all; Fennl stays installed and ticked.

**For a newer version:** download it again (Step 1) and replace the contents of `Documents/Fennl for Safari` with it. Open `Documents/Fennl Safari app` and double-click the file ending `.xcodeproj` to open it in Xcode, then choose **Product › Build** (Apple's step for updates) and **Product › Run**.

### Connect and try it (Safari)

1. **(from memory, unverified)** Safari asks before an extension may read websites. In **Safari › Settings…** › **Extensions**, select **Fennl**, click **Edit Websites…** and set **Other websites** to **Allow**. Fennl uses this to read the links you give it and bring photos from sites that only let a browser download them. If Safari instead asks you on a page (a notice by Fennl's button), choose **Always Allow on Every Website**.
2. Open `beta.fennl.app` and sign in. Fennl connects the extension by itself.
3. Open a recipe on a site you use and click Fennl's button in Safari's toolbar, then **Import this page**.

Tell me what happens at each step, especially anything that works differently from Chrome; Safari is the browser most likely to need changes.

## Things to try in every browser (0.6.0 and 0.6.1)

- **One click imports (0.6.1):** on a recipe page, clicking Fennl's button imports it straight away when that's free. When reading the page would use one of the month's AI imports (the page doesn't publish its recipe data), the panel says so, with how many are left, and **Import with AI** or **Cancel** (since 0.6.4 it imports at once when the household has no monthly limit, and the wording is the owner's of 2026-12-11). **Settings › Devices › Pages that need AI** changes that: **Ask first**, **Always** or **Never** (0.6.2).
- **Connects by itself:** with Fennl open and signed in, adding the extension opens Fennl's connect page, which says "Connected." with nothing to press. Fennl's Import page does the same for one that isn't connected (but not after you press **Disconnect** in the button's panel).
- **Not you?** in the button's panel, next to who it's connected to: Fennl asks whether to connect as you, or sign in as someone else.
- **Right-click a link › Import to Fennl:** Fennl's Import page opens and reads it.
- **Alt+Shift+F** (Option+Shift+F on a Mac) opens Fennl's button. Each browser lets you change the keys on its extensions page.

## iPhone and iPad (once you join Apple's developer program)

Apple says "You must be a member of the Apple Developer Program to test on a device", so this waits until you join ($99 a year). Then there are two ways, and I'll write the steps for whichever you choose:

1. **Without Xcode (Apple's web packager):** in App Store Connect, Apple builds the Mac and iPhone apps from the extension's .zip ("Safari Web Extension Packager", under **Users and Access** › **Xcode Cloud**), and you install the iPhone one through TestFlight. Apple says it uses the Xcode Cloud time included in the membership (25 hours a month). This is also the way to the App Store later.
2. **With Xcode:** the same packager command without `--macos-only`, run on your iPhone from Xcode with the phone plugged in.

I recommend the first: no Xcode, and it's the same route the App Store listing takes.

## The stores (later, after the privacy policy, H2)

Each store asks for a privacy policy address, so listings wait for H2. Then I'll prepare each listing's text and answers, and fill in the store addresses in `shared/extension.ts` (`EXTENSION_STORES`), so Fennl's connect page offers the right store in each browser:

- Chrome Web Store: as in `docs/setup/e5-chrome-extension.md`, Part B (the 0.6.0 .zip).
- Edge Add-ons, Firefox Add-ons and the App Store: their steps written when it's time, from their current pages. Firefox's store needs the extension's id, which is set (`extension@fennl.app`).
