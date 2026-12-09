import { AuthHeader } from "../auth/AuthLayout";
import { Link } from "../router";
import { LEGAL, TERMS_PATH } from "./legal";
import styles from "./legal.module.css";

// /privacy (H2, owner's choices 2026-12-09, `spec.md` H2): Fennl's privacy policy, in plain
// English, the short version first. The same rights for everyone, with the European and UK
// wording included. Not a lawyer's work: a lawyer looks it over before the public launch.

const mail = <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>;

export function PrivacyPage() {
  return (
    <article className={styles.page}>
      <AuthHeader title="Privacy policy">
        <p className={styles.updated}>Last updated {LEGAL.updated}</p>
      </AuthHeader>

      <section className={styles.short} aria-labelledby="privacy-short">
        <h2 id="privacy-short">The short version</h2>
        <ul>
          <li>
            Fennl is a recipe box run by {LEGAL.company} in {LEGAL.place}.
          </li>
          <li>
            Your recipes and photos are stored in your account, so they&rsquo;re on every device.
            Your browser keeps a temporary copy for speed.
          </li>
          <li>We use what you give us only to run Fennl. No ads, and we never sell or share it.</li>
          <li>Your recipes and photos are never used to train AI.</li>
          <li>
            When you ask Fennl to read a photo, PDF or document, or a web page without recipe data,
            it&rsquo;s sent to an AI company to read, which deletes it within 30 days.
          </li>
          <li>You can download everything, change it, or delete your account at any time.</li>
          <li>Questions: {mail}.</li>
        </ul>
      </section>

      <h2>Who we are</h2>
      <p>
        Fennl is run by {LEGAL.company}, {LEGAL.place} (&ldquo;Fennl&rdquo;, &ldquo;we&rdquo;).
        We&rsquo;re responsible for the information described here. You can reach us at {mail}.
      </p>

      <h2>What we keep, and why</h2>
      <h3>Your account</h3>
      <p>
        Your name, email address and password, which we keep only as a scrambled code we can&rsquo;t
        read back, or your Google or Apple sign-in instead. And your settings, such as your colours
        and units, so they follow you to every device.
      </p>
      <h3>Your recipes</h3>
      <p>
        Everything you add or import: recipes, categories, notes, stars, the days you made
        something, photos and unfinished drafts. If you start or join a family, its members see your
        recipes and you see theirs.
      </p>
      <h3>Your devices and sign-ins</h3>
      <p>
        Each browser you use Fennl in (by its name, such as &ldquo;Chrome on Mac&rdquo;) and when it
        was last used, so you can see and sign out your devices. When you sign in, the address of
        your connection (IP address) and your browser, and when a password was entered wrongly, to
        keep your account safe.
      </p>
      <h3>Emails we send you</h3>
      <p>
        What we sent, whether it arrived, and a copy of it (with any link that signs you in taken
        out), so we can help when an email goes missing.
      </p>
      <h3>Things you send us</h3>
      <p>
        Feedback you send from Fennl, with the page you were on, Fennl&rsquo;s version and your
        device, so we can answer it. And files you choose to send us because Fennl couldn&rsquo;t
        read them, so we can add that kind of file.
      </p>
      <h3>When something goes wrong</h3>
      <p>
        If Fennl hits an error, a report of what failed and on which page (never your recipes), so
        we can fix it.
      </p>
      <h3>How Fennl is used</h3>
      <p>
        Daily totals only: how many people used Fennl, and how often features such as search or cook
        mode were used. Never who.
      </p>
      <h3>Words Fennl couldn&rsquo;t read</h3>
      <p>
        When Fennl can&rsquo;t understand part of a line in a recipe, that part with up to three
        words either side, with nothing to say whose recipe it came from, so we can teach Fennl to
        read it.
      </p>
      <h3>Fennl&rsquo;s browser extension</h3>
      <p>
        Only the pages and links you send it, and those recipes&rsquo; photos. For recipes you
        import from another recipe app, Fennl may fetch a sharper copy of a recipe&rsquo;s photo
        from the website it came from, through Fennl or your browser&rsquo;s extension.
      </p>

      <h2>How long we keep it</h2>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">What</th>
            <th scope="col">How long</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Your account, recipes and photos</td>
            <td>Until you delete them, or your account</td>
          </tr>
          <tr>
            <td>Recipes in Trash</td>
            <td>30 days</td>
          </tr>
          <tr>
            <td>Nightly copies of your recipes, to restore them if something goes wrong</td>
            <td>30 days, and one a month for 12 months</td>
          </tr>
          <tr>
            <td>
              Sign-in records, emails and their copies, and records of plan limits reached and
              imports that failed
            </td>
            <td>90 days</td>
          </tr>
          <tr>
            <td>Error reports</td>
            <td>90 days</td>
          </tr>
          <tr>
            <td>Words Fennl couldn&rsquo;t read</td>
            <td>1 year</td>
          </tr>
          <tr>
            <td>Files you sent because Fennl couldn&rsquo;t read them</td>
            <td>Until we delete them; ask us and we will</td>
          </tr>
          <tr>
            <td>Accounts whose email address was never confirmed</td>
            <td>24 hours</td>
          </tr>
        </tbody>
      </table>

      <h2>Who else handles your information</h2>
      <p>We use a few companies to run Fennl. Each gets only what its job needs:</p>
      <ul>
        <li>
          <strong>Cloudflare</strong> runs Fennl and stores your account, recipes and photos.
        </li>
        <li>
          <strong>Resend</strong> sends Fennl&rsquo;s emails.
        </li>
        <li>
          <strong>Anthropic</strong> reads photos, PDFs, documents and web pages without recipe data
          when you import them, and looks at small copies of a recipe&rsquo;s photos to put them in
          order. Anthropic doesn&rsquo;t use them to train its AI, and deletes them within 30 days
          (or up to 2 years if its safety checks flag them).
        </li>
        <li>
          <strong>Google and Apple</strong>, only if you sign in with them. They tell us your name
          and email address.
        </li>
        <li>
          <strong>Your browser&rsquo;s maker:</strong> timer alerts for a locked phone pass,
          encrypted, through Apple&rsquo;s, Google&rsquo;s, Mozilla&rsquo;s or Microsoft&rsquo;s
          notification service.
        </li>
        <li>
          <strong>Recipe websites:</strong> when you import a recipe from a website, its photos are
          fetched from that site.
        </li>
      </ul>
      <p>
        Fennl&rsquo;s staff may look at an account to help with a problem or to investigate abuse,
        and every time is recorded. We disclose information when the law requires it, including
        reporting child sexual abuse material to the National Center for Missing &amp; Exploited
        Children.
      </p>

      <h2>What we never do</h2>
      <ul>
        <li>Sell your information, or share it for advertising.</li>
        <li>Show ads, or follow you around other websites.</li>
        <li>Use your recipes or photos to train AI.</li>
      </ul>

      <h2>Cookies and your browser&rsquo;s storage</h2>
      <p>
        Fennl uses only the cookies it needs to keep you signed in, and your browser&rsquo;s storage
        for the temporary copy of your recipes. There are no tracking or advertising cookies, so
        there&rsquo;s nothing to accept.
      </p>

      <h2>Your rights</h2>
      <p>Everyone gets the same rights, wherever they live:</p>
      <ul>
        <li>
          <strong>See and download</strong> your information: Settings › Export your data downloads
          all your recipes and photos.
        </li>
        <li>
          <strong>Correct</strong> it: change anything in Fennl, or ask us.
        </li>
        <li>
          <strong>Delete</strong> it: in Settings › Account, choose Delete account. Your account
          closes at once and is deleted 7 days later; signing in during those 7 days cancels it. Its
          nightly copies are deleted with it, and the database&rsquo;s own 30-day undo history
          clears within 30 days. Our record of staff actions on your account, and the count and cost
          of your AI imports, are kept without any of your content.
        </li>
        <li>
          <strong>Ask or object:</strong> email {mail} about anything here. We answer within 30
          days.
        </li>
      </ul>
      <p>
        If you live in Europe or the UK: we use your information to provide the service you asked
        for, to keep it safe and working (our legitimate interests, such as sign-in records and
        error reports), and where the law requires. You can complain to your data protection
        authority.
      </p>

      <h2>Where your information is kept</h2>
      <p>
        Our providers keep your information in data centres that may be outside your country,
        including the United States, under the safeguards their data agreements provide.
      </p>

      <h2>Children</h2>
      <p>
        You must be 13 or older to use Fennl (16 in Europe and the UK). If we learn an account
        belongs to someone younger, we delete it.
      </p>

      <h2>Keeping it safe</h2>
      <p>
        Connections to Fennl are encrypted, passwords are kept only as scrambled codes, staff access
        needs a security key and is recorded, and your recipes are copied every night.
      </p>

      <h2>Changes</h2>
      <p>
        We email you 30 days before a big change to this policy takes effect. Smaller changes update
        the date at the top.
      </p>

      <h2>Contact</h2>
      <p>
        {LEGAL.company}, {LEGAL.place}. {mail}. See also the <Link href={TERMS_PATH}>terms</Link>.
      </p>
    </article>
  );
}
