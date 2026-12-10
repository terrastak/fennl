# Other recipe apps' export files (2026-12-08)

Research for `spec.md` U55 item 12: Fennl should import other recipe apps' export files one app at a time, each with its own recogniser and reader into the one draft format. The owner can't use most of these apps, so this note records what is publicly known about each app's export file, where that knowledge comes from, and in what order to add them.

Everything below was checked on 2026-12-08. Anything that could not be confirmed from a primary source (the app's own pages, or a real export file) is marked **Unverified**.

## How this was researched

- **The apps' own help pages**, where they exist. Few apps document their export file.
- **Open-source recipe managers that already import these files.** Their importers show how each file is laid out. They were read for understanding only (see "Licences" below):
  - Mealie, `mealie/services/migrations/` and its test files in `tests/data/migrations/` (https://github.com/mealie-recipes/mealie)
  - Tandoor, `cookbook/integration/` and its guide `docs/features/import_export.md` (https://github.com/TandoorRecipes/recipes, guide also at https://docs.tandoor.dev/features/import_export)
  - RecipeSage, `packages/util/server/src/general/queue/import/handlers/` and its "alternatives" pages in `packages/www/src/data/competitors/` (https://github.com/julianpoy/RecipeSage)
  - Gourmet, `gourmet/plugins/import_export/` and its test files (https://github.com/thinkle/gourmet)
- **Other apps' import pages**, such as Plan to Eat's list of files it accepts (https://learn.plantoeat.com/help/import-recipe-files-from-other-programs).
- **How many people use each app**: the number of ratings in Apple's US App Store (from Apple's public search service, itunes.apple.com/search) and the download band Google Play shows. These are rough signs of size, not user counts.

A note on sources: RecipeSage's "alternatives" pages are a competitor's marketing. They were useful for menu paths, but their claims about other apps are treated as Unverified unless something else confirms them.

## Summary

Effort: **Small** is one tidy file with named fields (JSON, a spreadsheet, or documented XML). **Medium** is a web page or messy XML with one fixed layout. **Large** is old plain-text layouts with many variations, or a database file.

Priority: **1** = do first. **–** = nothing to import (no export file).

| App | Export file? | Format | Documented where | Effort | Priority |
| --- | --- | --- | --- | --- | --- |
| Paprika (3 and now 4) | Yes, `.paprikarecipes` | Zip of gzip-compressed JSON, photos inside | Fennl's own note (`2026-10-07-paprika-export.md`); open-source importers | Built (E13); Paprika 4 needs a check | 0 (check) |
| Recipe Keeper | Yes, `.zip` | One web page (`recipes.html`) plus an `images/` folder | Not by the app; Mealie, Tandoor, RecipeSage importers and a Mealie test file | Medium | 1 |
| Mela | Yes, `.melarecipes` / `.melarecipe` | Zip of JSON files, photos inside as text (base64) | **Officially documented** by Mela | Small | 1 |
| Crouton | Yes, `.zip` of `.crumb` | Zip of JSON files, photos inside as text (base64) | Community notes (a gist), RecipeSage importer | Small | 1 |
| Plan to Eat | Yes, `.csv` (also `.txt`) | Spreadsheet, one row per recipe, photo as a web address | Plan to Eat help pages; Mealie test file | Small | 1 |
| Copy Me That | Yes, `.zip` | One web page (`recipes.html`) plus `images/` | Mealie, Tandoor, RecipeSage importers and a Mealie test file | Medium | 2 |
| Cookmate (was My Cookbook) | Yes, `.mcb` | Zip of XML plus `images/` | Not published; Tandoor and RecipeSage importers | Medium | 2 |
| RecipeSage | Yes, `.json` | Recipe data in the same standard web pages use (JSON-LD) | RecipeSage and Tandoor | Small | 2 |
| Mealie | Yes, backup `.zip` | `database.json` plus photos per recipe | Tandoor importer; Mealie's own code | Small to Medium | 3 |
| Tandoor | Yes, `.zip` | Zip of zips: each recipe a `recipe.json` and its photo | Tandoor guide; Mealie importer and test file | Small | 3 |
| MasterCook | Yes, `.mx2` / `.mz2` / `.mxp` | Broken XML (`.mx2`), probably the same in `.mz2`; fixed-width text (`.mxp`) | No current spec; Gourmet importer and sample files; a 2017 blog | Medium to Large | 3 |
| Meal-Master | Yes (old DOS program), `.mmf` / `.mm` / `.txt` | Fixed-width text, many recipes per file, no photos | Old import notes in software archives; Gourmet, Tandoor importers | Large | 3 |
| Living Cookbook | Yes, `.fdx` / `.fdxz` (and `.lcb` backups) | XML; `.fdxz` is a zip with `Data.xml` and photos; `.lcb` holds an Access database | RecipeSage importer; Plan to Eat accepts `.fdxz` | Medium (`.lcb`: Large) | 4 |
| Pepperplate | Yes, `.zip` of `.txt` | Loosely laid-out text, no photos | Tandoor guide and importer | Medium, poor results | 4 |
| Saffron | Yes, `.zip` (Unverified detail) | Loosely laid-out text, no photos | Tandoor guide and importer | Medium, poor results | 5 |
| BigOven | No bulk export (Unverified) | – | Only a competitor's claim | – | – |
| AnyList | No bulk export | – | AnyList help lists only email, AirDrop and print | – | – |
| Samsung Food (was Whisk) | No bulk export (Unverified) | – | Only a competitor's claim | – | – |
| ReciMe | One recipe at a time, as PDF | PDF | ReciMe help | – (PDFs already import) | – |
| NYT Cooking | No export found | – | NYT help describes the Recipe Box only | – | – |
| Allrecipes | No export; saved recipes moved to MyRecipes | – | Allrecipes/Dotdash Meredith news items | – | – |

Others found along the way, smaller but cheap where noted: **Pestle** (`.pestle`, JSON list of recipes), **Cook'n** by DVO (zip of `.dsv` table files), **CookBook Manager** (zip of YAML files, photos as web addresses), **Flavorish** (zip with a manifest, JSON per recipe and images), **Nextcloud Cookbook**, **Chowdown**, **Gourmet**, **RecetteTek** (`.rtk`), **Rezeptsuite.de** and **RezKonv** (German). See "Other apps" near the end.

## What sizes the work: how many people

Checked 2026-12-08. Apple: number of ratings in the US App Store. Google Play: the download band it shows. Neither is a count of people who would switch.

| App | Apple ratings (US) | Google Play | Notes |
| --- | --- | --- | --- |
| NYT Cooking | 552,511 | – | No export |
| ReciMe | 350,215 | – | No bulk export |
| AnyList | 81,994 | 1M+ | No export |
| Paprika 4 | 54,833 | 500K+ | Same App Store entry as Paprika 3 had (id 1303222868), now named Paprika 4 |
| Recipe Keeper | 31,859 | 1M+ | Full export with photos |
| BigOven | 14,317 | 1M+ | No export |
| Samsung Food | 6,502 | 1M+ | No export |
| Plan to Eat | 6,115 | – | Export works even after a subscription ends |
| Cook'n | 3,805 | – | |
| Crouton | 3,023 | Apple only | |
| Pestle | 1,884 | – | |
| Flavorish | 1,742 | – | |
| Copy Me That | 1,196 | 100K+ | Also a web app and browser extension |
| Mela | 912 | Apple only | |
| Cookmate | 333 | 1M+ (46K reviews) | Mostly an Android app |
| Pepperplate | 55 | – | App last updated 2023-04-01 |
| Saffron | 41 | 5K+ | |
| MasterCook | 5 | – | A Windows program mainly; its phone app is small |
| Mealie, Tandoor | – | – | Self-hosted. GitHub stars about 14.1k (Mealie) and 8.8k (Tandoor) |

## Each app

### Paprika (already supported)

- **Export:** in Paprika, Settings, Export Recipes, Paprika Recipe Format; saves a `.paprikarecipes` file (RecipeSage's guide; Fennl's own E13 work).
- **Format:** Fennl's reader is built (E13; `docs/research/2026-10-07-paprika-export.md`).
- **New since then:** the App Store entry that was Paprika 3 is now **Paprika 4** (same id 1303222868, updated 2026-12-03), and Google Play's Paprika entry is also called Paprika Recipe Manager 4. Paprika's iOS user guide now says it "applies to Paprika 4 for iOS" and still has an Export Recipes section (https://paprikaapp.com/help/ios; the page's details didn't load). Third-party guides say Paprika 4 still exports `.paprikarecipes`. **Unverified:** whether anything inside the file changed in Paprika 4 (new fields, larger photos, how subcategories or several photos are written). The owner has Paprika, so this is the cheapest and most important check of all: export a few recipes from Paprika 4 and run them through Fennl's reader.

### Recipe Keeper

- **Export:** Settings, Import/Export, "Export recipes to", then "Recipe Keeper .zip file" (RecipeSage's page, https://recipesage.com/alternatives/recipe-keeper/, and its guide https://docs.recipesage.com/docs/tutorials/settings/import/recipe-keeper). Not confirmed on Recipe Keeper's own pages (**Unverified** menu names).
- **Format** (seen in Mealie's test file `tests/data/migrations/recipekeeper.zip`): a `.zip` with one `recipes.html` holding every recipe, and an `images/` folder whose files are named after each recipe's id (`<id>_0.jpg`, `_1`, … for more photos). Each recipe is a `<div class="recipe-details">` block marked up with `itemprop` names that look like, but are not, the standard web recipe names: `recipeId`, `recipeIsFavourite`, `recipeRating`, `name`, `recipeCourse`, `recipeCategory`, `recipeCollection`, `recipeSource` (often a link), `recipeYield`, `prepTime` and `cookTime` (in the standard `PT10M` form), `recipeIngredients` (one `<p>` per line), `recipeDirections` (one `<p>` per line, with empty `<p>`s between steps), `recipeNotes`, and nutrition values (`recipeNutCalories`, `recipeNutTotalFat`, …). Photos are `<img src="images/…">`.
- **Where it's learnt:** Mealie (AGPL), Tandoor (AGPL plus Commons Clause) and RecipeSage (personal-use licence) all read it. RecipeSage calls the file undocumented.
- **Users:** the biggest app here that has a full export: 31,859 Apple ratings, 1M+ on Google Play.
- **Recognise:** a zip (first bytes `PK`) holding `recipes.html` whose text has `class="recipe-details"` and `itemprop="recipeId"`. Copy Me That's export also holds a `recipes.html` and `images/`, so the page's contents, not the names, tell them apart.
- **Note for Fennl:** Fennl's web reader (`shared/webRecipe.ts`) reads standard microdata. Recipe Keeper's names differ, so this needs its own small reader, though the work is similar.

### Mela

- **Export:** in Mela on a Mac, right-click All in the left side menu, Export Recipes (RecipeSage's page, https://recipesage.com/alternatives/mela/). Mela's own page doesn't give the menu path.
- **Format: officially documented** at https://mela.recipes/fileformat/index.html. `.melarecipes` is a zip holding one `.melarecipe` per recipe; `.melarecipe` is one recipe as JSON. Fields: `id`, `title`, `text` (short description), `images` (list of photos as base64 text), `categories` (list), `yield`, `prepTime`, `cookTime`, `totalTime` (all text), `ingredients` (one text with a line break between lines, `#` starting a group heading), `instructions` (same, with a little Markdown), `notes`, `nutrition`, `link` (source; a web address or any text), and `favorite`, `wantToCook`, `date` (seconds since 1 January 2001). Tandoor's guide notes a `.melarecipes` file can hold another `.melarecipes` inside (**Unverified**; seen only there).
- **Users:** small (912 Apple ratings; Apple devices only), but the format is the cheapest to support and the only one written down by its maker.
- **Recognise:** `.melarecipes` is a zip whose entries end `.melarecipe`; a `.melarecipe` starts with `{` and has `"title"` and `"ingredients"` as text.
- **Built 2026-12-10 (spec.md U57 choice 7)** from Mela's page as checked that day. Times are free text ("1hour", "30 mins"); JSON written on Apple devices escapes slashes ("https:\/\/"), which JSON reading undoes. The only sample files found (jphastings/mela-recipes, MIT) are made up, used to check the shape only. No real user export was found in public.

### Crouton

- **Export:** in Crouton on a Mac, Crouton menu, Settings, its export option (the label varies by version; RecipeSage's guide https://docs.recipesage.com/docs/tutorials/settings/import/crouton/). **Unverified.**
- **Format:** a `.zip` with one `.crumb` file per recipe, each UTF-8 JSON (community notes at https://gist.github.com/LukeChannings/11ba3649bcb9b9086e3e271c7c3e950d, no licence stated; RecipeSage's Crouton reader agrees). Fields: `name`, `uuid`, `serves` (number), `duration` and `cookingDuration` (minutes), `webLink`, `notes`, `neutritionalInfo` (spelt that way; RecipeSage also checks `nutritionalInfo`), `tags`, `folderIDs`, `images` (list of photos as base64 text), `ingredients` (each with `order`, `ingredient.name` and `quantity` `{amount, quantityType}`, where `quantityType` is a word such as `CUP`, `TABLESPOON`, `GRAMS`, `ITEM` or `SECTION` for a heading), and `steps` (each with `order`, `step` text and an `isSection` flag for headings). Amounts come split from the words, so Fennl would write each line back as text ("2 cups flour") before reading it.
- **Personal data:** `senderName` holds the name of the computer that exported the file. Look through every sample.
- **Users:** 3,023 Apple ratings; Apple only.
- **Recognise:** a zip whose entries end `.crumb`; each starts with `{`.
- **Checked again 2026-12-10, when the reader was built (spec.md U57 choice 7):** the notes at https://gist.github.com/casonbash (macOS 2025.8) add `sourceName`, `senderName`, `defaultScale` and more `quantityType` words (`MILLS`, `KGS`, `POUND`, `OUNCE`, `LITRES`, `DECILITER`, `CENTILITER`, `FLUID_OUNCE`, `BOTTLE`, `PINCH`, `CAN`, `BUNCH`, `PACKET`). They disagree about `duration`: RecipeSage and the jphastings/mela-recipes library read it as the whole time, casonbash as the preparation. Fennl reads it as the whole time unless it's shorter than `cookingDuration`. No real user export was found in public.

### Plan to Eat

- **Export:** on the website, account menu, My Account, then a download type under "Export My Recipes"; `.csv` is the one meant for other programs, and it works whether or not the subscription is current (https://learn.plantoeat.com/help/export-your-recipe-book). A `.txt` download is also offered.
- **Format** (seen in Mealie's test file `plantoeat.csv`): a spreadsheet file, one row per recipe, header row: `Title, Course, Cuisine, Main Ingredient, Description, Source, Url, Url Host, Prep Time, Cook Time, Total Time, Servings, Yield, Ingredients, Directions, Tags, Rating, Public Url, Photo Url, Private, Nutritional Score (generic), Calories, Fat, Saturated Fat, Cholesterol, Sodium, Sugar, Carbohydrate, Fiber, Protein, Cost, Created At, Updated At`. Ingredients and directions are multi-line cells; an ingredient line starting with `, ` is a heading. Times are minutes. **Photos are web addresses** (on Plan to Eat's Amazon storage), so Fennl's server would fetch them as it fetches web import photos. **Unverified:** whether those addresses keep working after the account closes. Mealie also accepts the `.txt` export (`Title:`, `Serves:`, `Photo Url:` … lines; Tandoor's reader).
- **Users:** 6,115 Apple ratings; paid service, so its people are used to paying.
- **Recognise:** a text file whose first line starts `Title,Course,Cuisine,Main Ingredient,`. Mealie's test zip also wraps a `.csv` in a zip.

### Copy Me That

- **Export:** More menu, Download Recipes, HTML, Download (RecipeSage's page, https://recipesage.com/alternatives/copymethat/). Not on Copy Me That's own pages (**Unverified** menu names). Its App Store listing says "you can export them at any time".
- **Format** (seen in Mealie's test file `copymethat.zip`): a `.zip` with `recipes.html` and `images/` (files named after the recipe, `classic_stuffed_shells_f89m7.jpg`). Each recipe is a `<div class="recipe">` with elements by `id`: `name`, `original_link` (source address), `recipeYield`, `prepTime`, `cookTime`, `recipeIngredients` (a list of `recipeIngredient` items, with `recipeIngredient_subheader` headings and `recipeIngredient_note`), `recipeInstructions` (numbered `instruction` items, `instruction_subheader` headings), `recipeNote`, `recipeCategory`, and marks such as `made_this`, `starred` and `testing` (field names from Tandoor's reader). Photos are `<img class="recipeImage" src="images/…">`.
- **Users:** 1,196 Apple ratings, 100K+ on Google Play, plus web users.
- **Recognise:** a zip with `recipes.html` containing `<div class = "recipe">` and `id = "original_link"`.

### Cookmate (formerly My Cookbook)

- **Export:** a `.mcb` file from the app's File Import/Export screen (Tandoor's guide; RecipeSage's page says the same screen in the Android app and "the same area in settings" on the website). **Unverified** exact path.
- **Format:** a `.mcb` is a zip holding XML and an `images/` folder (Tandoor reads every `.xml` inside; RecipeSage's reader agrees). Root `<cookbook>`, one `<recipe>` each with `<title>`, `<preptime>`, `<cooktime>`, `<quantity>` (servings), `<url>`, `<description>` (list items), `<ingredient>` (one `<li>` per line), `<recipetext>` (one `<li>` per step), and a photo as `<imagepath>`/`<image>` (a file in `images/`) or `<imageurl>` (a web address). Cookmate's own help mentions "MyCookBook (.xml and .mcb)" files but no published schema; a forum post asks for one.
- **Users:** large on Android (1M+, 46K reviews), small on Apple (333).
- **Recognise:** extension `.mcb`; a zip whose `.xml` starts with a `<cookbook>` root.

### RecipeSage

- **Export:** Settings, Export Recipe Data, "EXPORT AS JSON-LD (BEST)" (Tandoor's guide).
- **Format:** one `.json` file: a list of recipes in the same recipe vocabulary web pages publish (schema.org `Recipe`: `name`, `description`, `recipeYield`, `prepTime`, `totalTime`, `recipeIngredient`, `recipeInstructions` as `{text}` items, `recipeCategory`, `isBasedOn` for the source, `image`). Headings are written in square brackets (`[For the sauce]`). Photos are web addresses or, sometimes, whole images written into the address (`data:image/…;base64,`), per Tandoor's reader.
- **Why it's cheap:** Fennl already reads this vocabulary from web pages (`readWebRecipes`, E3). The same reader could also cover Tandoor's "RecipeSage" export, Pestle's file, WP Recipe Maker's JSON export and other apps that write schema.org JSON (each **Unverified** until a sample is checked).
- **Users:** small (7 Apple ratings for its app; mostly a web app).
- **Recognise:** a `.json` file starting `[` or `{` with `"@type": "Recipe"`.

### Mealie

- **Export:** a full backup from Mealie's admin settings (Tandoor's guide: "create a new backup … exporting only recipe data from Mealie's data management section will result in an incomplete import"). Mealie also offers a per-recipe JSON or zip and a bulk export of selected recipes (cooklang.org review, **Unverified**).
- **Format:** the backup is a zip with `database.json` (every table: `recipes`, `categories`, `tags`, `ingredient_foods`, `ingredient_units`, …) and photos at `data/recipes/<recipe id>/images/original.webp` (Tandoor's `mealie1.py`). Recipes are spread across tables, so the reader joins them.
- **Users:** self-hosted, technical people (about 14.1k GitHub stars). Fewer likely to move to a paid app.
- **Recognise:** a zip holding `database.json` and a `data/recipes/` folder.

### Tandoor

- **Export:** Settings, Export (Space section), Type "Default", All Recipes (Tandoor's guide; RecipeSage's page).
- **Format:** a zip of zips: each inner `<number>.zip` holds `recipe.json` (name, description, `keywords`, `steps` with `instruction` text and structured ingredients, servings, times, nutrition) and `image.<ext>` (Tandoor's `default.py`; Mealie's test file `tandoor.zip`). Tandoor can also export RecipeSage's JSON-LD, which drops photos and sources (RecipeSage's page).
- **Users:** self-hosted (about 8.8k GitHub stars).
- **Recognise:** a zip whose entries are all `<number>.zip`, each holding `recipe.json`.

### MasterCook

- **Export:** in the Windows program, File, Export and Mail (FileInfo, https://fileinfo.com/extension/mz2; **Unverified** against MasterCook's own help). MasterCook is sold by DVO today (https://www.dvo.com/mastercook.php).
- **Formats:**
  - `.mx2` (MasterCook 5, 1999, onward): looks like XML but isn't valid XML: a broken header, unescaped `"` and `&` inside attributes, stray control characters, and a wrong DTD (https://dotclue.org/archive/2017/05/005214). Seen in Gourmet's sample files: root `<mx2 source="MasterCook 6.0" date="…">`, a `<Summ>` list of names, then one `<RcpE name="…" author="…">` per recipe holding `<RTxt>` (the whole recipe again as printed text), `<Serv qty>`, `<PrpT elapsed>`, `<CatS><CatT>` categories, `<IngR name unit qty>` with `<IPrp>` preparation, `<DirS><DirT>` steps, `<Srce>`, `<Yield>`, `<Note>`, `<Desc>`. Declared as ISO-8859-1. Photos: not seen in the samples (**Unverified**).
  - `.mz2` (MasterCook 14 onward): FileInfo calls it "XML-like"; whether it's MX2 under a new name or zipped is **Unverified**.
  - `.mxp`: a printable text layout ("\* Exported from MasterCook \*", `Recipe By :`, `Serving Size :`, `Categories :`, then an `Amount  Measure  Ingredient -- Preparation Method` table, the directions, and a `- - - -` line). Plan to Eat accepts `.mxp`, `.mx2`, `.mz2` "(no images included)".
- **Users:** the current program is small (5 Apple ratings for its phone app), but MasterCook and Meal-Master files fill decades of shared recipe collections online, so older home cooks may hold large libraries of them.
- **Recognise:** `.mx2`/`.mz2` text containing `<mx2 ` near the start; `.mxp` starting with `* Exported from MasterCook`.

### Meal-Master

- **Export:** Meal-Master was a 1990s DOS program; its files (`.mmf`, `.mm`, often `.txt`) are shared rather than exported today.
- **Format:** plain text, many recipes per file. Each starts with a line like `MMMMM----- Recipe via Meal-Master (tm) v8.02` (or the same with `-----`), then `Title:`, `Categories:` and `Yield:` or `Servings:` lines, then ingredients in fixed columns, then directions, and a line of `MMMMM` or `-----` to end. In the samples (Gourmet's `mealmaster.mmf` and `mealmaster_2_col.mmf`) the amount is in columns 1 to 7, a two-letter unit code (`c`, `tb`, `ts`, `oz`, `pn`, `sm`…) in columns 9 and 10, the ingredient from column 12, and an optional second ingredient column from column 41. A heading inside the ingredients is a line like `MMMMM-----TOMATO SAUCE-----`. A line starting `-` continues the line above. The program's own import notes (IMPORTF.DOC, Meal-Master 7.x, in old software archives such as https://discmaster.textfiles.com) say the header line must have at least five hyphens and the word "Meal-Master"; those archives didn't load today, so the column numbers above come from sample files only (**Unverified** against the notes). Older files use old PC character sets, not UTF-8. No photos.
- **Users:** no app to count; value is for people holding old collections.
- **Recognise:** the `Recipe via Meal-Master` header line in the first lines of the text.

### Living Cookbook

- **Export:** `.fdx` or `.fdxz` from the program; `.lcb` is its backup file (RecipeSage's guide https://docs.recipesage.com/docs/tutorials/settings/import/livingcookbook; https://medium.com/@julianpoy/importing-living-cookbook-recipes-into-recipesage-75c2b27476c2).
- **Status:** its publisher, Radium Technologies, has gone out of business and the program can stop working on reinstall; version 5.0.85 is reported to write broken export files that can't be read past the first recipe (eGullet forum, https://forums.egullet.org/topic/153080-living-cookbook-software/page/3).
- **Format:** `.fdx` is XML (root `<fdx>`) with `<Cookbook>` and `<Recipe>` elements; each recipe has attributes `Name`, `Servings`, `PreparationTime`, `CookingTime`, `ReadyInTime`, `Source`, `WebPage`, `Comments`, `RecipeTypes`, and children `RecipeIngredient`, `RecipeProcedure` (with `ProcedureText`), `RecipeAuthorNote`, `RecipeTip`, `RecipeImage`. In `.fdx` a photo is base64 text inside `RecipeImage`; `.fdxz` is a zip with `Data.xml` and the photo files named in `RecipeImage`'s `FileName` (RecipeSage's reader). `.lcb` holds a Microsoft Access database (`.mdb`) that RecipeSage reads with a separate tool; not worth Fennl's time.
- **Users:** shrinking; a Windows program whose maker is gone.
- **Recognise:** `.fdx` text with an `<fdx` root; `.fdxz` a zip holding `Data.xml`.

### Pepperplate (no longer maintained)

- **Export:** a `.zip` of `.txt` files, one per recipe, no photos (Tandoor's guide; Pepperplate's own help page, https://pepperplate.zendesk.com/hc/en-us/articles/360039223771-Exporting-Recipe-Data, refused to load).
- **Format:** text with `Title:`, `Description:`, `Source:`, `Original URL:`, `Yield:`, `Total:` lines, then `Ingredients:` and `Instructions:` sections (Tandoor's reader). RecipeSage says the files are too loosely laid out to rebuild fields well and signs in to Pepperplate instead; Fennl would not take passwords for other services.
- **Status:** the iOS app was last updated 2023-04-01 (55 ratings). Whether the service still runs: **Unverified**.
- **Recognise:** a zip of `.txt` files whose lines include `Title:` and `Ingredients:`. Fennl's reader for clearly laid-out text (E15) may already read many of them; the rest would go to the AI on Premium.

### Saffron

- **Export:** from Saffron's settings page, a `.zip`; no photos (Tandoor's guide). **Unverified** on Saffron's own pages.
- **Format:** text per recipe with `Title:`, `Description:`, `Source:`, `Original URL:`, `Yield:`, `Cookbook:`, `Section:`, `Image:`, `Ingredients:`, `Instructions:` (from Tandoor's reader and writer).
- **Users:** very small (41 Apple ratings, 5K+ Google Play).
- **Recognise:** like Pepperplate, plus `Cookbook:` and `Section:` lines.

### Apps with no export file

- **BigOven:** no bulk export, per RecipeSage (https://recipesage.com/alternatives/bigoven/). BigOven's help centre (support.bigoven.com) has articles on syncing but none on exporting in the search results. **Unverified.**
- **AnyList:** AnyList's help lists "Sending Recipes via Email or AirDrop" and "Printing Recipes" (https://help.anylist.com/topics/recipes/), and an import from Paprika, but no export. RecipeSage also says there is none.
- **Samsung Food (formerly Whisk):** no bulk export found; only RecipeSage says so (https://recipesage.com/alternatives/samsung-food/). **Unverified.** A privacy-law data download might exist (**Unverified**).
- **ReciMe:** one recipe at a time as a PDF (https://recime.app/help/en/articles/11626121-can-i-print-or-export-my-recipes, dated 2026-03-28). Fennl already reads PDFs, so nothing new to build.
- **NYT Cooking:** the help centre describes the Recipe Box but no export (https://thenewyorktimeshelpcenter.helpjuice.com/19698276311700-Cooking-Recipe-Box).
- **Allrecipes:** no export; its saved recipes moved to Dotdash Meredith's MyRecipes (news items syndicated on aol.com). NYT and Allrecipes pages have recipe data, so Fennl's browser button already imports them one by one.

For all of these the useful thing is a clear row when someone drops a link from them, and perhaps a short help line: "This app has no export file. Open each recipe and use Fennl's button in your browser." (U55 part 4 brings links through the extension.)

### Other apps

| App | File | What's known | Source |
| --- | --- | --- | --- |
| Pestle | `.pestle` (date-named) | JSON list of recipes in schema.org-like fields; photos by web address | Tandoor guide and reader |
| Cook'n (DVO) | Cook'n export, renamed `.zip` | Zip of `.dsv` table files (columns split by `\|\|\|\|`, rows by `!@#%^&*()`) and template files | Mealie's `cookn.py` and test file |
| CookBook Manager | `.zip` of `.yml` | One YAML file per recipe; photos are web addresses on its servers | Tandoor guide; RecipeSage page |
| Flavorish | `.zip` | A manifest, a JSON file per recipe, an images folder | RecipeSage page |
| Nextcloud Cookbook | `.zip` of folders | `recipe.json` (schema.org) and `full.jpg` per recipe | Tandoor guide |
| Gourmet | `.grmt` or HTML | XML; Tandoor reads the HTML export | Tandoor guide |
| RecetteTek, Rezeptsuite.de, RezKonv | `.rtk`, `.xml`/`.cml`, text | French and German apps | Tandoor guide |

## Recognising a file from its name and first bytes

Most exports are zips (first bytes `PK`), so the name alone isn't enough; Fennl looks at the names inside and a little of their text, as `shared/importKinds.ts` already does for Paprika.

| Kind | Name | Inside |
| --- | --- | --- |
| Paprika | `.paprikarecipes` | Zip of `.paprikarecipe` entries, each gzip (first bytes `1F 8B`) |
| Mela | `.melarecipes`, `.melarecipe` | Zip of `.melarecipe` JSON, or one JSON with `title` and `ingredients` |
| Crouton | `.zip` | Entries end `.crumb` |
| Recipe Keeper | `.zip` | `recipes.html` with `itemprop="recipeId"` |
| Copy Me That | `.zip` | `recipes.html` with `id = "original_link"` / `class = "recipe"` |
| Cookmate | `.mcb` | Zip with `.xml` whose root is `<cookbook>` |
| Mealie backup | `.zip` | `database.json` and `data/recipes/` |
| Tandoor | `.zip` | Only `<number>.zip` entries, each with `recipe.json` |
| Cook'n | `.zip` (renamed) | `.dsv` and `.ftl` files |
| Living Cookbook | `.fdx`, `.fdxz` | `<fdx` root; zip with `Data.xml` |
| Plan to Eat | `.csv` | First line starts `Title,Course,Cuisine,Main Ingredient,` |
| RecipeSage, Pestle, others | `.json`, `.pestle` | JSON with `"@type": "Recipe"` or schema.org field names |
| MasterCook | `.mx2`, `.mz2`, `.mxp` | `<mx2 ` near the start; or `* Exported from MasterCook` |
| Meal-Master | `.mmf`, `.mm`, `.txt` | A `Recipe via Meal-Master` line near the start |
| Pepperplate, Saffron | `.zip` of `.txt` | `Title:` and `Ingredients:` lines (Saffron adds `Cookbook:`) |

Fennl's own export (a zip of web pages plus `fennl-recipes.json`) must be recognised first, so it is never mistaken for Recipe Keeper's or Copy Me That's.

All of these are read with no AI, so they fall under `import_structured_enabled` (Free included, text only); photos need `images_enabled`, as for Paprika. Photos given as web addresses (Plan to Eat, some Cookmate and RecipeSage files, CookBook Manager, Pestle) would be fetched by the server the way web import photos are, public web hosts only.

## Licences: what may be used

Fennl writes its own readers. Facts about how a file is laid out can be learnt from anywhere; code can only be copied where its licence allows, and none of the importers below allow it for Fennl. (Not legal advice; the owner may want to confirm.)

| Project | Licence | Use for Fennl |
| --- | --- | --- |
| Mealie | AGPL-3.0 | Read for understanding only. Its test files are part of the project too: don't copy them |
| Tandoor | AGPL-3.0 with the Commons Clause (no selling) | Read for understanding only |
| RecipeSage | AGPL-3.0 for personal use only; any other use needs a paid licence | Read for understanding only |
| Gourmet | GPL-2.0 | Read for understanding only; its samples carry a person's email address |
| Crouton gist | No licence stated | Read for understanding only |
| Mela's file format page | Documentation, written to be followed | Follow it freely |
| recipe-scrapers | MIT | Allowed with its notice, but it reads web pages (in Python), which Fennl already does; not needed |

## Recommended order

Most people helped for the least work first:

0. **Paprika 4 check** (the owner exports a few recipes from Paprika 4 today). Paprika is Fennl's headline import, and its App Store entry is now Paprika 4.
1. **Recipe Keeper**: the largest app with a full export and photos.
2. **Mela, Crouton, Plan to Eat**: each a small, tidy reader (JSON or a spreadsheet); Mela's is documented; Plan to Eat's people already pay for a recipe service.
3. **One schema.org JSON reader** (RecipeSage, Pestle, Tandoor's RecipeSage export, Nextcloud Cookbook): mostly reuse of Fennl's web reader, several apps at once.
4. **Copy Me That, Cookmate**: medium work, sizeable on the web and on Android.
5. **Mealie, Tandoor**: small, but self-hosting people are the least likely to move to a paid app.
6. **MasterCook and Meal-Master**: more work (old text layouts, broken XML, old character sets), but they unlock decades of shared collections; worth doing once beta testers send files (U55 item 11) that show real demand.
7. **Living Cookbook** (`.fdx`, `.fdxz`; not `.lcb`).
8. **Pepperplate, Saffron**: try Fennl's reader for clearly laid-out text first; build nothing until someone sends a file.

For the apps with no export file (AnyList, BigOven, Samsung Food, NYT Cooking, Allrecipes, ReciMe), add help words, not readers.

## Sample files for tests

What each reader needs: at least one real export with two or three recipes that between them have a photo, more than one photo, a heading inside the ingredients and the directions, fractions and symbols (½, °), a note, categories or tags, times and servings, a source address, and one recipe with something missing (no photo, no times). For Meal-Master and MasterCook, one file in an old PC character set as well.

Where samples can legally come from:

1. **The owner's own exports from free versions or trials** (Recipe Keeper, Copy Me That, Cookmate, Plan to Eat, Crouton, Mela, Paprika 4, Mealie or Tandoor's demo or a quick local install). Best type in Fennl's own test recipes (or the owner's family recipes) rather than clipping websites, so no one else's words or photos are in the file, and use a photo the owner took. Whether each app's free version can export: **Unverified**; check when making the sample.
2. **Files beta testers send with Send it** (U55 item 11), only after every file in them has been looked at, and only in the private repository.
3. **Hand-written files from a public spec** for Mela (from its documented fields), as an extra test beside a real export, never instead of one.
4. **Old Meal-Master and MasterCook files** shared publicly online: the recipes in them may still be someone's copyright, so keep any in the private repository for testing only, and prefer a file the owner writes by hand in the layout above. **Ask the owner** before using archive files.
5. **Not** the open-source projects' test files (Mealie, Gourmet): their licences cover them, and they hold other people's recipes and, in one case, an email address.

All samples go only in the private repository `terrastak/fennl-test-samples`, each looked through first (photos, names, the Crouton computer name, email addresses), as `CLAUDE.md` requires.

## Open questions

1. Did Paprika 4 change anything inside `.paprikarecipes`? (Owner to export a sample.)
2. Which apps' free versions or trials allow exporting (Recipe Keeper, Copy Me That, Cookmate, Crouton, Mela, Plan to Eat)?
3. Do Plan to Eat's photo addresses keep working after an account closes? If not, the person should import before cancelling, and Fennl should say so.
4. Is MasterCook's `.mz2` the same as `.mx2`, or zipped? Do either carry photos?
5. Does Samsung Food or BigOven offer any download (a privacy-law data request, say) that holds recipes?
6. Is Pepperplate still running?
7. Should a re-import of these apps update rather than duplicate, as Paprika's does? Recipe Keeper, Mela and Crouton give each recipe a lasting id, which makes that possible; Copy Me That, Plan to Eat and Meal-Master don't.
8. Do the old Meal-Master import notes (IMPORTF.DOC) confirm the column numbers seen in samples? Check when building that reader.
