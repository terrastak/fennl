import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { showIngredient, type UnitSystem } from "../../shared/scale";
import {
  SCHEME_PREVIEW,
  type ColorMode,
  type ColorScheme,
  type TextSize,
} from "../../shared/appearance";
import { useAppearance } from "../appearance/appearance";
import { SignedInSection } from "../account/SignedInSection";
import { saveAccountScheme } from "../appearance/accountScheme";
import { ExportSection } from "../export/ExportSection";
import { useFamily } from "../family/family";
import { FamilyPart } from "../family/FamilyPart";
import { showsFamilyTab } from "../../shared/family";
import { usePath } from "../navigation";
import { useHideNutrition } from "../recipes/nutritionSetting";
import { useListViewDefaults } from "../recipes/listView";
import type { ListView } from "../../shared/listView";
import { useSharperPhotos } from "../photos/sharperPhotoSetting";
import { useExtensionAi } from "../extension/extensionAi";
import type { ExtensionAi } from "../../shared/extension";
import recipeStyles from "../recipes/recipes.module.css";
import { ShownText } from "../recipes/ScaleControls";
import { useUnits } from "../recipes/units";
import { usePointer } from "../recipes/usePointer";
import { Link } from "../router";
import { AccountPart, PlanPart } from "./AccountParts";
import acc from "./AccountPage.module.css";
import { PageHeader } from "./PageHeader";
import {
  GAP_BEFORE,
  partOf,
  partPath,
  SETTINGS_PARTS,
  SETTINGS_PATH,
  type SettingsPart,
} from "./settingsParts";
import { CHECK, CHEVRON, DOWNLOAD, RowIcon, SettingsBox, SettingsRow } from "./SettingsRow";
import styles from "./SettingsPage.module.css";

const SCHEMES: { value: ColorScheme; name: string; description: string }[] = [
  { value: "harbor", name: "Harbor", description: "Navy with a coral accent, on warm paper" },
  { value: "heirloom", name: "Heirloom", description: "Olive and berry, on warm linen" },
];

const MODES: { value: ColorMode; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Match my device" },
];

/** Each size's "A": big cards on a phone, a smaller "A" in a small switch on a laptop (U23). */
const TEXT_SIZES: { value: TextSize; label: string; sample: string; laptop: string }[] = [
  { value: "standard", label: "Standard", sample: "1rem", laptop: "0.6875rem" },
  { value: "large", label: "Large", sample: "1.25rem", laptop: "0.8125rem" },
  { value: "larger", label: "Larger", sample: "1.5rem", laptop: "0.9375rem" },
  { value: "largest", label: "Largest", sample: "1.8rem", laptop: "1.0625rem" },
];

interface SettingProps {
  name: string;
  /** The explanation under the name. */
  help: ReactNode;
  /** A laptop's explanation, where it says more ("Saved to your account."). */
  laptopHelp?: ReactNode;
  /** A tall control: on a laptop, it lines up with the name rather than the middle. */
  top?: boolean;
  children: ReactNode;
}

/**
 * One group of choices: a heading with the choices under it on a phone, a row of the section's
 * box on a laptop (U23).
 */
function Setting({ name, help, laptopHelp, top, children }: SettingProps) {
  if (usePointer()) {
    return (
      <SettingsRow name={name} help={laptopHelp ?? help} top={top} group>
        {children}
      </SettingsRow>
    );
  }
  return (
    <fieldset className={styles.fieldset}>
      <legend>{name}</legend>
      {help}
      {children}
    </fieldset>
  );
}

