// The hand-made catalogue of ways recipes write amounts and times (U28, 2026-11-29): 1,192 lines
// invented for it, never a person's recipe. Each line says what a careful cook reads:
//
//   {span|spec}   an amount. spec: "1.5 cup", "2-3 tbsp @alt", "1 can @main", "14.5 oz @size",
//                 "_ pinch" (a unit with no number: "a pinch of salt"). Roles: @main (the first
//                 amount on the line unless it says), @alt, @size, @other (after the first).
//   <span|secs>   a time in a step: "<1 1/2 hours|5400>", "<2-3 minutes|120-180>".
//   [span|temp]   a temperature: "[350°F|350F]", "[gas mark 4|gas4]". Never an amount.
//   ?(span)       Fennl can't read it, and shows a "?" with a dashed underline (shared/readingGaps.ts).
//
// Tested by readingCatalogue.test.ts. Add a line here when a new way of writing turns up.

export const CATALOGUE: { group: string; kind: "ingredient" | "step"; lines: string }[] = [
  {
    group: "mixed numbers and fractions",
    kind: "ingredient",
    lines: `
{1 1/2 cups|1.5 cup} all-purpose flour
{1-1/2 cups|1.5 cup} sugar
{1½ cups|1.5 cup} milk
{1 ½ cups|1.5 cup} milk
{1.5 cups|1.5 cup} chicken stock
{1 and 1/2 cups|1.5 cup} rolled oats
{2 1/4 teaspoons|2.25 tsp} active dry yeast
{2¼ tsp|2.25 tsp} instant yeast
{3/4 cup|0.75 cup} brown sugar, packed
{¾ cup|0.75 cup} buttermilk
{1/3 cup|1/3 cup} vegetable oil
{⅓ cup|1/3 cup} honey
{2/3 cup|2/3 cup} heavy cream
{⅔ cup|2/3 cup} cocoa powder
{1/8 teaspoon|0.125 tsp} cayenne pepper
{⅛ tsp|0.125 tsp} ground cloves
{3/8 cup|0.375 cup} water
{5/8 cup|0.625 cup} milk
{1 3/4 cups|1.75 cup} cake flour
{1¾ cups|1.75 cup} powdered sugar
{2 2/3 cups|2.6667 cup} shredded coconut
{2⅔ cups|2.6667 cup} flour
{0.5 cup|0.5 cup} butter
{.5 cup|0.5 cup} butter
{0.25 tsp|0.25 tsp} nutmeg
{1.25 cups|1.25 cup} water
{2.5 lb|2.5 lb} chuck roast
{1.5 kg|1.5 kg} pork shoulder
{0.75 oz|0.75 oz} fresh basil
{12.5 ounces|12.5 oz} sweetened condensed milk
{1 1/4 lb|1.25 lb} ground turkey
{4 1/2 cups|4.5 cup} bread flour
{1-3/4 cups|1.75 cup} sugar
{1 - 1/2 cups|1.5 cup} water
{2-1/2 tablespoons|2.5 tbsp} cornstarch
{1 1/2 tsp|1.5 tsp} baking soda
{1 1/2 Tbsp|1.5 tbsp} soy sauce
{½ teaspoon|0.5 tsp} salt
{½ tsp|0.5 tsp} ground cinnamon
{¼ cup|0.25 cup} chopped parsley
{1/4 cup|0.25 cup} lemon juice
{1/2 cup|0.5 cup} chopped walnuts
{1/2 lb|0.5 lb} bacon
{3 1/2 oz|3.5 oz} dark chocolate
{3½ oz|3.5 oz} prosciutto
{1 1/3 cups|1.3333 cup} sugar
{1⅓ cups|1.3333 cup} sugar
{1 5/8 cups|1.625 cup} flour
{2 3/4 cups|2.75 cup} flour
{6 3/4 oz|6.75 oz} tuna
{10 3/4 ounces|10.75 oz} condensed soup
{1 1/2 pounds|1.5 lb} boneless chicken thighs
{2 1/2 quarts|2.5 qt} water
{1/2 pint|0.5 pt} heavy cream
{1/16 teaspoon|0.0625 tsp} cayenne
{3 cups|3 cup} chicken broth
{2 eggs|2}
{3 large eggs|3}, beaten
{1 egg yolk|1}
{12 ounces|12 oz} spaghetti
`,
  },
  {
    group: "ranges",
    kind: "ingredient",
    lines: `
{2-3 cloves|2-3 clove} garlic, minced
{2 to 3 cloves|2-3 clove} garlic
{2 or 3 cloves|2-3 clove} garlic
{2–3 tablespoons|2-3 tbsp} olive oil
{2 – 3 tablespoons|2-3 tbsp} water
{1-2 tsp|1-2 tsp} chili flakes
{1 to 2 teaspoons|1-2 tsp} hot sauce
{1/2-1 teaspoon|0.5-1 tsp} red pepper flakes
{½–1 tsp|0.5-1 tsp} salt
{1/2 to 3/4 cup|0.5-0.75 cup} milk
{3/4-1 cup|0.75-1 cup} water
{1 to 1 1/2 cups|1-1.5 cup} buttermilk
{1-1 1/2 cups|1-1.5 cup} buttermilk
{2 1/2-3 cups|2.5-3 cup} flour
{2½–3 cups|2.5-3 cup} flour
{1-1/2 to 2 cups|1.5-2 cup} broth
{4-6 chicken thighs|4-6}
{6-8 small potatoes|6-8}
{2 or 3 eggs|2-3}
{3-4 tbsp|3-4 tbsp} milk
{3–4 Tbsp|3-4 tbsp} cold water
{8-10 oz|8-10 oz} mushrooms
{8 to 10 ounces|8-10 oz} mushrooms
{1–1½ lb|1-1.5 lb} ground beef
{1.5-2 kg|1.5-2 kg} beef brisket
{200-250 g|200-250 g} spinach
{200–250ml|200-250 ml} milk
{1 or 2 jalapeños|1-2}, seeded
{1-2 limes|1-2}, juiced
{two to three cups|2-3 cup} flour
{one or two|1-2} bay leaves
{2 to 4 tablespoons|2-4 tbsp} butter
{4- to 5-pound|4-5 lb} chicken
{1|1} ({4- to 5-pound|4-5 lb @size}) chicken
{12-to-14-pound|12-14 lb} turkey
{3 to 4 pounds|3-4 lb} beef short ribs
{1-2 cups|1-2 cup} chicken stock, as needed
{5-6 cups|5-6 cup} vegetable oil, for frying
{1-1½ cups|1-1.5 cup} water
`,
  },
  {
    group: "amounts in words",
    kind: "ingredient",
    lines: `
{one cup|1 cup} sugar
{two cups|2 cup} flour
{three tablespoons|3 tbsp} butter
{four eggs|4}
{six cloves|6 clove} garlic
{twelve ounces|12 oz} pasta
{ten|10} fresh basil leaves
{a cup|1 cup} of milk
{a tablespoon|1 tbsp} of honey
{an ounce|1 oz} of dark rum
{a teaspoon|1 tsp} of vanilla
{half a cup|0.5 cup} of milk
{half a teaspoon|0.5 tsp} salt
{half cup|0.5 cup} sugar
{quarter cup|0.25 cup} olive oil
{a quarter cup|0.25 cup} olive oil
{a quarter of a cup|0.25 cup} maple syrup
{a half cup|0.5 cup} raisins
{one-half cup|0.5 cup} butter
{one half cup|0.5 cup} milk
{one-third cup|1/3 cup} sugar
{a third of a cup|1/3 cup} oil
{two-thirds cup|2/3 cup} flour
{two thirds of a cup|2/3 cup} cream
{three-quarters cup|0.75 cup} milk
{three-quarters of a cup|0.75 cup} milk
{three quarters cup|0.75 cup} water
{a cup and a half|1.5 cup} of flour
{one and a half cups|1.5 cup} flour
{one and one-half cups|1.5 cup} sugar
{1 and a half cups|1.5 cup} flour
{one and a half teaspoons|1.5 tsp} salt
{two and a half cups|2.5 cup} water
{a dozen|1 doz} eggs
{1 dozen|1 doz} eggs
{half a dozen|0.5 doz} eggs
{2 dozen|2 doz} clams
{a dozen and a half|1.5 doz} oysters
{1½ dozen|1.5 doz} rolls
{a couple of|2} carrots
{a couple|2} bay leaves
{a couple of tablespoons|2 tbsp} butter
{a couple tablespoons|2 tbsp} olive oil
a few sprigs fresh thyme
a few basil leaves
a few dashes hot sauce
several cloves garlic
a little milk
some flour, for dusting
{half a lemon|0.5}
{half an onion|0.5}, finely diced
{half a head|0.5 head} of cabbage
{a head|1 head} of garlic
{a bunch|1 bunch} of cilantro
{a sprig|1 sprig} of rosemary
{a stick|1 stick} of butter
{a can|1 can} of chickpeas
{a pound|1 lb} of ground beef
{a quart|1 qt} of buttermilk
{a pint|1 pt} of cream
{a liter|1 l} of milk
{a|1 can} {14-ounce|14 oz @size} can of coconut milk
{fifteen|15} cherry tomatoes
{twenty|20} vanilla wafers
{one|1} onion, chopped
{One|1} {9-inch|9 in @size} pie crust
{Two|2} large eggs
{eight ounces|8 oz} cream cheese
`,
  },
  {
    group: "approximations and words between number and unit",
    kind: "ingredient",
    lines: `
{about 2 cups|2 cup} cooked rice
{approximately 1 pound|1 lb} green beans
{approx. 500g|500 g} potatoes
{around 1 cup|1 cup} water
{roughly 2 tablespoons|2 tbsp} chopped dill
{~2 cups|2 cup} broth
{2 cups|2 cup} ({about 10 oz|10 oz @alt}) frozen peas
scant {1 cup|1 cup} sugar
{1 scant cup|1 cup} sugar
{1 cup|1 cup}, scant, sugar
heaping {1/2 cup|0.5 cup} peanut butter
{1 heaping tablespoon|1 tbsp} cocoa
{1 heaping tsp|1 tsp} baking powder
{1 heaped tsp|1 tsp} cumin
{2 heaped tablespoons|2 tbsp} flour
{1 rounded tablespoon|1 tbsp} sugar
{1 level teaspoon|1 tsp} baking soda
{1 generous cup|1 cup} grated cheese
generous {1/4 cup|0.25 cup} olive oil
{2 packed cups|2 cup} spinach
{1 lightly packed cup|1 cup} basil leaves
{2 cups|2 cup} packed brown sugar
{1 cup|1 cup} firmly packed light brown sugar
{1 good tablespoon|1 tbsp} mustard
{2 big handfuls|2 handful} spinach
{1 large handful|1 handful} parsley
{1 small bunch|1 bunch} chives
{1 large bunch|1 bunch} kale
{2 large cloves|2 clove} garlic
{3 fat cloves|3 clove} garlic
{1 large can|1 can} crushed tomatoes
{2 small cans|2 can} tomato paste
{1 medium head|1 head} cauliflower
{1 small head|1 head} garlic
{2 heaping cups|2 cup} chopped kale
{1 slightly heaping cup|1 cup} flour
{1 full cup|1 cup} milk
{a good pinch|_ pinch} of salt
{a large pinch|_ pinch} of saffron
{a generous pinch|_ pinch} of chili flakes
small {handful|_ handful} parsley, chopped
{a big handful|_ handful} of spinach
{2 cups|2 cup} or so of water
{1 cup|1 cup} more or less broth
{a scant teaspoon|1 tsp} salt
{a heaping tablespoon|1 tbsp} of flour
{a level tablespoon|1 tbsp} of sugar
{just under 1 cup|1 cup} sugar
{just over 2 cups|2 cup} flour
{1 cup|1 cup} minus {1 tablespoon|1 tbsp} sugar
{4 cups|4 cup} (approximately) chicken broth
`,
  },
  {
    group: "compound amounts",
    kind: "ingredient",
    lines: `
{1 cup plus 2 tablespoons|1.125 cup} flour
{1 cup + 2 tbsp|1.125 cup} milk
{1 cup + 2 Tbsp.|1.125 cup} sugar
{1 lb 4 oz|1.25 lb} pork belly
{1 lb. 4 oz.|1.25 lb} ham
{1 pound 8 ounces|1.5 lb} potatoes
{1 pound, 4 ounces|1.25 lb} butternut squash
{2 lbs 8 oz|2.5 lb} chicken wings
{1 tablespoon and 1 teaspoon|1.3333 tbsp} lemon juice
{3 tablespoons plus 1 teaspoon|3.3333 tbsp} sugar
{1/4 cup plus 2 tablespoons|0.375 cup} water
{¼ cup + 2 tablespoons|0.375 cup} milk
{1/2 cup plus 1 tablespoon|0.5625 cup} oil
{2 cups|2 cup} minus {2 tablespoons|2 tbsp} flour
{1 kg 200 g|1.2 kg} beef
{1 pint 2 fl oz|1.125 pt} milk
{1 tbsp + 1 tsp|1.3333 tbsp} vanilla
{2 tbsp. + 2 tsp.|2.6667 tbsp} butter
{1 cup and 2 tablespoons|1.125 cup} sugar
{1 cup plus 1/3 cup|1.3333 cup} sugar
{1 lb 2 oz|1.125 lb} spaghetti
{1lb 2oz|1.125 lb} flour
{1 c. + 2 T.|1.125 cup} flour
{4 cups plus 2 tablespoons|4.125 cup} flour
`,
  },
  {
    group: "packages and sizes",
    kind: "ingredient",
    lines: `
{1|1 can} ({14.5-ounce|14.5 oz @size}) can diced tomatoes
{1|1 can} ({14.5 oz|14.5 oz @size}) can diced tomatoes
{2|2 can} ({15-ounce|15 oz @size}) cans black beans, rinsed
{2|2 can} ({15 oz.|15 oz @size}) cans chickpeas
{1|1 can} {15 oz|15 oz @size} can tomato sauce
{1|1 can} {15-oz.|15 oz @size} can pumpkin puree
{1|1 can} {13.5-ounce|13.5 oz @size} can coconut milk
{1|1 package} {8-ounce|8 oz @size} package cream cheese, softened
{2|2 package} {8 oz|8 oz @size} packages cream cheese
{1|1 can} {10 3/4 oz|10.75 oz @size} can cream of mushroom soup
{1|1 can} ({10 3/4 ounce|10.75 oz @size}) can condensed soup
{1 can|1 can} ({10.75 oz|10.75 oz @alt}) cream of chicken soup
{1 can|1 can} ({15 ounces|15 oz @alt}) black beans, drained
{1 can|1 can} ({14 oz|14 oz @alt}) sweetened condensed milk
{2 cans|2 can} ({14.5 oz each|14.5 oz @alt}) fire-roasted tomatoes
{2 cans|2 can} ({15 oz.|15 oz @alt}) kidney beans
{One|1 can} {15-ounce|15 oz @size} can pumpkin
{Two|2 can} {28-ounce|28 oz @size} cans whole tomatoes
{2|2 can} x {400g|400 g @size} tins chopped tomatoes
{2 x|2 can} {400g|400 g @size} tins chopped tomatoes
{1 x|1 can} {400g|400 g @size} tin coconut milk
{2|2 can} × {400 g|400 g @size} tins chickpeas
{400g|400 g} tin chopped tomatoes
{1|1 can} {400g|400 g @size} can chickpeas
{2 tins|2 can} ({400g each|400 g @alt}) tomatoes
{1 tin|1 can} ({400ml|400 ml @alt}) coconut milk
{one|1} {9-inch|9 in @size} pie crust
{1|1} ({9-inch|9 in @size}) unbaked pie crust
{1|1} {9-inch|9 in @size} deep-dish pie shell
{2|2} {9-inch|9 in @size} refrigerated pie crusts
{1 stick|1 stick} butter
{1 stick|1 stick} ({1/2 cup|0.5 cup @alt}) unsalted butter
{2 sticks|2 stick} ({1 cup|1 cup @alt}) butter, softened
{1/2 cup|0.5 cup} ({1 stick|1 stick @alt}) butter, melted
{8 tablespoons|8 tbsp} ({1 stick|1 stick @alt}) unsalted butter
{1½ sticks|1.5 stick} butter
{a|1 piece} {2-inch|2 in @size} piece ginger, peeled
{1|1 piece} {2-inch|2 in @size} piece fresh ginger
{1|1 piece} ({1-inch|1 in @size}) piece ginger, grated
{2 inch|2 in @size} {piece|_ piece} of ginger
{1|1 piece} {5cm|5 cm @size} piece ginger
{1 envelope|1 envelope} unflavored gelatin
{1 envelope|1 envelope} ({1/4 ounce|0.25 oz @alt}) active dry yeast
{1|1 package} ({1/4-ounce|0.25 oz @size}) package active dry yeast
{1|1 envelope} {1/4-ounce|0.25 oz @size} envelope yeast
{1 packet|1 package} ranch seasoning mix
{1 package|1 package} ({3.4 oz|3.4 oz @alt}) instant vanilla pudding
{1|1 box} ({3.4-ounce|3.4 oz @size}) box instant pudding mix
{1 box|1 box} yellow cake mix
{1|1 box} {15.25 oz|15.25 oz @size} box yellow cake mix
{1 jar|1 jar} ({24 oz|24 oz @alt}) marinara sauce
{1|1 jar} {16-ounce|16 oz @size} jar salsa
{1 bag|1 bag} ({12 oz|12 oz @alt}) chocolate chips
{1|1 bag} ({12-ounce|12 oz @size}) bag semisweet chocolate chips
{1 bottle|1 bottle} ({750 ml|750 ml @alt}) dry red wine
{1 sachet|1 envelope} fast-action yeast
{1|1 envelope} x {7g|7 g @size} sachet fast-action yeast
{7g|7 g} sachet fast-action dried yeast
{1 tub|1 tub} ({8 oz|8 oz @alt}) Cool Whip, thawed
{1|1 tub} ({8 oz|8 oz @size}) tub frozen whipped topping
{1 block|1 block} ({8 oz|8 oz @alt}) cream cheese
{1 sheet|1 sheet} frozen puff pastry, thawed
{1|1 sheet} ({17.3 oz|17.3 oz @size}) sheet puff pastry
{1 carton|1 carton} ({32 oz|32 oz @alt}) chicken broth
{1 container|1 container} ({16 ounces|16 oz @alt}) sour cream
{1 loaf|1 loaf} crusty bread
{1 pkg|1 package} ({8 oz|8 oz @alt}) cream cheese
{1 pkg.|1 package} dry onion soup mix
{2 pkgs|2 package} frozen spinach, thawed
{1|1 can} #10 can tomatoes
{1|1 can} #2 can crushed pineapple
{1|1 can} No. 2 can cherries
{1 large can|1 can} ({28 oz|28 oz @alt}) crushed tomatoes
{½|0.5 can} {15-ounce|15 oz @size} can chickpeas
{1/2|0.5 can} ({15 oz|15 oz @size}) can coconut milk
{1|1} {4-pound|4 lb @size} whole chicken
{Four|4} {6-ounce|6 oz @size} salmon fillets
{4|4} ({6-ounce|6 oz @size}) boneless chicken breasts
{2|2} {1-inch-thick|1 in @size} pork chops
{1|1} {3- to 4-pound|3-4 lb @size} pork shoulder
{1|1} {2-pound|2 lb @size} flank steak
{1 lb|1 lb} bag frozen peas
`,
  },
  {
    group: "abbreviations",
    kind: "ingredient",
    lines: `
{1 T.|1 tbsp} butter
{1 T|1 tbsp} butter
{1T|1 tbsp} butter
{2 Tb|2 tbsp} honey
{2 TB|2 tbsp} soy sauce
{1 t.|1 tsp} salt
{1 t|1 tsp} salt
{1t|1 tsp} vanilla
{1/2 ts|0.5 tsp} pepper
{1 tbs|1 tbsp} olive oil
{1 tbs.|1 tbsp} olive oil
{1 Tbs.|1 tbsp} sugar
{1 TBS|1 tbsp} cornstarch
{1 tbsp.|1 tbsp} vinegar
{1 Tbsp.|1 tbsp} vinegar
{1 TBSP|1 tbsp} mustard
{2 tbsps|2 tbsp} butter
{2 Tbsps.|2 tbsp} flour
{1 tblsp|1 tbsp} sugar
{1 Tblsp.|1 tbsp} cream
{1 tbl|1 tbsp} paprika
{1 tbl.|1 tbsp} paprika
{1 Tbl|1 tbsp} paprika
{2 tbls|2 tbsp} oil
{1 tbspn|1 tbsp} lemon juice
{1 tb|1 tbsp} butter
{1 tablespoon|1 tbsp} sugar
{2 Tablespoons|2 tbsp} butter
{1 tsp.|1 tsp} baking powder
{1 Tsp|1 tsp} vanilla
{1 TSP|1 tsp} salt
{2 tsps|2 tsp} cumin
{2 tsps.|2 tsp} oregano
{1 tspn|1 tsp} cinnamon
{1 teasp|1 tsp} soda
{1/2 teas|0.5 tsp} salt
{1 teaspoon|1 tsp} vanilla extract
{2 Teaspoons|2 tsp} baking powder
{1 c.|1 cup} milk
{1 C.|1 cup} flour
{1 c|1 cup} sugar
{2 C|2 cup} oats
{1/2c|0.5 cup} butter
{1 cup.|1 cup} water
{2 cups|2 cup} rice
{8 oz.|8 oz} cheddar, grated
{8 oz|8 oz} cheddar
{8oz|8 oz} mushrooms
{8 Oz|8 oz} cream cheese
{8 OZ|8 oz} pasta
{1 lb.|1 lb} ground beef
{1 lb|1 lb} ground beef
{2 lbs|2 lb} chicken thighs
{2 lbs.|2 lb} potatoes
{2 Lbs|2 lb} carrots
{1 LB|1 lb} shrimp
{2lb|2 lb} pork
{2 #|2 lb} hamburger
{4 fl oz|4 floz} heavy cream
{4 fl. oz.|4 floz} brandy
{4 fl.oz.|4 floz} brandy
{4 floz|4 floz} milk
{8 fluid ounces|8 floz} buttermilk
{1 pt|1 pt} heavy cream
{1 pt.|1 pt} strawberries
{2 pints|2 pt} blueberries
{1 qt|1 qt} chicken stock
{1 qt.|1 qt} milk
{2 quarts|2 qt} water
{1 gal|1 gal} water
{1 gal.|1 gal} water
{500 ml|500 ml} milk
{500 mL|500 ml} milk
{500ml|500 ml} stock
{500 ML|500 ml} water
{500 mls|500 ml} water
{25 cl|25 cl} white wine
{2 dl|2 dl} cream
{1 l|1 l} water
{1 L|1 l} vegetable stock
{1 ltr|1 l} milk
{1 litre|1 l} chicken stock
{1.5 liters|1.5 l} water
{250 g|250 g} butter
{250g|250 g} flour
{250 gr|250 g} sugar
{250 gr.|250 g} sugar
{250 gms|250 g} paneer
{250 grams|250 g} ricotta
{1 kg|1 kg} potatoes
{1 kilo|1 kg} tomatoes
{1kg|1 kg} beef
{2 kgs|2 kg} lamb
{500 mg|500 mg} citric acid
{1 pk|1 package} yeast
{1 env.|1 envelope} gelatin
{1 ctn|1 carton} cream
{1 btl|1 bottle} beer
{2 sq.|2 square} unsweetened chocolate
{2 squares|2 square} unsweetened chocolate
{1 pkt|1 package} onion soup mix
{1 doz|1 doz} eggs
{1 doz.|1 doz} eggs
{1 lg|1} onion
{2 med|2} potatoes
{1 sm|1} shallot
{1 lge|1} egg
{2 cl|2 clove} garlic
`,
  },
  {
    group: "metric and imperial pairs",
    kind: "ingredient",
    lines: `
{1 cup|1 cup} ({240 ml|240 ml @alt}) milk
{1 cup|1 cup} ({240ml|240 ml @alt}) milk
{1 cup|1 cup} ({125 g|125 g @alt}) all-purpose flour
{1 cup|1 cup} ({125g|125 g @alt}) flour
{2 cups|2 cup} ({250 g|250 g @alt}) flour, sifted
{1 cup|1 cup} / {240 ml|240 ml @alt} milk
{1 cup|1 cup}/{240 ml|240 ml @alt} water
{225g|225 g}/{8oz|8 oz @alt} butter
{225g|225 g} / {8oz|8 oz @alt} butter, softened
{225 g|225 g} ({8 oz|8 oz @alt}) butter
{175g|175 g} ({6oz|6 oz @alt}) caster sugar
{100 g|100 g} ({3½ oz|3.5 oz @alt}) dark chocolate
{25g|25 g}/{1oz|1 oz @alt} butter
{200ml|200 ml}/{7fl oz|7 floz @alt} double cream
{85g|85 g}/{3oz|3 oz @alt} plain flour
{500g|500 g} ({1lb 2oz|1.125 lb @alt}) minced beef
{1.5kg|1.5 kg}/{3lb 5oz|3.3125 lb @alt} leg of lamb
{1 oz|1 oz} ({25 g|25 g @alt}) butter
{8 oz|8 oz} ({225 g|225 g @alt}) self-raising flour
{1/2 cup|0.5 cup} ({113g|113 g @alt}) unsalted butter
{1/2 cup|0.5 cup} ({8 Tbsp|8 tbsp @alt}; {113g|113 g @alt}) unsalted butter
{1 cup|1 cup} ({2 sticks|2 stick @alt}; {230g|230 g @alt}) butter, melted
{3/4 cup|0.75 cup} ({1.5 sticks|1.5 stick @alt} or {170g|170 g @alt}) butter
{2 cups|2 cup} ({11 ounces|11 oz @alt}/{312 grams|312 g @alt}) strong white flour
{1½ cups|1.5 cup} ({7½ ounces|7.5 oz @alt}/{213 grams|213 g @alt}) plain flour
{12 ounces|12 oz} ({340 g|340 g @alt}; {2 cups|2 cup @alt}) flour
{1 pound|1 lb} ({454 grams|454 g @alt}/{3¼ cups|3.25 cup @alt}) blackberries
{4 ounces|4 oz} ({1/2 cup|0.5 cup @alt}; {113 g|113 g @alt}) butter
{1 cup|1 cup} ({250 mL|250 ml @alt}) whipping cream
{15 mL|15 ml} ({1 tbsp|1 tbsp @alt}) vanilla
{250 mL|250 ml} ({1 cup|1 cup @alt}) milk
{1 tbsp|1 tbsp} ({20ml|20 ml @alt}) olive oil
{1 cup|1 cup} ({250ml|250 ml @alt}) cream
{227g|227 g} ({1 cup|1 cup @alt}) water
{120g|120 g} ({1 cup|1 cup @alt}) flour
{2 cups|2 cup}, {250g|250 g @alt} flour
{1 cup|1 cup} {240 ml|240 ml @alt} water
{1 ¼ cups|1.25 cup} ({300 ml|300 ml @alt}) milk
{1 cup|1 cup} ({8 oz|8 oz @alt}) sour cream
{1 cup|1 cup} ({8 fl oz|8 floz @alt}) water
{1 lb|1 lb} ({450 g|450 g @alt}) ground pork
{2 lb|2 lb} ({900g|900 g @alt}) potatoes
{1 kg|1 kg} ({2.2 lb|2.2 lb @alt}) chicken wings
{½ cup|0.5 cup} ({1 stick|1 stick @alt} / {113 g|113 g @alt}) butter
{1 cup|1 cup} ({240 ml|240 ml @alt}, {8 fl oz|8 floz @alt}) milk
{3 tablespoons|3 tbsp} ({45 ml|45 ml @alt}) olive oil
{1 cup|1 cup} ({about 120 g|120 g @alt}) flour
`,
  },
  {
    group: "no amount and imprecise amounts",
    kind: "ingredient",
    lines: `
Salt and pepper to taste
Salt and freshly ground black pepper
Kosher salt
Oil for frying
Vegetable oil, for frying
Nonstick cooking spray
Flaky sea salt, for finishing
Fresh parsley, chopped, for garnish
Lemon wedges, to serve
Water as needed
Flour, for dusting
Powdered sugar for dusting
Butter for greasing the pan
Ice
Sour cream, optional
{Pinch|_ pinch} of salt
{pinch|_ pinch} cayenne
{a pinch|_ pinch} of nutmeg
{A pinch|_ pinch} of saffron threads
{2 pinches|2 pinch} salt
{1 pinch|1 pinch} sugar
{dash|_ dash} of Worcestershire sauce
{a dash|_ dash} of bitters
{2 dashes|2 dash} Angostura bitters
{splash|_ splash} of milk
{a splash|_ splash} of white wine
{drizzle|_ drizzle} of olive oil
{a drizzle|_ drizzle} of honey
{a handful|_ handful} of basil leaves
{handful|_ handful} of fresh mint
{2 handfuls|2 handful} baby spinach
{a knob|_ knob} of butter
{knob|_ knob} of ginger
{a smidgen|_ smidgen} of cayenne
{2 drops|2 drop} red food coloring
{a few drops|_ drop} of vanilla
{a squeeze|_ squeeze} of lemon juice
{a glug|_ glug} of olive oil
{a sprinkle|_ sprinkle} of sugar
{a dollop|_ dollop} of sour cream
{a pat|_ pat} of butter
{a shot|_ shot} of espresso
{a jigger|_ jigger} of bourbon
{1 dollop|1 dollop} whipped cream
{2 scoops|2 scoop} vanilla ice cream
{1 scoop|1 scoop} protein powder
{1 tsp|1 tsp} salt, or to taste
Salt, to taste
Freshly ground pepper, as needed
Hot sauce, to serve
Toppings of your choice
Chopped chives
Cooked rice, for serving
Whipped cream (optional)
Zest and juice of the lemon
`,
  },
  {
    group: "juice, zest and counts in notes",
    kind: "ingredient",
    lines: `
Juice of {1|1} lemon
Juice of {1/2|0.5} lime
juice of {½|0.5} lemon
Zest of {1|1} orange
Zest of {half an|0.5} orange
Zest of {half|0.5} a lemon
Finely grated zest of {2|2} lemons
Zest and juice of {2|2} limes
Juice of {1 large|1} lemon, {about 3 tablespoons|3 tbsp @other}
Juice from {2|2} oranges
Seeds from {1|1} vanilla bean
{1|1} lemon, zested and juiced
{1/4 cup|0.25 cup} lemon juice ({2|2 @other} lemons)
{1/4 cup|0.25 cup} fresh lemon juice (from {about 2|2 @other} lemons)
{1 tablespoon|1 tbsp} grated lemon zest ({1|1 @other} lemon)
{1½ cups|1.5 cup} diced onion ({2|2 @other} onions)
{2 cups|2 cup} peeled diced apples (about {2|2 @other} medium apples)
{10 oz|10 oz} tart apples ({2|2 @other} medium)
{1 cup|1 cup} mashed very ripe bananas ({2|2 @other} bananas)
{4 ounces|4 oz} graham crackers (about {7|7 @other}), crushed
{1 1/2 cups|1.5 cup} digestive biscuit crumbs ({10|10 @other} biscuits)
{2 cups|2 cup} chopped sandwich cookies (about {16|16 @other} cookies)
{3 pounds|3 lb} tart baking apples ({6 to 8|6-8 @other} apples)
{1 pound|1 lb} large shrimp (26 to 30 per pound), peeled
{2|2} large eggs, plus {1|1 @other} yolk
{1|1} large egg plus {1|1 @other} egg white
{1|1} egg + {1|1 @other} egg yolk, room temperature
{10|10} large eggs ({4|4 @other} whole, {6|6 @other} separated)
{1|1} large or {2|2 @other} small shallots, chopped
{2|2} ripe beefsteak tomatoes or {4|4 @other} plum tomatoes
{1|1} medium onion or {1-2|1-2 @other} shallots, finely diced
{3|3} whole ({6|6 @other} split) chicken breasts
{2 1/4 teaspoons|2.25 tsp} yeast ({1 standard packet|1 package @other})
{1 tablespoon|1 tbsp} yeast ({1 packet|1 package @other})
{2 sleeves|2 sleeve} butter crackers (about {80|80 @other} crackers)
{4 slices|4 slice} bacon, plus {8|8 @other} whole slices
`,
  },
  {
    group: "trailing amounts",
    kind: "ingredient",
    lines: `
Flour, {2 cups|2 cup}
Milk - {1 cup|1 cup}
Milk – {1 cup|1 cup}
Sugar {1 cup|1 cup}
Butter ({1 stick|1 stick})
Eggs: {2|2}
Salt: {1 tsp|1 tsp}
Olive oil, {2 tablespoons|2 tbsp}
Brown sugar - {1/2 cup|0.5 cup}, packed
Unsalted butter, {225g|225 g}
Plain flour {250g|250 g}
Caster sugar {100g|100 g}
Self-raising flour – {200g|200 g}
Garlic, {3 cloves|3 clove}, minced
Onion, {1 large|1}, diced
Carrots x {2|2}
Eggs x {3|3}
Chicken thighs ({about 2 lb|2 lb})
Salt and pepper, {1/2 tsp|0.5 tsp} each
Vanilla extract {1 teaspoon|1 tsp}
Baking soda...{1 tsp|1 tsp}
Water: {2 cups|2 cup} (warm)
Parmesan cheese, grated ({1/2 cup|0.5 cup})
Basil leaves, {a handful|_ handful}
Lemon, {1|1}, zested
Cumin {1 tsp|1 tsp}, ground
Tomatoes ({2 large|2}), chopped
Rice: {1 1/2 cups|1.5 cup}, rinsed
Heavy cream {1 pint|1 pt}
Cornstarch {2 Tbsp|2 tbsp}
`,
  },
  {
    group: "each, divided, plus more, optional",
    kind: "ingredient",
    lines: `
{1 tsp|1 tsp} each salt and pepper
{1/2 teaspoon|0.5 tsp} each cumin and coriander
{2 tablespoons|2 tbsp} each butter and oil
{1 cup|1 cup} sugar, divided
{3 tablespoons|3 tbsp} butter, divided
{1 1/2 cups|1.5 cup} milk, divided use
{2 cups|2 cup} flour, plus more for dusting
{2 cups|2 cup} all-purpose flour, plus extra for rolling
{1 tablespoon|1 tbsp} olive oil, plus more for drizzling
{1/2 cup|0.5 cup} sugar, plus {2 tablespoons|2 tbsp} for sprinkling
{1/2 cup|0.5 cup} chopped walnuts (optional)
{1/2 cup|0.5 cup} raisins, optional
Optional: {1/2 cup|0.5 cup} chocolate chips
{1 teaspoon|1 tsp} vanilla extract or {1/2 teaspoon|0.5 tsp} almond extract
{1 cup|1 cup} buttermilk (or {1 cup|1 cup} milk plus {1 tbsp|1 tbsp} lemon juice)
{3 tablespoons|3 tbsp} fresh thyme or {1 tablespoon|1 tbsp} dried
{2 teaspoons|2 tsp} dried oregano, or {2 tablespoons|2 tbsp} fresh
{4|4} chicken breasts, about {6 oz|6 oz} each
{4|4} salmon fillets ({6 oz|6 oz @other} each)
{2|2} eggs, divided
{1/4 cup|0.25 cup} sugar, plus more to taste
{2 tablespoons|2 tbsp} butter, at room temperature, plus more for the pan
{1 cup|1 cup} heavy cream, cold, divided ({1/2 cup|0.5 cup} for the filling, {1/2 cup|0.5 cup} for topping)
{1/2 cup|0.5 cup} sugar, divided ({1/4 cup|0.25 cup} + {1/4 cup|0.25 cup})
{6 tablespoons|6 tbsp} butter, divided ({4|4 tbsp} for the sauce, {2|2 tbsp} for the pan)
`,
  },
  {
    group: "brand names and numbers that are not amounts",
    kind: "ingredient",
    lines: `
{1 cup|1 cup} 7-Up
{1 cup|1 cup} ({240 ml|240 ml @alt}) 7Up soda
7-Up, for the glaze
{1 can|1 can} 7UP
{1 cup|1 cup} V8 juice
{2 cups|2 cup} V-8 vegetable juice
{2 tablespoons|2 tbsp} A1 steak sauce
A1 sauce, to serve
{1 cup|1 cup} 2% milk
2% milk, warmed
{3 cups|3 cup} 1% milk
{1 cup|1 cup} 35% cream
35% whipping cream, {1 cup|1 cup}
{500 g|500 g} 00 flour
Tipo 00 flour, {500 g|500 g}
{1 teaspoon|1 tsp} Chinese 5-spice powder
{1 tsp|1 tsp} five-spice powder
Five-spice powder, {1 tsp|1 tsp}
5-spice powder, for dusting
{1 lb|1 lb} 80/20 ground beef
80/20 ground beef, {1 lb|1 lb}
{1 1/2 pounds|1.5 lb} 90 percent lean ground turkey
{1 1/2 lb|1.5 lb} 85% lean ground beef
{2 cups|2 cup} 10X sugar
10X confectioners' sugar, {2 cups|2 cup}
{1 tablespoon|1 tbsp} Heinz 57 sauce
Heinz 57 sauce
{2 slices|2 slice} 7-grain bread
12-grain bread, toasted
{1 cup|1 cup} 9-grain cereal
{3|3} 3 Musketeers bars, chopped
{1 can|1 can} 98% fat-free cream of chicken soup
{1/2 cup|0.5 cup} 0% Greek yogurt
0% fat Greek yogurt, to serve
{1 cup|1 cup} 1-2-3 seasoning
{1 bottle|1 bottle} Mike's Hard Lemonade
{2 tablespoons|2 tbsp} Lea & Perrins Worcestershire
{1 tsp|1 tsp} Mrs. Dash
{12 oz|12 oz} PBR beer
{1 packet|1 package} Splenda
{1 tablespoon|1 tbsp} 70% dark chocolate, chopped
70% dark chocolate, {100g|100 g}
{100 g|100 g} 85% chocolate
{1 cup|1 cup} 100% pure maple syrup
`,
  },
  {
    group: "temperatures and sizes inside ingredients",
    kind: "ingredient",
    lines: `
{1/2 cup|0.5 cup} butter, softened to 65°F
{1 cup|1 cup} warm water (110°F)
{1 cup|1 cup} warm water (105-115°F)
{1 cup|1 cup} warm water (110 to 115 degrees)
{1 cup|1 cup} water, heated to 110°
{1 1/4 cups|1.25 cup} warm milk (110° to 115°)
{3/4 cup|0.75 cup} milk, warmed to 100-110F
{1 cup|1 cup} warm water (40C)
{1 cup|1 cup} water, at about 40°C
{¾ cup|0.75 cup} ({180 ml|180 ml @alt}) water warmed to 105-115F, 40-46C
{8 oz|8 oz} cream cheese, brought to 70°F/21°C
{2 cups|2 cup} whole milk, heated to 120 degrees
{1 cup|1 cup} water, 95 F
{1 cup|1 cup} lukewarm water (about 37 C)
Butter for a 9x13-inch pan
{1 lb|1 lb} pork, cut into 1-inch cubes
{2|2} chicken breasts, cut into 1/2" pieces
{1 lb|1 lb} potatoes, cut into 2cm dice
{2|2} sweet potatoes, sliced 1/4 inch thick
{12|12} 6-inch corn tortillas
{8|8} 8-inch flour tortillas
{2 cups|2 cup} broccoli florets (1-inch pieces)
{1|1} {10-inch|10 in @size} round of pizza dough
Parchment paper cut to fit a 9-inch pan
{1 cup|1 cup} oil heated to 350°F
`,
  },
  {
    group: "unicode and spacing oddities",
    kind: "ingredient",
    lines: `
{1⁄2 cup|0.5 cup} sugar
{1 1⁄2 cups|1.5 cup} flour
{1 / 2 cup|0.5 cup} milk
{1 1 / 2 cups|1.5 cup} flour
{1\u00A0cup|1 cup} sugar
{2\u2009tbsp|2 tbsp} oil
{1\u00A0½ cups|1.5 cup} oats
{1\u202F½ cups|1.5 cup} oats
{1¹⁄₂ cups|1.5 cup} sugar
{¹⁄₂ cup|0.5 cup} butter
{1 1/2cups|1.5 cup} sugar
{1/2cup|0.5 cup} oil
{2Tbsp|2 tbsp} honey
{1,5 dl|1.5 dl} cream
{1,5 kg|1.5 kg} potatoes
{0,5 l|0.5 l} milk
{1,000 ml|1000 ml} water
{1,000 g|1000 g} flour
{1\u2009½ teaspoons|1.5 tsp} salt
{1\u00A0cup|1 cup}\u00A0water
{½cup|0.5 cup} sugar
{1/2 c|0.5 cup} sugar
{1 1/2 c.|1.5 cup} sugar
{2-3 tbsp|2-3 tbsp} water
{1 ½-2 cups|1.5-2 cup} stock
`,
  },
  {
    group: "older recipes and handwritten cards",
    kind: "ingredient",
    lines: `
{1 teacup|1 teacup} sugar
{1 coffee cup|1 coffee cup} milk
{2 gills|2 gill} milk
{a wineglass|1 wineglass} of brandy
{1 saltspoon|1 saltspoon} salt
{1 cake|1} yeast
{1 lb.|1 lb} oleo
{1 qt.|1 qt} flour
{1 scant cup|1 cup} sugar
Butter the size of an egg
Flour to make a stiff dough
Enough milk to moisten
{1 heaping tsp.|1 tsp} soda
{1 pkg.|1 package} Jell-O
{2 sq.|2 square} chocolate
{1 c.|1 cup} sour milk
{2 tbsp.|2 tbsp} oleo
{1 can|1 can} Eagle Brand milk
{1|1 can} #2 can pineapple
{1 lb|1 lb} confectioners sugar
{1/2 lb|0.5 lb} butter
{3 c.|3 cup} sifted flour
{1 t.|1 tsp} soda
{1 T.|1 tbsp} vinegar
{1 tsp.|1 tsp} vanilla
{1/2 tsp.|0.5 tsp} salt
{2|2} eggs well beaten
{1 c|1 cup} nuts
{1 cup|1 cup} sweet milk
{3 Tablespoons|3 tbsp} Crisco
{4 teas.|4 tsp} baking powder
{1 lg. can|1 can} tomatoes
{1 pt.|1 pt} cream, whipped
{2 cups|2 cup} flour (sifted)
{1 1/2 c.|1.5 cup} sugar
{1/2 c.|0.5 cup} shortening
{2 sq|2 square} bitter chocolate
{1 doz.|1 doz} eggs
{1 Tbls.|1 tbsp} butter
{1 tsp|1 tsp} soda dissolved in {1 T.|1 tbsp} hot water
`,
  },
  {
    group: "UK, Australian and Canadian styles",
    kind: "ingredient",
    lines: `
{1 dessertspoon|1 dessertspoon} sugar
{1 dsp|1 dessertspoon} honey
{2 dsp|2 dessertspoon} oil
{300ml|300 ml} double cream
{200g|200 g} caster sugar
{2 tbsp|2 tbsp} plain flour
{1 rasher|1 rasher} bacon
{4 rashers|4 rasher} streaky bacon
{1 punnet|1 punnet} strawberries
{2 punnets|2 punnet} raspberries
{1|1} stock cube
{2|2} chicken stock cubes
{1 tsp|1 tsp} bicarbonate of soda
{1 heaped tsp|1 tsp} mixed spice
{1 level tsp|1 tsp} baking powder
{1 pint|1 pt} milk
{½ pt|0.5 pt} double cream
{1 pint|1 pt} ({570 ml|570 ml @alt}) milk
{1 cup|1 cup} ({250ml|250 ml @alt}) milk
{1 tbsp|1 tbsp} ({20ml|20 ml @alt}) butter
{125g|125 g} butter, softened
{1|1} egg, lightly beaten
{1 x|1 envelope} {7g|7 g @size} sachet dried yeast
{2 x|2 can} {400g|400 g @size} tins chopped tomatoes
{3-4 tbsp|3-4 tbsp} milk
{1 tsp|1 tsp} mixed spice
{200ml|200 ml}/{⅓ pint|1/3 pt @alt} milk
{85g|85 g}/{3oz|3 oz @alt} butter
{1 cup|1 cup} ({250 mL|250 ml @alt}) 35% cream
{15 mL|15 ml} vanilla
{500 mL|500 ml} chicken stock
{2 cups|2 cup} ({500 mL|500 ml @alt}) milk
{1 knob|1 knob} butter
{2 knobs|2 knob} of stem ginger
{1 tbsp|1 tbsp} golden syrup
{4 spring onions|4}, sliced
{1 bulb|1 bulb} garlic
{1 head|1 head} broccoli
{1 sprig|1 sprig} rosemary
{2 sprigs|2 sprig} thyme
{1 large|1} free-range egg
{75g|75 g} butter, plus extra for greasing
{2 tsp|2 tsp} Marmite
{1 x|1 can} {410g|410 g @size} tin evaporated milk
{2|2 package} × {200 g|200 g @size} packs halloumi
`,
  },
  {
    group: "times in steps",
    kind: "step",
    lines: `
Bake for <an hour|3600>.
Bake for <one hour|3600>, until set.
Simmer for <half an hour|1800>.
Let it rest <half an hour|1800> before slicing.
Roast for <an hour and a half|5400>.
Braise for <1 hour and a half|5400>.
Simmer <two and a half hours|9000>, stirring now and then.
Bake <1 1/2 hours|5400>.
Bake <1-1/2 hours|5400>, until tender.
Bake for <1.5 hours|5400>.
Bake for <1½ hours|5400>.
Bake for <1 ½ hours|5400>.
Roast <1 hr 15 min|4500>.
Roast <1 hr. 15 min.|4500>, basting twice.
Cook <1 hour 15 minutes|4500>.
Simmer <1 hour and 15 minutes|4500>.
Bake <1h30|5400>.
Cook for <1h 30m|5400>.
Bake <1 h 30 min|5400>.
Simmer for <90 mins|5400>.
Simmer for <90min|5400>.
Cook <a minute or two|60-120> until fragrant.
Cook <2-3 minutes|120-180>.
Cook <2 to 3 minutes|120-180>.
Cook <2–3 minutes|120-180>.
Cook <2 or 3 minutes|120-180>.
Bake <10 to 12 mins|600-720>.
Bake <10-12 min.|600-720>
Microwave <30 secs|30>.
Microwave for <30 seconds|30>, then stir.
Microwave <30 seconds to 1 minute|30-60>.
Refrigerate overnight.
Chill <at least 4 hours|14400> or overnight.
Chill <8 hours|28800> or overnight.
Cure in the fridge <for 1 to 2 days|86400-172800>.
Leave to ferment <3 days|259200>.
Marinate <24 to 48 hours|86400-172800>.
Bake <25 to 30 minutes|1500-1800>, or until a toothpick comes out clean.
Bake <25-30 min|1500-1800> or until golden.
Bake <25–30 minutes|1500-1800>.
Bake for <twenty minutes|1200>.
Bake for <twenty-five minutes|1500>.
Bake for <thirty-five minutes|2100>.
Cook for <eight minutes|480>.
Cook for <seven minutes|420>.
Cook for <twelve minutes|720>.
Cook for <fifteen to twenty minutes|900-1200>.
Simmer for <fifty minutes|3000>.
Cook <3 to 4 more minutes|180-240>.
Cook <5 more minutes|300>.
Cook <another minute|60>.
Cook <a further 5 minutes|300>.
Cook <1 more minute|60>.
Cook <a couple of minutes|120> until soft.
Cook for a few minutes until soft.
Leave for several hours.
Let rise until doubled, <1 to 2 hours|3600-7200>.
Let rise <1-2 hrs|3600-7200>.
Let rise for <an hour or two|3600-7200>.
Rest the dough <10 minutes|600>.
Let stand <5 min|300>.
Sear <4 minutes per side|240>.
Grill <5-7 minutes per side|300-420>.
Cook <3 mins|180> each side.
Fry for <2 min|120>.
Boil for <1 minute|60>.
Boil for <1 min|60>.
Boil hard for ?(1:30).
Steep <3-5min|180-300>.
Steep for <4 minutes|240>, no longer.
Bake <45 min.|2700> Cool.
Freeze for <30 min|1800>.
Cook pasta <8-10 minutes|480-600>, until al dente.
Simmer <20 – 25 minutes|1200-1500>.
Bake for <about 20 minutes|1200>.
Bake <(about 20 min)|1200>.
Cook <1 to 1 1/2 hours|3600-5400>.
Cook <2 1/2 to 3 hours|9000-10800>.
Cook <1¼ hours|4500>.
Bake <1 hour, 15 minutes|4500>.
Process for <10 seconds|10>.
Pulse 5 or 6 times.
Whisk for <a minute|60>.
Knead <8 to 10 minutes|480-600> until smooth.
Proof <45 minutes to 1 hour|2700-3600>.
Steam <12-15 minutes|720-900>.
Let cool <10 minutes|600> in the pan, then turn out.
Poach <6 to 8 minutes|360-480>.
Bake <35-40 mins|2100-2400>.
Cook on low <6-8 hours|21600-28800> or on high <3-4 hours|10800-14400>.
Pressure cook on high for <25 minutes|1500>, then release naturally for <10 minutes|600>.
Air fry at 400°F for <12 minutes|720>, shaking halfway.
Bake <1 hr|3600>.
Bake <2 hrs|7200>.
Cook <1hr|3600>.
Bake <15mins|900>.
Rest <5-10 minutes|300-600>.
Cook <10 minutes or so|600>.
Roast <40 minutes to an hour|2400-3600>.
Bake <about 1 hour|3600>.
`,
  },
  {
    group: "temperatures in steps",
    kind: "step",
    lines: `
Preheat the oven to [350°F|350F].
Preheat the oven to [350°F|350F] ([175°C|175C]).
Heat the oven to [350 F|350F].
Heat the oven to [350F|350F].
Heat oven to [350 degrees|350F].
Heat oven to [350 degrees F|350F].
Heat oven to [350 degrees Fahrenheit|350F].
Bake at [350|350F] for <25 min|1500>.
Bake at [350˚F|350F] for <30 minutes|1800>.
Bake at [350º|350F] for <30 minutes|1800>.
Bake in a [350 degree|350F] oven for <40 minutes|2400>.
Preheat the oven to [180C|180C].
Preheat the oven to [180 C|180C].
Preheat the oven to [180°C|180C].
Preheat the oven to [180°C fan|180Cfan].
Preheat the oven to [200c|200C].
Preheat oven to [180C|180C]/[160C fan|160Cfan]/[gas 4|gas4].
Bake at [200C fan|200Cfan] for <20 minutes|1200>.
Heat oven to [fan 160C|160Cfan].
Heat the oven to [190°C fan|190Cfan]/[gas mark 6|gas6].
Bake at [gas mark 4|gas4] for <40 minutes|2400>.
Bake at [Gas Mark 4|gas4].
Bake in a [moderate oven|350F] until golden.
Bake in a [slow oven|300F] for <2 hours|7200>.
Bake in a [hot oven|425F] for <15 minutes|900>.
Cook over [low heat|low] for <10 minutes|600>.
Cook over [medium-high heat|medhigh] until browned.
Heat the oil to [375|375F].
Heat oil to [180C|180C] and fry in batches.
Heat the oil to [350°F|350F] on a deep-fry thermometer.
Cook until the internal temperature reaches [165|165F].
Cook until an instant-read thermometer reads [145°F|145F].
Cook to [63C|63C] in the thickest part.
Reduce the oven to [325°F|325F] ([160°C|160C]) and bake <1 hour|3600>.
Bake at [425°F|425F] for <15 minutes|900>, then reduce to [350°F|350F].
Heat the milk to [110°F|110F] ([43°C|43C]).
Heat the milk until warm, [110-115°F|110F].
Heat until [110-120F|110F] ([43-49C|43C]).
Cook the sugar to [240°F|240F] (soft-ball stage).
Preheat to [400F|400F] ([200C|200C]).
Preheat to [400 F|400F] / [200 C|200C].
Bake at [220 deg C|220C] for <25 min|1500>.
Bake at [220 deg. C|220C].
Bake at [180 degrees C|180C] for <35 minutes|2100>.
Preheat the oven to [180ºC|180C].
Bake at [350° F|350F] for <1 hour|3600>.
Bake at [325º F|325F].
Turn the oven down to [300|300F].
Set the oven to [475°F|475F] and place a pizza stone on the lowest rack.
Preheat a griddle over [medium heat|medium].
Cook at [140C|140C] for <3 hours|10800>.
Bake at [170°C (fan)|170Cfan] for <45 mins|2700>.
Bake at [Mark 5|gas5] for <30 minutes|1800>.
Bake at [375 degrees|375F] for <8-10 minutes|480-600>.
`,
  },
  {
    group: "amounts in steps",
    kind: "step",
    lines: `
Add {½ cup|0.5 cup} of the stock and stir.
Stir in {1/2 cup|0.5 cup} of the sugar.
Add the remaining {2 tbsp|2 tbsp} butter.
Stir in {1/4 C|0.25 cup} walnuts.
Whisk in {1 1/2 teaspoons|1.5 tsp} salt.
Pour in {2/3 cup|2/3 cup} milk.
Add {2T|2 tbsp} butter and melt.
Add {1 Tbs.|1 tbsp} Stir well.
Pour in {250ml|250 ml} water.
Add {180 ml|180 ml} warm water.
Add {2-3 tbsp|2-3 tbsp} water if the dough is dry.
Add another {1/4 cup|0.25 cup} flour.
Reserve {1/2 cup|0.5 cup} pasta water.
Add {a cup|1 cup} of water.
Add {one cup|1 cup} of sugar.
Add {one tablespoon|1 tbsp} of oil.
Add {half a cup|0.5 cup} of milk.
Add {a tablespoon|1 tbsp} of butter.
Add {a teaspoon|1 tsp} of salt.
Add {two tablespoons|2 tbsp} of the dressing.
Add 1 ({15-oz.|15 oz @size}) can black beans.
Add 1 ({15-ounce|15 oz @size}) can of chickpeas.
Stir in 2 ({14.5 oz|14.5 oz @size}) cans diced tomatoes.
Add 1 x {400g|400 g @size} tin of tomatoes.
Add half the flour, then the milk, then the rest of the flour.
Add ⅓ of the flour mixture.
Whisk in the 3 eggs one at a time.
Add {1 cup plus 2 tablespoons|1.125 cup} flour.
Season with {1 tsp|1 tsp} salt and {½ tsp|0.5 tsp} pepper.
Sprinkle with {2 Tbsp|2 tbsp} sugar.
Drop {2 tablespoons|2 tbsp} of dough per cookie onto the sheet.
Scoop {¼ cup|0.25 cup} of batter per pancake onto the griddle.
Fill each muffin cup with {1/3 cup|1/3 cup} batter.
Add {1 pound|1 lb} of ground beef and brown.
Add {500g|500 g} of mince and brown.
Add {2 lb|2 lb} potatoes.
Add {8 oz.|8 oz} cream cheese, cubed.
Add 1/2 stick butter.
Add a pinch of salt.
Stir in 1 can of coconut milk.
Add 3 cloves garlic and cook <1 minute|60>.
Toss with {1 tablespoon|1 tbsp} oil and {½ teaspoon|0.5 teaspoon} salt.
Add {2 1/2 cups|2.5 cup} of the broth.
Add {1/2 tsp.|0.5 tsp} Mix.
Whisk {1 cup|1 cup} ({240 ml|240 ml @alt}) cream until stiff.
Pour {1 cup|1 cup} boiling water into the loaf pan.
Add {3 tablespoons|3 tbsp} of the reserved liquid.
Melt {4 tablespoons|4 tbsp} (½ stick) butter.
Bring {4 quarts|4 qt} water to a boil.
Bring {2 litres|2 l} of water to the boil.
Add {1 1/2 Tbsp|1.5 tbsp} of the olive oil.
Fold in {1 cup|1 cup} whipped cream.
Brush with {1 tbsp|1 tbsp} melted butter.
Spread {1 tablespoon|1 tbsp} Mornay on each slice of toast.
Mix {1 tsp|1 tsp} cornstarch with {1 tbsp|1 tbsp} cold water.
Add {1/2 teaspoon|0.5 tsp} each of salt and pepper.
Add {1 lb. 4 oz.|1.25 lb} of chicken.
Stir in {2 cups|2 cup} ({480 ml|480 ml @alt}) of milk.
Add {1 1/4 cups|1.25 cup} sugar in 3 additions.
Add {1/4 cup|0.25 cup} at a time.
`,
  },
  {
    group: "numbers in steps that are not amounts or times",
    kind: "step",
    lines: `
1. Preheat the oven to [350°F|350F].
Step 2: Mix the dry ingredients.
2) Add the eggs.
Divide the dough into 2 equal pieces.
Roll the dough to 1/4-inch thickness.
Cut into 8 wedges.
Cut out rounds with a 2-inch cutter.
Place 2 inches apart on the baking sheet.
Line a 9x13-inch pan with parchment.
Grease a 9 x 13 inch baking dish.
Pour into 2 (9-inch) round pans.
Pour into a 9-by-5-inch loaf pan.
Fill each cup 2/3 full.
Fill the liners 3/4 of the way.
Line a 12-cup muffin tin.
Line a 12-count muffin pan with liners.
Use a 10-inch cast-iron skillet.
Cut the butter into 1/2-inch cubes.
Slice into 1cm rounds.
Roll into 1-1/2-in. balls.
Arrange on 2 baking sheets.
Divide among 4 bowls.
Microwave at 50 percent power.
Microwave on 50% power.
Increase the speed to 4 on a KitchenAid.
Add the 2nd layer and frost.
Turn the dough 3 or 4 times.
Pulse 12-15 pulses.
Makes 24 cookies.
Serves 4.
Store for up to 3 days in the fridge.
Keeps 1 week refrigerated.
Freeze for up to 3 months.
Repeat with the remaining 6 tortillas.
Fold the dough into thirds, like a letter.
Use a #20 scoop.
Pipe with a Wilton 1M tip.
Set the mixer to speed 2.
See note 3.
Make 3 cuts in each loaf.
Cook the 2 steaks in 2 batches.
Place 1 cake layer on a plate.
`,
  },
  {
    group: "sizes, grades and labels that are not amounts (review 2026-11-29)",
    kind: "ingredient",
    lines: `
{1|1} (9 by 13-inch) pan
{1|1} (8 1/2 by 4 1/2-inch) loaf pan
{1|1} (9x5) loaf pan
{1|1} (9 1/2 by 10‐inch) sheet pastry dough
{1 lb|1 lb} shrimp (16/20 count)
{1 lb|1 lb} shrimp (21/25)
{1 lb|1 lb} jumbo shrimp (16-20 count)
{1 package|1 package} hot dog buns (8 count)
{1 pkg.|1 pkg} (8 ct.) buns
{1 package|1 package} (12) hot dog buns
{1 cup|1 cup} (2/3 full) water
Oven: 350
Temp: 375
Temperature: 180
Calories: 250
pH: 4.6
Altitude: 5000
Speed: 4
Rack: 2
Hydration: 75
Day: 1
Servings: 8
Yield: 24
Serves: 4
Part 1: {3|3} eggs
WD-40
one-pot pasta sauce
a la carte sauce
9x13 pan, greased
{2|2} x {3-inch|3 in @size} cinnamon sticks
`,
  },
  {
    group: "amounts the review found misread (review 2026-11-29)",
    kind: "ingredient",
    lines: `
{one-and-a-half cups|1.5 cup} flour
{1-and-a-half cups|1.5 cup} flour
{1 & 1/2 cups|1.5 cup} rolled oats
{one eighth teaspoon|0.125 tsp} salt
{three eighths cup|0.375 cup} milk
{a half to one cup|0.5-1 cup} stock
{a cup and a quarter|1.25 cup} of flour
{a pound and a quarter|1.25 lb} of beef
Eggs: {one|1}
Eggs: {2|2}
{1 pint|1 pt} half & half
{1 cup|1 cup} less {1 tbsp|1 tbsp} milk
{300g|300 g} milk (about {1 1/4 cups|1.25 cup @other} minus {1 teaspoon|1 tsp})
{1 sleeve|1 sleeve} ({4 oz|4 oz @alt}) crackers
{1 pouch|1 pouch} ({3 oz|3 oz @alt}) tuna
{1 punnet|1 punnet} ({250 g|250 g @alt}) strawberries
{2 squares|2 square} ({2 oz|2 oz @alt}) chocolate
{1|1} ({3 pound|3 lb @size}) chicken, cut into {6 pieces|6 piece}
{3 tablespoons|3 tbsp} butter, cut into {3 pieces|3 piece}
{2 cups|2 cup} chicken stock or {1 can|1 can} ({14 oz|14 oz @size})
{1/2 cup|0.5 cup} ({8 Tbsp|8 tbsp @alt}; {113g|113 g @alt}) butter
{2|2} large heirloom tomatoes or {4|4} small roma tomatoes
{2|2} large eggs plus {1|1} large yolk
{1 lb|1 lb} spinach ravioli (about {30|30})
{1 sprinkle|1 sprinkle} cinnamon
zest of {1|1} lemon*
Vegetable oil, for deep-frying ({4 to 6 cups|4-6 cup})
{1 3/4 cups|1.75 cup} from {1 carton|1 carton} chicken broth
`,
  },
  {
    group: "steps the review found misread (review 2026-11-29)",
    kind: "step",
    lines: `
Add {one-and-a-half cups|1.5 cup} of milk.
Add {3/4 of a cup|0.75 cup} of sauce.
Bake for <30 (or 35) minutes|1800-2100>.
Bake at 350 for ?(30).
Bake at 350 for ?(30 to 35), until browned.
Bake <a quarter of an hour|900>.
Bake <three-quarters of an hour|2700>.
Bake for <a quarter hour|900>, then <three quarters of an hour|2700> more.
Refrigerate for 1 or 2 days.
Pour into 6 ({6 oz|6 oz @size}) ramekins.
Divide among 4 ({8-ounce|8 oz @size}) glasses.
Roll into {1 tablespoon|1 tbsp} balls.
Spray 2 ({12-cup|12 cup @size}) muffin pans.
`,
  },
  {
    group: "divided amounts written as bare numbers (U28 part 2, 2026-11-29)",
    kind: "ingredient",
    lines: `
{3 Tbsp|3 tbsp} butter, divided ({2|2 tbsp} for the pan, {1|1 tbsp} for the crust)
{2 cups|2 cup} sugar ({1 1/2|1.5 cup} for the cake, {1/2|0.5 cup} for the topping)
{1 cup|1 cup} milk, divided: {3/4|0.75 cup} and {1/4|0.25 cup}
{1/2 cup|0.5 cup} butter ({1/4|0.25 cup} for the cake)
{2 cups|2 cup} chicken stock, divided ({1 1/2|1.5 cup} in the sauce, {1/2|0.5 cup} to finish)
{4 tablespoons|4 tbsp} olive oil, divided ({3|3 tbsp} for the vegetables, {1|1 tbsp} for drizzling)
{250 g|250 g} butter, divided ({200|200 g} for the dough, {50|50 g} for the tin)
{3|3} eggs, divided ({2|2} for the batter, {1|1} for brushing)
{4 cloves|4 clove} garlic, divided ({2|2 clove} for the sauce, {2|2 clove} for the marinade)
{24|24} chocolate sandwich cookies, divided {16|16} and {8|8}
{1 cup|1 cup} grated Parmesan, divided [{3/4|0.75 cup} for the filling; {1/4|0.25 cup} on top]
{2 tsp|2 tsp} vanilla, split ({1 1/2|1.5 tsp} for the cake and {1/2|0.5 tsp} for the frosting)
{1 1/2 cups|1.5 cup} heavy cream ({1|1 cup} for the ganache, {1/2|0.5 cup} to whip)
{1/2 cup|0.5 cup} sugar, divided ({6 Tbsp|6 tbsp} for the meringue, {2|2 tbsp} for the yolks)
{2 cups|2 cup} sugar, divided ({1 cup|1 cup} for the cake, {1/2|0.5 cup} for the frosting, {1/2|0.5 cup} for the glaze)
{1 cup|1 cup} brown sugar ({3/4|0.75 cup} + {1/4|0.25 cup})
{1 1/4|1.25 cup} and {1/4 cups|0.25 cup} sugar, divided
{1/2|0.5 cup} and {1/4 cup|0.25 cup} brown sugar
{3 cups|3 cup} flour (about {12|12} cookies)
{1 cup|1 cup} pecans, divided, for one 9-inch pie
{1 1/2 cups|1.5 cup} rice (for 4)
{8 Tbsp|8 tbsp} butter, divided into 4
{1 cup|1 cup} milk, divided {3/4 cup|0.75 cup} and {1/4 cup|0.25 cup}
{3/4 cup|0.75 cup} and {1/4 cup|0.25 cup} sugar
{3 Tbsp|3 tbsp} butter ({2|2 tbsp} for the pan + {1|1 tbsp} for the crust)
{2 tablespoons|2 tbsp} oil, divided ({1|1 tbsp} for frying, {1|1 tbsp} for the dressing)
{6 tablespoons|6 tbsp} butter, divided (?(4) for the sauce, ?(3) for the pan)
`,
  },
  {
    group: "spoonfuls, ladles and other measures a baker knows (U28 part 2, 2026-11-29)",
    kind: "ingredient",
    lines: `
{1 spoonful|1 spoonful} Dijon mustard
{2 heaped spoonfuls|2 spoonful} sugar
{1 heaping spoonful|1 spoonful} of jam
{a spoonful|1 spoonful} of honey
{2 spoonfuls|2 spoonful} plain yogurt
{1 ladle|1 ladle} of stock
{2 ladlefuls|2 ladle} hot stock
{1 mugful|1 mug} of water
{2 mugs|2 mug} of milk
{1 glass|1 glass} of white wine
{a glass|1 glass} of red wine
{1 glassful|1 glass} of cider
{1 slosh|1 slosh} of brandy
{3 shakes|3 shake} hot sauce
{a fistful|_ fistful} of mint
{2 fistfuls|2 fistful} spinach
{1 teacupful|1 teacup} self-raising flour
{2 dessertspoonfuls|2 dessertspoon} caster sugar
{a smidge|_ smidgen} of cayenne
{2 knobs|2 knob} butter
{1 dollop|1 dollop} creme fraiche
{2 handfuls|2 handful} rocket
{1|1} glass baking dish, buttered
`,
  },
  {
    group: "spoonfuls, glasses and ladles in a method (U28 part 2, 2026-11-29)",
    kind: "step",
    lines: `
Layer with about {1 spoonful|1 spoonful} of the cheesecake filling.
Stir in {2 spoonfuls|2 spoonful} of the yogurt.
Add {a glass|1 glass} of white wine and let it bubble away.
Add the stock a ladle at a time, stirring until each is absorbed.
Add {2 ladles|2 ladle} of stock and stir.
Pour into a mug and serve.
`,
  },
  {
    group: "typos a baker would ask about (U28 part 2, 2026-11-29)",
    kind: "ingredient",
    lines: `
{2|2} ?(tablesoons) maple syrup
{1½|1.5} ?(teasoons) ground cumin
{2|2} ?(Tablepsoons) honey
{1 1/8|1.125} ?(to) {1/4 cups|0.25 cup} lukewarm water
Candy thermometer, 2 heat-safe cooling racks, 2 rimmed baking sheets
`,
  },
];
