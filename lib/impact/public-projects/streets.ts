/**
 * Street-name parsing for Bulgarian procurement text and OpenStreetMap road names.
 *
 * Procurement records write streets as `ул. „Александровска“ № 120`, `бул. Проф. Якимов`,
 * `ул.”Александровска” №22` and similar. OpenStreetMap returns names such as `Васил Левски` or
 * `улица „Александровска“`. Both are reduced to a comparable key. A street prefix is required in
 * procurement text, so an institution named after a street (e.g. УМБАЛ „Александровска“) does not match.
 */

const quotes = "„“”\"«»'’`";
const prefixWords = ["улица", "ул", "булевард", "бул", "площад", "пл", "алея", "кв", "ж.к", "жк"];

export type StreetMention = { name: string; number: string | null; /** Position of the mention in the text. */ index: number };

/** Reduces a street name to lowercase words without prefixes, quotes, punctuation or house numbers. */
export function streetCore(name: string): string {
  let value = name.toLowerCase().replace(new RegExp(`[${quotes}]`, "g"), " ").replace(/№.*$/u, " ");
  for (;;) {
    const trimmed = value.trim();
    const prefix = prefixWords.find((word) => trimmed.startsWith(word) && /^[\s.]/u.test(trimmed.slice(word.length) || " "));
    if (!prefix) break;
    value = trimmed.slice(prefix.length).replace(/^[\s.]+/u, "");
  }
  return value.replace(/[.,;:()–-]+/gu, " ").replace(/\s+/gu, " ").trim();
}

/**
 * Comparable key: the last word of four or more letters (surname-style names such as
 * "Васил Левски" / "В. Левски" share "левски"), or the whole core for names like "Княз Борис I".
 */
export function streetKey(name: string): string | null {
  const core = streetCore(name);
  if (!core) return null;
  const words = core.split(" ").filter((word) => /^\p{L}{4,}$/u.test(word));
  return words.at(-1) ?? core;
}

const mention = new RegExp(
  String.raw`(?<!\p{L})(?:[Уу]л\.|[Уу]лица|[Бб]ул\.|[Бб]улевард|[Пп]л\.|[Пп]лощад)\s*[${quotes}]?\s*([\p{Lu}0-9][^${quotes},;()№\n]{1,50}?)\s*(?:[${quotes}]|(?=\s*№)|(?=[,;()])|$)\s*(?:№\s*(\d+[\p{L}]?))?`,
  // No "i" flag: it would make \p{Lu} match lowercase and read "Улица до кръстовище" as a street name.
  "gu",
);

/** Finds every prefixed street mention, with its house number when one follows. */
export function extractStreetMentions(text: string): StreetMention[] {
  const found: StreetMention[] = [];
  for (const match of text.matchAll(mention)) {
    const name = match[1].replace(/\s+/gu, " ").trim();
    if (!streetKey(name)) continue;
    found.push({ name, number: match[2] ?? null, index: match.index });
  }
  return found;
}

const town = /(?<!\p{L})(?:гр\.|град|с\.|село)\s*[„"“]?\s*(\p{L}[\p{L}-]+(?:\s+\p{Lu}\p{L}+)?)/gu;
const sameTown = (a: string, b: string) => a.toLocaleLowerCase("bg").replace(/^t/, "т").startsWith(b.toLocaleLowerCase("bg"));

/**
 * The town a mention belongs to: the closest "гр./град/с./село <name>" before it within the same
 * clause (multi-site records list "гр. Троян, ул. …"), otherwise the first one shortly after it
 * ("ул. „Левски“ – гр. Бургас"). Null when the text names no town near the mention.
 */
export function townOfMention(text: string, mention: Pick<StreetMention, "index">): string | null {
  const before = text.slice(Math.max(0, mention.index - 160), mention.index);
  const clause = before.slice(Math.max(before.lastIndexOf(";"), before.lastIndexOf("\n")) + 1);
  const previous = [...clause.matchAll(town)].at(-1)?.[1];
  if (previous) return previous;
  const after = text.slice(mention.index, mention.index + 120).split(/[;\n]/)[0];
  return [...after.matchAll(town)][0]?.[1] ?? null;
}

/**
 * Mentions in `text` that refer to the same street as `street` (e.g. an OpenStreetMap road name).
 * With `city`, a mention placed in another town by its context is dropped; a mention with no town
 * nearby is kept only when `cityBuyer` says the buyer itself is in that city.
 */
export function mentionsOfStreet(text: string, street: string, place?: { city: string; cityBuyer: boolean }): StreetMention[] {
  const key = streetKey(street);
  if (!key) return [];
  return extractStreetMentions(text).filter((item) => {
    if (streetKey(item.name) !== key) return false;
    if (!place) return true;
    const where = townOfMention(text, item);
    return where ? sameTown(where, place.city) : place.cityBuyer;
  });
}
