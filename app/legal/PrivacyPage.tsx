import type { ReactNode } from "react";
import { AuthHeader } from "../auth/AuthLayout";
import { Link } from "../router";
import { LEGAL, TERMS_PATH } from "./legal";
import styles from "./legal.module.css";

// /privacy (H2): the owner's own privacy policy (2026-12-10, from their document), in Fennl's
// page style, with what Fennl actually does put right where the document differed (families in
// place of recipe sharing, every kind of AI import, Fennl's own error reports and usage totals,
// staff access, and how long records are kept). Not a lawyer's work: a lawyer looks it over
// before the public launch.

const mail = <a href={`mailto:${LEGAL.privacyEmail}`}>{LEGAL.privacyEmail}</a>;

/** A table that reads as cards on a phone, each value under its column's name. */
function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <tr key={r}>
            {row.map((cell, c) => (
              <td key={c} data-label={head[c]}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function PrivacyPage() {
  return (
    <article className={styles.page}>
      <AuthHeader title="Privacy policy">
        <p className={styles.updated}>
          Effective {LEGAL.effective} · Last updated {LEGAL.updated}
        </p>
      </AuthHeader>

      <p>
        {LEGAL.company} (&ldquo;we,&rdquo; &ldquo;our,&rdquo; or &ldquo;us&rdquo;) operates the
        Fennl web application and browser extension (collectively, the &ldquo;Service&rdquo;). This
        Privacy Policy explains how we collect, use, disclose, and safeguard your personal
        information when you use Fennl, in accordance with applicable United States state privacy
        laws and the European Union / United Kingdom General Data Protection Regulation (GDPR).
      </p>

      <h2>1. Data controller information</h2>
      <p>
        For the purposes of the GDPR and applicable privacy laws, the Data Controller responsible
        for your personal data is:
      </p>
      <ul>
        <li>
          <strong>Legal entity:</strong> {LEGAL.company} (a South Carolina limited liability
          company)
        </li>
        {LEGAL.mailingAddress ? (
          <li>
            <strong>Mailing address:</strong> {LEGAL.mailingAddress}
          </li>
        ) : null}
        <li>
          <strong>Privacy contact email:</strong> {mail}
        </li>
      </ul>

      <h2>2. Information we collect and legal bases (GDPR)</h2>
      <p>
        We collect only the personal data necessary to provide, secure, and improve the Service:
      </p>
      <Table
        head={[
          "Category of data",
          "Specific data collected",
          "Purpose of processing",
          "GDPR legal basis",
        ]}
        rows={[
          [
            "Account and profile data",
            "Email address, chosen display name (which may be a pseudonym), password hash (for email sign-ups), or authentication identifier from Google or Apple Sign-In; your settings",
            "Creating and authenticating your account, and showing your chosen name to the members of your family",
            "Performance of a contract (Art. 6(1)(b))",
          ],
          [
            "User-generated and imported content",
            "Recipes, ingredients, instructions, notes, food photos, and the pages, links, files, photos and text you import (including through the Fennl browser extension)",
            "Storing, organizing, reading, and displaying your recipe collection, and sharing it with your family",
            "Performance of a contract (Art. 6(1)(b))",
          ],
          [
            "Billing and subscription data (once paid plans are offered)",
            "Subscription status, billing country, transaction history, and partial payment details (processed via Stripe; we do not store full payment card numbers)",
            "Processing subscription payments, preventing fraud, and maintaining tax and accounting records",
            "Performance of a contract (Art. 6(1)(b)) and legal obligation (Art. 6(1)(c))",
          ],
          [
            "Technical and security data",
            "IP address, browser type, device OS, request timestamps, sign-in records, and basic server logs",
            "Delivering the Service, preventing spam and abuse, and maintaining security",
            "Legitimate interests (Art. 6(1)(f))",
          ],
          [
            "Error and usage data",
            "Reports of errors (what failed and on which page, never your recipes), the words in a recipe Fennl couldn't read (without saying whose recipe), and daily totals of how features are used (never who)",
            "Fixing problems and improving how Fennl reads recipes",
            "Legitimate interests (Art. 6(1)(f))",
          ],
          [
            "Support communications",
            "Email address and message contents when you contact us or send feedback, and files you choose to send because Fennl couldn't read them",
            "Responding to support inquiries and privacy requests, and adding new kinds of files",
            "Performance of a contract / legitimate interests",
          ],
        ]}
      />
      <p>
        <strong>Children&rsquo;s privacy:</strong> Fennl is not directed to individuals under the
        age of 13 (or 16 in the EEA and UK), and we do not knowingly collect personal data from
        children.
      </p>

      <h2>3. Browser extension and AI-assisted recipe importing</h2>
      <ul>
        <li>
          <strong>User-initiated only:</strong> The Fennl browser extension operates strictly on
          demand. Fennl does not passively scrape websites or monitor your general browsing history.
          Data from a webpage is collected and transmitted to Fennl only when you actively trigger
          the extension to import a recipe, or give Fennl a link to import. For recipes you import
          from another recipe app, Fennl or your extension may fetch a sharper copy of a
          recipe&rsquo;s photo from the website it came from.
        </li>
        <li>
          <strong>AI processing:</strong> When you import a photo, PDF, document, pasted text, or a
          webpage without recipe data, the submitted content may be sent to our AI service provider
          (Anthropic) solely to extract and structure the recipe into your account. Fennl also sends
          small copies of a recipe&rsquo;s photos to put them in order. Under our commercial API
          terms, your submitted data is not used to train Anthropic&rsquo;s generative AI models.
        </li>
        <li>
          <strong>Chrome Web Store User Data Policy:</strong> Fennl&rsquo;s use of information
          received through its browser extension adheres to the Chrome Web Store User Data Policy,
          including the Limited Use requirements.
        </li>
      </ul>

      <h2>4. Recipe sharing and visibility</h2>
      <ul>
        <li>
          <strong>Private by default:</strong> Your saved recipes are private to your account unless
          you start or join a family.
        </li>
        <li>
          <strong>Families:</strong> Fennl does not operate a public recipe feed or directory. If
          you start or join a family (up to 4 people), its members can see and edit all of each
          other&rsquo;s recipes, along with your chosen display name and your notes and ratings.
          When someone leaves a family, they keep only the recipes they added. Please avoid
          including sensitive personal information in your recipes.
        </li>
      </ul>

      <h2>5. Cookies, local storage and analytics</h2>
      <ul>
        <li>
          <strong>Strictly necessary storage:</strong> We use essential cookies and browser local
          storage solely to keep you signed in, maintain session security, remember your
          preferences, and keep a temporary copy of your recipes on your device for speed.
        </li>
        <li>
          <strong>Analytics and diagnostics:</strong> We do not use third-party advertising trackers
          or external behavioral analytics tools. Fennl keeps its own error reports and daily usage
          totals on its own servers, without cookies. If we introduce third-party analytics or
          error-monitoring services in the future, we will update this policy accordingly and, for
          visitors in the EU/EEA and UK, obtain opt-in consent before loading any non-essential
          cookies or trackers.
        </li>
        <li>
          <strong>Global Privacy Control (GPC):</strong> We do not sell personal data or engage in
          cross-context behavioral advertising. Where applicable under U.S. state privacy laws, we
          honor browser-based Global Privacy Control signals.
        </li>
      </ul>

      <h2>6. Third-party service providers (subprocessors)</h2>
      <p>
        We do not sell or rent your personal information. We share personal data only with trusted
        third-party service providers (&ldquo;subprocessors&rdquo;) bound by Data Processing
        Agreements (DPAs) to operate the Service:
      </p>
      <Table
        head={["Provider", "Role", "Data processed"]}
        rows={[
          [
            "Cloudflare",
            "Website hosting, data storage, content delivery, and security protection",
            "IP addresses, request metadata, your account, recipes and photos",
          ],
          [
            "Anthropic",
            "AI-powered recipe and photo reading (only when you import something Fennl reads with AI, or to put a recipe's photos in order)",
            "Submitted recipe text, webpage content, documents, and recipe images",
          ],
          [
            "Resend",
            "Account emails (such as confirming your address, password resets, and account notices)",
            "Your email address and the email's content",
          ],
          [
            "Stripe (once paid plans are offered)",
            "Payment processing and subscription billing",
            "Billing details, email address, subscription and transaction metadata",
          ],
          [
            "Google / Apple",
            "Optional sign-in (“Sign in with Google” / “Sign in with Apple”)",
            "Authentication tokens, email address, and profile name (per your permissions)",
          ],
          [
            "Apple, Google, Mozilla, Microsoft",
            "Delivering timer alerts you turn on, through your browser's notification service",
            "An encrypted alert",
          ],
        ]}
      />
      <p>
        Fennl staff may access your account to provide support or to investigate abuse; each access
        is recorded. We may also disclose information if required to do so by applicable law, valid
        subpoena, or court order, including reporting child sexual abuse material to the National
        Center for Missing &amp; Exploited Children, or to protect the rights, safety, and security
        of {LEGAL.company}, our users, or the public.
      </p>

      <h2>7. International data transfers</h2>
      <p>
        {LEGAL.company} is based in the United States, and your information is processed and stored
        by our providers in the United States and other countries. If you access Fennl from the
        European Economic Area (EEA), the United Kingdom, or Switzerland, your personal data will be
        transferred to the United States. We rely on the EU-U.S. Data Privacy Framework (where
        applicable to certified subprocessors) and/or European Commission Standard Contractual
        Clauses (SCCs) to ensure your personal data receives an adequate level of protection.
      </p>

      <h2>8. Data retention and security</h2>
      <ul>
        <li>
          <strong>Retention:</strong> We retain your account information and saved recipes for as
          long as your account remains active. Recipes you delete stay in Trash for 30 days. Some
          records are kept for set periods: sign-in, email and plan-limit records for 90 days; error
          reports for 90 days; the words Fennl couldn&rsquo;t read for one year; nightly copies of
          your recipes for 30 days, plus one a month for 12 months; and files you send because Fennl
          couldn&rsquo;t read them until we delete them (ask us and we will).
        </li>
        <li>
          <strong>Deleting your account:</strong> You can delete your account in Settings › Account.
          It is deleted 7 days later; signing in before then cancels it. We then delete your
          personal data, recipes, photos and nightly copies from our systems, and the
          database&rsquo;s own backups clear within 30 days, except where longer retention is
          required by law (such as financial transaction records for tax compliance). Records of
          staff actions on your account and counts of your AI imports are kept without any of your
          content.
        </li>
        <li>
          <strong>Security:</strong> We implement industry-standard technical and organizational
          measures to protect your data, including HTTPS/TLS encryption in transit, encryption at
          rest, hashed passwords, scoped sign-in tokens, and security keys for staff access.
        </li>
      </ul>

      <h2>9. Your privacy rights</h2>
      <h3>A. European Union / EEA and UK residents (GDPR)</h3>
      <p>If you are located in the EEA or UK, you have the right to:</p>
      <ol>
        <li>
          <strong>Access</strong> a copy of the personal data we hold about you.
        </li>
        <li>
          <strong>Rectify</strong> inaccurate or incomplete personal data.
        </li>
        <li>
          <strong>Erase</strong> your personal data (&ldquo;right to be forgotten&rdquo;).
        </li>
        <li>
          <strong>Restrict or object</strong> to processing based on legitimate interests.
        </li>
        <li>
          <strong>Data portability:</strong> request an export of your recipes and account data in a
          structured, machine-readable format.
        </li>
        <li>
          <strong>Withdraw consent</strong> at any time where processing relies on consent, without
          affecting prior lawful processing.
        </li>
        <li>
          <strong>Lodge a complaint</strong> with your local Data Protection Authority (DPA).
        </li>
      </ol>
      <h3>B. United States residents (California and state privacy laws)</h3>
      <p>
        Depending on your state of residence (including California, Virginia, Colorado, Connecticut,
        Texas, Oregon, Washington, and other states with comprehensive privacy laws), you may have
        the right to:
      </p>
      <ul>
        <li>
          <strong>Confirm and access</strong> whether we process your personal data and obtain a
          copy of it.
        </li>
        <li>
          <strong>Correct</strong> inaccuracies in your personal data.
        </li>
        <li>
          <strong>Delete</strong> personal data collected from you.
        </li>
        <li>
          <strong>Data portability:</strong> obtain a portable copy of your personal data.
        </li>
        <li>
          <strong>Opt out</strong> of targeted advertising, profiling in furtherance of decisions
          that produce legal or similarly significant effects, or the sale of personal data (Fennl
          does not sell personal data or run targeted ads).
        </li>
        <li>
          <strong>Non-discrimination:</strong> exercise your privacy rights without facing
          discriminatory treatment or degraded service.
        </li>
        <li>
          <strong>Appeal:</strong> if we deny your privacy request, you may appeal our decision by
          replying to our response with &ldquo;Privacy Appeal&rdquo; in the subject line.
        </li>
      </ul>
      <p>
        <strong>How to exercise your rights:</strong> Send your request to {mail} from the email
        address associated with your account, or use Settings › Export your data and Settings ›
        Account › Delete account inside Fennl. We will respond within 30 days for GDPR requests and
        45 days for U.S. state privacy requests.
      </p>

      <h2>10. Changes to this privacy policy</h2>
      <p>
        We may update this Privacy Policy from time to time to reflect changes in our features,
        subprocessors, or legal obligations. When we make material changes, we will update the
        &ldquo;Last updated&rdquo; date at the top of this policy and notify you by email or an
        in-app notice before the changes take effect.
      </p>
      <p>
        See also the <Link href={TERMS_PATH}>terms of service</Link>.
      </p>
    </article>
  );
}
