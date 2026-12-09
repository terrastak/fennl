import { AuthHeader } from "../auth/AuthLayout";
import { Link } from "../router";
import { LEGAL, PRIVACY_PATH } from "./legal";
import styles from "./legal.module.css";

// /terms (H2, owner's choices 2026-12-09, `spec.md` H2): Fennl's terms of service, in plain
// English, the short version first. Paid plans get their own section with billing (Stage I).
// Not a lawyer's work: a lawyer looks it over before the public launch.

const mail = <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>;

export function TermsPage() {
  return (
    <article className={styles.page}>
      <AuthHeader title="Terms of service">
        <p className={styles.updated}>Last updated {LEGAL.updated}</p>
      </AuthHeader>

      <section className={styles.short} aria-labelledby="terms-short">
        <h2 id="terms-short">The short version</h2>
        <ul>
          <li>
            Fennl is a recipe box for you and your family, run by {LEGAL.company} in {LEGAL.place}.
          </li>
          <li>Your recipes and photos are yours. We only keep them to run Fennl for you.</li>
          <li>Use Fennl for your recipes, and keep it legal.</li>
          <li>Fennl is in beta: it&rsquo;s changing, and it&rsquo;s provided as it is.</li>
          <li>You can always download your recipes, and delete your account at any time.</li>
        </ul>
      </section>

      <h2>Agreeing to these terms</h2>
      <p>
        By creating an account or using Fennl, you agree to these terms and to our{" "}
        <Link href={PRIVACY_PATH}>privacy policy</Link>. You must be 13 or older (16 in Europe and
        the UK).
      </p>

      <h2>Your account</h2>
      <p>
        An account is for one person. Keep your password to yourself, and tell us at {mail} if you
        think someone else has used your account. You&rsquo;re responsible for what&rsquo;s done
        with it.
      </p>

      <h2>Your recipes are yours</h2>
      <p>
        You keep ownership of everything you add to Fennl. You give {LEGAL.company} permission only
        to store, copy and process it, and show it to you and the people you share it with, so that
        Fennl works. That includes sending it to the companies listed in the privacy policy. The
        permission ends when you delete it, apart from copies in our nightly backups until they
        expire.
      </p>
      <p>
        Recipes you import from websites, books or other apps may belong to someone else. Fennl
        keeps them for your own use and your family&rsquo;s. Don&rsquo;t use Fennl to publish or
        sell other people&rsquo;s recipes.
      </p>

      <h2>Families</h2>
      <p>
        Everyone in a family sees, and can change, all of the family&rsquo;s recipes. Anyone can
        leave a family; when someone leaves, they keep only the recipes they added.
      </p>

      <h2>Using Fennl fairly</h2>
      <ul>
        <li>
          Don&rsquo;t upload anything illegal. We remove child sexual abuse material and report it
          to the authorities. Photos are for your recipes.
        </li>
        <li>
          Don&rsquo;t try to break, overload or get around Fennl&rsquo;s limits or security, or to
          get into accounts that aren&rsquo;t yours.
        </li>
        <li>Don&rsquo;t use automated tools to copy or overload Fennl.</li>
      </ul>
      <p>
        We may use automated tools to find illegal content. We may remove content, or suspend or
        close an account, that breaks these rules. We&rsquo;ll tell you why, unless the law or an
        investigation prevents it, and you can still download your recipes, except illegal content.
      </p>

      <h2>Plans and limits</h2>
      <p>
        The Free plan has limits, such as 100 recipes, one device and no photos. Each plan&rsquo;s
        limits are shown in Settings › Plan and usage, and may change.
      </p>
      <p>
        During the beta, Premium comes free with invite codes, for as long as the code says, and may
        end. If your Premium ends and you have more than Free allows, nothing is deleted: you can
        still read, change and download everything, but can&rsquo;t add more until you&rsquo;re
        within Free&rsquo;s limits. Your photos stay viewable and downloadable for 90 days, with
        reminder emails, and are then deleted.
      </p>
      <p>Before any paid plan is offered, these terms will say how it works.</p>

      <h2>Trash</h2>
      <p>Recipes you delete stay in Trash for 30 days, then are deleted for good.</p>

      <h2>Leaving Fennl</h2>
      <p>
        You can delete your account at any time in Settings › Account. The privacy policy says what
        is deleted, and when.
      </p>

      <h2>The beta, as it is</h2>
      <p>
        Fennl is in beta. Features change, and things sometimes break. Fennl is provided &ldquo;as
        it is&rdquo;, without promises that it will always be available or free of mistakes. We copy
        your recipes every night, but we suggest you also download them from time to time (Settings
        › Export your data).
      </p>

      <h2>Limits on our responsibility</h2>
      <p>
        As far as the law allows, {LEGAL.company} isn&rsquo;t responsible for indirect losses, and
        our total responsibility to you is limited to what you paid us in the 12 months before the
        claim. Nothing in these terms limits a responsibility the law doesn&rsquo;t allow to be
        limited, or takes away your rights as a consumer.
      </p>

      <h2>Changes</h2>
      <p>
        We email you 30 days before a big change to these terms takes effect. Smaller changes update
        the date at the top.
      </p>

      <h2>The law</h2>
      <p>
        These terms are governed by the laws of South Carolina, USA, and disputes go to its courts.
        If you live in Europe or the UK, you keep the protections your own country&rsquo;s law gives
        you.
      </p>

      <h2>Contact</h2>
      <p>
        {LEGAL.company}, {LEGAL.place}. {mail}.
      </p>
    </article>
  );
}
