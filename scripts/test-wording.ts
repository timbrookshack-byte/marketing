/**
 * The wording audit, and the spellings that would let a promotion stay live.
 *
 * Run with `npm run test:wording`.
 */
import { findWording, isCustomerFacing, phrasePattern } from "../src/lib/analytics/wording";
import type { Ad } from "../src/lib/types";

let passed = 0;
let failed = 0;
function check(label: string, got: unknown, want: unknown): void {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { passed += 1; console.log(`PASS  ${label}`); }
  else {
    failed += 1;
    console.log(`FAIL  ${label}`);
    console.log(`        want ${JSON.stringify(want)}`);
    console.log(`        got  ${JSON.stringify(got)}`);
  }
}

function ad(partial: Partial<Ad> & { id: string }): Ad {
  return {
    adGroupId: "ag", campaignId: "c", externalId: partial.id, name: "Ad",
    format: "image", status: "active", headline: null, body: null,
    callToAction: null, landingPage: null, previewUrl: null,
    ...partial,
  };
}

const hits = (ads: Ad[], phrase: string) => findWording(ads, phrase).map((m) => m.ad.id);

console.log("\nHow people actually write a promotion\n");

const spellings = [
  ["Black Friday Sale now on", "plain"],
  ["BLACK FRIDAY — 40% off", "shouted"],
  ["Black-Friday doorbusters", "hyphenated"],
  ["#BlackFriday deals", "hashtag, no space"],
  ["blackfriday2026", "run together with a year"],
  ["Black  Friday", "double space"],
] as const;

for (const [text, note] of spellings) {
  check(`"${text}" (${note})`, hits([ad({ id: "a", headline: text })], "Black Friday"), ["a"]);
}

console.log("\nAnd what must not match\n");

check("a different promotion", hits([ad({ id: "a", headline: "Boxing Day Sale" })], "Black Friday"), []);
check("only half the phrase", hits([ad({ id: "a", headline: "Friday delivery" })], "Black Friday"), []);
check("the other half", hits([ad({ id: "a", headline: "Black leather lounge" })], "Black Friday"), []);
check("an empty phrase finds nothing", hits([ad({ id: "a", headline: "anything" })], ""), []);
check("a phrase of punctuation finds nothing", hits([ad({ id: "a", headline: "anything" })], "!!!"), []);
check("an empty pattern is null, not a match-everything", phrasePattern("  "), null);

console.log("\nWhere it matched decides what it costs to fix\n");

const inName = findWording([ad({ id: "a", name: "BF26 - Sofas", headline: "Summer Sale" })], "BF26");
check("an internal name only", inName[0]?.fields, ["name"]);
check("which no customer reads", isCustomerFacing(inName[0]), false);

const inCopy = findWording(
  [ad({ id: "a", name: "BF26 - Sofas", headline: "Black Friday: 40% off" })],
  "Black Friday",
);
check("a headline is customer facing", isCustomerFacing(inCopy[0]), true);

const both = findWording(
  [ad({ id: "a", name: "Black Friday Sofas", headline: "Black Friday", body: "Ends Black Friday" })],
  "black friday",
);
check("every field that matched is reported", both[0]?.fields, ["name", "headline", "body"]);

console.log("\nThe excerpt has to be readable in a table row\n");

const long = ad({
  id: "a",
  body: "Our biggest event of the year.\n\nBlack Friday starts now with forty per cent off every lounge in the showroom, plus free delivery across South East Queensland.",
});
const excerpt = findWording([long], "Black Friday")[0]?.excerpt ?? "";
check("newlines are collapsed", /\n/.test(excerpt), false);
check("it contains the phrase", /black friday/i.test(excerpt), true);
// The phrase sits 32 characters in, inside the padding, so the excerpt starts
// at the beginning of the copy rather than cutting into a word for the sake of
// an ellipsis.
check("a short lead-in is kept whole", excerpt.startsWith("…"), false);
check("and the long tail is cut", excerpt.endsWith("…"), true);

const buried = ad({
  id: "a",
  body: "The Furniture Shack has been furnishing homes across South East Queensland since 1998, and this Black Friday is our biggest yet.",
});
const buriedExcerpt = findWording([buried], "Black Friday")[0]?.excerpt ?? "";
check("a phrase buried deep does get a leading ellipsis", buriedExcerpt.startsWith("…"), true);
check("and still contains the phrase", /black friday/i.test(buriedExcerpt), true);
check("it stays short enough for a row", excerpt.length < 140, true);

const short = findWording([ad({ id: "a", headline: "Black Friday" })], "Black Friday")[0];
check("a short field needs no ellipsis", short?.excerpt, "Black Friday");

console.log("\nThe excerpt comes from what a customer sees, not the ad's name\n");

const preferred = findWording(
  [ad({ id: "a", name: "BF-SOFA-07", headline: "Black Friday at The Furniture Shack" })],
  "black",
);
check("headline wins over name", preferred[0]?.excerpt, "Black Friday at The Furniture Shack");

console.log("\nPaused ads are reported too, because they will be resumed\n");

check(
  "status does not filter the audit",
  hits([ad({ id: "a", status: "paused", headline: "Black Friday" })], "Black Friday"),
  ["a"],
);

console.log("\nNothing explodes on empty input\n");

check("no ads", findWording([], "Black Friday"), []);
check("an ad with no copy at all", hits([ad({ id: "a", name: "", headline: null, body: null })], "x"), []);

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
