// Short names for timers started from a recipe's step (U38, owner's request 2026-12-04): only what's
// needed to know what a timer is for when it's running later, "Bake until browned" for "Bake until
// browned and firm to the touch", "Braise until tender" for "Cover and braise until the meat is
// very tender". Fennl's own rules, worked out on the device: the cooking word nearest the time,
// and what says it's done, cut to a word or two. The person can still change the name before the
// timer starts. Tried on every timed step of the owner's Paprika library.

/** Words that do the cooking (or the waiting) a timer is for, in their plain form. */
const VERBS = [
  "deep-fry",
  "pan-fry",
  "stir-fry",
  "pressure cook",
  "slow cook",
  "bake",
  "roast",
  "broil",
  "grill",
  "fry",
  "sauté",
  "saute",
  "sear",
  "brown",
  "toast",
  "simmer",
  "boil",
  "poach",
  "braise",
  "stew",
  "steam",
  "cook",
  "microwave",
  "blanch",
  "reduce",
  "rest",
  "stand",
  "sit",
  "cool",
  "chill",
  "refrigerate",
  "freeze",
  "marinate",
  "soak",
  "steep",
  "brine",
  "rise",
  "proof",
  "ferment",
  "knead",
  "mix",
  "beat",
  "whisk",
  "whip",
  "blend",
  "process",
  "stir",
  "fold",
  "toss",
  "cream",
  "churn",
  "smoke",
  "caramelize",
  "caramelise",
  "melt",
  "heat",
  "preheat",
  "thaw",
  "drain",
  "infuse",
  "bloom",
  "dehydrate",
  "soften",
  "mash",
  "grind",
  "puree",
  "purée",
];

/** How a verb is named on a timer: "Let stand" is resting. */
const NAMED: Record<string, string> = { stand: "rest", sit: "rest", saute: "sauté" };

/** Words that look like a cooking verb but are things here: "brown sugar", "over medium heat". */
const NOT_VERBS: RegExp[] = [
  /\b(?:over|on|to|at|from|the|medium|low|high|medium-low|medium-high|moderate|moderately|gentle|residual|direct|indirect|full|max|maximum)[\s-]+heat\b/giu,
  /\bheat(?:-proof|proof)\b/giu,
  /\bbrown\s+(?:sugar|bits|rice|butter|paper|bread)\b/giu,
  /\b(?:light|dark|golden)\s+brown\b/giu,
  /\bcream\s+(?:cheese|of\s+tartar|sauce)\b/giu,
  /\b(?:heavy|sour|whipped|whipping|ice|double|single|light|coconut)\s+cream\b/giu,
  /\bstand(?:ing)?\s+mixer\b/giu,
  /\b(?:the\s+)?rest\s+of\b/giu,
  /\bthe\s+rest\b/giu,
  /\b(?:a|the)\s+(?:boil|simmer)\b/giu,
  /\bwater\s+bath\b/giu,
  /\bsmoke\s+point\b/giu,
  /\bsteam\s+(?:vent|holes?)\b/giu,
  // The cream itself, not creaming: "heat the cream", "whisk pastry cream", "3 tablespoons cream".
  /\b(?:the|pastry|remaining|cups?|tablespoons?|tbsp|tsp)\s+cream\b/giu,
  /\bbrown\s+and\s+(?:white|granulated)\b/giu,
];

/** Words after the verb that say how, not what: "Simmer uncovered" is just simmering. */
const HOW =
  /^(?:uncovered|covered|gently|briefly|occasionally|frequently|constantly|often|well|again|undisturbed|together|longer|more|further|at|in|on|over|for|to|until|with|without|into|from|about|around|then|and|or|but|while|before|after|by|under|up|down|out|off|through)$/iu;

const PLAIN_VERB = new RegExp(`^(?:${VERBS.join("|")})$`, "iu");

/** The first of some words, or none. */
const firstOf = (parts: string[]): string => parts[0] ?? "";

/** "baking" → "bake", "stirring" → "stir", "frying" → "fry"; null when it isn't one of ours. */
function verbOfIng(word: string): string | null {
  const stem = word.toLowerCase().replace(/ing$/u, "");
  for (const candidate of [stem, `${stem}e`, stem.slice(0, -1)]) {
    if (PLAIN_VERB.test(candidate)) return candidate;
  }
  return null;
}

/** Blanks out what matches, keeping every other word where it was. */
function blank(text: string, re: RegExp): string {
  return text.replace(re, (m) => " ".repeat(m.length));
}

interface Found {
  verb: string;
  /** Where the verb starts. */
  at: number;
  /** Where the words after the verb start. */
  end: number;
}

