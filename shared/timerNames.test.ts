import { describe, expect, it } from "vitest";
import { shortTimerName } from "./timerNames";

// U38 (owner's request 2026-12-04): a timer's name says only what it's for. Examples from the
// owner's Paprika library and the mockups.
describe("short timer names", () => {
  const cases: [string, string][] = [
    ["Bake until browned and firm to the touch", "Bake until browned"],
    ["Cover and braise until the meat is very tender", "Braise until tender"],
    ["Bake until a toothpick inserted in the center comes out clean", "Bake until done"],
    [
      "Bake until muffins are golden brown and toothpick inserted in center comes out with few crumbs attached",
      "Bake until golden brown",
    ],
    ["Let the dough rise until doubled in size", "Rise until doubled"],
    ["Beat the butter and sugar on medium-high speed until light and fluffy", "Beat until fluffy"],
    ["Allow the dough to rise at room temperature until double in size", "Rise until doubled"],
    [
      "Bring to a boil, then reduce heat to low and simmer until slightly thickened",
      "Simmer until thickened",
    ],
    ["Cover saucepan and let stand", "Rest"],
    [
      "Transfer the batter into the prepared pan, smooth the top with a spatula and bake until golden brown and set in the middle",
      "Bake until golden brown",
    ],
    // Things that look like cooking words.
    [
      "In the bowl of an electric mixer, cream cream cheese, granulated sugar and light brown sugar on medium speed until smooth and creamy",
      "Cream until smooth",
    ],
    [
      "Add the wine and cook on high heat, scraping up all the brown bits in the pan, until almost all the liquid evaporates",
      "Cook until liquid evaporates",
    ],
    [
      "Cook the pasta in plenty of salted boiling water until it is al dente",
      "Cook until al dente",
    ],
    [
      "Cook mixture over medium-low heat, whisking constantly until thickened",
      "Cook until thickened",
    ],
    [
      "Using a hand-held or stand mixer, cream together the butter and brown sugar on medium speed",
      "Cream",
    ],
    // What says it's done.
    ["Cook until the sausage is no longer pink", "Cook until no longer pink"],
    [
      "Cook over medium heat, stirring frequently, until mixture registers between 236 and 239 degrees (temperature will fluctuate)",
      "Cook until 236°",
    ],
    [
      "Combine all ingredients and bake at 375 until filling begins to bubble",
      "Bake until bubbling",
    ],
    ["Add the garlic and onions and saute until starting to soften", "Sauté until softened"],
    [
      "Butter in skillet and cook, stirring often, until shallot and garlic are softened but not browned",
      "Cook until softened",
    ],
    [
      "Bake until the top springs back when lightly pressed and a toothpick inserted into the center comes out clean",
      "Bake until springs back",
    ],
    [
      "Add milk and process until no floury bits remain and dough looks pebbly",
      "Process until no floury bits",
    ],
    [
      "Bring to a simmer over medium heat and cook, stirring occasionally, until coconut milk is reduced to about 1 cup",
      "Cook until reduced",
    ],
    ["Until well browned and meat registers 125 degrees (for medium-rare)", "Until browned"],
    ["Once boiling, whisk constantly until the mixture thickens", "Whisk until mixture thickens"],
    // Without "until".
    ["Let mixture cool to 130 degrees", "Cool to 130°"],
    ["Let cake cool completely, at least", "Cool completely"],
    ["Season with salt and simmer, skimming periodically", "Simmer"],
    ["Bring the stew to a boil, then lower the heat and simmer uncovered", "Simmer"],
    ["Continue to bake until golden", "Bake until golden"],
    ["Bake the chicken", "Bake chicken"],
    // What was put in just before, when the cooking word names nothing (2026-12-08).
    ["Add beef and brown", "Brown the beef"],
    ["Add the onions and cook", "Cook the onions"],
    ["Return chicken to the pot and simmer", "Simmer the chicken"],
    ["Season the steak and let rest", "Rest the steak"],
    ["Add 2 cups water and simmer", "Simmer"],
    ["Cover saucepan and let stand", "Rest"],
    ["Cover and simmer", "Simmer"],
    ["Combine all of the ingredients in a bowl and let sit", "Rest the ingredients"],
    ["Add the mushrooms back to wok and cook", "Cook the mushrooms"],
    ["If runny, return pot to heat and simmer", "Simmer"],
    ["Transfer the pan to a wire rack and let cool", "Cool"],
    ["Combine half-and-half and cream in a microwave-safe container and nuke", "Cream"],
    [
      "Add the ginger and rosemary, squeeze the air out of the bag, seal, and refrigerate",
      "Refrigerate",
    ],
    ["If the chicken isn't browned enough, put it under the broiler", "Broil"],
    // Odd names found in the owner's Paprika library, tidied (2026-12-08).
    ["Mix on low speed until well-combined", "Mix until combined"],
    [
      "Bake or until the edges are just beginning to turn a light, golden brown",
      "Bake until golden brown",
    ],
    ["Broil until beginning to char", "Broil until charring"],
    ["Bake until it's a deep golden", "Bake until deep golden"],
    ["Bake until they're golden", "Bake until golden"],
    ["Beat until it has the texture of wet sand", "Beat"],
    ["Cook until you can see the bottom", "Cook"],
    [
      "Stir honey and oil over medium-low heat until smooth Pour honey mixture",
      "Stir until smooth",
    ],
    ["Simmer until reduced to1 cup", "Simmer until reduced"],
    ["Toast until toasted", "Toast"],
    ["Brown until browned", "Brown"],
    ["Heat the cream, milk and butter until warm", "Heat until warm"],
    [
      "Set the bowl in a cool place until the ganache is firm enough to hold its shape",
      "Cool until firm",
    ],
    ["The total bake time for the cake should be about", "Bake"],
    ["Bake, position a rack", "Bake"],
    // Said plainly (2026-12-08).
    [
      "Cook until the meat has lost its pink color and has started to brown",
      "Cook until no longer pink",
    ],
    ["Bake until a crust begins to form around the edges", "Bake until crust forms"],
    ["Whip until soft peaks just begin to form", "Whip until soft peaks form"],
    [
      "Cook until berries start to break down and release their juices",
      "Cook until berries break down",
    ],
    ["Beat until the chocolate crumbles begin to become lighter in color", "Beat until lighter"],
    ["Cook the egg until it starts setting", "Cook until setting"],
    ["Cook until oil has reached rolling boil", "Cook until boiling"],
    ["Simmer until the rice is not quite done", "Simmer until almost done"],
    ["Bake until they test done", "Bake until done"],
    ["Chill until easy to handle", "Chill until easy to handle"],
    [
      "Let the dough rise until it has a buttery, yeasty smell and has doubled",
      "Rise until smells buttery",
    ],
    [
      "Knead on low speed until dough comes together and clears sides of bowl",
      "Knead until dough comes together",
    ],
    ["Flip meat and broil until other side caramelizes", "Broil until side caramelizes"],
    ["Beat until the frosting until light and fluffy", "Beat until fluffy"],
    ["(", ""],
    ["~", ""],
    ["Oven (lid on)", "Oven (lid on)"],
    // No cooking word: the first few words.
    ["Feel free to loosely cover the pizzas with aluminum foil after the", "Feel free to loosely…"],
    ["15 minutes", "15 minutes"],
    ["Overnight (", "Overnight"],
  ];
  it.each(cases)("%s", (full, short) => {
    expect(shortTimerName(full)).toBe(short);
  });
});
