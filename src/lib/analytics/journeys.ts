/**
 * What the whole journey says, rather than only the visit that got the credit.
 *
 * The portal's attribution gives each sale to one channel: the most recent
 * visit carrying an ad click id. That is the right way to count revenue --
 * it reconciles to Shopify and it never double counts -- but it answers only
 * one question, "who closed this", and silently discards the answer to
 * another, "who started it". A channel that introduces people and never
 * closes them looks worthless under last-click and is not, which is how a
 * working top-of-funnel campaign gets switched off.
 *
 * So this reads the stored journeys and counts, per channel: journeys opened,
 * journeys closed, appearances in between, and revenue under three different
 * models. None of them replaces the attributed figures. They sit beside them,
 * and the gap between a channel's opens and its closes is the number worth
 * managing on.
 */
import type { PlatformId, Touchpoint } from "../types";

import { SOURCE_ALIASES } from "./metrics";

/**
 * A touchpoint's channel, which is a wider idea than a paid platform.
 *
 * Most first touches are not paid. A report that can only name advertising
 * platforms would attribute every journey's opening to whichever ad was
 * nearest, which is the error this whole module exists to correct, so organic,
 * direct, email and referral are first-class here.
 */
export type ChannelId =
  | PlatformId
  | "other_paid"
  | "organic_search"
  | "organic_social"
  | "email"
  | "referral"
  | "direct"
  | "internal"
  | "unknown";

const LABELS: Record<string, string> = {
  google_ads: "Google Ads",
  meta_ads: "Meta Ads",
  openai_ads: "OpenAI Ads",
  microsoft_ads: "Microsoft Ads",
  linkedin_ads: "LinkedIn Ads",
  tiktok_ads: "TikTok Ads",
  reddit_ads: "Reddit Ads",
  x_ads: "X Ads",
  amazon_ads: "Amazon Ads",
  pinterest_ads: "Pinterest Ads",
  snapchat_ads: "Snapchat Ads",
  other_paid: "Other paid",
  organic_search: "Organic search",
  organic_social: "Organic social",
  email: "Email",
  referral: "Referral",
  direct: "Direct",
  internal: "Staff / in-store",
  unknown: "Unknown",
};

export function channelLabel(channel: ChannelId): string {
  return LABELS[channel] ?? channel;
}

/** True for the channels that cost money, which is what a budget decision needs. */
export function isPaidChannel(channel: ChannelId): boolean {
  return channel.endsWith("_ads") || channel === "other_paid";
}

