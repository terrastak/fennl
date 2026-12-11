# Moving Fennl's emails to notify.fennl.app

Fennl's automatic emails move from `accounts@mail.fennl.app` to `accounts@notify.fennl.app` (owner's choice 2026-12-11), and replies to them go to `support@fennl.app`, which forwards to you (docs/setup/support-email.md). Resend still sends them. Nothing in Fennl's code names either address: the switch is a new domain in Resend, its records in Cloudflare, a new Resend key, and two GitHub settings. Allow about 30 minutes, most of it waiting for Resend to verify the domain.

`mail.fennl.app` stays in Resend for now, so the switch can be undone by putting the old key and address back. It can be removed a few weeks later.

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

## Step 4: Tell me

The live app keeps the old settings until it's next deployed. Tell me once Step 3 is saved: I'll deploy it again and send a test email, and you check that it comes from `accounts@notify.fennl.app` and that replying to it goes to `support@fennl.app`.

## Later: remove mail.fennl.app

After a few weeks of `notify` working, the old domain can go: delete the `fennl` key and the `mail.fennl.app` domain in Resend, then its records in Cloudflare (`send.mail`, `resend._domainkey.mail` and the `mail` MX record). Ask me first and I'll check nothing still uses them.
