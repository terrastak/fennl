import { describe, expect, it } from "vitest";
import {
  amountText,
  factorName,
  recipeScale,
  scaledServings,
  showIngredient,
  showStep,
  showStepPart,
  type ShownLine,
  type UnitSystem,
} from "./scale";

// Phase F1: scaling and converting a recipe for reading (spec.md F1).

/** A shown line with Fennl's changes in [brackets] and what it left as written in {braces}. */
const marked = (line: ShownLine) =>
  line.pieces
    .map((p) => (p.changed ? `[${p.text}]` : p.unchanged ? `{${p.text}}` : p.text))
    .join("");

const show = (text: string, factor: number, units: UnitSystem = "written", held = false) =>
  marked(showIngredient(text, { factor, units }, held));

describe("scaling an ingredient", () => {
  it("leaves the recipe exactly as written when nothing is chosen", () => {
    const line = showIngredient("1 bag (16 oz) chocolate chips", { factor: 1, units: "written" });
    expect(line).toEqual({ pieces: [{ text: "1 bag (16 oz) chocolate chips" }], changed: false });
  });

  it("keeps a package size after a container word, and says each", () => {
    expect(show("1 bag (16 oz) chocolate chips", 2)).toBe(
      "[2 bags] ([16 oz each]) chocolate chips",
    );
    expect(show("1 can (14 oz) coconut milk", 2)).toBe("[2 cans] ([14 oz each]) coconut milk");
    expect(show("1 stick (8 Tbsp) butter", 3)).toBe("[3 sticks] ([8 Tbsp each]) butter");
    // A count that isn't whole: the total too, in the size's own unit.
    expect(show("1 bag (16 oz) chocolate chips", 1.5)).toBe(
      "[1 1/2 bags] ([16 oz each, 24 oz in all]) chocolate chips",
    );
    expect(show("1 stick (8 Tbsp) butter", 0.5)).toBe(
      "[1/2 stick] ([8 Tbsp each, 4 Tbsp in all]) butter",
    );
    const line = showIngredient("1 bag (16 oz) chips", { factor: 1.5, units: "written" });
    expect(line.total).toBe("24 oz in all");
    // Never "each" twice when the recipe already says it.
    expect(show("2 cans (15 oz each) black beans", 2)).toBe("[4 cans] (15 oz each) black beans");
  });

  it("never scales a size written before the container", () => {
    expect(show("2 (14.5-oz) cans diced tomatoes", 2)).toBe("[4] (14.5-oz) cans diced tomatoes");
    expect(show("1 (14.5-oz) can tomatoes", 2)).toBe("[2] (14.5-oz) [cans] tomatoes");
    expect(show("2 (14.5-oz) cans diced tomatoes", 0.5)).toBe("[1] (14.5-oz) [can] diced tomatoes");
    expect(show("Two 28-ounce cans tomatoes", 2)).toBe("[Four] 28-ounce cans tomatoes");
    expect(show("2 x 400 g tins chickpeas", 1.5)).toBe("[3] x 400 g tins chickpeas");
    expect(show("1 1/4-ounce envelope yeast", 2)).toBe("[2] 1/4-ounce [envelopes] yeast");
  });

  it("scales an equivalent amount after a measuring unit with it", () => {
    expect(show("1 cup (240 g) flour", 2)).toBe("[2 cups] ([480 g]) flour");
    expect(show("1 cup / 240 ml milk", 0.5)).toBe("[1/2 cup] / [120 ml] milk");
    expect(show("2 lb (900 g) chicken", 2)).toBe("[4 lb] ([1.8 kg]) chicken");
  });

  it("leaves a bracket it can't place as written, and marks it", () => {
    expect(show("2 slices (1 oz each) cheese", 2)).toBe("[4 slices] ({1 oz} each) cheese");
    expect(show("3 cloves (15 g) garlic", 2)).toBe("[6 cloves] ({15 g}) garlic");
  });

  it("writes amounts the friendly way", () => {
    expect(show("8 tablespoons butter", 2)).toBe("[1 cup] butter");
    expect(show("8 tablespoons butter", 1.5)).toBe("[3/4 cup] butter");
    expect(show("8 Tbsp butter", 0.5)).toBe("[1/4 cup] butter");
    expect(show("2 teaspoons vanilla", 1.5)).toBe("[1 Tbsp] vanilla");
    // Not "1 1/3 Tbsp".
    expect(show("2 teaspoons vanilla", 2)).toBe("[4 teaspoons] vanilla");
    expect(show("1 tablespoon sugar", 0.5)).toBe("[1 1/2 tsp] sugar");
    // Not "5/8 cup".
    expect(show("1 cup plus 2 tablespoons flour", 0.5)).toBe("[9 Tbsp] flour");
    expect(show("8 oz cream cheese", 2)).toBe("[1 lb] cream cheese");
    expect(show("½ cup sugar", 1.5)).toBe("[¾ cup] sugar");
    expect(show("about 2 cups stock", 2)).toBe("[about 4 cups] stock");
    expect(show("2-3 cloves garlic", 2)).toBe("[4-6 cloves] garlic");
    expect(show("1 cup sugar or 1 tablespoon honey", 2)).toBe(
      "[2 cups] sugar or [2 tablespoons] honey",
    );
  });

  it("counts and items follow the amount", () => {
    expect(show("1 large egg", 2)).toBe("[2] large [eggs]");
    expect(show("3 large eggs", 1.5)).toBe("[4 1/2] large eggs");
    expect(show("1 tomato, diced", 2)).toBe("[2] [tomatoes], diced");
    expect(show("2 eggs", 0.5)).toBe("[1] [egg]");
  });

  it("leaves a pinch alone, and a held line at its amount", () => {
    expect(show("pinch of salt", 2)).toBe("pinch of salt");
    expect(show("2 cups flour", 2, "written", true)).toBe("2 cups flour");
    // Held still converts.
    expect(show("8 oz cream cheese", 2, "metric", true)).toBe("[225 g] cream cheese");
  });
});