function normalise(value: string | null): string {
  return (value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/*
 * A click id names its platform outright. Nothing but the platform itself
 * produces one, so it outranks every tag a human could have got wrong.
 */
const CLICK_ID_PLATFORMS: Record<string, PlatformId> = {
  google: "google_ads",
  meta: "meta_ads",
  openai: "openai_ads",
  linkedin: "linkedin_ads",
  tiktok: "tiktok_ads",
  microsoft: "microsoft_ads",
  reddit: "reddit_ads",
  x: "x_ads",
  pinterest: "pinterest_ads",
  snapchat: "snapchat_ads",
};

/**
 * Every word in a source, so a source that is a URL still names its channel.
 *
 * The live data made this necessary. Shopify reports the same channel in at
 * least four shapes -- `facebook`, `fb`, `Facebook` and
 * `https://facebook.com/` -- and matching the string as a whole recognised the
 * first three and filed the fourth under Referral. The same went for
 * `chatgpt.com`, which is the opening touch of a growing number of journeys
 * and was being thrown away, and for
 * `android-app://com.google.android.googlequicksearchbox/`, which is the
 * Google app on Android.
 *
 * So the source is split on anything that is not a letter or digit and each
 * part is tested. The parts are matched against sets that deliberately
 * contain no generic words -- no "com", no "https", no "android" -- because a
 * token list is only safe if a stray token cannot match.
 */
function sourceTokens(value: string | null): string[] {
  const raw = (value ?? "").toLowerCase();
  const parts = raw.split(/[^a-z0-9]+/).filter(Boolean);
  // The whole thing with separators removed as well, so "google-ads" and
  // "googleads" both match an alias spelled either way.
  const whole = raw.replace(/[^a-z0-9]+/g, "");
  return whole && !parts.includes(whole) ? [...parts, whole] : parts;
}

/*
 * Mediums that mean someone paid for the visit. Checked before the source,
 * and that order is the whole correctness of this function: SOURCE_ALIASES
 * maps "google" to google_ads and "facebook" to meta_ads, which is right when
 * attributing an ad click and wrong for a touchpoint, where the same source
 * arrives far more often from organic search and organic social. Reading the
 * source first would book every organic Google visit as Google Ads and show a
 * paid funnel that does not exist -- in this store's own data, 287 organic
 * search touches carrying the source "Google".
 */
const PAID_MEDIUMS = new Set([
  "cpc", "ppc", "paid", "paidsearch", "paidsocial", "cpm", "cpv", "display",
  "banner", "retargeting", "remarketing", "shopping", "ad", "ads", "affiliate",
]);

/*
 * "product_sync" is Google's free product listings, tagged by Shopify's
 * Google & YouTube channel. It is organic: the paid Shopping traffic in this
 * store arrives separately as google/cpc. Named explicitly rather than left
 * to fall through to the search-engine check, so that it is a decision and
 * not a coincidence.
 */
const ORGANIC_SEARCH_MEDIUMS = new Set(["organic", "search", "seo", "productsync"]);
const SOCIAL_MEDIUMS = new Set(["social", "socialmedia", "organicsocial", "socialorganic", "post"]);
const EMAIL_MEDIUMS = new Set(["email", "mail", "newsletter", "sms", "klaviyo"]);
const REFERRAL_MEDIUMS = new Set(["referral", "referrer", "link", "partner"]);
const NONE_MEDIUMS = new Set(["", "none", "direct", "unknown", "notset"]);

const SEARCH_TOKENS = new Set([
  "google", "bing", "duckduckgo", "yahoo", "ecosia", "brave", "baidu", "yandex",
  "startpage", "qwant", "googlequicksearchbox",
  // AI assistants are search as far as a first touch is concerned, and in this
  // store they open more journeys than several paid campaigns do.
  "chatgpt", "openai", "perplexity", "copilot", "gemini", "claude",
]);
const SOCIAL_TOKENS = new Set([
  "facebook", "instagram", "pinterest", "tiktok", "youtube", "linkedin",
  "reddit", "twitter", "snapchat", "threads", "whatsapp", "messenger",
  "fb", "ig", "lfacebook", "lmfacebook", "mfacebook",
]);
const DIRECT_TOKENS = new Set(["direct", "none", "unknown", "notset", "typein"]);

/*
 * What Meta expands {{site_source_name}} to. "an" is the Audience Network,
 * "msg" is Messenger, and "sitesourcename" is the macro arriving unexpanded,
 * which only Meta's templates contain.
 *
 * Matched against the WHOLE source and never against a word inside it. "an"
 * is two letters that occur in ordinary text, and token matching read the
 * literal source "an unknown source" as the Audience Network -- a false
 * positive that would have moved another platform's spend onto Meta's row.
 * An exact match is safe because Meta sets the field to exactly these values
 * and nothing else.
 */
const META_SOURCES = new Set(["an", "msg", "sitesourcename"]);

/*
 * Orders written by staff in the Shopify admin, matched on the whole source
 * because the parts are too generic to trust: "admin" and "shopify" are both
 * ordinary words, and "pos" is a substring of "position" and "post".
 */
function isInternalSource(whole: string): boolean {
  return whole.includes("adminshopify") || whole.includes("draftorder") || whole === "pos" || whole === "shopifypos";
}

/**
 * A source that cannot be trusted, and why.
 *
 * These are tagging faults, not channels. An unexpanded macro means the ad
 * platform's template is wrong; a source containing "utm_" means a URL was
 * parsed badly and the query string ended up in the source field. Both are
 * worth naming, because each one is a real visit whose origin was lost and
 * the fix is a five-minute edit to an ad template.
 */
export function sourceFault(point: Touchpoint): "unexpanded_macro" | "malformed" | null {
  const raw = point.source ?? "";
  if (/\{\{|\}\}/.test(raw)) return "unexpanded_macro";
  if (/utm_[a-z]+=/i.test(raw)) return "malformed";
  return null;
}

/**
 * Which channel a single touchpoint came from.
 *
 * Ordered by how much the evidence is worth. A click id is a fact: the
 * platform stamped it and nothing else produces one. A paid medium is a
 * deliberate tag. The source alone is the weakest signal, because the same
 * word means different things depending on how the visit arrived, so it is
 * read last and only to separate search from social from referral.
 */
export function classifyTouchpoint(point: Touchpoint): ChannelId {
  const clickPlatform = point.clickIdType ? CLICK_ID_PLATFORMS[point.clickIdType] : undefined;
  if (clickPlatform) return clickPlatform;

  const tokens = sourceTokens(point.source);
  const whole = normalise(point.source);
  const medium = normalise(point.medium);
  const has = (set: Set<string>) => tokens.some((token) => set.has(token));

  // An order typed in by staff is not marketing, whatever else is tagged on
  // it. Booking these as Referral would credit marketing with showroom and
  // telephone sales, which for a furniture retailer is not a rounding error.
  if (isInternalSource(whole)) return "internal";

  if (PAID_MEDIUMS.has(medium)) {
    for (const token of tokens) {
      const platform = SOURCE_ALIASES[token];
      if (platform) return platform;
    }
    if (META_SOURCES.has(whole)) return "meta_ads";
    return "other_paid";
  }
  if (EMAIL_MEDIUMS.has(medium)) return "email";
  if (ORGANIC_SEARCH_MEDIUMS.has(medium)) {
    return has(SOCIAL_TOKENS) ? "organic_social" : "organic_search";
  }
  if (SOCIAL_MEDIUMS.has(medium)) return "organic_social";
  if (REFERRAL_MEDIUMS.has(medium)) {
    // A social network referring a visit is social, whatever the medium says.
    return has(SOCIAL_TOKENS) ? "organic_social" : "referral";
  }

  // No usable medium: the source has to carry it.
  if (has(SEARCH_TOKENS)) return "organic_search";
  if (has(SOCIAL_TOKENS)) return "organic_social";
  if (has(DIRECT_TOKENS) && NONE_MEDIUMS.has(medium)) return "direct";
  if (tokens.length > 0) return "referral";

  /*
   * Nothing names a source. A visit that was recorded, with a page, and
   * arrived with no referrer and no tagging is what every analytics tool
   * calls direct, and that is the honest reading: someone typed the name or
   * used a bookmark.
   *
   * A row carrying nothing at all is different, and must not be folded in
   * with it. It is evidence of nothing -- most likely a UTM template that
   * broke or a click id stripped at a redirect -- and booking it as direct
   * would show a tagging failure as healthy word-of-mouth, which is the one
   * reading that would stop anybody investigating it.
   */
  if (point.landingPage) return "direct";
  return "unknown";
}

/** One order's journey, as this module needs it. */
export interface Journey {
  orderId: string;
  revenue: number;
  touchpoints: Touchpoint[];
}

export interface ChannelJourneyStats {
  channel: ChannelId;
  label: string;
  paid: boolean;
  /** Journeys this channel opened. "Where they first met us." */
  opened: number;
  /** Journeys this channel closed. Comparable to the attributed figures. */
  closed: number;
  /** Appearances that were neither the first touch nor the last. */
  assisted: number;
  /** Every appearance, including repeat visits through the same channel. */
  touches: number;
  /** Journeys it appears in at all, counted once however often it appears. */
  journeys: number;
  /** Journeys where it was the only channel involved. */
  solo: number;
  revenueOpened: number;
  revenueClosed: number;
  /** Revenue of every order it appears in. Overlaps other channels by design. */
  revenueInvolved: number;
  /**
   * Revenue split evenly across the touches in each journey. This is the
   * weighted model: it does not reconcile to any platform's reporting and is
   * not meant to, but it is the only figure here that cannot be gamed by
   * being either first or last.
   */
  revenueLinear: number;
  /**
   * Opens per close. Above 1 means it introduces more people than it closes,
   * so last-click understates it; below 1 means the opposite.
   */
  openToCloseRatio: number | null;
}

export interface JourneySummary {
  journeys: number;
  /** Journeys with more than one touch. The rest cannot tell us anything. */
  multiTouch: number;
  /** Journeys whose opening and closing channel differ. */
  handedOver: number;
  averageLength: number;
  revenue: number;
  channels: ChannelJourneyStats[];
  /** Who passes to whom, commonest first. Only where the two differ. */
  handoffs: { from: ChannelId; to: ChannelId; journeys: number; revenue: number }[];
  /**
   * Touchpoints whose origin was lost to a tagging fault, counted so the
   * report can say so. A number that cannot be trusted is worth less than a
   * number known to be incomplete, and the difference is whether anyone is
   * told.
   */
  faults: { unexpandedMacro: number; malformed: number };
}

interface Accumulator {
  opened: number;
  closed: number;
  assisted: number;
  touches: number;
  journeys: number;
  solo: number;
  revenueOpened: number;
  revenueClosed: number;
  revenueInvolved: number;
  revenueLinear: number;
}

function blank(): Accumulator {
  return {
    opened: 0, closed: 0, assisted: 0, touches: 0, journeys: 0, solo: 0,
    revenueOpened: 0, revenueClosed: 0, revenueInvolved: 0, revenueLinear: 0,
  };
}

/**
 * Rolls the journeys up per channel.
 *
 * Positions come from the connector and are not trusted to be dense or sorted,
 * so the order is taken from the position field rather than from the order the
 * rows arrived in: a journey read back from two different queries must summarise
 * identically.
 */
export function summariseJourneys(journeys: Journey[]): JourneySummary {
  const byChannel = new Map<ChannelId, Accumulator>();
  const handoffs = new Map<string, { from: ChannelId; to: ChannelId; journeys: number; revenue: number }>();

  const get = (channel: ChannelId): Accumulator => {
    const existing = byChannel.get(channel);
    if (existing) return existing;
    const fresh = blank();
    byChannel.set(channel, fresh);
    return fresh;
  };

  let multiTouch = 0;
  let handedOver = 0;
  let totalTouches = 0;
  let revenue = 0;
  let counted = 0;
  const faults = { unexpandedMacro: 0, malformed: 0 };

  for (const journey of journeys) {
    const ordered = [...journey.touchpoints].sort((a, b) => a.position - b.position);
    if (ordered.length === 0) continue;

    counted += 1;
    totalTouches += ordered.length;
    revenue += journey.revenue;
    if (ordered.length > 1) multiTouch += 1;

    for (const point of ordered) {
      const fault = sourceFault(point);
      if (fault === "unexpanded_macro") faults.unexpandedMacro += 1;
      if (fault === "malformed") faults.malformed += 1;
    }

    const channels = ordered.map(classifyTouchpoint);
    const first = channels[0];
    const last = channels[channels.length - 1];
    const share = journey.revenue / channels.length;

    // Per appearance.
    channels.forEach((channel, index) => {
      const acc = get(channel);
      acc.touches += 1;
      acc.revenueLinear += share;
      const isFirst = index === 0;
      const isLast = index === channels.length - 1;
      if (!isFirst && !isLast) acc.assisted += 1;
    });

    // Per journey, so a channel touched three times still only opened it once.
    get(first).opened += 1;
    get(first).revenueOpened += journey.revenue;
    get(last).closed += 1;
    get(last).revenueClosed += journey.revenue;

    const distinct = new Set(channels);
    for (const channel of distinct) {
      const acc = get(channel);
      acc.journeys += 1;
      acc.revenueInvolved += journey.revenue;
    }
    if (distinct.size === 1) get(first).solo += 1;

    if (first !== last) {
      handedOver += 1;
      const key = `${first}>${last}`;
      const existing = handoffs.get(key);
      if (existing) {
        existing.journeys += 1;
        existing.revenue += journey.revenue;
      } else {
        handoffs.set(key, { from: first, to: last, journeys: 1, revenue: journey.revenue });
      }
    }
  }

  const channels: ChannelJourneyStats[] = [...byChannel.entries()]
    .map(([channel, acc]) => ({
      channel,
      label: channelLabel(channel),
      paid: isPaidChannel(channel),
      ...acc,
      // Null rather than Infinity where it never closed anything: a ratio with
      // nothing underneath it is not a large number, it is not a number.
      openToCloseRatio: acc.closed === 0 ? null : acc.opened / acc.closed,
    }))
    .sort((a, b) => b.touches - a.touches || a.label.localeCompare(b.label));

  return {
    journeys: counted,
    multiTouch,
    handedOver,
    averageLength: counted === 0 ? 0 : totalTouches / counted,
    revenue,
    channels,
    handoffs: [...handoffs.values()].sort((a, b) => b.journeys - a.journeys || b.revenue - a.revenue),
    faults,
  };
}
