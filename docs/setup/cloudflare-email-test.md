# Trying Cloudflare's email sending on the preview

**Since 2026-12-11** Fennl sends from `accounts@notify.fennl.app` (docs/setup/notify-email-domain.md) and `mail.fennl.app` is gone. Where this page names `mail` (`mail.fennl.app`, `send.mail`, `resend._domainkey.mail`), read `notify`; the `mail` MX record is gone.

**Result (2026-12-11):** Cloudflare's emails reached the owner's Gmail inbox, and the owner chose to stay on Resend for now (Resend keeps each email 30 days; Cloudflare keeps its content about 7). `PREVIEW_EMAIL_SERVICE` goes back to `resend`; `test-mail.fennl.app` and the Cloudflare sender stay in place, unused, for trying again later, for example as a fallback service. To try it again, start at Step 2.

Fennl's emails go through Resend. This test sends the **preview's** emails through Cloudflare's Email Sending instead, from a separate test address, `test-mail.fennl.app`, so you can see whether they land in the inbox or in spam before deciding whether to switch (owner's request 2026-12-10). The live app keeps sending through Resend the whole time, and nothing is added to or changed on `mail.fennl.app`, where Resend's records are. Allow about 30 minutes, most of it checking inboxes.

You will end up with:

- `test-mail.fennl.app` set up in Cloudflare's **Email Sending** (Cloudflare adds its own records for it),
- two new GitHub variables, `PREVIEW_EMAIL_SERVICE` and `PREVIEW_CLOUDFLARE_EMAIL_FROM`, that only the preview reads,
- a note of where each test email landed.

Written on 2026-12-10 from these pages:

- Setting up a sending domain, and the records Cloudflare adds: [developers.cloudflare.com/email-service/configuration/domains](https://developers.cloudflare.com/email-service/configuration/domains/)
- Sending from a subdomain: [developers.cloudflare.com/email-service/configuration/subdomains](https://developers.cloudflare.com/email-service/configuration/subdomains/)
- The Activity log: [developers.cloudflare.com/email-service/observability/logs](https://developers.cloudflare.com/email-service/observability/logs/)
- Pricing (3,000 emails a month included on Workers Paid): [developers.cloudflare.com/email-service/platform/pricing](https://developers.cloudflare.com/email-service/platform/pricing/)
- GitHub variables: [docs.github.com, "Store information in variables"](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables)
- Re-running a workflow: [docs.github.com, "Re-running workflows and jobs"](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)

If a screen looks different from these steps, tell me what you see: the page's title, the buttons on it, and which step you were on.

## Step 1: Set up `test-mail.fennl.app` in Cloudflare

1. Sign in at [dash.cloudflare.com](https://dash.cloudflare.com) and open Fennl's account.
2. In the sidebar, open **Compute** › **Email Service** › **Email Sending**. (Some of Cloudflare's pages call the sidebar group **Compute & AI**.)
3. Click **Onboard Domain**.
4. Choose the subdomain **`test-mail.fennl.app`**. If the list only offers `fennl.app`, stop and tell me what the screen offers: don't onboard `fennl.app` itself.
5. Cloudflare shows the records it will add. They should all have `test-mail` in their names:
   - MX and SPF records on `cf-bounce.test-mail.fennl.app`,
   - a DKIM record on `cf-bounce._domainkey.test-mail.fennl.app`,
   - a DMARC record on `_dmarc.test-mail.fennl.app`.

   If any record would go on a name **without** `test-mail` in it (for example `mail`, `send.mail` or `_dmarc` alone), stop and tell me.
6. Click **Done**. Cloudflare says the records can take 5 to 15 minutes to work.
7. Check that nothing of Resend's moved: open the **fennl.app** domain › **DNS** › **Records**. The `mail` MX record (`inbound-smtp.us-east-1.amazonaws.com`, priority 10), the `send.mail` records and `resend._domainkey.mail` should be exactly as before.

The new DMARC record says "reject" email that fails the checks. It covers only `test-mail.fennl.app`, so it can't affect Resend's emails from `mail.fennl.app`.

## Step 2: Tell the preview to use it

[github.com/terrastak/fennl](https://github.com/terrastak/fennl) › **Settings** › (in the sidebar's "Security" section) **Secrets and variables** › **Actions** › the **Variables** tab › **New repository variable**. Add these two, typed exactly as shown:

| Name | Value |
| --- | --- |
| `PREVIEW_EMAIL_SERVICE` | `cloudflare` |
| `PREVIEW_CLOUDFLARE_EMAIL_FROM` | `Fennl <accounts@test-mail.fennl.app>` |

Only preview links read these. The live app never gets them.

Then rebuild the preview so it picks them up: on GitHub open **Actions** › **CI**, open the newest run for the pull request named "Try Cloudflare's email sending on the preview", click **Re-run all jobs** (top right), then **Re-run jobs**. Or tell me and I'll start it. When the run finishes, its preview link sends through Cloudflare. The link is in the pull request's comments.

## Step 3: Send the test emails

Use one address at each of **Gmail**, **Outlook.com** and **iCloud Mail** if you have them. A plus address (for example `you+fennl1@gmail.com`) counts as a new address for each run-through. On the preview link:

1. **Join the beta:** open `/site/join` on the preview link and choose **I'd like an invite** and **Ask for an invite** with the first address. You should get **"Confirm your email for the Fennl beta"**. Press its button.
2. **Your invite:** in the preview's admin console (`/admin` on the preview link) › **Join the beta**, tick that address and click **Send invites**. You should get **"Your invite to the Fennl beta"**.
3. **Sign-up link:** use the invite's **Create my account** button and sign up. You should get **"Verify your email for Fennl"**.
4. **Password reset:** sign out, choose **Forgot password?** and enter the address. You should get **"Reset your Fennl password"**.
5. **A notice to you:** signing in to the preview's admin console sends **"Fennl admin sign-in"** to your alert address.

Repeat 1 to 4 for each of the other inboxes.

## Step 4: Check where they landed

For each email, note whether it arrived in the **inbox**, **spam/junk**, or not at all. In Gmail, also open the email's **⋮** menu › **Show original**: **SPF**, **DKIM** and **DMARC** should all say **PASS**. Send me the notes (or a screenshot of "Show original").

To see Cloudflare's own record of each email: **Compute** › **Email Service** › **Email Sending** › the **Activity log**. Each email shows as Sent, Delivered, Delivery failed, Rejected or Failed.

Things that are expected on the preview:

- An email that fails to send shows on the preview as a sign-up link that never comes. The reason is in the Activity log, and on the preview's admin console account page.
- The admin console's **Open in Resend** link doesn't work for emails sent through Cloudflare.
- Replying to a test email bounces: `test-mail.fennl.app` has no inbox.

## Step 5: Put the preview back on Resend (when you're done)

Change `PREVIEW_EMAIL_SERVICE` to `resend`, or delete it, and previews built from then on send through Resend again. Leaving `test-mail.fennl.app` set up costs nothing. To remove it: **Compute** › **Email Service** › **Email Sending** › `test-mail.fennl.app`, and remove the domain there. Cloudflare's records for it go with it.
