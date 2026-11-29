import type { CardRecipe } from "../recipes/CardFace";
import gravyBoat from "./covers/gravy-boat.svg";
import herbButter from "./covers/herb-butter.svg";
import latticePie from "./covers/lattice-pie.svg";
import pieCrust from "./covers/pie-crust.svg";
import roastChicken from "./covers/roast-chicken.svg";
import stockPot from "./covers/stock-pot.svg";
import type { TrialStart } from "./trialSession";

/** The recipe being edited, and a few made-up recipes its lines can link to. */
export const POT_PIE_ID = "00000000-0000-4000-8000-000000000001";
const CRUST = "00000000-0000-4000-8000-000000000002";
const GRAVY = "00000000-0000-4000-8000-000000000006";

/**
 * The made-up recipes' cover pictures (drawn for this page), by the name their cards give as the
 * cover's "hash": the page has no sign-in, so no photos can come from an account.
 */
const COVERS: Readonly<Record<string, string>> = {
  "pie-crust": pieCrust,
  "lattice-pie": latticePie,
  "herb-butter": herbButter,
  "stock-pot": stockPot,
  "gravy-boat": gravyBoat,
  "roast-chicken": roastChicken,
};
export const trialCover = (name: string) => COVERS[name] ?? "";

const cover = (name: string) => ({ hash: name, width: 400, height: 300 });
const card = (
  recipe: Pick<CardRecipe, "id" | "title" | "addedBy" | "totalMinutes" | "categories"> &
    Partial<CardRecipe>,
): CardRecipe => ({
  cover: null,
  myRating: null,
  favorite: false,
  waiting: false,
  ...recipe,
});

/**
 * The made-up recipes, as the recipe list's cards show them: Brian's and Sarah's, as one
 * household. Two are called "Flaky Pie Crust", to try telling them apart; two have no cover, so
 * their cards show their first letter; one has a long name and category, to see them wrap and
 * end in "…".
 */
export const TRIAL_RECIPES: readonly CardRecipe[] = [
  card({
    id: CRUST,
    title: "Flaky Pie Crust",
    addedBy: "Brian",
    cover: cover("pie-crust"),
    myRating: 5,
    totalMinutes: 75,
    categories: ["Baking › Pastry"],
    favorite: true,
  }),
  card({
    id: "00000000-0000-4000-8000-000000000008",
    title: "Flaky Pie Crust",
    addedBy: "Sarah",
    cover: cover("lattice-pie"),
    myRating: 4,
    totalMinutes: 40,
    categories: ["Pies › Savory", "Make ahead"],
  }),
  card({
    id: "00000000-0000-4000-8000-000000000003",
    title: "Pie Crust (all-butter)",
    addedBy: "Sarah",
    myRating: 3,
    totalMinutes: 90,
    categories: ["Baking › Pastry"],
  }),
  card({
    id: "00000000-0000-4000-8000-000000000004",
    title: "Herb Butter",
    addedBy: "Brian",
    cover: cover("herb-butter"),
    totalMinutes: 10,
    categories: ["Sauces & butters"],
  }),
  card({
    id: "00000000-0000-4000-8000-000000000005",
    title: "Chicken Stock",
    addedBy: "Sarah",
    cover: cover("stock-pot"),
    myRating: 4,
    totalMinutes: 240,
    categories: ["Soups › Stocks", "Make ahead"],
  }),
  card({
    id: GRAVY,
    title: "Gravy",
    addedBy: "Brian",
    cover: cover("gravy-boat"),
    myRating: 3,
    totalMinutes: 20,
    categories: ["Sauces & butters"],
  }),
  card({
    id: "00000000-0000-4000-8000-000000000007",
    title: "Roast Chicken",
    addedBy: "Sarah",
    cover: cover("roast-chicken"),
    myRating: 5,
    totalMinutes: 95,
    categories: ["Dinners › Chicken", "Sunday roasts"],
  }),
  card({
    id: "00000000-0000-4000-8000-000000000009",
    title: "Grandmother’s Slow-Roasted Tomato Galette for a Crowd, Made Two Days Ahead",
    addedBy: "Sarah",
    myRating: 4,
    totalMinutes: 150,
    categories: ["Baking › Pastry › Tarts and galettes › Make ahead for a crowd", "Vegetarian"],
  }),
];

/** Which made-up recipes link to which: the Gravy uses the pot pie, so it can't be linked back. */
export const TRIAL_RECIPE_LINKS: Readonly<Record<string, readonly string[]>> = {
  [GRAVY]: [POT_PIE_ID],
};

/**
 * The test page's recipe: the mockups' Chicken Pot Pie, with a time Fennl can't read (a typo),
 * its pie crust linked to Brian's Flaky Pie Crust recipe, and a short note.
 */
export const EXAMPLE: TrialStart = {
  ingredients: [
    "For the filling:",
    "3 Tbsp butter, divided (2 for the pan, 1 for the crust)",
    "1 medium onion, diced",
    "2 carrots, peeled and sliced",
    "2 stalks celery, sliced",
    "⅓ cup all-purpose flour",
    "2 cups chicken stock",
    "1½ cups milk",
    "1 spoonful Dijon mustard",
    "",
    "3 cups shredded cooked chicken",
    "1 cup frozen peas",
    "1 tsp fresh thyme leaves",
    "Salt and pepper",
    "",
    "For the top:",
    "1 batch Flaky Pie Crust",
    "1 egg, beaten",
  ].join("\n"),
  directions: [
    "Make the filling:",
    "Melt 2 Tbsp of the butter in a large pan over medium heat. Add the onion, carrots and celery and cook until soft, about 8 minutes.",
    "Stir in the flour and mustard and cook for 1 minute. Slowly whisk in the stock and milk, then simmer for 18 minutes, stirring often, until thick.",
    "Stir in the chicken, peas and thyme. Season with salt and pepper. Let it cool for 1 to 11/2 hours, or chill it overnight.",
    "",
    "Bake:",
    "Heat the oven to 400°F. Pour the filling into a 9-inch deep pie dish.",
    "Roll out the Flaky Pie Crust and lay it over the top. Crimp the edges and cut 4 slits.",
    "Brush with the egg and the rest of the butter, and bake for 25 to 30 minutes, until golden.",
  ].join("\n"),
  notes: [
    "Freezes well for up to 3 months. Thaw it overnight in the fridge, then bake as above.",
    "",
    "Mum always made this the day after a roast, with the leftover chicken and gravy.",
  ].join("\n"),
  links: [
    { kind: "ingredients", words: "Flaky Pie Crust", recipeId: CRUST },
    { kind: "directions", words: "Flaky Pie Crust", recipeId: CRUST },
  ],
};