describe("converting units", () => {
  it("converts to metric, keeping spoons, and never weight to volume", () => {
    expect(show("8 oz cream cheese", 1, "metric")).toBe("[225 g] cream cheese");
    expect(show("½ cup sugar", 1, "metric")).toBe("[120 ml] sugar");
    expect(show("2 lb chicken thighs", 1, "metric")).toBe("[905 g] chicken thighs");
    expect(show("3 lb beef", 1, "metric")).toBe("[1.36 kg] beef");
    expect(show("2 teaspoons vanilla", 1, "metric")).toBe("2 teaspoons vanilla");
    // Spoons stay spoons in metric, never a cup.
    expect(show("2 tablespoons sugar", 2, "metric")).toBe("[4 tablespoons] sugar");
    expect(show("2 cups buttermilk", 2, "metric")).toBe("[950 ml] buttermilk");
    expect(show("6 cups stock", 2, "metric")).toBe("[2.85 l] stock");
    expect(show("1 bag (16 oz) chocolate chips", 2, "metric")).toBe(
      "[2 bags] ([455 g each]) chocolate chips",
    );
    expect(show("2 (14.5-oz) cans diced tomatoes", 1, "metric")).toBe(
      "2 ([410 g]) cans diced tomatoes",
    );
  });

  it("converts to US", () => {
    expect(show("500 g flour", 1, "us")).toBe("[17 2/3 oz] flour");
    expect(show("1 kg potatoes", 1, "us")).toBe("[2 1/4 lb] potatoes");
    expect(show("250 ml milk", 1, "us")).toBe("[1 cup] milk");
    expect(show("15 ml oil", 1, "us")).toBe("[1 Tbsp] oil");
  });

  it("leaves a line that already gives the other system", () => {
    expect(show("1 cup / 240 ml milk", 1, "metric")).toBe("1 cup / 240 ml milk");
    expect(show("1 cup (240 g) flour", 1, "metric")).toBe("1 cup (240 g) flour");
    expect(show("2 lb (900 g) chicken", 1, "us")).toBe("2 lb (900 g) chicken");
  });
});

