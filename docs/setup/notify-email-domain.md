# Moving Fennl's emails to notify.fennl.app

Fennl's automatic emails move from `accounts@mail.fennl.app` to `accounts@notify.fennl.app` (owner's choice 2026-12-11), and replies to them go to `support@fennl.app`, which forwards to you (docs/setup/support-email.md). Resend still sends them. Nothing in Fennl's code names either address: the switch is a new domain in Resend, its records in Cloudflare, a new Resend key, and two GitHub settings. Allow about 30 minutes, most of it waiting for Resend to verify the domain.

`notify.fennl.app` replaces `mail.fennl.app` (owner's choice 2026-12-11: no need to keep the old one): once a test email from `notify` works, Step 5 removes `mail.fennl.app`, its key and its records.

Written on 2026-12-11 from these pages:

- Adding a domain, and its records in Cloudflare: [resend.com/docs/knowledge-base/cloudflare](https://resend.com/docs/knowledge-base/cloudflare)
- Domains: [resend.com/docs/dashboard/domains/introduction](https://resend.com/docs/dashboard/domains/introduction)
- Open and click tracking (off by default): [resend.com/docs/dashboard/domains/tracking](https://resend.com/docs/dashboard/domains/tracking)
- The reply address (`reply_to`): [resend.com/docs/api-reference/emails/send-email](https://resend.com/docs/api-reference/emails/send-email)
- Resend's free plan allows 3 domains: [resend.com/pricing](https://resend.com/pricing)
- GitHub variables and secrets: [docs.github.com, "Store information in variables"](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables)

If a screen looks different from these steps, tell me what you see: the page's title, the buttons on it, and which step you were on.

## Step 1: Add notify.fennl.app in Resend

1. Sign in at [resend.com](https://resend.com) and open **Domains**.
2. Add the domain **`notify.fennl.app`**. Choose the same region as `mail.fennl.app` (shown on its row in the list).
3. Resend offers to set up the records with **Sign in to Cloudflare**. Use it: sign in, choose the `fennl.app` zone and allow it. Before allowing, check that every record it lists has `notify` in its name (such as `send.notify` and `resend._domainkey.notify`). If any record would go on a name without `notify` (for example `mail`, `send.mail` or `_dmarc`), stop and tell me.

   If you'd rather add them by hand: in Cloudflare open **fennl.app** › **DNS** › **Records** and, for each record on the domain's **Records** tab in Resend, click **Add record** and copy its type, name, value and priority exactly, with **Proxy status** set to **DNS only**.
4. Leave **Receiving** off: replies go to `support@fennl.app` instead.
5. Click **Verify DNS Records** if Resend hasn't started checking by itself. Wait until the domain shows **Verified** (usually a few minutes; Resend allows up to 72 hours).
6. Open the domain's **Configuration** tab and check that open and click tracking isn't turned on. It's off unless someone turned it on, which Fennl doesn't want.

## Step 2: Make a key that can send from it

Fennl's current key was made to send only from `mail.fennl.app`.

1. In Resend open **API Keys** › **Create API key**.
2. Name it `fennl-notify`, choose **Sending access**, and limit it to the **`notify.fennl.app`** domain.
3. Copy the key (Resend shows it only once). Don't delete the old `fennl` key yet.

## Step 3: Change the GitHub settings

In GitHub, open the repository's **Settings** › **Secrets and variables** › **Actions**.

| Where | Name | Change to |
| --- | --- | --- |
| Secrets | `RESEND_API_KEY` | the `fennl-notify` key from Step 2 (**Update secret**) |
| Variables | `EMAIL_FROM` | `Fennl <accounts@notify.fennl.app>` |
| Variables | `EMAIL_REPLY_TO` (new) | `support@fennl.app` |

The key and the address must change together: the old key can't send from `notify`, and the new one can't send from `mail`.

## Step 4: Deploy again and test

The live app keeps the old settings until it's next deployed. Once Step 3 is saved, deploy again (docs/setup/deploy-again.md: **Actions** › **CI** › **Run workflow**), then send yourself a test email (for example **Forgot password?** on the sign-in page) and check that it comes from `accounts@notify.fennl.app` and that replying to it goes to `support@fennl.app`.

## Step 5: Remove mail.fennl.app

Only once the test email from `notify.fennl.app` has arrived: until then the old domain and key are the way back.

1. In Resend open **API Keys** and delete the old **`fennl`** key (not `fennl-notify`, and not `fennl-unblock`, which takes addresses off Resend's blocked list).
2. Open **Domains**, select **`mail.fennl.app`** and delete it. Its receiving inbox goes with it; replies now go to `support@fennl.app`.
3. In Cloudflare open **fennl.app** › **DNS** › **Records** and delete only the records with `mail` in their names:
   - the MX record named `mail` (`inbound-smtp.us-east-1.amazonaws.com`),
   - the MX and TXT records named `send.mail`,
   - the TXT record named `resend._domainkey.mail`.

   Leave everything else: `_dmarc` covers all of `fennl.app`; the records named `fennl.app` and `cf2024-1._domainkey` are the `support@` forwarding; `send.notify` and `resend._domainkey.notify` are the new domain; and the `test-mail` records are Cloudflare's test sender.
4. Nothing else to change: the other setup notes were updated for `notify.fennl.app` on 2026-12-11. If Sign in with Apple is ever set up, its email relay registers `notify.fennl.app` (docs/setup/b2-email-and-sign-in.md, Step 5).