export function SettingsPage() {
  const path = usePath().replace(/\/+$/, "") || SETTINGS_PATH;
  const laptop = usePointer();
  const part = partOf(path);
  if (laptop) {
    // On a computer: the list beside the part, Appearance until another is chosen.
    const shown = part ?? "appearance";
    return (
      <div className={`${styles.page} ${styles.partsPage} ${acc.page}`}>
        <PageHeader title="Settings" note="make it feel like home" />
        <div className={styles.parts}>
          <PartsList current={shown} />
          <section className={styles.part} aria-labelledby="part-title">
            <h2 id="part-title" className={styles.partTitle}>
              {titleOf(shown)}
            </h2>
            <Part part={shown} />
          </section>
        </div>
      </div>
    );
  }
  // On a phone: the list, and each part on its own with a way back.
  if (!part) {
    return (
      <div className={styles.page}>
        <PageHeader title="Settings" note="make it feel like home" />
        <PartsList current={null} />
      </div>
    );
  }
  return (
    <div className={styles.page}>
      <Link href={SETTINGS_PATH} className={recipeStyles.back}>
        ← Settings
      </Link>
      <PageHeader title={titleOf(part)} />
      <Part part={part} />
    </div>
  );
}

const titleOf = (part: SettingsPart): string =>
  SETTINGS_PARTS.find((p) => p.key === part)?.title ?? "Settings";

/** Each part's small picture in the list. */
const PART_ICONS: Record<SettingsPart, string> = {
  appearance:
    "M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.6-1-2.6 0-.9.7-1.6 1.7-1.6H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3zM7.5 12.5h.01M9.5 8h.01M14.5 8h.01",
  recipes:
    "M5 4.5h10.5A2.5 2.5 0 0 1 18 7v12.5H7.5A2.5 2.5 0 0 1 5 17zM5 17a2.5 2.5 0 0 1 2.5-2.5H18M9 8.5h5",
  account: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0",
  plan: "M4 19v-8M10 19V5M16 19v-6M2 19h20",
  family:
    "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18.5 14.5A6.5 6.5 0 0 1 21.5 20",
  devices: "M4 6h16v10H4zM2 19h20M9 16v3",
  export: DOWNLOAD,
};

