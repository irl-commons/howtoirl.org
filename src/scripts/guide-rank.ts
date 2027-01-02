import { fuzzy, oneEdit } from "./help-query.ts";
import { norm } from "./search.ts";

// Keep article-specific hints in the build index. Fold common spellings here so
// the same question works in both the Fix search and the Help guide filters.
const filler = new Set((
  "a all an am and are as at be before but by can cannot check could did do does doing even for fast from get getting " +
  "gets give giving go goes has have how i if im in is it its keep keeps many me my need of on or out " +
  "per please say says see should still that the there this though to use using what when where which " +
  "while who why will with without work works working would you your anything " +
  // Dictated questions carry these along.
  "about also anybody anyone been bit cause everything got gonna hello her here hey hi him his ill ive just kinda know let " +
  "lets like look looks made make makes maybe now okay ok people ppl pls pretty really right same she so some someone something " +
  "stuff tell than thanks them then these they theyre thing things think those time too uh um up us very wait wanna want was we were whole yeah"
).split(" "));
const context = new Set("app fix guide help irl live no not stream streaming".split(" "));
const aliases = new Map<string, string>();
for (const group of [
  "sound audio hear", "mic microphone", "picture screen video", "freeze froze frozen freezes freezing stuck",
  "stop stopping", "mute muted", "sim sims esim", "alert alerts", "phone phones",
  "drop drops dropping disconnects disconnecting", "viewer viewers", "hour hours", "overheat overheats overheating",
  "battery draining", "cut cuts cutting", "end ends ended ending", "camera cameras", "idle unused", "turn turning", "shut shuts", "show shows",
]) {
  const [word, ...others] = group.split(" ");
  for (const other of others) aliases.set(other, word);
}

function clean(s: string) {
  return norm(s)
    .replace(/\b(\w+)[’']s\b/g, "$1")
    .replace(/[’']/g, "")
    .replace(/\b(ca|is|does|do|wo|did|was|are|has|have)nt\b/g, "not")
    .replace(/\b0%/g, "zero")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(?:[a-z] ){2,}[a-z]\b/g, letters => letters.replaceAll(" ", ""))
    .replace(/\b(wi fi|e sim|go pro|web cam|bit rate|set up|star link)\b/g, pair => pair.replace(" ", ""))
    .replace(/\bstopped (my |the )?(phone|feed|streaming)\b/g, "stop $2")
    .replace(/\bpowerbank\b/g, "power bank")
    .trim();
}

function terms(s: string) {
  return s.split(" ").map(word => aliases.get(word) ?? word);
}

// How much a word tells pages apart: nothing when no page has it, little when most do.
export function wordWeights(pages: { title: string; keywords: string }[]) {
  const count = new Map<string, number>();
  for (const { title, keywords } of pages) {
    for (const word of new Set(terms(clean(title + " " + keywords)))) count.set(word, (count.get(word) ?? 0) + 1);
  }
  return (word: string) => {
    const n = count.get(word);
    return n ? Math.log(1 + pages.length / n) : 0;
  };
}

export function matchScore(
  query: string, title: string, keywords: string, fix: boolean, weight?: (word: string) => number,
) {
  // "Frozen but audio works" describes one fault. Don't turn the working
  // part into a second symptom to search for.
  const q = clean(query.slice(0, 200)).replace(/\b(?:but|and) [a-z ]+ (?:works|working|fine)$/, "").trim();
  if (!q) return 0;
  const name = clean(title);
  if (name === q) return 500;
  if (name.replaceAll(" ", "") === q.replaceAll(" ", "")) return 480;
  const tokens = terms(q);
  const words = tokens.filter(w => !filler.has(w));
  const specific = words.filter(w => !context.has(w));
  const wanted = specific.length ? specific : words;
  if (tokens.length > 1 && (!wanted.length || wanted.every(w => ["no", "not", "help", "fix"].includes(w)))) return 0;
  if (q.length < 3 || !wanted.length) {
    if (name.startsWith(q)) return 300;
    // Two-letter terms such as PC and GB also occur inside guide titles and descriptions.
    if (q.length !== 2 || !specific.length) return 0;
    return terms(name).includes(q) ? 250 : terms(clean(keywords)).includes(q) ? 200 : 0;
  }

  const heading = terms(name);
  const body = new Set(terms(clean(keywords)));
  // Most words of a long question are on no page. Judge it by those that tell pages apart.
  const long = weight && wanted.length > 3 ? weight : undefined;
  let matched = 0, inTitle = 0, all = 0;
  for (const word of wanted) {
    const w = long ? long(word) : 1;
    all += w;
    if (heading.includes(word)) {
      inTitle++;
      matched += w;
    } else if (body.has(word)) matched += w;
    else if (word.length >= 3 && name.split(" ").some(t => t.startsWith(word))) matched += 0.8 * w;
    else if (word.length >= 4 && [...body].some(t => t.startsWith(word))) matched += 0.6 * w;
  }
  // With enough evidence, prefer complete matches, then symptoms and short
  // titles. A generic word like "stream" alone shouldn't win a long question.
  const coverage = all ? matched / all : 0;
  if (coverage < (long ? 1 / 3 : 0.5) || (coverage === 0.5 && wanted.length === 2 && !inTitle)) {
    const titleMatch = q.length >= 4 ? fuzzy(q, name) : 0;
    if (titleMatch || tokens.length > 1 || q.length < 5) return titleMatch;
    return [...body].some(word => oneEdit(q, word)) ? 60 : 0;
  }
  const bonus = words.filter(w => context.has(w) && (heading.includes(w) || body.has(w))).length;
  const symptom = fix && coverage === 1 &&
    (name.includes(q) || words.includes("not") || words.includes("no"));
  return coverage * 290 + (inTitle / wanted.length) * 55 + (symptom ? 60 : fix ? 3 : 0) +
    (name.startsWith(q) ? 20 : 0) + bonus * 8 - Math.min(heading.length, 20);
}

// Leave the original link intact on general queries or when clearing filters.
export function sectionFor(query: string, sections: Record<string, string>) {
  const tokens = terms(clean(query.slice(0, 200)));
  const id = Object.keys(sections).find(id =>
    sections[id].split("|").some(phrase => phrase.split(" ").every(word => tokens.includes(word)))
  );
  return id ? "#" + id : "";
}
