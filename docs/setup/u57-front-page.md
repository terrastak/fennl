# The front page at fennl.app: setup, and going live later

This puts Fennl's front page (Home and Join the beta) at **fennl.app**, kept to you alone until Fennl is live. Allow about 20 minutes. There's no code to write.

Written on 2026-12-10 from Cloudflare's current docs, checked that day:

- [Publish a self-hosted application to the Internet](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/) and [Cloudflare Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) (protecting one hostname of a Worker)
- [Validate JWTs: Get your AUD tag](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/#get-your-aud-tag)
- [Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)

Cloudflare renames screens often. If a step looks different, tell me what you see.

## How it fits together

- The front page is served by the same Worker as the app, on its own address. The address is the GitHub variable `SITE_HOSTNAME`; nothing in the code names it. `www.fennl.app` sends people to `fennl.app`.
- **Hidden until you say so.** Until the variable `SITE_PUBLIC` is `true`, the page answers only people Cloudflare Access let in, and everyone else gets "Not found". Every answer also tells search engines not to list it, and `fennl.app/robots.txt` asks them not to look.
- It has **its own Access application**, separate from the admin console's. A pass for one never opens the other.
- Preview links show the front page at `/site` (for example `pr-15-fennl-preview.terrastak.workers.dev/site`), behind the preview's Access as now.

## Part A: Check fennl.app has no records in the way

Cloudflare creates the address records itself when the Worker takes the address, and it can't if a CNAME record is already there.

1. [dash.cloudflare.com](https://dash.cloudflare.com) › select **fennl.app** › **DNS** › **Records**.
2. Look for a record whose **Name** is `fennl.app` (sometimes shown as `@`) or `www`.
3. If there is one (often left from the registrar's parking page), note what it says and delete it. If you're unsure what one is for, send me what it says first.

Leave every other record alone (`beta`, `terra`, and email records such as MX and TXT).

## Part B: Access in front of fennl.app and www.fennl.app

You'll use the **Fennl owner** policy made for the admin console (`docs/setup/b4a-admin-access.md`, Part A), which lets in only your email address.

1. **Zero Trust** › **Access controls** › **Applications**.
2. **Create new application** › **Self-hosted and private** › **Add public hostname**:
   - **Subdomain:** leave empty
   - **Domain:** `fennl.app`
   - **Path:** leave empty
3. Select **Add public hostname** again for the second address:
   - **Subdomain:** `www`
   - **Domain:** `fennl.app`
   - **Path:** leave empty
4. Fill in the rest:
   - **Application name** (if asked): `Fennl front page`
   - **Access policies:** select **Fennl owner**
   - **Session duration:** **24 hours** (how often Cloudflare asks you to sign in again here)
5. Select **Create**.

As with the admin console, don't use the **Access** tab on the `fennl` Worker itself (Workers & Pages › fennl): that would put the whole app behind Access.

### Copy its AUD tag

1. In **Access controls** › **Applications**, select **Edit** (or **Configure**) on **Fennl front page**.
2. Open **Additional settings**.
3. Copy the **Application Audience (AUD) Tag**: 64 letters and numbers with no dashes. (The shorter value with dashes is the application's ID; don't use that one.)

## Part C: The GitHub variables

[github.com/terrastak/fennl](https://github.com/terrastak/fennl) › **Settings** › **Secrets and variables** › **Actions** › **Variables** tab › **New repository variable**. Values are pasted exactly, with no spaces and no `https://`:

| Name | Value |
| --- | --- |
| `SITE_HOSTNAME` | `fennl.app` |
| `ACCESS_AUD_SITE` | the AUD tag from Part B |

Don't add `SITE_PUBLIC` yet.

The next deploy (any change merged to main) takes the address, which can take a few minutes the first time while Cloudflare makes its certificate. If you'd like it sooner, tell me and I'll start a deploy.

## Check it

1. In a private window, open `https://fennl.app`. Cloudflare asks who you are; sign in with your email. The front page shows.
2. Open `https://www.fennl.app/join`. It lands on `https://fennl.app/join`.
3. In another private window, don't sign in at Cloudflare's page: nothing of Fennl shows.
4. On Join the beta, ask for an invite with an address of your own. An email "Confirm your email for the Fennl beta" arrives; press **Confirm my email** in it, then **Confirm my email** on the page. Open the admin console › **Join the beta**: your address is under **Waiting**.

## Part D: The check against bots (Cloudflare Turnstile)

Join the beta asks Cloudflare whether a person, not a script, is asking. Most people see nothing; when Cloudflare isn't sure, a tick box takes the form's place. Without these two settings there's no check (the confirm email still keeps made-up addresses off the list), so this can wait until before Fennl goes public.

Steps from Cloudflare's docs, checked 2026-12-10 ("Protect sensitive forms", developers.cloudflare.com/use-cases/solutions/protect-sensitive-forms-fraud-abuse/):

1. In the Cloudflare dashboard, go to the **Turnstile** page (dash.cloudflare.com, your account, **Turnstile** in the list on the left).
2. Select **Add widget**.
3. Fill in:
   - **Widget name**: `Fennl Join the beta`
   - **Hostname management**: add `fennl.app`
   - **Widget mode**: **Managed**
   - If it asks for a **region**, leave the one it suggests. Leave **Pre-clearance support** off.
4. Select **Create**.
5. It shows a **sitekey** and a **secret key**. In GitHub ([github.com/terrastak/fennl](https://github.com/terrastak/fennl) › **Settings** › **Secrets and variables** › **Actions**):
   - **Variables** tab › **New repository variable**: name `TURNSTILE_SITE_KEY`, value the sitekey.
   - **Secrets** tab › **New repository secret**: name `TURNSTILE_SECRET_KEY`, value the secret key.
6. The next deploy takes them. Check: on `https://fennl.app/join`, ask for an invite as before; it should say "Check your email." with no tick box, or with one that passes when ticked.

If your screen differs from these names, send me a screenshot of the Turnstile page.

Turning it off: delete both, and deploy.

## Going live later

When Fennl is open to the public:

1. GitHub › **Variables** tab › **New repository variable**: `SITE_PUBLIC`, value `true`. Deploy (merge any change, or ask me).
2. Then, in Zero Trust › **Access controls** › **Applications**, delete **Fennl front page**, so Cloudflare stops asking visitors who they are. (Do this second: until the deploy with `SITE_PUBLIC` is live, the page would answer "Not found" to everyone.)
3. Check `https://fennl.app` in a private window: it shows without a sign-in, and `https://fennl.app/robots.txt` says `Allow: /`.

To hide it again, set `SITE_PUBLIC` to `false` (or delete it) and deploy.
