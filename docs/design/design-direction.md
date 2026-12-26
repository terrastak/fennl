# Fennl design direction

Chosen in phase A4 (2026-10-03) after four mockup directions and several refinement rounds. The mockups live on the owner's private design canvas ("Fennl design directions"). This file records what was chosen, and `app/styles/tokens.css` is where it lives in code.

## The feel

Modern and professional, but warm, because recipes are part of the family. It should never feel like "just another database app". It started from the **Harbor** direction (sidebar layout, warm paper, navy accent) and added a light handwritten touch from the **Heirloom** direction.

## Type

All three fonts are self-hosted (`public/fonts`, `app/styles/fonts.css`, Latin and Latin Extended only): nothing loads from Google, and they work offline in the installed app.

| Role | Typeface | Settings | Used for |
| --- | --- | --- | --- |
| Headings | **Commissioner**, flared | Flair axis `FLAR` 80; weight 540 (just under semibold); italic intros at weight 400 | Logo wordmark, page and recipe titles, section headings, step numbers |
| Everything else | **Instrument Sans** | 400–600 | Body text, labels, buttons, ingredient lists |
| Handwritten touches | **Caveat** | 500, in the scheme's warm "hand" color | People's names, greetings, photo captions, family notes |

Fonts tried and set aside: Fraunces (too serif), Ysabeau Office (too sans), Rosario, Alegreya Sans.

### Handwriting rules

Caveat is a flourish, used only where a person's voice belongs:

- A recipe's source is just the person's name: **June**, **Rose**, **Dad**, **Nana**. No "from" prefix.
- Greetings above page titles ("Good evening, the Lees", "make it feel like home") use the `.hand-note` style: tilted −3°, tucked down against the heading below, hanging a little to the left, **no underline**.
- Photo captions ("Ben's 8th birthday, 2019") and family notes ("June says: double the jam layer…").
- Never for buttons, navigation, ingredients, steps or anything the user needs to read quickly.

## Color schemes

Two schemes, each with light and dark versions. The **color scheme is an account-level setting**: it follows the user to every device.

| Scheme | Accent | Warm and handwriting color | Ground |
| --- | --- | --- | --- |
| **Harbor** (default) | Navy `#24406b` (dark mode `#8fb1e6`) | Coral `#e0664a` / brick `#a8432b` | Warm paper `#f6f5f0` |
| **Heirloom** | Olive `#4f5d2f` (dark mode `#b9c78a`) | Berry `#9a3b4f` | Linen `#f5efe4` |

Light/dark has three choices: Light, Dark, and Match my device (the default).

Every scheme defines the same set of color tokens. `app/styles/tokens.test.ts` checks that, and checks that the main text/background pairs meet WCAG AA contrast (4.5:1) in all four combinations.

## The main button

One filled button at most on a screen, where a form or decision is finished. It is the scheme's accent (navy in Harbor, olive in Heirloom, light with dark words in dark mode) on every device, with corners of 8 px, or 12 px when it is tall and as wide as its form (owner's choice 2026-12-26, `spec.md` U75).

**The black one, kept in case the owner wants it back:** on a laptop it was near-black (the text colour, light in dark mode) with 6 px corners, from 2026-11-07 to 2026-12-26. The exact values are in a comment in `app/styles/tokens.css`, beside `--button-height` for laptops; every button follows from there. On the front page only the top bar's Join the beta was black.

## Layout patterns (from the mockups)

- **Desktop:** a left sidebar (logo, "Add a recipe", navigation, categories, a "saved to your account" note), with content to the right.
- **Phone:** a full-width photo at the top, content in a sheet that slides over it, and a "Start cooking" button plus bottom tab bar (Recipes, Search, Import, You).
- **Recipe cards:** photo on top; a family card's photo is the card itself. Title in Commissioner; the person's name in Caveat, or the category and time.
- **Recipe page** (reworked 2026-10-24 and 2026-10-25, owner's choices; `spec.md` U1, U2, U4 and U5): on a computer the cover photo is framed, smaller, beside the title block (categories small above the title with **Change** beside them, the title, the person's name in Caveat, one line with your stars and heart, the household's and the source, the intro up to five lines with More, Prep · Cook · Total between two rules, **Start cooking** and **Made it today**), so the ingredients and method start on the first screen, over Fennl's own painting of the photo in brush strokes, softened and faint so its colours blend into the page, fading out with no edge; on a phone the photo fills the top and fades into the page colour, with the title over the fade and no painting. "All 4 photos" on the cover when there are more. Ingredients in a card on the left, opening with one bar that says how many it serves or makes ("Makes 14 cookies") with **Adjust** (how many, any amount, pan when the recipe has one, units) at its end and **½× · As written · 2× · 3×** under it; numbered method on the right. Edit, Print and Trash at the top right.
- **Import review:** the original photo on the left (kept with the recipe); the draft on the right, with uncertain items highlighted in the warm color and a short note; nothing is saved until the user chooses.
- **Settings › Appearance:** color scheme cards with a preview, a Light/Dark/Match-my-device switch, and text size.

## Empty states (preferred pattern, chosen 2026-10-03)

Quiet, not a loud card. Centered on the page with no card or box around it:

- A faint, fading grid of ghosted recipe-card outlines behind the text (hairline borders, a very light fill, fading out toward the bottom), so the page shows what it will become. It must not look like a loading skeleton, so no animation.
- A soft patch of the page color behind the text so it stays readable over the grid.
- A small Caveat greeting, a Commissioner heading ("Your recipe box is empty, for now"), one line of body text, then two buttons: **Add recipe** (filled accent) and **Import** (outlined).
- Copy is an invitation, not an apology. Use tokens for all colors, fonts and sizes.
- Reuse this pattern for other empty screens (categories, search with no results), with the text and buttons changed.
- Import is shown to everyone. What it offers depends on the entitlement flags (see `CLAUDE.md`, "Import sources").

## Logo

The owner's own logo (2026-12-24, `spec.md` U74): an F growing from a fennel bulb. The master files are in `image_assets/`; `node scripts/make-icons.mjs` makes the icons, and the shapes the app draws (`shared/logoPaths.ts`), from them, so nothing is redrawn by hand.

| File | Used for |
| --- | --- |
| `Fennl-Main-Logo.svg` (no background) | Beside "Fennl" in the app, the sign-in pages, the front page and the extension, in the colour scheme's own gradient |
| `Fennl-Favicon.svg` (drawn for 16 pixels) | Without its square: browser tabs, the toolbar button, and the mark below 24 pixels ("Fennl's suggestion") |
| `Fennl-Main-Icon.svg` (on navy) | Phone Home Screens and the browsers' stores only |
| `Fennl-Main-Monochrome.svg` | Branding and print |

**The gradient follows the scheme** (owner's choice 2026-12-26, mockup "Fennl: The logo in each colour scheme", A): navy into the owner's teal in Harbor, olive into green in Heirloom; in dark mode Harbor's is the owner's original white to teal, Heirloom's cream to green (`--color-logo-a` to `-f`, `app/styles/tokens.css`). A browser decides what is behind a tab's icon, so that one is teal, brighter when the browser is dark. "Fennl" beside the logo stays in Commissioner.

## Open

- **Text size setting:** stored per device (leaning; screens differ).