describe("scaling a step", () => {
  it("scales measured amounts, never times, temperatures, pans or counts", () => {
    const step =
      "Stir in 1/2 cup of the sugar and bake 25 minutes at 350°F in a 9-inch pan with 2 eggs.";
    expect(marked(showStep(step, { factor: 2, units: "written" }))).toBe(
      "Stir in [1 cup] of the sugar and bake 25 minutes at 350°F in a 9-inch pan with 2 eggs.",
    );
    expect(marked(showStep(step, { factor: 1, units: "metric" }))).toBe(
      "Stir in [120 ml] of the sugar and bake 25 minutes at 350°F in a 9-inch pan with 2 eggs.",
    );
    expect(showStep(step, { factor: 1, units: "written" }).changed).toBe(false);
  });

  it("keeps one piece's size: more cookies, not bigger ones", () => {
    const doubled = { factor: 2, units: "written" } as const;
    const cookies =
      "With clean hands, roll ¼ cupfuls (60 ml) of the mixture into balls. Bake for 20 minutes.";
    expect(showStep(cookies, doubled).changed).toBe(false);
    for (const step of [
      "Pour in ¼ cup of batter per pancake.",
      "Drop 2 tablespoons of dough onto the tray, 5 cm apart.",
      "Spoon 1/3 cup into each muffin case.",
      "Roll 1 tablespoon into balls and flatten slightly.",
      "Drop heaped tablespoonfuls (30 ml) onto the tray.",
      "Use 2 tablespoons per cookie.",
    ]) {
      expect(showStep(step, doubled).changed, step).toBe(false);
    }
    // Still converted to the units chosen.
    expect(
      marked(showStep("Pour in ¼ cup of batter per pancake.", { factor: 2, units: "metric" })),
    ).toBe("Pour in [59 ml] of batter per pancake.");
    // The rest of the step still scales.
    expect(marked(showStep("Reserve 1 cup of the mixture for the topping.", doubled))).toBe(
      "Reserve [2 cups] of the mixture for the topping.",
    );
    expect(marked(showStep("Add 1/2 cup sugar, then roll 1 tablespoon into balls.", doubled))).toBe(
      "Add [1 cup] sugar, then roll 1 tablespoon into balls.",
    );
  });

  it("shows part of a step as the whole step shows it (U16)", () => {
    const doubled = { factor: 2, units: "written" } as const;
    const step = "Add 1/2 cup sugar, then press 1 teaspoon of the jam into each ball.";
    // The jam is one ball's share, so it stays a teaspoon, as it does in the step.
    expect(marked(showStepPart(step, 30, 40, doubled))).toBe("1 teaspoon");
    expect(marked(showStepPart(step, 4, 11, doubled))).toBe("[1 cup]");
    expect(marked(showStepPart(step, 4, 11, { factor: 1, units: "written" }))).toBe("1/2 cup");
  });

  it("keeps the full stop after an amount that ends a sentence", () => {
    const doubled = { factor: 2, units: "written" } as const;
    expect(marked(showStep("Stir in 2 tbsp. Serve.", doubled))).toBe("Stir in [1/4 cup]. Serve.");
    expect(marked(showStep("Cook the onion in the stock, reserving 1/4 cup.", doubled))).toBe(
      "Cook the onion in the stock, reserving [1/2 cup].",
    );
    expect(marked(showStep("Add 1 cup.", doubled))).toBe("Add [2 cups].");
    // A unit's own full stop in the middle of a sentence is the unit's.
    expect(marked(showStep("Add 2 tbsp. sugar and stir.", doubled))).toBe(
      "Add [1/4 cup] sugar and stir.",
    );
  });
});

describe("servings and the scale itself", () => {
  it("scales the count and the words that give it", () => {
    expect(scaledServings({ count: 12, yield: "12 regular muffins" }, 2)).toEqual({
      count: 24,
      yield: "24 regular muffins",
    });
    expect(scaledServings({ count: 4, yield: "Serves 4 to 6" }, 1.5)).toEqual({
      count: 6,
      yield: "Serves 6 to 9",
    });
    expect(scaledServings({ count: 1, yield: "One 12x17-inch loaf" }, 2)).toEqual({
      count: 2,
      yield: "Two 12x17-inch loaves",
    });
    expect(scaledServings({ count: 10, yield: "one 9-inch cake" }, 2).yield).toBe(
      "two 9-inch cakes",
    );
    expect(scaledServings({ count: 10, yield: "two 9-inch cakes" }, 0.5).yield).toBe(
      "one 9-inch cake",
    );
    expect(scaledServings({ count: null, yield: "1 pie" }, 2)).toEqual({
      count: null,
      yield: "2 pies",
    });
    expect(scaledServings({ count: 4, yield: "about 12 pancakes" }, 2)).toEqual({
      count: 8,
      yield: "about 24 pancakes",
    });
    expect(scaledServings({ count: 8, yield: "1 (9-inch) pie" }, 0.5)).toEqual({
      count: 4,
      yield: "1/2 (9-inch) pie",
    });
  });

  it("names a factor, and writes amounts", () => {
    expect(factorName(2)).toBe("Doubled");
    expect(factorName(0.5)).toBe("Halved");
    expect(factorName(1.5)).toBe("1½×");
    expect(factorName(1.828)).toBe("about 1¾×");
    expect(amountText(0.33, "cup")).toBe("1/3");
    expect(amountText(0.01, "cup")).toBe("1/8");
    expect(amountText(453.6, "gram")).toBe("455");
    expect(amountText(1.357, "kilogram")).toBe("1.36");
  });

  it("checks a stored scale", () => {
    expect(recipeScale({ factor: 2, held: ["a"] })).toEqual({ factor: 2, held: ["a"] });
    expect(recipeScale({ factor: 0, held: [] })).toBeNull();
    expect(recipeScale({ factor: 1000, held: [] })).toBeNull();
    expect(recipeScale({ factor: 2, held: [1] })).toBeNull();
    expect(recipeScale({ factor: Number.NaN, held: [] })).toBeNull();
    expect(recipeScale(null)).toBeNull();
    // Scaled for another pan (phase F2).
    const pan = {
      shape: "square",
      width: 8,
      length: null,
      depth: null,
      unit: "in",
      cups: null,
      count: 1,
    };
    const pans = { recipe: pan, yours: { ...pan, shape: "rectangle", width: 9, length: 13 } };
    expect(recipeScale({ factor: 1.83, held: [], pans })).toEqual({ factor: 1.83, held: [], pans });
    expect(recipeScale({ factor: 1.83, held: [], pans: { recipe: pan } })).toBeNull();
  });
});

