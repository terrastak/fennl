import { useUsage } from "../limits/useLimits";
import { usePointer } from "../recipes/usePointer";
import { formatBytes } from "../pages/plan";
import { DOWNLOAD, RowIcon } from "../pages/SettingsRow";
import styles from "./export.module.css";

const FOLDER = "M3 7h6l2 2h10v10H3z";
const FILE = "M7 3h7l4 4v14H7zM14 3v4h4";

/** Today's date as the file's name has it (worker/export/), "2026-12-02". */
function today(): string {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/**
 * Settings › Export your data (phase C10; U37, owner's choices 2026-12-02): the whole library as
 * a .zip, from the server (worker/export/), open to every account whatever the plan, since
 * recipes are never held hostage. What's inside is shown as a small list, so people know what
 * they'll get: web pages that open in any browser (checked on a real export, unzipped and opened
 * with the internet off), the photos, and the data file. Photos (phase D3) can be left out.
 */
export function ExportSection() {
  const photos = useUsage()?.photos;
  const withPhotos = photos !== undefined && photos.count > 0;
  // Under the part's title on a computer; under the page's own title on a phone.
  const Title = usePointer() ? "h3" : "h2";
  return (
    <div className={styles.card}>
      <ul className={styles.tree} aria-label="What’s in the file">
        <li>
          <RowIcon path={FOLDER} className={styles.treeIcon} />
          <b>fennl-recipes-{today()}.zip</b>
        </li>
        <li className={styles.inside}>
          <RowIcon path={FILE} className={styles.treeIcon} />
          <b>index.html</b>
          <span>Start here: every recipe, listed</span>
        </li>
        <li className={styles.inside}>
          <RowIcon path={FOLDER} className={styles.treeIcon} />
          <b>recipes</b>
          <span>A page for each recipe</span>
        </li>
        {withPhotos ? (
          <li className={styles.inside}>
            <RowIcon path={FOLDER} className={styles.treeIcon} />
            <b>photos</b>
            <span>Your photos</span>
          </li>
        ) : null}
        <li className={styles.inside}>
          <RowIcon path={FILE} className={styles.treeIcon} />
          <b>fennl-recipes.json</b>
          <span>For moving to another app</span>
        </li>
      </ul>
      <div className={styles.words}>
        <Title className={styles.title}>A copy of every recipe, yours to keep</Title>
        <p>
          One .zip file. Unzip it and open index.html: every recipe is a web page that opens in any
          web browser, even without internet{withPhotos ? ", with its photos" : ""}.
        </p>
        <p>Recipes in Trash aren&rsquo;t included.</p>
        <div className={styles.actions}>
          <a href="/api/export" download className={styles.main}>
            <RowIcon path={DOWNLOAD} className={styles.icon} />
            {withPhotos ? "Export with photos" : "Export"}
          </a>
          {withPhotos ? (
            <a href="/api/export?photos=0" download className={styles.quiet}>
              Without photos
            </a>
          ) : null}
        </div>
        {withPhotos ? (
          <p className={styles.note}>Your photos add {formatBytes(photos.bytes)}.</p>
        ) : null}
      </div>
    </div>
  );
}