/** The cooking verb nearest the time: the last one before "until", in its plain form. */
function lastVerb(main: string): Found | null {
  let text = main;
  for (const re of NOT_VERBS) text = blank(text, re);
  const found: (Found & { at: number })[] = [];
  // Plain forms ("bake", "let rise"; "bakes" too), never "-ed" ones ("prepared pan", "chilled
  // dough"), which describe a thing rather than say what to do.
  const plain = new RegExp(`(?<![\\p{L}-])(${VERBS.join("|")})(?:s|es)?(?![\\p{L}-])`, "giu");
  for (const m of text.matchAll(plain)) {
    found.push({ verb: (m[1] ?? "").toLowerCase(), at: m.index, end: m.index + m[0].length });
  }
  // "-ing" forms only after "continue", "keep" and the like ("continue baking"), never as an aside
  // ("stirring often").
  for (const m of text.matchAll(
    /\b(?:continue|continues|keep|keeps|start|begin|resume)\s+(?:to\s+)?(\w+ing)\b/giu,
  )) {
    const ing = m[1] ?? "";
    const verb = verbOfIng(ing);
    if (verb)
      found.push({ verb, at: m.index + m[0].length - ing.length, end: m.index + m[0].length });
  }
  // "put it under the broiler".
  for (const m of text.matchAll(/\bunder\s+(?:the|a|your)\s+broiler\b/giu)) {
    found.push({ verb: "broil", at: m.index, end: m.index + m[0].length });
  }
  if (found.length === 0) return null;
  return found.reduce((a, b) => (b.at > a.at ? b : a));
}

/** The words that join a thing to what it becomes: "the meat **is** tender". */
const LINKING =
  /\b(?:is|are|has|have|turns?|looks?|becomes?|feels?|appears?|seems?|gets?|remains?|stays?|reaches|reach)\b/iu;

/** Words that already say how a thing is, not what it is: "browned", "tender". */
function looksDone(words: string): boolean {
  return /(?:ed|en)\b|\b(?:tender|golden|brown|crisp|crispy|soft|firm|set|smooth|thick|fragrant|translucent|done|ready|warm|hot|cold|cool|opaque|pink|clear|bubbly|light|fluffy|creamy|glossy|shiny|dry|sticky|doubled|foamy|pale|deep|dark)\b/iu.test(
    words,
  );
}