describe("scaling what U28 taught the reader", () => {
  const step = (text: string, factor: number, units: UnitSystem = "written") =>
    marked(showStep(text, { factor, units }));

  it("scales amounts written in words", () => {
    expect(show("a cup and a half of flour", 2)).toBe("[3 cups] of flour");
    expect(show("one and a half cups sugar", 2)).toBe("[three cups] sugar");
    expect(show("a quarter cup olive oil", 2)).toBe("[1/2 cup] olive oil");
    expect(show("two-thirds cup flour", 1.5)).toBe("[one cup] flour");
    expect(show("fifteen cherry tomatoes", 2)).toBe("[30] cherry tomatoes");
    expect(step("Add a cup of water.", 2)).toBe("Add [2 cups] of water.");
    expect(step("Add half a cup of milk.", 2)).toBe("Add [1 cup] of milk.");
    // A tool, a pace or a cake is not an amount.
    expect(step("Using a tablespoon, scoop the dough.", 2)).toBe(
      "Using a tablespoon, scoop the dough.",
    );
    expect(step("Add the stock one cup at a time.", 2)).toBe("Add the stock one cup at a time.");
    expect(step("Make a pound cake.", 2)).toBe("Make a pound cake.");
  });

  it("keeps the words between a number and its unit, and the unit", () => {
    expect(show("1 heaping tablespoon cocoa", 2)).toBe("[2 heaping tablespoons] cocoa");
    expect(show("2 large cloves garlic", 2)).toBe("[4 large cloves] garlic");
    expect(show("a scant teaspoon salt", 2)).toBe("[2 scant teaspoons] salt");
    // A heaping tablespoon isn't a sixteenth of a heaping cup: never written another way.
    expect(show("8 heaping tablespoons cocoa", 2)).toBe("[16 heaping tablespoons] cocoa");
    expect(show("2 packed cups spinach", 1, "metric")).toBe("2 packed cups spinach");
  });

  it("scales counts in notes and alternatives, with what they count", () => {
    expect(show("1/4 cup lemon juice (2 lemons)", 2)).toBe("[1/2 cup] lemon juice ([4] lemons)");
    expect(show("1 tablespoon grated lemon zest (1 lemon)", 2)).toBe(
      "[2 tablespoons] grated lemon zest ([2] [lemons])",
    );
    expect(show("2 large eggs, plus 1 yolk", 2)).toBe("[4] large eggs, plus [2] [yolks]");
    expect(show("Juice of 1 lemon", 2)).toBe("Juice of [2] [lemons]");
    expect(show("Zest of half an orange", 4)).toBe("Zest of [2] [oranges]");
    // What describes each one never scales.
    expect(show("1 pound large shrimp (26 to 30 per pound)", 2)).toBe(
      "[2 pounds] large shrimp (26 to 30 per pound)",
    );
    expect(show("4 chicken breasts, about 6 oz each", 2)).toBe(
      "[8] chicken breasts, about 6 oz each",
    );
  });

  it("scales every amount in the brackets, and the amount after the name", () => {
    // An amount in brackets keeps its own unit: "16 Tbsp", not a second "1 cup".
    expect(show("1/2 cup (8 Tbsp; 113g) butter", 2)).toBe("[1 cup] ([16 Tbsp]; [225g]) butter");
    expect(show("1/4 cup (60g; 4 Tbsp) butter", 2)).toBe("[1/2 cup] ([120g]; [8 Tbsp]) butter");
    expect(show("3/4 cup (12 Tbsp; 170g) butter", 0.5)).toBe("[6 Tbsp] ([6 Tbsp]; [85g]) butter");
    expect(show("2 cups (11 ounces/312 grams) bread flour", 0.5)).toBe(
      "[1 cup] ([5 1/2 ounces]/[155 grams]) bread flour",
    );
    expect(show("Flour, 2 cups", 2)).toBe("Flour, [4 cups]");
    expect(show("Eggs: 2", 1.5)).toBe("Eggs: [3]");
  });

  it("never scales a name, a temperature or a size", () => {
    expect(show("7-Up, for the glaze", 2)).toBe("7-Up, for the glaze");
    expect(show("2% milk, warmed", 2)).toBe("2% milk, warmed");
    expect(show("1 cup warm water (40C)", 2)).toBe("[2 cups] warm water (40C)");
    expect(show("1 #10 can tomatoes", 2)).toBe("[2] #10 [cans] tomatoes");
    expect(step("Preheat the oven to 180C.", 2, "metric")).toBe("Preheat the oven to 180C.");
    expect(step("Add 1 (15-oz.) can black beans.", 2)).toBe("Add 1 (15-oz.) can black beans.");
    expect(step("Add 1 (15-oz.) can black beans.", 1, "metric")).toBe(
      "Add 1 ([425 g]) can black beans.",
    );
    expect(step("Add 1 x 400g tin of tomatoes.", 2)).toBe("Add 1 x 400g tin of tomatoes.");
    expect(step("Line a 12-cup muffin tin.", 2, "metric")).toBe("Line a 12-cup muffin tin.");
  });

  it("joins only amounts of one system, and scales what's taken away on its own", () => {
    expect(show("1 cup 240 ml water", 2)).toBe("[2 cups] [480 ml] water");
    // "minus" stays two amounts, so both scale exactly rather than round to one.
    expect(show("1 cup minus 1 tablespoon sugar", 2)).toBe("[2 cups] minus [2 tablespoons] sugar");
    expect(show("1 cup less 1 tbsp milk", 0.5)).toBe("[1/2 cup] less [1 1/2 tsp] milk");
    expect(show("220g water (about 1 cup minus 1 1/2 teaspoons)", 2)).toBe(
      "[440g] water (about [2 cups] minus [1 Tbsp])",
    );
    expect(show("1 pound, 4 ounces squash", 2)).toBe("[2 1/2 pounds] squash");
  });
});

