/**
 * The journey arithmetic, and the classifications that would quietly ruin it.
 *
 * The case that matters most is organic Google. SOURCE_ALIASES maps "google"
 * to google_ads because that is right when attributing an ad click, and a
 * touchpoint classifier that reads the source before the medium would book
 * every organic search visit as paid advertising -- inventing a paid funnel
 * and overstating exactly the number someone is about to spend money on.
 *
 * Run with `npm run test:journeys`.
 */
import {
  classifyTouchpoint,
  sourceFault,
  summariseJourneys,
  type ChannelId,
  type Journey,
} from "../src/lib/analytics/journeys";
import type { Touchpoint } from "../src/lib/types";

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

function tp(partial: Partial<Touchpoint> & { position: number }): Touchpoint {
  return {
    occurredAt: null, source: null, medium: null, campaign: null, content: null,
    term: null, referrer: null, landingPage: null, clickId: null, clickIdType: null,
    ...partial,
  };
}

const at = (position: number, source: string | null, medium: string | null) =>
  tp({ position, source, medium });

console.log("\nA click id outranks everything\n");

check(
  "a Google click id is Google Ads however the UTMs are tagged",
  classifyTouchpoint(tp({ position: 1, source: "newsletter", medium: "email", clickIdType: "google" })),
  "google_ads",
);
check(
  "a Meta click id is Meta Ads",
  classifyTouchpoint(tp({ position: 1, clickIdType: "meta" })),
  "meta_ads",
);

console.log("\nOrganic is not paid, whatever the source says\n");

check("google / organic is organic search", classifyTouchpoint(at(1, "google", "organic")), "organic_search");
check("google / cpc is Google Ads", classifyTouchpoint(at(1, "google", "cpc")), "google_ads");
check("facebook / organic is organic social", classifyTouchpoint(at(1, "facebook", "organic")), "organic_social");
check("facebook / paid_social is Meta Ads", classifyTouchpoint(at(1, "facebook", "paid_social")), "meta_ads");
check("instagram / social is organic social", classifyTouchpoint(at(1, "instagram", "social")), "organic_social");
check("bing with no medium is organic search", classifyTouchpoint(at(1, "bing", null)), "organic_search");

console.log("\nThe rest of the channels\n");

check("a newsletter is email", classifyTouchpoint(at(1, "klaviyo", "email")), "email");
check("a blog link is a referral", classifyTouchpoint(at(1, "houzz.com.au", "referral")), "referral");
check("an unknown source with no medium is a referral", classifyTouchpoint(at(1, "houzz.com.au", null)), "referral");
check(
  "a recorded visit with no referrer and no tagging is direct",
  classifyTouchpoint(tp({ position: 1, landingPage: "https://www.thefurnitureshack.com.au/" })),
  "direct",
);
check(
  "but a row carrying nothing at all is unknown, not direct",
  classifyTouchpoint(at(1, null, null)),
  "unknown",
);
check("an explicit direct visit is direct", classifyTouchpoint(at(1, "direct", "none")), "direct");
check("an affiliate is paid", classifyTouchpoint(at(1, "someone", "affiliate")), "other_paid");
check("a paid medium with an unknown source is other paid", classifyTouchpoint(at(1, "mystery", "cpc")), "other_paid");

console.log("\nThe Meta-opens-Google-closes journey, which is the whole point\n");

const metaThenGoogle: Journey[] = [
  {
    orderId: "o1",
    revenue: 3000,
    touchpoints: [
      tp({ position: 1, source: "facebook", medium: "paid_social", clickIdType: "meta" }),
      at(2, "google", "organic"),
      tp({ position: 3, source: "google", medium: "cpc", clickIdType: "google" }),
    ],
  },
];
const s1 = summariseJourneys(metaThenGoogle);
const channel = (summary: typeof s1, id: ChannelId) =>
  summary.channels.find((c) => c.channel === id);

check("Meta opened it", channel(s1, "meta_ads")?.opened, 1);
check("Meta closed nothing", channel(s1, "meta_ads")?.closed, 0);
check("Google Ads closed it", channel(s1, "google_ads")?.closed, 1);
check("Google Ads opened nothing", channel(s1, "google_ads")?.opened, 0);
check("organic search assisted", channel(s1, "organic_search")?.assisted, 1);
check("organic search neither opened nor closed", [
  channel(s1, "organic_search")?.opened,
  channel(s1, "organic_search")?.closed,
], [0, 0]);
check("it counts as a handover", s1.handedOver, 1);
check("named from Meta to Google Ads", s1.handoffs[0], {
  from: "meta_ads", to: "google_ads", journeys: 1, revenue: 3000,
});
check("last-click gives Google the whole 3000", channel(s1, "google_ads")?.revenueClosed, 3000);
check("first-touch gives Meta the whole 3000", channel(s1, "meta_ads")?.revenueOpened, 3000);
check("linear splits it three ways", [
  channel(s1, "meta_ads")?.revenueLinear,
  channel(s1, "organic_search")?.revenueLinear,
  channel(s1, "google_ads")?.revenueLinear,
], [1000, 1000, 1000]);
check("Meta's open-to-close ratio has no denominator", channel(s1, "meta_ads")?.openToCloseRatio, null);