/** What says it's done, from "until …": "until the meat is very tender" → "tender". */
function doneWhen(clause: string): string {
  // Only the first thing it names: "golden brown and toothpick comes out clean" → "golden brown".
  let body = clause.replace(/^\s*(?:or\s+)?(?:until|till|when|once)\s+/iu, "");
  // "beat until the frosting until light": a slip; the last "until" says it.
  body = body.replace(/^(?:the|a|an)\s+\S+\s+until\s+/iu, "");
  // Said the long way round (owner's request 2026-12-08: "Cook until no longer pink", not
  // "Cook until lost"): "has lost its pink color" → "no longer pink", "not quite done" →
  // "almost done", "test done" → "done", "a rolling boil" → "boiling".
  const lost = /\blost\s+(?:its|their|all)\s+(?:of\s+(?:its|their)\s+)?(\w+)/iu.exec(
    firstOf(body.split(/[,;.]/u)),
  );
  if (lost) return `no longer ${(lost[1] ?? "").toLowerCase()}`;
  if (/\btests?\s+done\b/iu.test(body)) return "done";
  if (/\brolling\s+boil\b/iu.test(body)) return "boiling";
  const almost = /\bnot\s+quite\s+(\w+)/iu.exec(body);
  if (almost) return `almost ${(almost[1] ?? "").toLowerCase()}`;
  // "has a buttery, yeasty smell" → "smells buttery".
  const smell =
    /^(?:it\s+|the\s+\w+\s+)?(?:has|gives\s+off)\s+an?\s+(\w+)[^.]*?\b(?:smell|aroma|scent)\b/iu.exec(
      body,
    );
  if (smell) return `smells ${(smell[1] ?? "").toLowerCase()}`;
  // "easy to handle", "comes together": kept whole.
  const easy = /\beasy\s+to\s+(\w+)/iu.exec(body);
  if (easy) return `easy to ${(easy[1] ?? "").toLowerCase()}`;
  const together = /^(?:the\s+|a\s+)?(\w+\s+)?(?:\w+\s+)?comes?\s+together\b/iu.exec(body);
  if (together) {
    const who = (together[1] ?? "").trim().toLowerCase();
    return who && !/^(?:it|they|mixture)$/u.test(who) ? `${who} comes together` : "combined";
  }
  const cut = (text: string) =>
    firstOf(
      text.split(/\s*(?:[,;:(—–…]|\s-\s|\band\b|\bor\b|\bbut\b|\bwhile\b|\bthen\b)\s*/iu),
    ).trim();
  let s = cut(body);
  // "shallot and garlic are softened": the first part names only things, so what they become
  // comes after "are".
  if (!LINKING.test(s) && !looksDone(s)) {
    const linked = LINKING.exec(body);
    if (linked) s = cut(body.slice(linked.index));
  }
  if (/\b(?:toothpick|skewer|tester|knife|comes?\s+out\s+clean)\b/iu.test(s)) return "done";
  // "registers between 236 and 239 degrees": the first number of a range.
  const degrees =
    /(\d{2,3})\s*(?:°|º|degrees)/iu.exec(s) ??
    (/\b(?:registers|reaches|reads)\b/iu.test(s)
      ? /\b(?:registers|reaches|reads)\s+(?:between\s+)?(\d{2,3})\b[^(]*?(?:°|º|degrees)/iu.exec(
          body,
        )
      : null);
  if (degrees) return `${degrees[1]}°`;
  if (/\b(?:a|the)\s+boil\b|\bboiling\b/iu.test(s)) return "boiling";
  if (/\b(?:a|the)\s+simmer\b|\bsimmering\b/iu.test(s)) return "simmering";
  if (/\bno\s+longer\s+pink\b/iu.test(s)) return "no longer pink";
  if (/^(?:very\s+)?light\s+and\s+fluffy\b/iu.test(body.trim())) return "fluffy";
  if (/\bsprings?\s+back\b/iu.test(s)) return "springs back";
  if (/\bdoubled?\b|\bdoubles\b/iu.test(s)) return "doubled";
  // "the filling begins to bubble" → "bubbling".
  const starting =
    /\b(?:begins?|starts?|beginning|starting)\s+(?:to\s+(?:turn\s+|get\s+|become\s+)?(?:a\s+|an\s+|the\s+)?)?(\w+)(\s+(?:away|back|apart|down|up))?/iu.exec(
      s,
    );
  if (starting) {
    const word = (starting[1] ?? "").toLowerCase();
    // "starts setting": already said.
    if (word.endsWith("ing")) return word;
    // "begin to become lighter": a change of look, as it is.
    if (/^(?:light|dark|thick|pale|soft|firm|crisp|deep)er$/u.test(word)) return word;
    // "begins to turn a light, golden brown" → "golden brown": the colour it names.
    const shade = /^(?:light|pale|deep|dark|rich)$/u.test(word)
      ? /^[\s,]*(golden|brown)(\s+brown)?\b/iu.exec(
          body.slice(body.indexOf(starting[0]) + starting[0].length),
        )
      : null;
    if (shade) return `${shade[1] ?? ""}${shade[2] ?? ""}`.toLowerCase();
    // A colour or a look, as it is.
    if (
      /^(?:golden|brown|crisp|thick|soft|firm|dark|tender|light|pink|spotty|translucent|opaque|clear|pale|deep|red|black)$/u.test(
        word,
      )
    )
      return word;
    // Who's doing it, when the step says: "a crust begins to form" → "crust forms", "soft peaks
    // begin to form" → "soft peaks form" (owner's request 2026-12-08).
    const who = s
      .slice(0, starting.index)
      .replace(/\b(?:just|already|now|slowly|finally|is|are|was|were|has|have)\b/giu, "")
      .replace(/^\s*(?:the|a|an|some|its|their)\s+/iu, "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const particle = (starting[2] ?? "").toLowerCase();
    if (
      /^(?:form|collect|break|release|appear|separate|clump|crack|curdle)$/u.test(word) &&
      who.length > 0 &&
      who.length <= 2 &&
      !/^(?:it|they|edges?|bottoms?|tops?|mixture)$/u.test(who.join(" "))
    ) {
      const plural = /s$/u.test(who.at(-1) ?? "") && !/ss$/u.test(who.at(-1) ?? "");
      const verb = plural ? word : /(?:s|sh|ch|x)$/u.test(word) ? `${word}es` : `${word}s`;
      return `${who.join(" ")} ${verb}${particle}`;
    }
    // "soften" → "softened", "bubble" → "bubbling", "set" → "setting", "char" → "charring".
    const ing = word.endsWith("en")
      ? `${word}ed`
      : /^[^aeiou]*[aeiou][bdgmnprt]$/u.test(word)
        ? `${word}${word.slice(-1)}ing`
        : word.endsWith("e") && !word.endsWith("ee")
          ? `${word.slice(0, -1)}ing`
          : `${word}ing`;
    return `${ing}${particle}`;
  }
  // "no floury bits remain": the three words say it.
  const none = /\bno\s+(\w+(?:\s+\w+)?)/iu.exec(s);
  if (none)
    return firstOf(
      `no ${(none[1] ?? "").toLowerCase()}`.split(/\s+(?:remain|remains|left|show|shows)\b/u),
    );
  s = s
    // Who or what it is: "the meat is", "it has", "edges are".
    .replace(
      /^.*?\b(?:is|are|has|have|turns?|looks?|becomes?|feels?|appears?|seems?|gets?|remains?|stays?|reaches|reach)\s+(?:been\s+|become\s+)?/iu,
      "",
    )
    .replace(/\b(?:beginning|starting|begins?|starts?)\s+to\s+(?:turn\s+|get\s+)?/giu, "")
    .replace(
      /\b(?:very|just|lightly|slightly|nicely|completely|fully|mostly|almost|well|really|quite|somewhat|evenly|thoroughly|barely|about|nearly)(?:-|\b\s*)/giu,
      "",
    )
    .replace(/^(?:it['’]s|they['’]re|they['’]ve)\s+/iu, "")
    .replace(/^(?:all\s+)?(?:the|a|an|it|they|its|their)\s+/iu, "")
    .replace(/^all\s+/iu, "");
  s = firstOf(
    s.split(
      /\s+(?:in|on|at|by|to|for|with|from|around|across|throughout|after|before|over|under|into)\b/iu,
    ),
  )
    .replace(/[^\p{L}\p{N}°\s-]+/gu, "")
    .trim();
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  // "other side caramelizes": the thing and what it does, not "other side".
  const last = words.at(-1) ?? "";
  if (words.length === 3 && /[^s]s$/u.test(last) && /(?:es|zes|ens|ts|ls)$/u.test(last))
    return words.slice(-2).join(" ");
  // "golden brown", "cooked through", "spices darken": two words at most.
  return words.slice(0, 2).join(" ");
}

/** A short object after the verb, when there's no "until": "Cook pasta", "Chill dough". */
function what(after: string): string {
  // "bake, position a rack": the next clause, not what's baked.
  if (/^\s*[,;:]/u.test(after)) return "";
  const words = firstOf(
    after
      .replace(/^[\s,]+/u, "")
      .split(
        /\s*[,;:(.]\s*|\s+(?:and|or|then|in|on|at|over|for|to|until|with|from|into|under|while|so|about|uncovered|covered|back|aside)\b/iu,
      ),
  )
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w))
    .filter(
      (w) =>
        !/^(?:the|a|an|your|all|some|it|them|this|that|these|those|both|each|everything)$/iu.test(
          w,
        ),
    );
  if (words.length === 0 || words.length > 2) {
    // "completely", "slightly": how long, worth keeping on its own.
    const first = words[0] ?? "";
    return /^(?:completely|fully|slightly|briefly|overnight)$/iu.test(first)
      ? first.toLowerCase()
      : "";
  }
  const first = firstOf(words);
  // "the bake time", "a cool place": not what's cooked.
  if (/^(?:time|times|place|area|spot)$/iu.test(words.at(-1) ?? "")) return "";
  if (HOW.test(first) || /^\d/u.test(first) || /ing$/iu.test(first)) return "";
  return words.join(" ").toLowerCase();
}

/**
 * What the step put in just before the cooking word, when the cooking word names nothing itself:
 * "Add beef and brown" → "the beef" (owner's request 2026-12-08: "Brown the beef", not "Brown").
 * Only after words that put food in ("add", "return", "season"...), so "Cover saucepan and let
 * stand" is still just resting.
 */
function putIn(before: string): string {
  const m =
    /(?:^|[,;]\s*)(?:add|return|put|place|transfer|toss|season|coat|lay|arrange|drop|combine|stir\s+in)\s+([^,;]+?),?\s+and\s+(?:then\s+)?(?:let\s+(?:it\s+|them\s+)?)?$/iu.exec(
      before,
    );
  if (!m) return "";
  // A pan, not a food: "return pot to heat and simmer" stays "Simmer".
  const container =
    /\b(?:pans?|pots?|skillets?|saucepans?|dish(?:es)?|bowls?|trays?|sheets?|racks?|woks?|ovens?|lids?|plates?|containers?|jars?|tins?|molds?|moulds?)$/iu;
  const object = what((m[1] ?? "").replace(/^(?:all|some|half|most|each|both)\s+of\s+/iu, ""));
  return object && !container.test(object) ? `the ${object}` : "";
}

/** Words a name can't end on: "Bake until its a", "Beat until texture of". */
const DANGLING =
  /^(?:a|an|the|of|as|to|at|on|in|its|it|you|can|could|when|yet|more|all|another|us|be|once|both|until|is|are|and|or|with|by|that|this|so|than|then|very|not|enough)$/iu;

/** Words that say nothing on their own after "until": "Cook until once", "Rest until reached". */
const LONE =
  /^(?:both|once|on|at|in|second|first|all|each|bit|top|texture|centers?|center|fork|reached|formed|remains|begun|looking|giving|nice|right|its|until)$/iu;

/**
 * What says it's done, tidied (2026-12-08, from every timed step of the owner's Paprika library):
 * no "its" or "they're" before it, nothing after a new sentence ("smooth Using") or a number
 * glued to a word ("to1"), no word left hanging at the end, and nothing when what's left says
 * nothing ("once") or only repeats the cooking ("Brown until browned").
 */
function tidyDone(done: string, verb: string): string {
  let words = done.split(/\s+/).filter(Boolean);
  while (
    words.length > 0 &&
    /^(?:its|it|theyre|theyve|they|youre|you|thats|as)$/iu.test(words[0] ?? "")
  )
    words.shift();
  const cut = words.findIndex(
    (w, i) => (/\d/u.test(w) && !/^\d+°$/u.test(w)) || (i > 0 && /^\p{Lu}\p{Ll}/u.test(w)),
  );
  if (cut >= 0) words = words.slice(0, cut);
  while (words.length > 0 && DANGLING.test(words.at(-1) ?? "")) words.pop();
  if (words.length === 0) return "";
  if (words.length === 1) {
    const only = (words[0] ?? "").toLowerCase();
    if (LONE.test(only)) return "";
    const stem = verb.replace(/e$/u, "");
    if ([`${verb}ed`, `${verb}d`, `${stem}ed`, `${verb}${verb.slice(-1)}ed`].includes(only))
      return "";
  }
  if (/^(?:on|at|in|once)$/iu.test(words[0] ?? "")) return "";
  return words.join(" ");
}

/**
 * A timer's short name from the words around its time (`full`, as `timerName` finds them):
 * the cooking verb and what says it's done, or what it cooks; the first few words when it names
 * no cooking.
 */
export function shortTimerName(full: string): string {
  const text = full.replace(/^[\s()[\]{}.,;:–—~*-]+|[\s([{.,;:–—~*-]+$/gu, "").trim();
  // Only brackets or symbols: no name to give ("(", "~").
  if (!/[\p{L}\p{N}]/u.test(text)) return "";
  // "until" first ("Once boiling, whisk until thick" is whisking); "when" and "once" only after
  // the words they follow.
  const spaced = ` ${text}`;
  const split =
    /\s(?:or\s+)?(?:until|till)\b/iu.exec(spaced) ??
    /\s\S.*?\s((?:or\s+)?(?:when|once)\b)/iu.exec(spaced);
  const at = split
    ? split[1]
      ? split.index + split[0].length - split[1].length
      : split.index
    : -1;
  const main = at >= 0 ? spaced.slice(0, at).trim() : text;
  const until = at >= 0 ? spaced.slice(at).trim() : "";
  const found = lastVerb(main);
  if (!found) {
    // No cooking word, but it says when it's done: "Until well browned" → "Until browned".
    const done = until ? tidyDone(doneWhen(until), "") : "";
    if (done && main.split(/\s+/).filter(Boolean).length <= 1) return `Until ${done}`;
    const words = text.split(/\s+/);
    return words.length <= 4
      ? text
      : `${words
          .slice(0, 4)
          .join(" ")
          .replace(/[,;:]$/u, "")}…`;
  }
  let name = NAMED[found.verb] ?? found.verb;
  const done = until ? tidyDone(doneWhen(until), found.verb) : "";
  if (done) name += ` until ${done}`;
  else if (!until) {
    // "Let mixture cool to 130 degrees" → "Cool to 130°".
    const degrees = /\bto\s+(\d{2,3})\s*(?:°|º|degrees)/iu.exec(main.slice(found.end));
    const object = degrees ? "" : what(main.slice(found.end));
    // "Combine half-and-half and cream": cream there is a food, not the cooking.
    const put = degrees || object || found.verb === "cream" ? "" : putIn(main.slice(0, found.at));
    if (degrees) name += ` to ${degrees[1]}°`;
    else if (object) name += ` ${object}`;
    else if (put) name += ` ${put}`;
  }
  return name.charAt(0).toUpperCase() + name.slice(1);
}
