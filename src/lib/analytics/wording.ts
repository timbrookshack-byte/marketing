/**
 * Finds a phrase anywhere in the live ad copy.
 *
 * Written for the end of a seasonal promotion, which is the moment a retailer
 * discovers that "Black Friday" is sitting in more places than anyone wrote
 * down: an ad's internal name, its headline, its body, and usually not the
 * same set for every ad in the account.
 *
 * On Meta the content of a creative cannot be edited once it exists, so the
 * only remedies are to pause the ad or to replace it with a new creative --
 * and replacing restarts the learning phase and discards the ad's accumulated
 * likes, comments and shares. That makes the list of affected ads worth
 * getting exactly right before anything is touched: each row is a decision
 * with a real cost attached, not a find-and-replace.
 */
import type { Ad } from "../types";

export type WordingField = "name" | "headline" | "body";

export interface WordingMatch {
  ad: Ad;
  /** Which fields carried the phrase. An ad can match in more than one. */
  fields: WordingField[];
  /** The phrase in its surrounding text, so the row can be judged on sight. */
  excerpt: string;
}

/**
 * The phrase as a pattern that survives how people really write.
 *
 * A promotion appears as "Black Friday", "BLACK FRIDAY", "Black-Friday",
 * "#BlackFriday" and "blackfriday" in a UTM, and an audit that found only the
 * first would report a clean account while the ads kept running. So every gap
 * between the words of the phrase matches any run of non-alphanumeric
 * characters, or none at all.
 *
 * Recall matters more than precision here: a false positive costs a glance, a
 * false negative leaves last month's promotion live.
 */
export function phrasePattern(phrase: string): RegExp | null {
  const words = phrase.toLowerCase().match(/[a-z0-9]+/g);
  if (!words || words.length === 0) return null;
  return new RegExp(words.join("[^a-z0-9]*"), "i");
}

function excerptAround(text: string, match: RegExpMatchArray, padding = 42): string {
  const start = match.index ?? 0;
  const end = start + match[0].length;
  const from = Math.max(0, start - padding);
  const to = Math.min(text.length, end + padding);
  // Collapsed, because ad body copy carries newlines that would break the row.
  const slice = text.slice(from, to).replace(/\s+/g, " ").trim();
  return `${from > 0 ? "…" : ""}${slice}${to < text.length ? "…" : ""}`;
}

export function findWording(ads: Ad[], phrase: string): WordingMatch[] {
  const pattern = phrasePattern(phrase);
  if (!pattern) return [];

  const matches: WordingMatch[] = [];
  for (const ad of ads) {
    const fields: WordingField[] = [];
    let excerpt = "";

    // Ordered so the excerpt comes from the most customer-visible field that
    // matched: a headline is read by a buyer, an ad's name never is.
    for (const field of ["headline", "body", "name"] as const) {
      const value = ad[field];
      if (!value) continue;
      const found = value.match(pattern);
      if (!found) continue;
      fields.push(field);
      if (!excerpt) excerpt = excerptAround(value, found);
    }

    if (fields.length > 0) {
      // Reported in a fixed order rather than the order they were tested in.
      const order: WordingField[] = ["name", "headline", "body"];
      matches.push({ ad, fields: order.filter((f) => fields.includes(f)), excerpt });
    }
  }
  return matches;
}

/** True where a customer could read the phrase, as opposed to only staff. */
export function isCustomerFacing(match: WordingMatch): boolean {
  return match.fields.includes("headline") || match.fields.includes("body");
}