describe("what the review of U28 found (2026-11-29)", () => {
  const step = (text: string, factor: number, units: UnitSystem = "written") =>
    marked(showStep(text, { factor, units }));

  it("never scales a pan's or a sheet's size in brackets", () => {
    expect(show("1 (9 by 13-inch) pan", 2)).toBe("[2] (9 by 13-inch) [pans]");
    expect(show("1 (8 1/2 by 4 1/2-inch) loaf pan", 2)).toBe(
      "[2] (8 1/2 by 4 1/2-inch) loaf [pans]",
    );
    expect(show("1 (9x5) loaf pan", 2)).toBe("[2] (9x5) loaf [pans]");
    expect(show("1 (9 1/2 by 10-inch) sheet pastry dough", 0.5)).toBe(
      "[1/2] (9 1/2 by 10-inch) sheet pastry dough",
    );
    expect(show("9x13 pan, greased", 2)).toBe("9x13 pan, greased");
  });

  it("never scales a count that describes each pack or grade", () => {
    expect(show("1 lb shrimp (16/20 count)", 2)).toBe("[2 lb] shrimp (16/20 count)");
    expect(show("1 lb shrimp (21/25)", 2)).toBe("[2 lb] shrimp (21/25)");
    expect(show("1 lb jumbo shrimp (16-20 count)", 2)).toBe("[2 lb] jumbo shrimp (16-20 count)");
    expect(show("1 package hot dog buns (8 count)", 2)).toBe("[2 packages] hot dog buns (8 count)");
    expect(show("1 pkg. (8 ct.) buns", 2)).toBe("[2 pkg] (8 ct.) buns");
    expect(show("1 package (12) hot dog buns", 2)).toBe("[2 packages] (12) hot dog buns");
    expect(show("1 cup (2/3 full) water", 2)).toBe("[2 cups] (2/3 full) water");
  });

  it("reads one-and-a-half, an eighth, and a cup and a quarter", () => {
    expect(show("one-and-a-half cups flour", 2)).toBe("[three cups] flour");
    expect(show("one-and-a-half cups flour", 1, "metric")).toBe("[355 ml] flour");
    expect(show("1-and-a-half cups flour", 2)).toBe("[3 cups] flour");
    expect(show("1 & 1/2 cups rolled oats", 2)).toBe("[3 cups] rolled oats");
    expect(step("Add one-and-a-half cups of milk.", 2)).toBe("Add [three cups] of milk.");
    expect(show("one eighth teaspoon salt", 2)).toBe("[1/4 teaspoon] salt");
    expect(show("a half to one cup stock", 2)).toBe("[1 to 2 cups] stock");
    expect(step("Add 3/4 of a cup of sauce.", 2)).toBe("Add [1 1/2 cups] of sauce.");
    expect(show("a cup and a quarter of flour", 2)).toBe("[2 1/2 cups] of flour");
    expect(show("a pound and a quarter of beef", 2)).toBe("[2 1/2 pounds] of beef");
  });

  it("never scales the number after a label that isn't an ingredient", () => {
    for (const line of ["Oven: 350", "Temp: 375", "Calories: 250", "pH: 4.6", "Altitude: 5000"]) {
      expect(show(line, 2)).toBe(line);
    }
    for (const line of ["Speed: 4", "Rack: 2", "Hydration: 75", "Servings: 8", "Yield: 24"]) {
      expect(show(line, 2)).toBe(line);
    }
    expect(show("Eggs: 2", 2)).toBe("Eggs: [4]");
    expect(show("Eggs: one", 2)).toBe("Eggs: [two]");
    expect(show("Part 1: 3 eggs", 2)).toBe("Part 1: [6] eggs");
    expect(show("one-pot pasta sauce", 2)).toBe("one-pot pasta sauce");
    expect(show("a la carte sauce", 2)).toBe("a la carte sauce");
  });

  it("keeps what a package holds, for the new packages too", () => {
    expect(show("1 sleeve (4 oz) crackers", 2)).toBe("[2 sleeves] ([4 oz each]) crackers");
    expect(show("1 sleeve (4 oz) crackers", 1, "metric")).toBe("1 sleeve ([115 g]) crackers");
    expect(show("1 pouch (3 oz) tuna", 2)).toBe("[2 pouches] ([3 oz each]) tuna");
    expect(show("1 punnet (250 g) strawberries", 2)).toBe(
      "[2 punnets] ([250 g each]) strawberries",
    );
    // Can't tell whether it's each or all: left as written once scaled, but still converted.
    expect(show("2 squares (2 oz) chocolate", 2)).toBe("[4 squares] ({2 oz}) chocolate");
    expect(show("2 squares (2 oz) chocolate", 1, "metric")).toBe("2 squares ([57 g]) chocolate");
    expect(show("2 cups chicken stock or 1 can (14 oz)", 2)).toBe(
      "[4 cups] chicken stock or [2 cans] ([14 oz each])",
    );
  });

  it("never scales how something is cut", () => {
    expect(show("1 (3 pound) chicken, cut into 6 pieces", 2)).toBe(
      "[2] (3 pound) [chickens], cut into 6 pieces",
    );
    expect(show("3 tablespoons butter, cut into 3 pieces", 0.5)).toBe(
      "[1 1/2 tablespoons] butter, cut into 3 pieces",
    );
    expect(show("1 1/2 kilograms chicken thighs (each cut in 2)", 2)).toBe(
      "[3 kilograms] chicken thighs (each cut in 2)",
    );
    expect(step("Roll into 1 tablespoon balls.", 2)).toBe("Roll into 1 tablespoon balls.");
    expect(step("Pour into 6 (6 oz) ramekins.", 2)).toBe("Pour into 6 (6 oz) ramekins.");
    expect(step("Spray 2 (12-cup) muffin pans.", 2)).toBe("Spray 2 (12-cup) muffin pans.");
  });

  it("writes a joined amount in its two units when one unit can't say it exactly", () => {
    expect(show("1 cup plus 1 tbsp milk", 2)).toBe("[2 cups plus 2 tbsp] milk");
    expect(show("1 cup plus 1 tbsp milk", 1.5)).toBe("[1 1/2 cups plus 1 1/2 tbsp] milk");
    expect(show("3 tablespoons plus 1 teaspoon sugar", 2)).toBe(
      "[6 tablespoons plus 2 teaspoons] sugar",
    );
    expect(show("1 lb 4 oz pork", 1.5)).toBe("[1 lb 14 oz] pork");
    // Exact in one unit, or only roughly: one amount, as before.
    expect(show("1 cup plus 2 tablespoons flour", 2)).toBe("[2 1/4 cups] flour");
    expect(show("about 1 cup plus 1 tbsp milk", 2)).toBe("[about 2 1/4 cups] milk");
  });

  it("makes the right word plural or singular", () => {
    expect(show("2 large heirloom tomatoes or 4 small roma tomatoes", 0.5)).toBe(
      "[1] large heirloom [tomato] or [2] small roma tomatoes",
    );
    expect(show("2 large eggs plus 1 large yolk", 0.5)).toBe(
      "[1] large [egg] plus [1/2] large yolk",
    );
    expect(show("1 large or 2 small shallots", 2)).toBe("[2] large or [4] small shallots");
    expect(show("1 egg beaten with 1 tablespoon milk", 2)).toBe(
      "[2] [eggs] beaten with [2 tablespoons] milk",
    );
    expect(show("1 lb spinach ravioli (about 30 ravioli)", 2)).toBe(
      "[2 lb] spinach ravioli (about [60] ravioli)",
    );
    expect(show("1 sprinkle cinnamon", 2)).toBe("[2 sprinkles] cinnamon");
    expect(show("zest of 1 lemon*", 2)).toBe("zest of [2] [lemons]*");
  });
});

