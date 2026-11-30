import { loadSettings } from "@/lib/analytics";
import {
  channelLabel,
  isPaidChannel,
  summariseJourneys,
  type ChannelId,
  type ChannelJourneyStats,
} from "@/lib/analytics/journeys";
import { channelColor } from "@/lib/connectors/registry";
import { queryJourneys } from "@/lib/repo";
import { daysBetween, rangeFromParams } from "@/lib/dates";
import { formatCompactCurrency, formatNumber, formatPercent, safeDiv } from "@/lib/util";
import { RangePicker } from "@/components/range-picker";
import {
  Card,
  ChannelDot,
  EmptyState,
  Money,
  PrimaryLink,
  StatTile,
  TableWrap,
  Td,
  Th,
} from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * Where people meet the brand, and where they finish.
 *
 * Every other page in this portal answers "who closed this sale", because that
 * is the only question that reconciles to the bank. This one answers the one
 * last-click attribution throws away: who was there first. A channel that
 * introduces people and hands them over looks like it produces nothing, and
 * switching it off is the most expensive mistake this data can prevent.
 *
 * Three credit models are shown side by side rather than one blended figure.
 * A single number would have to pick a model and hide the choice, and the
 * choice is the interesting part: the gap between what a channel gets under
 * last click and what it gets under first touch is the size of the argument.
 */

/**
 * What a channel is for, judged on what it actually does rather than on spend.
 *
 * The badge is a word, not a colour. The validated categorical hues all belong
 * to advertising platforms, and borrowing one to mean "introducer" would make
 * the same colour mean two different things on one page.
 */
function role(stats: ChannelJourneyStats): { badge: string; note: string } {
  const ratio = stats.openToCloseRatio;
  if (stats.journeys === 0) return { badge: "—", note: "" };
  if (ratio === null) {
    return {
      badge: "Introducer",
      note: "Opens journeys and never closes one, so last-click attribution cannot see it at all.",
    };
  }
  if (stats.opened === 0) return { badge: "Closer", note: "Finishes what other channels start." };
  if (ratio >= 1.3) return { badge: "Introducer", note: "Opens far more journeys than it closes." };
  if (ratio <= 0.7) {
    return { badge: "Closer", note: "Closes more than it opens — it is handed warm customers." };
  }
  return { badge: "All-rounder", note: "Opens and closes in roughly equal measure." };
}

const MEDALS = ["1st", "2nd", "3rd"];

/** A bar that stays readable when one channel dwarfs the rest. */
function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  const width = max <= 0 ? 0 : Math.max(value > 0 ? 2 : 0, (value / max) * 100);
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-sunken)]">
      <div className="h-full rounded-full" style={{ width: `${width}%`, background: color }} />
    </div>
  );
}

