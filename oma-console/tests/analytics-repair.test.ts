/** Exercises the dashboard repair, the measurement starter, and agreement between the prompt and the validator. */

import assert from "node:assert/strict";
import { test } from "node:test";

import { dashboardSystemPrompt, validateAnalyticsProgram } from "../lib/server/analytics-program";
import { compactStatCards, forOwners, measurementLabel, printDashboard, repairDashboard, starterDashboard, tooltipsFor } from "../lib/server/analytics-repair";
import type { MeasurementField } from "../lib/server/campaign-observations";

const field = (id: string, path: MeasurementField["path"], numeric = true, metric = "search_performance", source = "google-search-console"): MeasurementField =>
  ({ id: "m" + id.repeat(16), source, account: "sc-domain:example.test", metric, unit: "count", path, numeric, periods: 1 });
const fields = [
  field("1", ["totals", "clicks"]), field("2", ["totals", "impressions"]), field("3", ["totals", "ctr"]),
  field("4", ["rows", 0, "page"], false), field("5", [], true, "followers", "linkedin"),
];
const m = (digit: string) => "data.measurements.m" + digit.repeat(16);

test("the prompt documents only what the validator accepts", () => {
  for (const name of ["Donut", "Funnel", "Heatmap", "PeriodPicker", "DateRangeFilter", "goodWhen", '"badge"', '"date"']) {
    assert.ok(!dashboardSystemPrompt.includes(name), name);
  }
  assert.match(dashboardSystemPrompt, /TimeSeries\(labels: activity\.measurements\.<id>\.labels/);
  assert.match(dashboardSystemPrompt, /Column\(label: string, values: a live binding, kind\?: "primary" \| "text" \| "number" \| "bar"\)/);
  assert.ok(dashboardSystemPrompt.length + starterDashboard(fields).length < 30_000);
  // Source sections take the source's display name, which the user message offers beside each source ID.
  assert.match(dashboardSystemPrompt, /source_names \(the display name of each source ID/);
  assert.match(dashboardSystemPrompt, /one Section per source titled with its name from source_names/);
  assert.match(dashboardSystemPrompt, /never write a source ID such as google-search-console/);
  // Bookkeeping about saved records is never offered, and each measurement has one place.
  assert.doesNotMatch(dashboardSystemPrompt, /activity\.(sources|observations)/);
  assert.match(dashboardSystemPrompt, /Never show record counts, counts by source, or tables of saved records/);
  assert.match(dashboardSystemPrompt, /show each measurement once, in its best form\. With fewer than 3 periods that is one tile with its latest value/);
  assert.doesNotMatch(dashboardSystemPrompt, /appears once beyond the headline/);
});

test("the starter is a valid, story-ordered dashboard for any set of measurements", () => {
  const history = fields.map((item) => ({ ...item, periods: 5 }));
  for (const set of [fields, [], fields.slice(3, 4), fields.slice(0, 1), history, history.slice(0, 1)]) {
    const starter = starterDashboard(set);
    // The validator refuses bookkeeping and a measurement shown twice, so every starter has neither.
    assert.doesNotThrow(() => validateAnalyticsProgram(starter, set), starter);
    assert.doesNotMatch(starter, /activity\.(sources|observations)/);
  }
  const starter = starterDashboard(fields);
  // Lead KPIs and a hero trend, ranked values only in tables, and rows whose widths fill the grid.
  // Headline KPIs with change badges, led by the primary source; another source's KPI names its source.
  assert.match(starter, /section1 = Section\("Campaign at a glance", \[Kpis\(\[Kpi\("Clicks", activity\.measurements\.m1{16}\.latest, "compact", activity\.measurements\.m1{16}\.previous\)/);
  assert.match(starter, /Kpi\("LinkedIn followers"/);
  assert.match(starter, /Kpi\("CTR", activity\.measurements\.m3{16}\.latest, "number"/);
  // With one saved period there is no trend to draw; the source's measurements are compared instead.
  assert.doesNotMatch(starter, /TimeSeries/);
  assert.match(starter, /Card\("Google Search Console measurements compared", \[Bars\(activity\.snapshots\.s[0-9a-f]{16}\.labels/);
  const withHistory = starterDashboard(history);
  assert.match(withHistory, /Card\("Clicks over time", \[TimeSeries\(/);
  // With a trend, a measurement shows as its trend, not also as a tile.
  assert.doesNotMatch(withHistory, /Kpi\("Clicks"/);
  assert.doesNotMatch(starter, /m4{16}\.(latest|values)/);
  assert.match(starter, /Column\("Page", activity\.measurements\.m4{16}\.display, "text"\)/);
  assert.equal(measurementLabel(fields[2]), "CTR");
});

test("repairs a draft with the slips models make, keeping its own design", () => {
  const draft = [
    "Here is the dashboard:", "```",
    "root = Dashboard([filters, perf, records])",
    '$dateRange = "28d"',
    'data = Query("campaign_observations", {dateRange: $dateRange}, {extra: 1}, 30)',
    "filters = FilterBar([PeriodPicker($dateRange)])",
    'perf = Section(title: "Search performance", rows: [kpis, trend])',
    `kpis = Kpis([Kpi("Clicks", ${m("1")}.latest, "compact", 120, "up"), Kpi("Pages", ${m("4")}.latest), Kpi("CTR", ${m("3")}.values, "percent")])`,
    `trend = Row([Card("Clicks over time", [TimeSeries(${m("1")}.labels, [Series("Clicks", ${m("1")}.values)], "area")], "two-thirds", ${m("1")}.note), Card("Mix", [Donut(data.sources.labels, data.sources.counts)], "third")], 300)`,
    'records = Row([Card("Saved observations", [Table([Column("Source", data.observations.source, "badge"), Column("Period", data.observations.period, "date"), Column("Value", data.observations.value, "number")])], "full", data.observations.note)], 420)',
    "```",
  ].join("\n");
  assert.throws(() => validateAnalyticsProgram(draft, fields));
  const repaired = repairDashboard(draft, fields)!;
  assert.doesNotThrow(() => validateAnalyticsProgram(repaired.source, fields), repaired.source);
  assert.equal(repaired.major, false);
  // The model's section, titles, and formats survive; unusable parts are dropped, not guessed. Clicks has one saved
  // period, so its tile is its best form and the one-dot trend of it goes.
  assert.match(repaired.source, /Section\("Search performance", \[Kpis\(\[Kpi\("Clicks", activity\.measurements\.m1{16}\.latest, "compact"\), Kpi\("CTR", activity\.measurements\.m3{16}\.latest, "percent"\)\]\)\]/);
  assert.doesNotMatch(repaired.source, /TimeSeries|Donut|PeriodPicker|"badge"|"date"|Pages|activity\.(sources|observations)/);
  assert.deepEqual(repaired.changes.sort(), [
    "bound a single value to .latest", "dropped a KPI comparison without a live previous value", "dropped a KPI without a live value",
    "left out record counts and saved-record tables, which the console lists under the dashboard",
    "showed each measurement once, in its best form",
  ]);
  // With three or more saved periods the trend is the best form: it stays, in its own style, and the tile goes.
  const trended = fields.map((item) => item.id === fields[0].id ? { ...item, periods: 3 } : item);
  const withTrend = repairDashboard(draft, trended)!;
  assert.doesNotThrow(() => validateAnalyticsProgram(withTrend.source, trended), withTrend.source);
  assert.match(withTrend.source, /Section\("Search performance", \[Kpis\(\[Kpi\("CTR"[^\n]+\]\), Row\(\[Card\("Clicks over time", \[TimeSeries\([^\n]+"area"[^\n]+\], "full", activity\.measurements\.m1{16}\.note\)\], 320\)/);
  assert.doesNotMatch(withTrend.source, /Kpi\("Clicks"/);
});

test("the column kinds in the reported error are repaired, and a draft without measurements is a major repair", () => {
  const pages = fields.slice(3, 4);
  const draft = starterDashboard(pages).replace(`.display, "text")`, `.display, "number")`);
  assert.throws(() => validateAnalyticsProgram(draft, pages), /Use text or primary columns/);
  assert.doesNotThrow(() => validateAnalyticsProgram(repairDashboard(draft, pages)!.source, pages));

  const withoutMeasurements = repairDashboard(starterDashboard([]), fields)!;
  assert.equal(withoutMeasurements.major, true);
  assert.doesNotThrow(() => validateAnalyticsProgram(withoutMeasurements.source, fields));
  assert.equal(repairDashboard("Sorry, I can't help with that.", fields), undefined);
});

test("measurements take one value per period, prefer the total, and compare non-overlapping periods", async () => {
  const { observationQueryResult } = await import("../lib/server/campaign-observations");
  const row = (id: number, start: string, end: string, value: number, dimensions: Record<string, string> = {}) => ({
    id, source: "google-analytics", account: "properties/1", metric: "activeUsers", unit: "count", value, dimensions,
    period_start: start + "T00:00:00+00:00", period_end: end + "T00:00:00+00:00", collected_at: end + "T06:00:00+00:00",
  });
  const users: MeasurementField = { id: "m" + "a".repeat(16), source: "google-analytics", account: "properties/1", metric: "activeUsers", unit: "count", path: [], numeric: true, label: "Active users" };
  const sessions: MeasurementField = { ...users, id: "m" + "b".repeat(16), metric: "sessions", label: "Sessions" };
  const observations = [
    row(1, "2026-10-06", "2026-11-03", 300), row(2, "2026-11-03", "2026-12-01", 477, { hostname: "clozva.shop" }),
    row(3, "2026-11-03", "2026-12-01", 485), { ...row(4, "2026-11-03", "2026-12-01", 487), metric: "sessions" },
  ];
  const result = observationQueryResult({ observations, last_collected_at: null, next_cursor: null }, [users, sessions]);
  const active = result.measurements[users.id];
  // The site total wins over the per-hostname row of the same window, and the earlier window is the baseline.
  assert.deepEqual(active.labels, ["6 Oct – 2 Nov 2026", "3 Nov – 30 Nov 2026"]);
  assert.deepEqual(active.values, [300, 485]);
  assert.equal(active.latest, 485);
  assert.equal(active.previous, 300);
  assert.equal(active.note, "28-day total · latest 3 Nov – 30 Nov 2026");
  const [snapshot] = Object.values(result.snapshots);
  assert.deepEqual(snapshot, { labels: ["Active users", "Sessions"], values: [485, 487], note: "Google Analytics 4 · latest saved period · 3 Nov – 30 Nov 2026" });
});

test("snapshot groups follow metric families, and the starter leads with active measurements", async () => {
  const { snapshotGroups } = await import("../lib/server/campaign-observations");
  const social = (metric: string, active = true, source = "instagram"): MeasurementField => ({
    id: "m" + Buffer.from(metric + source).toString("hex").padEnd(16, "0").slice(0, 16), source, account: "brand", metric,
    unit: "count", path: [], numeric: true, periods: 1, active, label: measurementLabel({ metric, path: [] }),
  });
  const instagram = ["total_interactions", "reach", "profile_views", "website_clicks", "comments_replied", "comments_unreplied", "comments_inventoried"]
    .map((metric) => social(metric, metric !== "website_clicks"));
  const x = [social("followers_count", false, "x"), social("following_count", false, "x")];
  const groups = snapshotGroups([...instagram, ...x]);
  assert.deepEqual(groups.map((group) => [group.source, group.label, group.fields.length]), [
    ["instagram", "", 4], ["instagram", "Comments", 3], ["x", "", 2],
  ]);
  const starter = starterDashboard([...instagram, ...x]);
  assert.doesNotThrow(() => validateAnalyticsProgram(starter, [...instagram, ...x]));
  // Outcomes lead; an inactive metric never takes a headline slot, and an all-zero source gets no chart.
  assert.deepEqual([...starter.matchAll(/Kpi\("([^"]+)"/g)].map(([, label]) => label).slice(0, 3), ["Total interactions", "Reach", "Profile views"]);
  assert.doesNotMatch(starter, /Kpi\("Website clicks"|X measurements compared|X count/);
  assert.match(starter, /Card\("Instagram comments", \[Bars\(activity\.snapshots\./);
});

test("rows of single-number cards become KPI strips, and stat cards beside a chart keep their row", () => {
  const a = (digit: string) => "activity.measurements.m" + digit.repeat(16);
  const withVisits = [...fields, field("6", [], true, "profile_visits", "linkedin")];
  const source = [
    "root = Dashboard([filters, ga, li])",
    ...printDashboard([]).split("\n").slice(1),
    `ga = Section("Search", [Row([Card("Clicks", [Stat(${a("1")}.latest, "compact")], "half", ${a("1")}.note), Card("Impressions", [Stat(${a("2")}.latest)], "half")], 320), Row([Card("CTR", [Stat(${a("3")}.latest, "number")], "full")], 400)])`,
    `li = Section("LinkedIn", [Row([Card("Compared", [Bars(${a("5")}.labels, [Series("Followers", ${a("5")}.values)])], "two-thirds"), Card("Followers", [Stat(${a("6")}.latest)], "third")], 320)])`,
  ].join("\n");
  assert.doesNotThrow(() => validateAnalyticsProgram(source, withVisits), source);
  const compact = compactStatCards(source, withVisits);
  assert.doesNotThrow(() => validateAnalyticsProgram(compact, withVisits), compact);
  // Two rows of stat cards merge into one strip, with change against the previous period.
  assert.match(compact, new RegExp(`Section\\("Search", \\[Kpis\\(\\[Kpi\\("Clicks", ${a("1")}\\.latest, "compact", ${a("1")}\\.previous\\), Kpi\\("Impressions", ${a("2")}\\.latest, "compact", ${a("2")}\\.previous\\), Kpi\\("CTR"`));
  assert.doesNotMatch(compact, /Stat\(activity\.measurements\.m1/);
  // A Stat beside a chart is the design's hero pairing, so it stays a card.
  assert.match(compact, /Card\("Followers", \[Stat\(/);
  assert.equal(compactStatCards(compact, withVisits), compact);
});

test("every tile and card explains what it shows on hover, from its measure's description", () => {
  const described = fields.map((item, index) => index === 0 ? { ...item, description: "Clicks from Google search results." } : item);
  const tips = tooltipsFor(starterDashboard(described), described);
  const values = Object.values(tips);
  assert.ok(values.includes("Clicks from Google search results."), JSON.stringify(tips));
  // A measure without a description still says what it is and where it comes from.
  assert.ok(values.some((tip) => tip.endsWith("from LinkedIn.")), JSON.stringify(tips));
  assert.deepEqual(tooltipsFor("not a program", described), {});
});

/** The measure behind the reported Technical SEO dashboard: one share, saved once. */
const indexed: MeasurementField = { id: "m" + "a".repeat(16), source: "google-search-console", account: "seo",
  metric: "key_pages_indexed_share", unit: "ratio", path: [], numeric: true, periods: 1, label: "Key pages in Google's index" };
const share = `activity.measurements.${indexed.id}`;
const program = (...sections: string[]) => [
  `root = Dashboard([filters, ${sections.map((_, index) => `part${index}`).join(", ")}])`,
  ...printDashboard([]).split("\n").slice(1),
  ...sections.map((section, index) => `part${index} = ${section}`),
].join("\n");

test("a measurement shows once, in its best form: the check names the repeat and the repair keeps one", () => {
  // As the agent drew it: a KPI tile, and the same share again as a Stat card.
  const draft = program(`Section("Technical SEO", [Kpis([Kpi("Key pages in Google's index", ${share}.latest, "ratio")]), `
    + `Row([Card("Key pages in Google's index", [Stat(${share}.latest, "ratio")], "full", ${share}.note)], 320)])`);
  assert.throws(() => validateAnalyticsProgram(draft, [indexed]), new RegExp("^Error: Key pages in Google's index \\(ma{16}\\) is shown 2 times: "
    + "the Kpi \"Key pages in Google's index\" and a Stat in the card \"Key pages in Google's index\"\\. Show each measurement once, in its best "
    + "form: one tile with its latest value, because a trend needs 3 or more saved periods\\. Keep the Kpi \"Key pages in Google's index\" and remove the other\\.$"));
  const repaired = repairDashboard(draft, [indexed])!;
  assert.equal(repaired.major, false);
  assert.deepEqual(repaired.changes, ["showed each measurement once, in its best form"]);
  const { source } = validateAnalyticsProgram(repaired.source, [indexed]);
  assert.equal(source.match(/\.latest/g)?.length, 1);
  assert.match(source, /Kpis\(\[Kpi\("Key pages in Google's index"/);

  // With three saved periods its best form is a trend, in place of the tile.
  const weekly = { ...indexed, periods: 3 };
  const trended = draft.replace(`Stat(${share}.latest, "ratio")`, `TimeSeries(${share}.labels, [Series("Indexed", ${share}.values)], "line", "ratio")`);
  assert.throws(() => validateAnalyticsProgram(trended, [weekly]),
    /in its best form: one TimeSeries, because it has 3 saved periods\. Keep a TimeSeries in the card "Key pages in Google's index" and remove the other\./);
  assert.throws(() => validateAnalyticsProgram(draft, [weekly]), /one TimeSeries, because it has 3 saved periods\. Replace them with one TimeSeries of it\./);
  const kept = repairDashboard(trended, [weekly])!.source;
  assert.doesNotThrow(() => validateAnalyticsProgram(kept, [weekly]), kept);
  assert.match(kept, /TimeSeries\(/);
  assert.doesNotMatch(kept, /Kpi\(/);
});

test("a share reads as a percent, with no unit words in its note", async () => {
  const { observationQueryResult } = await import("../lib/server/campaign-observations");
  const draft = program(`Section("Technical SEO", [Kpis([Kpi("Key pages in Google's index", ${share}.latest, "number")])])`);
  assert.throws(() => validateAnalyticsProgram(draft, [indexed]),
    /Kpi shows Key pages in Google's index, a ratio measurement: pass "ratio" as its format so it reads as a percent\./);
  assert.throws(() => validateAnalyticsProgram(draft.replace(', "number")', ")"), [indexed]), /pass "ratio" as its format/);
  const repaired = repairDashboard(draft, [indexed])!;
  assert.match(repaired.source, /Kpi\("Key pages in Google's index", activity\.measurements\.ma{16}\.latest, "ratio"\)/);
  assert.deepEqual(repaired.changes, ["showed shares in their unit's format, as percents"]);
  assert.match(starterDashboard([indexed]), /Kpi\("Key pages in Google's index", activity\.measurements\.ma{16}\.latest, "ratio"/);

  // The note under a share says its window and period, not how it is stored.
  const row = { id: 1, source: "google-search-console", account: "seo", metric: "key_pages_indexed_share", unit: "ratio", value: 1,
    dimensions: {}, period_start: "2026-11-21T00:00:00+00:00", period_end: "2026-12-19T00:00:00+00:00", collected_at: "2026-12-19T06:00:00+00:00" };
  const result = observationQueryResult({ observations: [row], last_collected_at: null, next_cursor: null }, [indexed]);
  assert.equal(result.measurements[indexed.id].note, "Over 28 days · latest 21 Nov – 18 Dec 2026");
  assert.equal(result.observations.note, "1 saved number in this period.");
});

test("a saved dashboard reaches its owner without bookkeeping, repeats, or technical words", () => {
  const records = 'Table([Column("Source", activity.observations.source, "primary"), Column("Account", activity.observations.account, "text"), '
    + 'Column("Metric", activity.observations.metric, "text"), Column("Value", activity.observations.value, "text"), '
    + 'Column("Period", activity.observations.period, "text"), Column("Dimensions", activity.observations.dimensions, "text")])';
  // A dashboard saved before this check, as the Technical SEO campaign had it.
  const saved = program(
    `Section("Technical SEO", [Kpis([Kpi("Key pages in Google's index", ${share}.latest, "ratio")]), Row([`
      + `Card("Key pages in Google's index", [Stat(${share}.latest, "ratio")], "two-thirds", ${share}.note), `
      + 'Card("Saved records by source", [Bars(activity.sources.labels, [Series("Records", activity.sources.counts)], "number")], "third", activity.sources.note)], 320)])',
    `Section("Saved observations", [Row([Card("Saved observations", [${records}], "full", activity.observations.note)], 480)], `
      + '"Every record the collector saved for this campaign in the selected period.")',
  ).replace('], "Period")', '], "Observation period")');
  const shown = forOwners(saved, [indexed]);
  assert.doesNotMatch(shown, /activity\.(sources|observations)|Saved records|Saved observations|Observation period|collector/);
  assert.equal(shown.match(/\.latest/g)?.length, 1);
  assert.doesNotThrow(() => validateAnalyticsProgram(shown, [indexed]), shown);
  assert.equal(forOwners(shown, [indexed]), shown, "a clean dashboard is left as it is");
  assert.equal(forOwners("not a program", [indexed]), "not a program");
});

test("a source ID written as a title reads as the source's name", () => {
  const issues: MeasurementField = { id: "m" + "b".repeat(16), source: "oma-play", account: "seo", metric: "open_issues",
    unit: "count", path: [], numeric: true, periods: 1, label: "Open issues" };
  const karma: MeasurementField = { id: "m" + "c".repeat(16), source: "reddit", account: "u", metric: "karma",
    unit: "count", path: [], numeric: true, periods: 1, label: "Karma" };
  const value = (item: MeasurementField) => `activity.measurements.${item.id}.latest`;
  // As the Technical SEO dashboard was generated after a new plan: two Sections titled with source IDs.
  const saved = program(
    `Section("oma-play", [Kpis([Kpi("Open issues", ${value(issues)}, "compact")])], "How the campaign's own issue list is moving across every priority")`,
    `Section("Google-Search-Console", [Row([Card("google-search-console", [Bars(${share}.labels, [Series("Indexed", ${share}.values)], "ratio")], "full", `
      + '"Saved by google-search-console each week.")], 320)], "What google-search-console recorded; oma-playground is another word.")',
    `Section("reddit", [Kpis([Kpi("Karma", ${value(karma)}, "compact")])], "Your reddit karma.")`,
  );
  const fields = [issues, indexed, karma];
  assert.doesNotThrow(() => validateAnalyticsProgram(saved, fields));
  const shown = forOwners(saved, fields);
  assert.doesNotThrow(() => validateAnalyticsProgram(shown, fields), shown);
  assert.match(shown, /^section1 = Section\("Campaign checks", .+, "How the campaign's own issue list is moving across every priority"\)$/m);
  assert.match(shown, /^section2 = Section\("Google Search Console", \[Row\(\[Card\("Google Search Console", .+, "Saved by Google Search Console each week\."\)\], 320\)\], "What Google Search Console recorded; oma-playground is another word\."\)$/m);
  // A one-word ID is a title only on its own: in a sentence it can be a plain word.
  assert.match(shown, /^section3 = Section\("Reddit", .+, "Your reddit karma\."\)$/m);
  assert.equal(forOwners(shown, fields), shown);
  // Only the IDs of the dashboard's own sources are names: a title that happens to look like an ID stays.
  const other = program('Section("oma-play", [Kpis([Kpi("Indexed", ' + share + '.latest, "ratio")])])');
  assert.equal(forOwners(other, [indexed]), other);
});