describe("what a baker would know (U28 part 2, owner's choice 2026-11-29)", () => {
  it("scales and converts the parts of a divided amount with it", () => {
    const butter = "3 Tbsp butter, divided (2 for the pan, 1 for the crust)";
    expect(show(butter, 2)).toBe("[6 Tbsp] butter, divided ([4] for the pan, [2] for the crust)");
    expect(show(butter, 1, "metric")).toBe(butter);
    const sugar = "2 cups sugar (1 1/2 for the cake, 1/2 for the topping)";
    expect(show(sugar, 2)).toBe("[4 cups] sugar ([3] for the cake, [1] for the topping)");
    expect(show(sugar, 1, "metric")).toBe(
      "[475 ml] sugar ([355 ml] for the cake, [120 ml] for the topping)",
    );
    expect(show("1 cup milk, divided: 3/4 and 1/4", 2)).toBe(
      "[2 cups] milk, divided: [1 1/2] and [1/2]",
    );
    expect(show("3 eggs, divided (2 for the batter, 1 for the wash)", 2)).toBe(
      "[6] eggs, divided ([4] for the batter, [2] for the wash)",
    );
    expect(show("24 chocolate wafers, divided 16 and 8", 0.5)).toBe(
      "[12] chocolate wafers, divided [8] and [4]",
    );
  });

  it("writes a part in a unit that says it, when the shared unit can't", () => {
    const cheese = "1 cup cheese, divided (3/4 for the filling, 1/4 for the top)";
    expect(show(cheese, 0.5)).toBe(
      "[1/2 cup] cheese, divided ([6 Tbsp] for the filling, [1/8 cup] for the top)",
    );
    expect(show(cheese, 0.75)).toBe(
      "[3/4 cup] cheese, divided ([9 Tbsp] for the filling, [3 Tbsp] for the top)",
    );
    expect(show("1 cup flour, divided (2/3 and 1/3)", 0.5)).toBe(
      "[1/2 cup] flour, divided ([1/3 cup] and [2 1/2 Tbsp])",
    );
  });

  it("leaves numbers in brackets that a baker wouldn't read as parts", () => {
    expect(show("2 cups flour (plus 2 for dusting)", 2)).toBe(
      "[4 cups] flour (plus 2 for dusting)",
    );
    expect(show("3 cups strawberries (2 for garnish)", 2)).toBe(
      "[6 cups] strawberries (2 for garnish)",
    );
    expect(show("2 Tbsp oil (1 for each batch)", 2)).toBe("[1/4 cup] oil (1 for each batch)");
  });

  it("writes a part's unit once the whole is shown in another", () => {
    expect(show("4 Tbsp butter, divided (3 for the pan, 1 for brushing)", 2)).toBe(
      "[1/2 cup] butter, divided ([6 Tbsp] for the pan, [2 Tbsp] for brushing)",
    );
    expect(show("1 1/2 and 1/2 cups flour, divided", 1, "metric")).toBe(
      "[355 ml] and [120 ml] flour, divided",
    );
    expect(show("1 1/2 and 1/2 cups flour, divided", 2)).toBe("[3] and [1 cups] flour, divided");
  });

  it("scales the measures a baker knows as counts, and leaves them as written to convert", () => {
    expect(show("1 spoonful Dijon mustard", 2)).toBe("[2 spoonfuls] Dijon mustard");
    expect(show("1 spoonful Dijon mustard", 2, "metric")).toBe("[2 spoonfuls] Dijon mustard");
    expect(show("1 spoonful Dijon mustard", 1, "metric")).toBe("1 spoonful Dijon mustard");
    expect(show("1 spoonful Dijon mustard", 1, "us")).toBe("1 spoonful Dijon mustard");
    expect(show("2 spoonfuls sugar", 0.5)).toBe("[1 spoonful] sugar");
    // "a spoonful of", like "a pinch of", is left as written.
    expect(show("a spoonful of honey", 2)).toBe("a spoonful of honey");
    expect(show("a glass of wine", 2)).toBe("a glass of wine");
    expect(show("1 heaping spoonful mustard", 2)).toBe("[2 heaping spoonfuls] mustard");
    expect(show("1 handful parsley", 2)).toBe("[2 handfuls] parsley");
    expect(show("1 knob butter", 2)).toBe("[2 knobs] butter");
    expect(show("1 dollop cream", 2)).toBe("[2 dollops] cream");
    expect(show("1 splash milk", 2)).toBe("[2 splashes] milk");
    expect(show("1 glug olive oil", 2)).toBe("[2 glugs] olive oil");
    expect(show("1 drizzle honey", 2)).toBe("[2 drizzles] honey");
    expect(show("1 sprig rosemary", 2)).toBe("[2 sprigs] rosemary");
    expect(show("1 pinch salt", 2)).toBe("[2 pinches] salt");
    expect(show("1 dash bitters", 2)).toBe("[2 dashes] bitters");
    expect(show("1 smidgen cayenne", 2)).toBe("[2 smidgens] cayenne");
    expect(show("1 scoop ice cream", 2)).toBe("[2 scoops] ice cream");
    expect(show("1 ladle stock", 2)).toBe("[2 ladles] stock");
    expect(show("1 ladleful stock", 2)).toBe("[2 ladlefuls] stock");
    expect(show("1 bunch cilantro", 2)).toBe("[2 bunches] cilantro");
    expect(show("1 dessertspoonful sugar", 2)).toBe("[2 dessertspoonfuls] sugar");
    expect(show("1 teacup flour", 2)).toBe("[2 teacups] flour");
    expect(show("1 mugful water", 2)).toBe("[2 mugfuls] water");
    expect(show("1 glass of wine", 2)).toBe("[2 glasses] of wine");
    expect(show("1 slosh wine", 2)).toBe("[2 sloshes] wine");
    expect(show("1 shake Tabasco", 2)).toBe("[2 shakes] Tabasco");
    expect(show("1 squeeze lemon", 2)).toBe("[2 squeezes] lemon");
    expect(show("1 fistful mint", 2)).toBe("[2 fistfuls] mint");
    // Nothing marked as left unchanged, scaled or converted.
    for (const units of ["written", "us", "metric"] as const) {
      const line = showIngredient("2 handfuls spinach", { factor: 2, units });
      expect(line.pieces.some((p) => p.unchanged)).toBe(false);
    }
  });

  it("leaves a spoonful, a mug or a glass in a method as written: a pace or a portion", () => {
    expect(
      marked(
        showStep("Let one spoonful soak in before adding the next.", {
          factor: 2,
          units: "written",
        }),
      ),
    ).toBe("Let one spoonful soak in before adding the next.");
    expect(
      marked(showStep("Add a glass of wine and 1 cup of stock.", { factor: 2, units: "written" })),
    ).toBe("Add a glass of wine and [2 cups] of stock.");
  });
});