export default async function JourneysPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; from?: string; to?: string }>;
}) {
  const params = await searchParams;
  const settings = await loadSettings();
  const { currency } = settings;
  const { range, preset } = rangeFromParams(params, settings.timezone);

  const journeys = await queryJourneys(range);
  const summary = summariseJourneys(journeys);

  const header = (
    <div className="mb-6">
      <h1 className="text-[22px] font-semibold tracking-tight">The journey</h1>
      <p className="mt-1 max-w-[70ch] text-[13px] text-[var(--text-secondary)]">
        Where people first met the brand, and where they finished. Every other page credits the
        sale to whoever closed it, which is the only way to reconcile to the bank — and the reason
        a channel that introduces customers can look worthless.
      </p>
      <div className="mt-4">
        <RangePicker preset={preset} start={range.start} end={range.end} />
      </div>
    </div>
  );

  if (summary.journeys === 0) {
    const withoutJourneys = journeys.length;
    return (
      <>
        {header}
        <EmptyState
          title={withoutJourneys > 0 ? "No journeys stored for this period" : "No orders in this period"}
          body={
            withoutJourneys > 0
              ? `There are ${formatNumber(withoutJourneys)} orders in this window but none of them has a stored journey. Journeys are written by a sync, and only for syncs that ran after the storage was deployed — run a sync, or widen the period to cover one that has.`
              : "Pick a wider period, or run a sync if the store has only just been connected."
          }
          action={<PrimaryLink href="/connections">Run a sync</PrimaryLink>}
        />
      </>
    );
  }

  const { channels } = summary;
  const maxOpened = Math.max(...channels.map((c) => c.opened), 1);
  const maxClosed = Math.max(...channels.map((c) => c.closed), 1);

  const topOpeners = [...channels].filter((c) => c.opened > 0).sort((a, b) => b.opened - a.opened);
  const topClosers = [...channels].filter((c) => c.closed > 0).sort((a, b) => b.closed - a.closed);

  /*
   * The gap between first-touch and last-click revenue, which is the whole
   * argument in one number: a positive gap is revenue a channel started and
   * was not credited with.
   */
  const undervalued = [...channels]
    .map((c) => ({ ...c, gap: c.revenueOpened - c.revenueClosed }))
    .filter((c) => c.gap > 0)
    .sort((a, b) => b.gap - a.gap);

  const faultTotal = summary.faults.unexpandedMacro + summary.faults.malformed;

  return (
    <>
      {header}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Journeys analysed"
          value={formatNumber(summary.journeys)}
          hint={`${formatNumber(summary.multiTouch)} had more than one touch`}
        />
        <StatTile
          label="Average touches"
          value={summary.averageLength.toFixed(1)}
          hint="Visits before the order, per sale"
        />
        <StatTile
          label="Changed hands"
          value={formatPercent(safeDiv(summary.handedOver, summary.journeys))}
          hint="Opened by one channel, closed by another"
          tone={summary.handedOver / summary.journeys > 0.4 ? "good" : "neutral"}
        />
        <StatTile
          label="Revenue in view"
          value={formatCompactCurrency(summary.revenue, currency)}
          hint="Orders with a stored journey"
        />
      </div>

      <Card className="mb-5" title="Opened against closed" subtitle="Who starts journeys, and who finishes them. The same channel can do both.">
        <TableWrap>
          <table className="w-full min-w-[720px] border-collapse">
            <thead>
              <tr className="border-b hairline">
                <Th>Channel</Th>
                <Th>Role</Th>
                <Th align="right">Opened</Th>
                <Th align="right">Closed</Th>
                <Th align="right">Assisted</Th>
                <Th align="right">Opens per close</Th>
              </tr>
            </thead>
            <tbody>
              {channels.map((channel) => {
                const { badge, note } = role(channel);
                const color = channelColor(channel.channel);
                return (
                  <tr key={channel.channel} className="border-b last:border-0 hairline">
                    <Td>
                      <span className="flex items-center gap-2">
                        <ChannelDot color={color} variant={channel.paid ? "solid" : "ring"} />
                        <span className="font-medium">{channel.label}</span>
                        {channel.paid ? (
                          <span className="rounded px-1 text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
                            paid
                          </span>
                        ) : null}
                      </span>
                    </Td>
                    <Td>
                      <span
                        className="rounded-md bg-[var(--surface-sunken)] px-1.5 py-0.5 text-[12px] text-[var(--text-secondary)]"
                        title={note}
                      >
                        {badge}
                      </span>
                    </Td>
                    <Td align="right">
                      <span className="flex items-center justify-end gap-2">
                        <span className="w-16">
                          <Bar value={channel.opened} max={maxOpened} color={color} />
                        </span>
                        {formatNumber(channel.opened)}
                      </span>
                    </Td>
                    <Td align="right">
                      <span className="flex items-center justify-end gap-2">
                        <span className="w-16">
                          <Bar value={channel.closed} max={maxClosed} color={color} />
                        </span>
                        {formatNumber(channel.closed)}
                      </span>
                    </Td>
                    <Td align="right">{formatNumber(channel.assisted)}</Td>
                    <Td align="right">
                      {channel.openToCloseRatio === null ? (
                        <span className="text-[var(--text-muted)]" title="It never closed a journey, so there is nothing to divide by.">
                          never closes
                        </span>
                      ) : (
                        channel.openToCloseRatio.toFixed(2)
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Card>

      <div className="mb-5 grid gap-5 lg:grid-cols-2">
        <Card title="First to meet them" subtitle="The channel that opened the most journeys.">
          <ol className="flex flex-col gap-2">
            {topOpeners.slice(0, 5).map((channel, index) => (
              <li key={channel.channel} className="flex items-center gap-3 text-[13px]">
                <span className="w-7 shrink-0 text-[11px] uppercase tracking-wide text-[var(--text-muted)]">
                  {MEDALS[index] ?? `${index + 1}th`}
                </span>
                <ChannelDot
                  color={channelColor(channel.channel)}
                  variant={channel.paid ? "solid" : "ring"}
                />
                <span className="flex-1 truncate">{channel.label}</span>
                <span className="tnum text-[var(--text-secondary)]">
                  {formatNumber(channel.opened)}
                </span>
              </li>
            ))}
          </ol>
        </Card>

        <Card title="Last to be thanked" subtitle="The channel that closed the most journeys — and the one every other page credits.">
          <ol className="flex flex-col gap-2">
            {topClosers.slice(0, 5).map((channel, index) => (
              <li key={channel.channel} className="flex items-center gap-3 text-[13px]">
                <span className="w-7 shrink-0 text-[11px] uppercase tracking-wide text-[var(--text-muted)]">
                  {MEDALS[index] ?? `${index + 1}th`}
                </span>
                <ChannelDot
                  color={channelColor(channel.channel)}
                  variant={channel.paid ? "solid" : "ring"}
                />
                <span className="flex-1 truncate">{channel.label}</span>
                <span className="tnum text-[var(--text-secondary)]">
                  {formatNumber(channel.closed)}
                </span>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <Card
        className="mb-5"
        title="The same revenue, three ways"
        subtitle="One set of orders, credited by three different rules. None is more correct than the others; the spread is the point."
      >
        <TableWrap>
          <table className="w-full min-w-[640px] border-collapse">
            <thead>
              <tr className="border-b hairline">
                <Th>Channel</Th>
                <Th align="right">First touch</Th>
                <Th align="right">Last click</Th>
                <Th align="right">Even split</Th>
                <Th align="right">Difference</Th>
              </tr>
            </thead>
            <tbody>
              {[...channels]
                .sort((a, b) => b.revenueLinear - a.revenueLinear)
                .map((channel) => {
                  const gap = channel.revenueOpened - channel.revenueClosed;
                  return (
                    <tr key={channel.channel} className="border-b last:border-0 hairline">
                      <Td>
                        <span className="flex items-center gap-2">
                          <ChannelDot
                            color={channelColor(channel.channel)}
                            variant={channel.paid ? "solid" : "ring"}
                          />
                          {channel.label}
                        </span>
                      </Td>
                      <Td align="right"><Money currency={currency} value={channel.revenueOpened} /></Td>
                      <Td align="right"><Money currency={currency} value={channel.revenueClosed} /></Td>
                      <Td align="right"><Money currency={currency} value={channel.revenueLinear} /></Td>
                      <Td align="right">
                        <span
                          style={{
                            color:
                              gap > 0
                                ? "var(--delta-up)"
                                : gap < 0
                                  ? "var(--text-secondary)"
                                  : "var(--text-muted)",
                          }}
                        >
                          {gap === 0 ? "—" : `${gap > 0 ? "+" : "−"}`}
                          {gap === 0 ? "" : <Money currency={currency} value={Math.abs(gap)} />}
                        </span>
                      </Td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </TableWrap>
        <p className="mt-3 max-w-[75ch] text-[12px] text-[var(--text-muted)]">
          <strong>First touch</strong> gives the whole order to whoever opened the journey.{" "}
          <strong>Last click</strong> gives it to whoever closed it, which is what the rest of the
          portal reports and what reconciles to the store.{" "}
          <strong>Even split</strong> divides it equally between every touch. Difference is first
          touch minus last click: a positive figure is revenue a channel started and was not
          credited with.
        </p>
      </Card>

      {undervalued.length > 0 ? (
        <Card
          className="mb-5"
          title="Doing unpaid work"
          subtitle="Channels that start more revenue than they are credited with. This is what last-click attribution hides."
        >
          <ul className="flex flex-col gap-3">
            {undervalued.slice(0, 4).map((channel) => (
              <li key={channel.channel} className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px]">
                <ChannelDot
                  color={channelColor(channel.channel)}
                  variant={channel.paid ? "solid" : "ring"}
                />
                <span className="font-medium">{channel.label}</span>
                <span className="text-[var(--text-secondary)]">
                  opened {formatNumber(channel.opened)} journeys worth{" "}
                  <Money currency={currency} value={channel.revenueOpened} /> but was credited with{" "}
                  <Money currency={currency} value={channel.revenueClosed} />
                </span>
                <span className="ml-auto tnum font-medium" style={{ color: "var(--delta-up)" }}>
                  +<Money currency={currency} value={channel.gap} />
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {summary.handoffs.length > 0 ? (
        <Card
          className="mb-5"
          title="Who hands over to whom"
          subtitle="The channel that opened the journey, and the one that closed it. This is where a platform's own reporting and this portal's disagree."
        >
          <TableWrap>
            <table className="w-full min-w-[560px] border-collapse">
              <thead>
                <tr className="border-b hairline">
                  <Th>Opened by</Th>
                  <Th>Closed by</Th>
                  <Th align="right">Journeys</Th>
                  <Th align="right">Revenue</Th>
                </tr>
              </thead>
              <tbody>
                {summary.handoffs.slice(0, 12).map((handoff) => (
                  <tr key={`${handoff.from}>${handoff.to}`} className="border-b last:border-0 hairline">
                    <Td>
                      <span className="flex items-center gap-2">
                        <ChannelDot
                          color={channelColor(handoff.from)}
                          variant={isPaidChannel(handoff.from) ? "solid" : "ring"}
                        />
                        {channelLabel(handoff.from as ChannelId)}
                      </span>
                    </Td>
                    <Td>
                      <span className="flex items-center gap-2">
                        <ChannelDot
                          color={channelColor(handoff.to)}
                          variant={isPaidChannel(handoff.to) ? "solid" : "ring"}
                        />
                        {channelLabel(handoff.to as ChannelId)}
                      </span>
                    </Td>
                    <Td align="right">{formatNumber(handoff.journeys)}</Td>
                    <Td align="right"><Money currency={currency} value={handoff.revenue} /></Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Card>
      ) : null}

      {faultTotal > 0 ? (
        <Card
          title="Tagging to fix"
          subtitle="Visits whose origin was lost on the way in. Each one is a real customer whose first contact cannot be attributed to anything."
        >
          <ul className="flex flex-col gap-2 text-[13px]">
            {summary.faults.unexpandedMacro > 0 ? (
              <li>
                <span className="tnum font-medium">{formatNumber(summary.faults.unexpandedMacro)}</span>{" "}
                touches arrived with an ad platform&rsquo;s macro still unexpanded, so the source
                reads as the template rather than the placement. The ad&rsquo;s tracking template
                needs correcting at the platform.
              </li>
            ) : null}
            {summary.faults.malformed > 0 ? (
              <li>
                <span className="tnum font-medium">{formatNumber(summary.faults.malformed)}</span>{" "}
                touches arrived with a whole query string crammed into the source field, which means
                a link was built with its parameters joined wrongly.
              </li>
            ) : null}
          </ul>
        </Card>
      ) : null}

      <p className="mt-6 max-w-[75ch] text-[12px] text-[var(--text-muted)]">
        Journeys come from the store&rsquo;s own record of a customer&rsquo;s visits, so they cover
        the visits it could tie to the buyer — not impressions, and not a visit on a device it never
        saw. A platform reporting more conversions than appear here is usually counting
        view-throughs and its own attribution window, both of which this page deliberately does not.
      </p>
    </>
  );
}