/** Settings' own list: beside the part on a computer, the whole page on a phone. */
function PartsList({ current }: { current: SettingsPart | null }) {
  // The Family tab only for those who can use it (G1, owner's choice 2026-12-09).
  const family = showsFamilyTab(useFamily().view);
  return (
    <nav aria-label="Settings" className={styles.partsList}>
      <ul>
        {SETTINGS_PARTS.filter((part) => part.key !== "family" || family).map((part) => (
          <li key={part.key} className={GAP_BEFORE.has(part.key) ? styles.partGap : undefined}>
            <Link
              href={partPath(part.key)}
              className={styles.partLink}
              aria-current={part.key === current ? "page" : undefined}
            >
              <RowIcon path={PART_ICONS[part.key]} className={styles.partIcon} />
              <span>{part.title}</span>
              {current === null ? <RowIcon path={CHEVRON} className={styles.partChevron} /> : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Part({ part }: { part: SettingsPart }) {
  switch (part) {
    case "appearance":
      return <AppearancePart />;
    case "recipes":
      return <RecipesPart />;
    case "account":
      return <AccountPart />;
    case "plan":
      return <PlanPart />;
    case "family":
      return <FamilySettings />;
    case "devices":
      return <SignedInSection inPart />;
    case "export":
      return <ExportSection />;
  }
}

/** Settings › Family (G1): nothing for someone who can't use it, who never sees the tab. */
function FamilySettings() {
  const { view, reload } = useFamily();
  if (!view || !showsFamilyTab(view)) return null;
  return <FamilyPart view={view} reload={reload} />;
}

/** Colour scheme, light or dark, and text size. */
function AppearancePart() {
  const [appearance, update] = useAppearance();
  const [schemeSaveFailed, setSchemeSaveFailed] = useState(false);

  const chooseScheme = (scheme: ColorScheme) => {
    update({ scheme });
    setSchemeSaveFailed(false);
    void saveAccountScheme(scheme).then((saved) => setSchemeSaveFailed(!saved));
  };

  return (
    <SettingsBox>
      <Setting
        name="Color scheme"
        top
        help={
          <>
            <p className={styles.help}>Follows you to every device.</p>
            {schemeSaveFailed ? (
              <p role="alert" className={styles.help}>
                Couldn&rsquo;t save this to your account just now. It&rsquo;s used on this device,
                and you can choose it again to retry.
              </p>
            ) : null}
          </>
        }
      >
        <div className={styles.schemes}>
          {SCHEMES.map((scheme) => {
            const p = SCHEME_PREVIEW[scheme.value];
            const chosen = appearance.scheme === scheme.value;
            return (
              <label key={scheme.value} className={styles.schemeCard}>
                <input
                  type="radio"
                  name="scheme"
                  value={scheme.value}
                  checked={chosen}
                  onChange={() => chooseScheme(scheme.value)}
                  className={styles.schemeInput}
                />
                <span
                  className={styles.preview}
                  style={{ background: p.bg, color: p.text }}
                  aria-hidden="true"
                >
                  <span className={styles.previewHand} style={{ color: p.hand }}>
                    Rose
                  </span>
                  <span className={styles.previewTitle}>Lemon Bars</span>
                  {/* The scheme's own accent, as variables so a laptop can show Start
                      cooking as it looks there: accent words with no fill (U23). */}
                  <span
                    className={styles.previewButton}
                    style={
                      {
                        "--preview-accent": p.accent,
                        "--preview-on-accent": p.onAccent,
                      } as CSSProperties
                    }
                  >
                    <svg
                      className={styles.previewIcon}
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      <path d="M7 5v14l11-7z" />
                    </svg>
                    Start cooking
                  </span>
                </span>
                <span className={styles.schemeName}>
                  {scheme.name}
                  {/* On a laptop, the chosen card has a check mark and the other an empty
                      circle, so it isn't shown by the ring's colour alone. */}
                  {chosen ? (
                    <span className={styles.schemeTick}>
                      <RowIcon path={CHECK} className={styles.schemeTickIcon} />
                    </span>
                  ) : (
                    <span className={styles.schemeCircle} />
                  )}
                </span>
                <span className={styles.schemeDescription}>{scheme.description}</span>
              </label>
            );
          })}
        </div>
      </Setting>

      <Setting name="Light or dark" help={<p className={styles.help}>This device only.</p>}>
        <div className={styles.segmented}>
          {MODES.map((mode) => (
            <label key={mode.value} className={styles.segment}>
              <input
                type="radio"
                name="mode"
                value={mode.value}
                checked={appearance.mode === mode.value}
                onChange={() => update({ mode: mode.value })}
              />
              <span>{mode.label}</span>
            </label>
          ))}
        </div>
      </Setting>

      <Setting
        name="Text size"
        help={
          <p className={styles.help}>
            Bigger text helps when you're cooking at arm's length. This device only.
          </p>
        }
        laptopHelp={
          <p className={styles.help}>
            Bigger text helps when you&rsquo;re cooking at arm&rsquo;s length. This device only.
          </p>
        }
      >
        <div className={styles.sizes}>
          {TEXT_SIZES.map((size) => (
            <label key={size.value} className={styles.size}>
              <input
                type="radio"
                name="textSize"
                value={size.value}
                checked={appearance.textSize === size.value}
                onChange={() => update({ textSize: size.value })}
              />
              <span
                className={styles.sizeSample}
                style={{ "--sample": size.sample, "--sample-laptop": size.laptop } as CSSProperties}
              >
                A
              </span>
              <span className={styles.sizeLabel}>{size.label}</span>
            </label>
          ))}
        </div>
      </Setting>
    </SettingsBox>
  );
}

const UNIT_CHOICES: { value: UnitSystem; label: string; short: string }[] = [
  { value: "written", label: "As written", short: "As written" },
  { value: "us", label: "US (cups, ounces, pounds)", short: "US" },
  { value: "metric", label: "Metric (millilitres, grams)", short: "Metric" },
];

/** How recipes read (phases F1 and F4): a sample recipe, units, and nutrition shown or hidden. */
function RecipesPart() {
  const laptop = usePointer();
  const [units, chooseUnits] = useUnits();
  const [hidden, chooseHidden] = useHideNutrition();
  const [views, chooseViews] = useListViewDefaults();
  const [sharper, chooseSharper] = useSharperPhotos();
  const [extensionAi, chooseExtensionAi] = useExtensionAi();
  const [failed, setFailed] = useState(false);
  const nutritionId = useId();
  const sharperId = useId();
  const saved = (ok: boolean) => setFailed(!ok);
  const showNutrition = (
    <input
      id={laptop ? nutritionId : undefined}
      type="checkbox"
      role={laptop ? "switch" : undefined}
      className={laptop ? styles.switchInput : undefined}
      checked={!hidden}
      onChange={(e) => void chooseHidden(!e.target.checked).then(saved)}
    />
  );
  // Sharper photos from the web for recipes imported from Paprika (U44): on unless turned off.
  const sharperPhotos = (
    <input
      id={laptop ? sharperId : undefined}
      type="checkbox"
      role={laptop ? "switch" : undefined}
      className={laptop ? styles.switchInput : undefined}
      checked={sharper}
      onChange={(e) => void chooseSharper(e.target.checked).then(saved)}
    />
  );
  const sharperHelp = (
    <p className={styles.help}>
      For recipes imported from Paprika, Fennl fetches the recipe&rsquo;s original photo and uses it
      when it&rsquo;s the same picture, only sharper.
    </p>
  );
  return (
    <>
      <RecipeSample units={units} nutrition={!hidden} />
      {laptop ? null : (
        <p className={styles.help}>Saved to your account, so they follow you to every device.</p>
      )}
      {failed ? (
        <p role="alert" className={styles.help}>
          Couldn&rsquo;t save this to your account just now. It&rsquo;s used on this device, and you
          can choose it again to retry.
        </p>
      ) : null}
      <SettingsBox>
        <Setting
          name="Units"
          help={
            <p className={styles.help}>
              Recipes show their amounts in these units. The recipe itself never changes.
            </p>
          }
          laptopHelp={
            <p className={styles.help}>
              Amounts are shown in these units; the recipe itself never changes. US is cups, ounces
              and pounds; metric is millilitres and grams.
            </p>
          }
        >
          <div className={styles.segmented}>
            {UNIT_CHOICES.map((choice) => (
              <label key={choice.value} className={styles.segment}>
                <input
                  type="radio"
                  name="units"
                  value={choice.value}
                  checked={units === choice.value}
                  onChange={() => void chooseUnits(choice.value).then(saved)}
                />
                <span>{laptop ? choice.short : choice.label}</span>
              </label>
            ))}
          </div>
        </Setting>
        {laptop ? (
          <SettingsRow
            name="Show nutrition"
            labelFor={nutritionId}
            help={<p className={styles.help}>Hiding it hides it everywhere and deletes nothing.</p>}
          >
            {/* The knob moves and the word says it, so it isn't shown by colour alone. */}
            <span className={styles.switch}>
              <span className={styles.switchWord} aria-hidden="true">
                {hidden ? "Off" : "On"}
              </span>
              {showNutrition}
              <span className={styles.track} aria-hidden="true" />
            </span>
          </SettingsRow>
        ) : (
          <fieldset className={styles.fieldset}>
            <legend>Nutrition</legend>
            <label className={styles.check}>
              {showNutrition}
              <span>Show nutrition</span>
            </label>
            <p className={styles.help}>Hiding it hides it everywhere and deletes nothing.</p>
          </fieldset>
        )}
        {/* How the recipe list starts on a device that hasn't picked with its switch (U43,
            owner's choices 2026-12-05): one for larger screens, one for phones. */}
        <Setting
          name="Recipe list on larger screens"
          help={
            <p className={styles.help}>
              Used on a device until the list&rsquo;s own cards or list switch is used there.
            </p>
          }
        >
          <ViewChoice
            name="list-view-wide"
            value={views.wide}
            onChange={(wide) => void chooseViews({ ...views, wide }).then(saved)}
          />
        </Setting>
        <Setting name="Recipe list on phones" help={null}>
          <ViewChoice
            name="list-view-narrow"
            value={views.narrow}
            onChange={(narrow) => void chooseViews({ ...views, narrow }).then(saved)}
          />
        </Setting>
        {laptop ? (
          <SettingsRow name="Sharper photos" labelFor={sharperId} help={sharperHelp}>
            <span className={styles.switch}>
              <span className={styles.switchWord} aria-hidden="true">
                {sharper ? "On" : "Off"}
              </span>
              {sharperPhotos}
              <span className={styles.track} aria-hidden="true" />
            </span>
          </SettingsRow>
        ) : (
          <fieldset className={styles.fieldset}>
            <legend>Photos</legend>
            <label className={styles.check}>
              {sharperPhotos}
              <span>Sharper photos</span>
            </label>
            {sharperHelp}
          </fieldset>
        )}
        {/* What Fennl's browser button does with a page it can only read with AI (U55 part 5,
            owner's choices 2026-12-09). */}
        <Setting
          name="Pages that need AI"
          help={
            <p className={styles.help}>
              When you click Fennl&rsquo;s button in your browser on a page it can only read with
              AI, which uses one of the month&rsquo;s AI imports.
            </p>
          }
        >
          <div className={styles.segmented}>
            {EXTENSION_AI_WORDS.map(([value, label]) => (
              <label key={value} className={styles.segment}>
                <input
                  type="radio"
                  name="extension-ai"
                  value={value}
                  checked={extensionAi === value}
                  onChange={() => void chooseExtensionAi(value).then(saved)}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </Setting>
      </SettingsBox>
    </>
  );
}

/** The choices for "Pages that need AI" (U55 part 5). */
const EXTENSION_AI_WORDS: [ExtensionAi, string][] = [
  ["ask", "Ask first"],
  ["always", "Always"],
  ["never", "Never"],
];

/** Cards or List, for a default of the recipe list (U43). */
function ViewChoice({
  name,
  value,
  onChange,
}: {
  name: string;
  value: ListView;
  onChange: (view: ListView) => void;
}) {
  return (
    <div className={styles.segmented}>
      {(["cards", "list"] as const).map((view) => (
        <label key={view} className={styles.segment}>
          <input
            type="radio"
            name={name}
            value={view}
            checked={value === view}
            onChange={() => onChange(view)}
          />
          <span>{view === "cards" ? "Cards" : "List"}</span>
        </label>
      ))}
    </div>
  );
}

/** The sample's lines: one in each kind of unit, so every choice shows a change. */
const SAMPLE_LINES = ["1 cup sugar", "8 oz cream cheese", "250 g flour", "2 Tbsp lemon juice"];

/**
 * A small recipe read with the choices below it (U37), so Units shows what it does: amounts
 * Fennl converted are marked as on a recipe's page. Hidden nutrition keeps its space, saying so,
 * so nothing moves.
 */
function RecipeSample({ units, nutrition }: { units: UnitSystem; nutrition: boolean }) {
  return (
    <figure className={styles.sample} aria-label="A sample recipe, read with these settings">
      <div>
        <p className={styles.sampleBy}>Rose</p>
        <p className={styles.sampleTitle}>Lemon Cheesecake Bars</p>
        <ul className={styles.sampleLines}>
          {SAMPLE_LINES.map((text) => (
            <li key={text}>
              <ShownText line={showIngredient(text, { factor: 1, units })} />
            </li>
          ))}
        </ul>
      </div>
      <div className={styles.sampleNutrition} data-hidden={nutrition ? undefined : ""}>
        <p className={styles.sampleNutritionName}>Per bar</p>
        {nutrition ? (
          <p>
            180 calories
            <br />9 g fat
            <br />
            24 g carbs
          </p>
        ) : (
          <p>Nutrition hidden</p>
        )}
      </div>
    </figure>
  );
}