console.log("\nLinear revenue must add back up to the order\n");

const total = s1.channels.reduce((sum, c) => sum + c.revenueLinear, 0);
check("the three shares are the whole order", Math.round(total), 3000);

console.log("\nA single-touch journey is both the open and the close\n");

const solo = summariseJourneys([
  { orderId: "o2", revenue: 500, touchpoints: [at(1, "google", "organic")] },
]);
check("it opened", channel(solo, "organic_search")?.opened, 1);
check("and closed", channel(solo, "organic_search")?.closed, 1);
check("assisted nothing", channel(solo, "organic_search")?.assisted, 0);
check("counted as solo", channel(solo, "organic_search")?.solo, 1);
check("not a handover", solo.handedOver, 0);
check("not multi-touch", solo.multiTouch, 0);
check("ratio is exactly 1", channel(solo, "organic_search")?.openToCloseRatio, 1);

console.log("\nRepeat visits through one channel count once per journey\n");

const repeat = summariseJourneys([
  {
    orderId: "o3",
    revenue: 900,
    touchpoints: [at(1, "google", "organic"), at(2, "google", "organic"), at(3, "google", "organic")],
  },
]);
check("three appearances", channel(repeat, "organic_search")?.touches, 3);
check("but one journey", channel(repeat, "organic_search")?.journeys, 1);
check("opened once, not three times", channel(repeat, "organic_search")?.opened, 1);
check("one appearance was an assist", channel(repeat, "organic_search")?.assisted, 1);
check("still solo", channel(repeat, "organic_search")?.solo, 1);
check("revenue is not counted three times", channel(repeat, "organic_search")?.revenueInvolved, 900);
check("linear is the whole order, not triple", channel(repeat, "organic_search")?.revenueLinear, 900);

console.log("\nPosition decides the order, not the order the rows arrived in\n");

const shuffled = summariseJourneys([
  {
    orderId: "o4",
    revenue: 100,
    touchpoints: [
      tp({ position: 3, source: "google", medium: "cpc", clickIdType: "google" }),
      tp({ position: 1, source: "facebook", medium: "paid_social", clickIdType: "meta" }),
      at(2, "direct", "none"),
    ],
  },
]);
check("Meta still opened it", channel(shuffled, "meta_ads")?.opened, 1);
check("Google Ads still closed it", channel(shuffled, "google_ads")?.closed, 1);
check("direct still assisted", channel(shuffled, "direct")?.assisted, 1);

console.log("\nEmpty and degenerate input\n");

check("no journeys at all", summariseJourneys([]), {
  journeys: 0, multiTouch: 0, handedOver: 0, averageLength: 0, revenue: 0,
  channels: [], handoffs: [], faults: { unexpandedMacro: 0, malformed: 0 },
});
check(
  "a journey with no touchpoints is skipped, not counted as zero-length",
  summariseJourneys([{ orderId: "o5", revenue: 50, touchpoints: [] }]).journeys,
  0,
);
check(
  "and its revenue is not counted either",
  summariseJourneys([{ orderId: "o5", revenue: 50, touchpoints: [] }]).revenue,
  0,
);

console.log("\nTotals across several journeys\n");

const many = summariseJourneys([
  ...metaThenGoogle,
  { orderId: "o6", revenue: 500, touchpoints: [at(1, "google", "organic")] },
  {
    orderId: "o7",
    revenue: 1000,
    touchpoints: [at(1, "klaviyo", "email"), tp({ position: 2, clickIdType: "meta" })],
  },
]);
check("three journeys", many.journeys, 3);
check("two were multi-touch", many.multiTouch, 2);
check("two were handovers", many.handedOver, 2);
check("average length", Number(many.averageLength.toFixed(2)), 2);
check("revenue is each order once", many.revenue, 4500);
check("email opened one", channel(many, "email")?.opened, 1);
check("Meta now closed one as well as opening one", [
  channel(many, "meta_ads")?.opened,
  channel(many, "meta_ads")?.closed,
], [1, 1]);
check("so its ratio is 1", channel(many, "meta_ads")?.openToCloseRatio, 1);

