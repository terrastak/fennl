import type { TrialStart } from "./trialSession";

/** The recipe being edited, and a few made-up recipes its lines can link to. */
export const POT_PIE_ID = "00000000-0000-4000-8000-000000000001";
export const TRIAL_RECIPES = [
  { id: "00000000-0000-4000-8000-000000000002", title: "Flaky Pie Crust" },
  { id: "00000000-0000-4000-8000-000000000003", title: "Pie Crust (all-butter)" },
  { id: "00000000-0000-4000-8000-000000000004", title: "Herb Butter" },
  { id: "00000000-0000-4000-8000-000000000005", title: "Chicken Stock" },
  { id: "00000000-0000-4000-8000-000000000006", title: "Gravy" },
  { id: "00000000-0000-4000-8000-000000000007", title: "Roast Chicken" },
] as const;
const CRUST = TRIAL_RECIPES[0].id;

/** Which made-up recipes link to which: the Gravy uses the pot pie, so it can't be linked back. */
export const TRIAL_RECIPE_LINKS: Readonly<Record<string, readonly string[]>> = {
  [TRIAL_RECIPES[4].id]: [POT_PIE_ID],
};

/**
 * The test page's recipe: the mockups' Chicken Pot Pie, with a time Fennl can't read (a typo),
 * its pie crust linked to the Flaky Pie Crust recipe, and a short note.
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
