# support@fennl.app: forwarding to your own inbox

Mail sent to `support@fennl.app` is forwarded to your own inbox by Cloudflare's **Email Routing**, which is free (owner's choice 2026-12-11). Fennl's automatic emails still go through Resend from `mail.fennl.app`, and nothing of Resend's changes. **Done 2026-12-11:** forwarding works, and Fennl's emails name `support@fennl.app` as the address replies go to (GitHub variable `EMAIL_REPLY_TO`, set in docs/setup/notify-email-domain.md).

For now, replies you write go out from your own address. If Fennl grows, a Google Workspace mailbox with `fennl.app` added as a domain would give `support@` a real inbox you can send from (owner's idea 2026-12-11). That would replace the forwarding: Workspace's mail records would take the place of Cloudflare's.

Allow about 15 minutes.

Written on 2026-12-11 from these pages:

- Routing email to an address: [developers.cloudflare.com/email-service/get-started/route-emails](https://developers.cloudflare.com/email-service/get-started/route-emails/)
- The records Email Routing adds: [developers.cloudflare.com/email-service/configuration/domains](https://developers.cloudflare.com/email-service/configuration/domains/)
- Destination addresses: [developers.cloudflare.com/email-service/configuration/destination-addresses](https://developers.cloudflare.com/email-service/configuration/destination-addresses/)

If a screen looks different from these steps, tell me what you see: the page's title, the buttons on it, and which step you were on.

## Step 1: Check that `fennl.app` itself has no mail records

1. Sign in at [dash.cloudflare.com](https://dash.cloudflare.com), open the **fennl.app** domain › **DNS** › **Records**.
2. Look for an **MX** record whose name is just `fennl.app` (or `@`). There shouldn't be one. The MX records named `mail`, `send.mail` and `cf-bounce.test-mail` are Resend's and the test's: they stay as they are.
3. Look for a **TXT** record named just `fennl.app` whose content starts `v=spf1`. If there is one, note what it says: in Step 3 Cloudflare won't add its own, and it needs one word added (tell me and I'll give you the exact text).

## Step 2: Add your inbox as a destination

1. In the account's sidebar, open **Compute** › **Email Service** › **Email Routing** › **Destination Addresses**.
2. Under **Destination addresses**, type your own email address and submit it.
3. Cloudflare emails that address. Open the email and click **Verify email address**. The address then shows as verified.

## Step 3: Turn on Email Routing for `fennl.app`

1. Still in **Email Routing**, click **Onboard Domain**.
2. Choose **fennl.app**. Cloudflare shows the records it will add, all on `fennl.app` itself:
   - three MX records: `route1.mx.cloudflare.net`, `route2.mx.cloudflare.net`, `route3.mx.cloudflare.net`,
   - a TXT record `v=spf1 include:_spf.mx.cloudflare.net ~all` (only if there was none in Step 1),
   - a DKIM record on `cf2024-1._domainkey`.

   If it fails with error 2008 ("Non-Cloudflare MX records exist"), stop and tell me: don't delete any records.
3. Click **Done**. Cloudflare says the records take 5 to 15 minutes to work.

## Step 4: Forward `support@`

Do this straight after Step 3: until a rule exists, mail to any `fennl.app` address is turned away.

1. In **Email Routing**, select **fennl.app**, then the **Routing Rules** tab.
2. Click **Create routing rule**.
3. **Email pattern**: `support` (with the domain `fennl.app`). **Action**: **Send to an email**. **Destination**: your verified address.
4. Click **Save**.

## Step 5: Check that nothing of Resend's moved

Open **fennl.app** › **DNS** › **Records** again. The `mail` MX record (`inbound-smtp.us-east-1.amazonaws.com`, priority 10), the `send.mail` records and `resend._domainkey.mail` should be exactly as before. The new records have names without `mail` in them.

## Step 6: Send a test

1. After about 15 minutes, send an email to `support@fennl.app` from **a different account** than the one it forwards to (a personal Gmail, say): some mail services drop mail that looks as if it came from themselves.
2. It should arrive in your inbox. Look in spam too.
3. Tell me whether it arrived, and where. Then I'll add `support@fennl.app` as the reply address on Fennl's emails.