const linearTotal = many.channels.reduce((sum, c) => sum + c.revenueLinear, 0);
check("linear revenue reconciles to the total", Math.round(linearTotal), 4500);

/*
 * Every source/medium pair above 2 touches in the live database, spelled
 * exactly as Shopify reports it. These are not invented cases: five of them
 * were classified wrongly by the first version of this file, and the only
 * reason that was caught is that the real values were looked at before the
 * report was built on top of them.
 */
console.log("\nThe real data, verbatim\n");

const REAL: [string | null, string | null, ChannelId, string][] = [
  ["direct", null, "direct", "626 touches"],
  ["google", "cpc", "google_ads", "396"],
  ["Google", "SEO", "organic_search", "287 - capitalised, and NOT Google Ads"],
  ["fb", "paid_social", "meta_ads", "203"],
  ["ig", "paid_social", "meta_ads", "130"],
  ["facebook", "paid", "meta_ads", "109"],
  ["google", "product_sync", "organic_search", "60 - free product listings"],
  ["Bing", "SEO", "organic_search", "29"],
  ["ig", "social", "organic_social", "24"],
  ["https://facebook.com/", null, "organic_social", "21 - a URL as a source"],
  ["an", "paid_social", "meta_ads", "14 - Meta Audience Network"],
  ["chatgpt.com", null, "organic_search", "14 - AI search opens 9 journeys"],
  ["{{site_source_name}}", "paid_social", "meta_ads", "11 - broken macro, still paid social"],
  ["abandoned_cart", "email", "email", "7"],
  ["Facebook", null, "organic_social", "5"],
  ["Yahoo", "SEO", "organic_search", "5"],
  ["https://admin.shopify.com/", null, "internal", "5 - staff order, not marketing"],
  ["DuckDuckGo", "SEO", "organic_search", "4"],
  ["android-app://com.google.android.googlequicksearchbox/", null, "organic_search", "4 - the Google app"],
  ["email", "email", "email", "4"],
  ["fb", "paid", "meta_ads", "4"],
  ["https://facebook.com/", "paid", "meta_ads", "4 - URL source, paid medium"],
  ["Facebook", "paid", "meta_ads", "3"],
  ["an unknown source", "paid", "other_paid", "3 - literally that string"],
  ["Instagram", "paid", "meta_ads", "2"],
];

for (const [source, medium, want, note] of REAL) {
  check(
    `${source ?? "(null)"} / ${medium ?? "(null)"}  [${note}]`,
    classifyTouchpoint(at(1, source, medium)),
    want,
  );
}

console.log("\nTagging faults are named, not quietly bucketed\n");

check(
  "an unexpanded Meta macro is reported as a fault",
  sourceFault(at(1, "{{site_source_name}}", "paid_social")),
  "unexpanded_macro",
);
check(
  "a URL that failed to parse is reported as malformed",
  sourceFault(at(1, "chatgpt utm_medium=paid utm_campaign=tfs_outdoor_lounges_2026", null)),
  "malformed",
);
check("a normal source is not a fault", sourceFault(at(1, "google", "cpc")), null);
check(
  "a malformed source is still classified as best it can be",
  classifyTouchpoint(at(1, "chatgpt utm_medium=paid utm_campaign=tfs_outdoor_lounges_2026", null)),
  "organic_search",
);

console.log("\nFaults are counted across a run, not just detected\n");

const faulty = summariseJourneys([
  {
    orderId: "o8",
    revenue: 200,
    touchpoints: [
      at(1, "{{site_source_name}}", "paid_social"),
      at(2, "chatgpt utm_medium=paid utm_campaign=x", null),
      at(3, "google", "cpc"),
    ],
  },
]);
check("the unexpanded macro is counted", faulty.faults.unexpandedMacro, 1);
check("the malformed source is counted", faulty.faults.malformed, 1);
check("the clean touch is not", faulty.faults.unexpandedMacro + faulty.faults.malformed, 2);
check("and the journey still summarises", faulty.journeys, 1);

console.log("\nNo generic token may ever match a channel\n");

/*
 * The token matcher is only safe while the sets contain no ordinary words. A
 * stray "com" or "https" matching a channel would misfile every URL-shaped
 * source at once, so the sets are asserted rather than trusted.
 */
for (const generic of ["com", "https", "http", "www", "android", "app", "au", "net", "org", "shopify"]) {
  check(`"${generic}" alone is not a channel`, classifyTouchpoint(at(1, generic, null)), "referral");
}

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
