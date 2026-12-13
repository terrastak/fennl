import { AuthHeader } from "../auth/AuthLayout";
import { Link } from "../router";
import { LEGAL, PRIVACY_PATH } from "./legal";
import styles from "./legal.module.css";

// /terms (H2): the owner's own terms (2026-12-10, from their document), in Fennl's page style,
// with what Fennl actually does put right (families in place of recipe sharing and email, every
// kind of AI import, deleting an account) and the additions the owner agreed (plans and limits,
// the beta, recipes never held hostage, illegal content, changes, calculations, one person per
// account), and the closing clauses in the owner's own words (section 10, 2026-12-10). Still open
// for the owner (`spec.md` H2): a DMCA agent and Europe's right to cancel. Not a lawyer's work: a lawyer looks it over before the public launch.

const support = <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>;

export function TermsPage() {
  return (
    <article className={styles.page}>
      <AuthHeader title="Terms of service">
        <p className={styles.updated}>
          Effective {LEGAL.effective} · Last updated {LEGAL.updated}
        </p>
      </AuthHeader>

      <p>
        These Terms of Service (&ldquo;Terms&rdquo;) govern your access to and use of the Fennl web
        application, browser extension, and related services (collectively, the
        &ldquo;Service&rdquo;) operated by {LEGAL.company}, a South Carolina limited liability
        company (&ldquo;we,&rdquo; &ldquo;our,&rdquo; or &ldquo;us&rdquo;). By creating an account
        or using the Service, you agree to these Terms and to our{" "}
        <Link href={PRIVACY_PATH}>Privacy Policy</Link>.
      </p>

      <h2>1. Eligibility and account registration</h2>
      <ul>
        <li>
          You must be at least 13 years old (or 16 years old if you reside in the European Economic
          Area or United Kingdom) to use Fennl.
        </li>
        <li>
          You may register using an email address and password, or via supported third-party
          authentication providers (Sign in with Google or Sign in with Apple).
        </li>
        <li>
          An account is for one person. To share recipes with others, start or join a family (see
          section 3).
        </li>
        <li>
          You are responsible for safeguarding your account credentials and for all activity that
          occurs under your account. Your chosen profile display name does not need to be your legal
          name, provided it does not impersonate another person or violate applicable laws.
        </li>
      </ul>

      <h2>2. User content and recipe importing</h2>
      <ul>
        <li>
          <strong>Your ownership:</strong> You retain all ownership rights to the original recipes,
          notes, and photos you create and upload to Fennl (&ldquo;User Content&rdquo;).
        </li>
        <li>
          <strong>License to operate the Service:</strong> You grant {LEGAL.company} a limited,
          non-exclusive, worldwide, royalty-free license to host, store, parse, display, and
          transmit your User Content solely as necessary to operate, back up, and provide the
          Service to you and to the members of your family.
        </li>
        <li>
          <strong>Imported recipes:</strong> Fennl lets you import and structure recipes from
          webpages (including through the Fennl browser extension), files, photos, and other recipe
          apps at your explicit direction. You represent and warrant that you have the right to
          import and store any content you submit, and that your use complies with copyright law
          (including personal-use exceptions where applicable) and the terms of third-party
          websites. Imported recipes are for your own use and your family&rsquo;s. Fennl acts solely
          as a user-directed personal storage and formatting tool and does not endorse or claim
          ownership over third-party recipes.
        </li>
        <li>
          <strong>AI-generated output disclaimer:</strong> Fennl uses artificial intelligence
          (Anthropic) to read and structure imported webpages, photos, PDFs, and documents. AI
          extraction may occasionally misread measurements, ingredients, temperatures, or allergen
          warnings. Always verify ingredients, cooking temperatures, and allergen information
          against the original source before preparing food.
        </li>
        <li>
          <strong>Calculations are estimates:</strong> Scaled amounts, converted units, and
          suggested pan sizes and bake times are calculations made by Fennl. Check them before you
          cook.
        </li>
      </ul>

      <h2>3. Families and acceptable use</h2>
      <ul>
        <li>
          Recipes are private to your account by default. If you start or join a family (up to 4
          people), everyone in it can see and change all of the family&rsquo;s recipes, along with
          your chosen display name, notes, and ratings. When someone leaves a family, they keep only
          the recipes they added.
        </li>
        <li>You agree not to:</li>
      </ul>
      <ul className={styles.nested}>
        <li>
          Use the Service or browser extension to scrape, bulk-harvest, or systematically copy
          content from third-party websites for commercial redistribution.
        </li>
        <li>
          Upload unlawful, infringing, defamatory, or malicious content, or attempt to
          reverse-engineer, disrupt, or overload Fennl&rsquo;s infrastructure or get around its
          limits.
        </li>
        <li>
          Upload anything illegal. Photos are for your recipes. We remove child sexual abuse
          material and report it to the authorities.
        </li>
      </ul>

      <h2>4. Plans, limits and billing</h2>
      <ul>
        <li>
          <strong>Plan limits:</strong> The Free plan has limits, such as 100 recipes, one device,
          and no photos. Each plan&rsquo;s limits are shown in Settings › Plan and usage, and may
          change.
        </li>
        <li>
          <strong>The beta:</strong> During the beta, Premium is free with an invite code, for as
          long as the code says, and may end.
        </li>
        <li>
          <strong>When Premium ends:</strong> Your recipes aren&rsquo;t deleted. You can still read,
          change, and download them, but you can&rsquo;t add more until you&rsquo;re within the Free
          plan&rsquo;s limits. Your photos stay viewable and downloadable for 90 days, with reminder
          emails, and are then deleted.
        </li>
        <li>
          <strong>Trash:</strong> Recipes you delete stay in Trash for 30 days, then are deleted for
          good.
        </li>
        <li>
          <strong>Paid plans:</strong> Certain features of Fennl may require a paid subscription.
          All payments are processed securely by Stripe.
        </li>
        <li>
          <strong>Auto-renewal and cancellation:</strong> Subscriptions automatically renew at the
          end of each billing cycle unless you cancel prior to the renewal date through your account
          settings or billing portal. Upon cancellation, you retain access to paid features until
          the end of your current paid billing period.
        </li>
        <li>
          <strong>Refunds and price changes:</strong> Except where required by applicable consumer
          protection law, subscription fees are non-refundable once a billing period has begun. We
          will provide at least 30 days&rsquo; advance notice before any subscription price increase
          takes effect.
        </li>
      </ul>

      <h2>5. Intellectual property and DMCA takedowns</h2>
      <ul>
        <li>
          The Fennl name, logo, software, user interface, and browser extension code are the
          property of {LEGAL.company} and are protected by intellectual property laws.
        </li>
        <li>
          If you believe content stored via Fennl infringes your copyright, please send a notice
          compliant with the Digital Millennium Copyright Act (17 U.S.C. § 512) to {support} with
          the subject line &ldquo;DMCA Takedown Notice,&rdquo; identifying the copyrighted work, the
          allegedly infringing material, and your contact details.
        </li>
      </ul>

      <h2>6. Disclaimers and limitation of liability</h2>
      <ul>
        <li>
          <strong>As-is service:</strong> Fennl is in beta: features change, and things sometimes
          break. THE SERVICE IS PROVIDED &ldquo;AS IS&rdquo; AND &ldquo;AS AVAILABLE&rdquo; WITHOUT
          WARRANTIES OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING IMPLIED WARRANTIES OF
          MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, OR NON-INFRINGEMENT. We copy your
          recipes every night, but we suggest you also download them from time to time (Settings ›
          Export your data).
        </li>
        <li>
          <strong>Food safety:</strong> {LEGAL.company} is not responsible for culinary outcomes,
          foodborne illness, allergic reactions, or nutritional accuracy resulting from recipes
          stored, imported, or shared through the Service.
        </li>
        <li>
          <strong>Liability cap:</strong> TO THE MAXIMUM EXTENT PERMITTED BY LAW, TERRASTAK
          LLC&rsquo;S TOTAL LIABILITY ARISING OUT OF OR RELATING TO THE SERVICE SHALL NOT EXCEED THE
          GREATER OF (A) THE AMOUNT YOU PAID TO TERRASTAK LLC IN THE TWELVE (12) MONTHS PRECEDING
          THE CLAIM, OR (B) ONE HUNDRED U.S. DOLLARS ($100).
        </li>
      </ul>

      <h2>7. Termination</h2>
      <ul>
        <li>
          You may delete your account at any time in Settings › Account, or by contacting us. It is
          deleted 7 days later; signing in before then cancels it.
        </li>
        <li>
          We reserve the right to remove content, or suspend or terminate accounts, that violate
          these Terms or pose a security or legal risk to the Service. We will tell you why, unless
          the law or an investigation prevents it, and you can still download your recipes, except
          illegal content.
        </li>
      </ul>

      <h2>8. Changes to these Terms</h2>
      <p>
        We may update these Terms from time to time. When we make material changes, we will email
        you at least 30 days before they take effect. Smaller changes update the &ldquo;Last
        updated&rdquo; date at the top.
      </p>

      <h2>9. Governing law and disputes</h2>
      <p>
        These Terms are governed by the laws of the State of South Carolina, USA, without regard to
        conflict-of-law principles (except where mandatory consumer laws in your jurisdiction of
        residence apply). Any legal action arising under these Terms shall be brought exclusively in
        the state or federal courts located in South Carolina.
      </p>

      <h2>10. General</h2>
      <ul>
        <li>
          <strong>Your responsibility for your content:</strong> To the extent permitted by law, you
          agree to defend, indemnify, and hold {LEGAL.company} harmless from any claims, damages,
          losses, or costs (including reasonable legal fees) arising from content you upload,
          import, or share, or from your breach of these Terms. This does not apply where the claim
          was caused by {LEGAL.company}&rsquo;s own fault.
        </li>
        <li>
          <strong>If part of these Terms is invalid:</strong> If a court finds any part of these
          Terms unenforceable, that part will be limited or removed only as much as needed, and the
          rest of these Terms stays in effect.
        </li>
        <li>
          <strong>The whole agreement:</strong> These Terms and our{" "}
          <Link href={PRIVACY_PATH}>Privacy Policy</Link> are the entire agreement between you and{" "}
          {LEGAL.company} about the Service, and they replace any earlier understandings about it.
        </li>
        <li>
          <strong>No waiver:</strong> If we don&rsquo;t enforce part of these Terms at some point,
          we can still enforce it later.
        </li>
        <li>
          <strong>Transfer:</strong> You may not transfer your account or these Terms to anyone
          else. We may transfer these Terms if Fennl is sold, restructured, or merged. If that
          happens, your rights under these Terms and our Privacy Policy stay the same, and
          we&rsquo;ll notify you.
        </li>
      </ul>

      <h2>11. Contact information</h2>
      <p>
        {LEGAL.company}
        {LEGAL.mailingAddress ? (
          <>
            <br />
            {LEGAL.mailingAddress}
          </>
        ) : null}
        <br />
        Email: {support}
      </p>
    </article>
  );
}
