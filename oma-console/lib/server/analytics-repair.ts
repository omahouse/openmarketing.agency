/**
 * Rebuilds model-written dashboards into programs the validator accepts, and designs a starter dashboard
 * from a campaign's measurement fields. Repairs work on the parsed component tree, so a dashboard with
 * several unrelated slips is fixed in one pass instead of failing one rule at a time.
 */

import { createParser, isElementNode, type ElementNode, type LibrarySpec } from "@openuidev/lang-core";

import { dateFilterStatement, observationQueryStatement } from "../observation-dashboard";
import spec from "./analytics-library.spec.json";
import { measurementLabel, rankedField, shortSourceName, snapshotGroups, sourceName, type MeasurementField, type SnapshotGroup } from "./campaign-observations";
import { repairProgram } from "./openui-repair";

const library = spec as LibrarySpec;
const parser = createParser(library.schema!, library.root);
const queryName = "activity";

/** The arguments each component may use, in positional order. The prompt and the validator share this list. */
export const dashboardArguments = {
  Dashboard: ["children"], FilterBar: ["filters"], SelectFilter: ["value", "options", "label"],
  Section: ["title", "rows", "description"], Row: ["items", "height"],
  Card: ["title", "content", "width", "subtitle"], Kpis: ["items"], Kpi: ["label", "value", "format", "previous"],
  Stat: ["value", "format"], Bars: ["labels", "series", "format"], TimeSeries: ["labels", "series", "type", "format"],
  Series: ["name", "values"], Table: ["columns"], Column: ["label", "values", "kind"],
} as const satisfies Record<string, readonly string[]>;
type Component = keyof typeof dashboardArguments;

export const rowHeights = [240, 320, 400, 480, 560, 640] as const;
export const cardWidths = ["quarter", "third", "half", "two-thirds", "three-quarters", "full"] as const;
export const valueFormats = ["number", "compact", "currency", "currency-compact", "percent", "ratio", "multiplier", "duration", "ms", "days"] as const;
const seriesTypes = ["line", "area", "bar"] as const;
const textKinds = ["primary", "text"] as const;
const numberKinds = ["number", "bar"] as const;

type Props = Record<string, unknown>;
type Node = ElementNode;
type Binding =
  | { dataset: "sources"; field: string }
  | { dataset: "observations"; field: string }
  | { dataset: "measurements"; id: string; field: string }
  | { dataset: "snapshots"; id: string; field: string };

function element(typeName: Component, props: Props): Node {
  return { type: "element", typeName, props, partial: false } as unknown as Node;
}

const elements = (value: unknown) => Array.isArray(value) ? value.filter(isElementNode) : [];
const text = (value: unknown) => typeof value === "string" ? value.trim() : undefined;

/** Spell out a bound value such as activity.measurements.<id>.latest. */
function pathOf(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || isElementNode(value)) return;
  const node = value as { k?: string; n?: string; field?: string; obj?: unknown };
  if (node.k === "RuntimeRef" || node.k === "Ref") return node.n;
  if (node.k !== "Member") return;
  const object = pathOf(node.obj);
  return object && `${object}.${node.field}`;
}

function bindingOf(value: unknown): Binding | undefined {
  const parts = pathOf(value)?.split(".");
  if (!parts || parts[0] !== queryName) return;
  if ((parts[1] === "sources" || parts[1] === "observations") && parts.length === 3) return { dataset: parts[1], field: parts[2] };
  if ((parts[1] === "measurements" || parts[1] === "snapshots") && parts.length === 4) return { dataset: parts[1], id: parts[2], field: parts[3] };
}

/** A reference written into the rebuilt program. */
function bound(path: string) {
  const [object, ...fields] = path.split(".");
  return fields.reduce<unknown>((obj, field) => ({ k: "Member", obj, field }), { k: "RuntimeRef", n: object, refType: "query" });
}

export { measurementLabel };

const ranked = rankedField;
const labelOf = (field: MeasurementField) => field.label ?? measurementLabel(field);

/** The one format a share must use to read as a percent: "ratio" shows 0.08 as 8%, "percent" shows 8 as 8%. */
export function unitFormat(field: Pick<MeasurementField, "unit">) {
  if (/^ratio$/i.test(field.unit)) return "ratio";
  if (/^(percent|%)$/i.test(field.unit)) return "percent";
}

/** The dashboard library's formats: "ratio" shows 0.08 as 8%, "percent" expects 8 for 8%. */
export function formatFor(field: Pick<MeasurementField, "unit" | "path" | "metric">) {
  if (/^(usd|eur|gbp|inr|currency)$/i.test(field.unit)) return "currency";
  const share = unitFormat(field);
  if (share) return share;
  if (/second/i.test(field.unit)) return "duration";
  if (/position|average|avg|score|ctr|rate/i.test([...field.path, field.metric].join(" "))) return "number";
  return "compact";
}

/** A trend needs this many saved periods; with fewer, a measurement shows as its latest value. */
export const trendPeriods = 3;

/** Whether a measurement has the saved periods a trend needs, so its best form is a trend chart rather than a tile. */
export const hasTrend = (field: Pick<MeasurementField, "numeric" | "periods"> | undefined) =>
  Boolean(field?.numeric && (field.periods ?? 0) >= trendPeriods);

/** How much a reader cares about a measurement at a glance: outcomes first, then audience, then volume. */
function importance(field: MeasurementField) {
  const name = [field.metric, ...field.path].join(" ").toLowerCase();
  const ranks: [RegExp, number][] = [
    [/conversion|key ?events?|revenue|purchase|sign ?ups?|leads?/, 10], [/active ?users|visitors|^users|total ?users/, 9],
    [/clicks/, 9], [/interactions|engagements?$/, 8], [/reach/, 8], [/sessions/, 7], [/engagement ?rate|ctr/, 7],
    [/accounts ?engaged/, 7], [/followers|subscribers|karma/, 6], [/page ?views|profile ?views|views/, 6],
    [/new ?users/, 5], [/engaged/, 5], [/posts?|published/, 4], [/impressions/, 4], [/comments?/, 3],
  ];
  return ranks.find(([pattern]) => pattern.test(name))?.[1] ?? 3;
}

// ---------------------------------------------------------------------------------------------------------
// Printing

function print(value: unknown): string {
  if (isElementNode(value)) {
    const names = dashboardArguments[value.typeName as Component] ?? [];
    const args = names.map((name) => value.props[name]);
    while (args.length && (args.at(-1) === undefined || args.at(-1) === null)) args.pop();
    return `${value.typeName}(${args.map((arg) => arg === undefined ? "null" : print(arg)).join(", ")})`;
  }
  const path = pathOf(value);
  if (path) return path;
  if (Array.isArray(value)) return "[" + value.map(print).join(", ") + "]";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value && typeof value === "object") {
    const entries = Object.entries(value).filter(([, entry]) => entry !== undefined);
    return "{" + entries.map(([key, entry]) => `${/^[A-Za-z_]\w*$/.test(key) ? key : JSON.stringify(key)}: ${print(entry)}`).join(", ") + "}";
  }
  return "null";
}

/** Write sections as one statement each after the fixed filter, state, and live query. */
export function printDashboard(sections: Node[]) {
  const names = sections.map((_, index) => `section${index + 1}`);
  return [
    `root = Dashboard([${["filters", ...names].join(", ")}])`,
    '$dateRange = "7d"',
    observationQueryStatement,
    dateFilterStatement,
    ...sections.map((section, index) => `${names[index]} = ${print(section)}`),
  ].join("\n");
}

// ---------------------------------------------------------------------------------------------------------
// Building blocks shared by the starter and the repair

function seriesChart(type: "Bars" | "TimeSeries", field: MeasurementField, name = labelOf(field)) {
  const base = `${queryName}.measurements.${field.id}`;
  return element(type, {
    labels: bound(base + ".labels"),
    series: [element("Series", { name, values: bound(base + ".values") })],
    ...(type === "TimeSeries" && { type: "line" }),
    format: formatFor(field),
  });
}

function measurementTable(field: MeasurementField, label = labelOf(field)) {
  const base = `${queryName}.measurements.${field.id}`;
  return element("Table", { columns: [
    element("Column", { label: "Period", values: bound(base + ".labels"), kind: "primary" }),
    element("Column", { label, values: bound(base + (field.numeric ? ".values" : ".display")), kind: field.numeric ? "number" : "text" }),
  ] });
}

const widthsFor = (count: number): typeof cardWidths[number] => count >= 4 ? "quarter" : count === 3 ? "third" : count === 2 ? "half" : "full";
const columnsOf: Record<typeof cardWidths[number], number> = { quarter: 3, third: 4, half: 6, "two-thirds": 8, "three-quarters": 9, full: 12 };

/** Split cards into rows of at most three. Keep the model's widths when they fill the row; otherwise share it evenly. */
function rowsOf(cards: Node[], height: typeof rowHeights[number]) {
  const rows: Node[] = [];
  for (let index = 0; index < cards.length; index += 3) {
    const items = cards.slice(index, index + 3);
    const columns = items.reduce((sum, item) => sum + (columnsOf[item.props.width as typeof cardWidths[number]] ?? 0), 0);
    if (columns !== 12) for (const item of items) item.props.width = widthsFor(items.length);
    rows.push(element("Row", { items, height }));
  }
  return rows;
}

const measurementPath = (field: MeasurementField, key: string) => bound(`${queryName}.measurements.${field.id}.${key}`);
const snapshotPath = (group: SnapshotGroup, key: string) => bound(`${queryName}.snapshots.${group.id}.${key}`);

function kpi(field: MeasurementField) {
  return element("Kpi", { label: labelOf(field), value: measurementPath(field, "latest"), format: formatFor(field), previous: measurementPath(field, "previous") });
}

function snapshotCard(group: SnapshotGroup, title: string) {
  return element("Card", {
    title,
    content: [element("Bars", { labels: snapshotPath(group, "labels"), series: [element("Series", { name: "Latest value", values: snapshotPath(group, "values") })], format: formatFor(group.fields[0]) })],
    subtitle: snapshotPath(group, "note"),
  });
}

function statCard(field: MeasurementField) {
  return element("Card", { title: labelOf(field), content: [element("Stat", { value: measurementPath(field, "latest"), format: formatFor(field) })], subtitle: measurementPath(field, "note") });
}

function trendCard(field: MeasurementField) {
  return element("Card", { title: `${labelOf(field)} over time`, content: [seriesChart("TimeSeries", field, labelOf(field))], subtitle: measurementPath(field, "note") });
}

/**
 * Ordered, populated sections: headline KPIs and the strongest comparison, one chapter per source, details. Each
 * measurement shows once, in its best form: a trend when it has the periods for one, otherwise a tile.
 */
function leadSections(fields: MeasurementField[]) {
  // Without sample values every measurement counts as active.
  const active = (field: MeasurementField) => field.active !== false;
  const numeric = fields.filter((field) => field.numeric && !ranked(field));
  const details = fields.filter((field) => !field.numeric || ranked(field));
  const groups = snapshotGroups(fields).filter((group) => group.fields.some(active));
  const trend = (field: MeasurementField) => hasTrend(field) && active(field);
  const sections: Node[] = [];

  if (numeric.length) {
    // The primary source has the most active measurements. It leads with up to three headline KPIs, and the most
    // important active measurement of another source completes the strip, named with a short source name.
    const weight = (source: string) => numeric.filter((field) => field.source === source).reduce((sum, field) => sum + (active(field) ? 2 : 1), 0);
    const primary = [...new Set(numeric.map((field) => field.source))].sort((a, b) => weight(b) - weight(a))[0];
    const ordered = [...numeric].sort((a, b) => Number(active(b)) - Number(active(a))
      || Number(b.source === primary) - Number(a.source === primary) || importance(b) - importance(a));
    const candidates = ordered.filter(active).length >= 2 ? ordered.filter(active) : ordered;
    const headline: MeasurementField[] = [];
    for (const field of candidates) {
      if (headline.length < 4 && headline.filter((other) => other.source === field.source).length < 3) headline.push(field);
    }
    const kpiOf = (field: MeasurementField) => {
      const tile = kpi(field);
      if (field.source !== primary) tile.props.label = `${shortSourceName(field.source)} ${labelOf(field).toLowerCase()}`;
      return tile;
    };
    // The lead visual: a headline trend when there is history, else the primary source's general comparison.
    const hero = headline.find(trend);
    const lead = groups.filter((group) => group.source === primary).sort((a, b) => Number(!b.label) - Number(!a.label) || b.fields.length - a.fields.length)[0]
      ?? groups[0];
    const leadCard = hero ? trendCard(hero) : lead ? snapshotCard(lead, snapshotTitle(lead)) : undefined;
    const used = new Set<SnapshotGroup>(hero || !lead ? [] : [lead]);
    // A rate that isn't a headline and has no trend sits beside the lead chart.
    const side = numeric.find((field) => unitFormat(field) && active(field) && !headline.includes(field) && !trend(field));
    const sideCard = side ? statCard(side) : undefined;
    // A headline measurement with a trend shows as its trend, never also as a tile.
    const tiles = headline.filter((field) => !trend(field));
    const rows: Node[] = tiles.length ? [element("Kpis", { items: tiles.map(kpiOf) })] : [];
    if (leadCard) {
      leadCard.props.width = sideCard ? "two-thirds" : "full";
      if (sideCard) sideCard.props.width = "third";
      rows.push(element("Row", { items: sideCard ? [leadCard, sideCard] : [leadCard], height: 320 }));
    }
    if (rows.length) {
      sections.push(element("Section", {
        title: "Campaign at a glance", rows,
        description: tiles.length ? "The latest saved value of the measurements that matter most, with change against the previous period when one exists."
          : "How the measurement that matters most moved over the saved periods.",
      }));
    }

    // One chapter per source, most active first: single values as a KPI strip, then comparisons and trends.
    const sources = [...new Set(ordered.map((field) => field.source))];
    const compact: Node[] = [];
    for (const source of sources) {
      const own = numeric.filter((field) => field.source === source);
      const grouped = (field: MeasurementField) => groups.some((group) => group.fields.includes(field));
      // Up to four trends a source; any more show as tiles, so every measurement is somewhere, once.
      const charted = own.filter(trend).filter((field) => field !== hero).slice(0, 4);
      const singles = own.filter((field) => active(field) && !grouped(field) && !tiles.includes(field) && field !== side
        && field !== hero && !charted.includes(field));
      const cards: Node[] = [
        ...groups.filter((group) => group.source === source && !used.has(group)).map((group) => snapshotCard(group, snapshotTitle(group))),
        ...charted.map(trendCard),
      ];
      const rows: Node[] = [...(singles.length ? [element("Kpis", { items: singles.slice(0, 6).map(kpi) })] : []), ...rowsOf(cards, 320)];
      if (!rows.length) continue;
      if (!singles.length && cards.length === 1 && source !== primary) {
        compact.push(cards[0]);
        continue;
      }
      sections.push(element("Section", {
        title: sourceName(source), rows,
        description: `What ${sourceName(source)} recorded for this campaign in the selected period.`,
      }));
    }
    if (compact.length) {
      sections.push(element("Section", {
        title: compact.length === 1 ? "Other channel" : "Other channels", rows: rowsOf(compact, 320),
        description: "Each remaining channel's latest saved values, side by side.",
      }));
    }
  }

  const tables = details.slice(0, 4).map((field) => element("Card", {
    title: labelOf(field), content: [measurementTable(field, labelOf(field))], subtitle: measurementPath(field, "note"),
  }));
  if (tables.length) {
    sections.push(element("Section", { title: "Details", rows: rowsOf(tables, 400),
      description: "Text and ranked values, listed by the period they were saved for." }));
  }
  return sections;
}

/** "Instagram comments" for a family, "Instagram audience and activity" for a source's general group. */
function snapshotTitle(group: SnapshotGroup) {
  return group.label ? `${sourceName(group.source)} ${group.label.toLowerCase()}` : `${sourceName(group.source)} measurements compared`;
}

/** A complete, valid dashboard designed from this campaign's measurement fields. */
export function starterDashboard(fields: MeasurementField[]) {
  return printDashboard(leadSections(fields));
}

// ---------------------------------------------------------------------------------------------------------
// Repair

type Context = { fields: Map<string, MeasurementField>; groups: Map<string, SnapshotGroup>; changes: Set<string> };

function measurement(binding: Binding | undefined, context: Context) {
  return binding?.dataset === "measurements" ? context.fields.get(binding.id) : undefined;
}

function format(value: unknown) {
  if (typeof value === "string" && (valueFormats as readonly string[]).includes(value)) return value;
  if (value && typeof value === "object" && !isElementNode(value) && !pathOf(value)) {
    const type = (value as { type?: unknown }).type;
    if (typeof type === "string" && (valueFormats as readonly string[]).includes(type)) return type;
  }
}

/** A single number: the latest value of a numeric measurement. */
function singleValue(value: unknown, context: Context) {
  const binding = bindingOf(value);
  const field = measurement(binding, context);
  if (!field?.numeric) return;
  if (binding!.field !== "latest") context.changes.add("bound a single value to .latest");
  return field;
}

/** The format a value shows in: a share's own unit format, so it reads as a percent; else the draft's; else the default. */
function valueFormat(field: Pick<MeasurementField, "unit" | "path" | "metric"> | undefined, drafted: unknown, context: Context) {
  const share = field && unitFormat(field);
  const chosen = format(drafted);
  if (share && chosen && chosen !== share) context.changes.add("showed shares in their unit's format, as percents");
  return share ?? chosen ?? (field && formatFor(field));
}

function fixKpi(node: Node, context: Context) {
  const field = singleValue(node.props.value, context);
  if (!field) return void context.changes.add("dropped a KPI without a live value");
  const previous = bindingOf(node.props.previous);
  const keepPrevious = previous?.dataset === "measurements" && previous.id === field.id;
  if (node.props.previous !== undefined && node.props.previous !== null && !keepPrevious) context.changes.add("dropped a KPI comparison without a live previous value");
  return element("Kpi", { label: text(node.props.label) || labelOf(field), value: measurementPath(field, "latest"),
    format: valueFormat(field, node.props.format, context), previous: keepPrevious ? measurementPath(field, "previous") : undefined });
}

function fixChart(node: Node, context: Context): Node | undefined {
  const labels = bindingOf(node.props.labels);
  const series = elements(node.props.series).filter((item) => item.typeName === "Series");
  const valueBindings = series.map((item) => bindingOf(item.props.values));
  const group = [labels, ...valueBindings].map((binding) => binding?.dataset === "snapshots" ? context.groups.get(binding.id) : undefined).find(Boolean);
  if (group) {
    if (node.typeName === "TimeSeries") context.changes.add("drew a snapshot comparison as bars");
    return element("Bars", { labels: snapshotPath(group, "labels"),
      series: [element("Series", { name: text(series[0]?.props.name) || "Latest value", values: snapshotPath(group, "values") })],
      format: valueFormat(group.fields[0], node.props.format, context) });
  }
  // A measurement chart has one series whose labels and values come from the same numeric measurement.
  const field = [measurement(labels, context), ...valueBindings.map((binding) => measurement(binding, context))]
    .find((candidate) => candidate?.numeric);
  const type = node.typeName === "TimeSeries" ? "TimeSeries" : "Bars";
  if (field) {
    const name = text(series[0]?.props.name) || measurementLabel(field);
    const chart = seriesChart(type, field, name);
    chart.props.format = valueFormat(field, node.props.format, context);
    if (type === "TimeSeries") chart.props.type = (seriesTypes as readonly string[]).includes(node.props.type as string) ? node.props.type : "line";
    if (series.length !== 1 || measurement(labels, context) !== field) context.changes.add("matched chart labels and values to one measurement");
    return chart;
  }
  context.changes.add(`dropped a ${node.typeName} without live data`);
}

type ColumnPlan = { node: Node; group: string; labels?: boolean };

function fixColumn(node: Node, context: Context): ColumnPlan | undefined {
  const binding = bindingOf(node.props.values);
  const label = text(node.props.label) || "Value";
  const kind = (choices: readonly string[], fallback: string) => {
    const chosen = choices.includes(node.props.kind as string) ? node.props.kind as string : fallback;
    if (chosen !== node.props.kind && node.props.kind !== undefined) context.changes.add("changed column kinds to the ones each value supports");
    return chosen;
  };
  if (binding?.dataset === "snapshots" && context.groups.has(binding.id) && (binding.field === "labels" || binding.field === "values")) {
    const base = `${queryName}.snapshots.${binding.id}`;
    return binding.field === "labels"
      ? { group: binding.id, labels: true, node: element("Column", { label, values: bound(base + ".labels"), kind: kind(textKinds, "primary") }) }
      : { group: binding.id, node: element("Column", { label, values: bound(base + ".values"), kind: kind(numberKinds, "number") }) };
  }
  const field = measurement(binding, context);
  if (field && binding?.dataset === "measurements") {
    const base = `${queryName}.measurements.${field.id}`;
    if (binding.field === "labels") return { group: field.id, labels: true, node: element("Column", { label, values: bound(base + ".labels"), kind: kind(textKinds, "primary") }) };
    if (field.numeric && binding.field !== "display") {
      return { group: field.id, node: element("Column", { label, values: bound(base + ".values"), kind: kind(numberKinds, "number") }) };
    }
    return { group: field.id, node: element("Column", { label, values: bound(base + ".display"), kind: kind(textKinds, "text") }) };
  }
  context.changes.add("dropped table columns without live data");
}

function fixTable(node: Node, context: Context): Node | undefined {
  const plans = elements(node.props.columns).map((column) => fixColumn(column, context)).filter((plan) => plan !== undefined);
  if (!plans.length) return;
  // A table shows one dataset. Keep the group of the first column and drop the rest.
  const group = plans[0].group;
  const kept = plans.filter((plan) => plan.group === group);
  if (kept.length < plans.length) context.changes.add("split a table that mixed datasets");
  const field = context.fields.get(group);
  if (field && !kept.some((plan) => plan.labels)) {
    kept.unshift({ group, labels: true, node: element("Column", { label: "Period", values: bound(`${queryName}.measurements.${field.id}.labels`), kind: "primary" }) });
  }
  if (context.groups.has(group) && !kept.some((plan) => plan.labels)) {
    kept.unshift({ group, labels: true, node: element("Column", { label: "Measurement", values: bound(`${queryName}.snapshots.${group}.labels`), kind: "primary" }) });
  }
  return element("Table", { columns: kept.map((plan) => plan.node) });
}

function fixContent(node: Node, context: Context): Node | undefined {
  switch (node.typeName) {
    case "Stat": {
      const field = singleValue(node.props.value, context);
      return field && element("Stat", { value: measurementPath(field, "latest"), format: valueFormat(field, node.props.format, context) });
    }
    case "Bars": case "TimeSeries": return fixChart(node, context);
    case "Table": return fixTable(node, context);
    default:
      context.changes.add(`replaced unsupported ${node.typeName} content`);
  }
}

function fixSubtitle(value: unknown, context: Context) {
  if (typeof value === "string") return value;
  const binding = bindingOf(value);
  if (binding?.field !== "note") return;
  if (binding.dataset === "snapshots") return context.groups.has(binding.id) ? bound(`${queryName}.snapshots.${binding.id}.note`) : undefined;
  const field = measurement(binding, context);
  return field && bound(`${queryName}.measurements.${field.id}.note`);
}

function fixCard(node: Node, context: Context): Node | undefined {
  const content = elements(node.props.content).map((item) => fixContent(item, context)).filter((item) => item !== undefined);
  if (!content.length) return void context.changes.add("dropped a card without live content");
  const width = (cardWidths as readonly string[]).includes(node.props.width as string) ? node.props.width : undefined;
  return element("Card", { title: text(node.props.title) ?? "", content, width, subtitle: fixSubtitle(node.props.subtitle, context) });
}

function fixRows(rows: Node[], context: Context): Node[] {
  const fixed: Node[] = [];
  for (const row of rows) {
    if (row.typeName === "Kpis") {
      const items = elements(row.props.items).map((item) => item.typeName === "Kpi" ? fixKpi(item, context) : undefined).filter((item) => item !== undefined);
      if (items.length) fixed.push(element("Kpis", { items: items.slice(0, 6) }));
      continue;
    }
    const cards = (row.typeName === "Card" ? [row] : elements(row.props.items)).map((card) => fixCard(card, context)).filter((card) => card !== undefined);
    if (!cards.length) continue;
    const height = Number(row.props.height);
    const snapped = (rowHeights as readonly number[]).includes(height) ? height
      : rowHeights.reduce((best, option) => Math.abs(option - height) < Math.abs(best - height) ? option : best, 320);
    const table = cards.some((card) => elements(card.props.content).some((item) => item.typeName === "Table"));
    fixed.push(...rowsOf(cards, (Number.isFinite(height) ? snapped : table ? 480 : 320) as typeof rowHeights[number]));
  }
  return fixed;
}

/** Restore the single live query and date state, renaming the model's query references to `activity`. */
function restoreQuery(source: string) {
  let output = source;
  const query = new RegExp(`^\\s*([A-Za-z_]\\w*)\\s*=\\s*Query\\(.*$`, "m").exec(output);
  if (query && query[1] !== queryName) {
    output = output.replace(new RegExp(`\\b${query[1]}\\.(sources|observations|measurements)\\b`, "g"), `${queryName}.$1`);
  }
  output = output.replace(/^\s*[A-Za-z_]\w*\s*=\s*Query\(.*$/gm, "").replace(/^\s*\$dateRange\s*=.*$/gm, "");
  return [output.trim(), '$dateRange = "7d"', observationQueryStatement].join("\n");
}

const usesMeasurement = (sections: Node[]) => {
  let used = false;
  const visit = (value: unknown) => {
    if (used) return;
    const binding = bindingOf(value);
    if ((binding?.dataset === "measurements" && ["latest", "values", "display"].includes(binding.field)) || (binding?.dataset === "snapshots" && binding.field === "values")) used = true;
    else if (isElementNode(value)) Object.values(value.props).forEach(visit);
    else if (Array.isArray(value)) value.forEach(visit);
  };
  sections.forEach(visit);
  return used;
};

/**
 * Rebuild a model-written dashboard: keep its sections, titles, chart choices, and order where they can be
 * bound to live data, fix arguments the validator rejects, and add the required filter, query, and records.
 * Returns undefined when nothing in the draft can be used.
 */
export function repairDashboard(value: string, fields: MeasurementField[] = []) {
  const context: Context = { fields: new Map(fields.map((field) => [field.id, field])), groups: new Map(snapshotGroups(fields).map((group) => [group.id, group])), changes: new Set() };
  let root: Node | null | undefined;
  try {
    const draft = repairProgram(value, library.schema as Parameters<typeof repairProgram>[1]);
    root = parser.parse(restoreQuery(draft)).root;
  } catch {
    return;
  }
  if (!root) return;
  const top = root.typeName === "Dashboard" ? elements(root.props.children) : [root];
  // Record counts and saved-record tables are bookkeeping, not results: they go before anything else is fixed.
  if (bookkeeping(top)) context.changes.add("left out record counts and saved-record tables, which the console lists under the dashboard");
  const loose: Node[] = [];
  const sections: Node[] = [];
  for (const child of top) {
    if (child.typeName === "FilterBar") continue;
    if (child.typeName === "Section") {
      const rows = fixRows(prune(elements(child.props.rows), bookkeeping), context);
      if (rows.length) sections.push(element("Section", { title: text(child.props.title) ?? "", rows, description: text(child.props.description) || undefined }));
    } else loose.push(child);
  }
  const looseRows = fixRows(prune(loose, bookkeeping), context);
  if (looseRows.length) sections.unshift(element("Section", { title: "", rows: looseRows }));
  if (!sections.length && !fields.length) return;
  let major = false;
  if (fields.length && !usesMeasurement(sections)) {
    // The draft shows none of the offered measurements. Lead with them.
    sections.unshift(...leadSections(fields).filter((section) => section.props.title !== "Details"));
    context.changes.add("added the campaign measurements");
    major = true;
  }
  const once = showEachOnce(sections, context.fields);
  if (once !== sections) context.changes.add("showed each measurement once, in its best form");
  if (!once.length) return;
  // `major` marks a repair that adds content of the console's choosing rather than fixing the model's own design.
  return { source: printDashboard(once), changes: [...context.changes], major };
}

// ---------------------------------------------------------------------------------------------------------
// What the owner sees

/** Whether a value reads the saved-record bookkeeping: record counts by source, or the raw records. */
function bookkeeping(value: unknown) {
  return bindingsIn(value).some((binding) => binding.dataset === "sources" || binding.dataset === "observations");
}

/**
 * Remove the KPI tiles and card contents `unwanted` names, and subtitles that read bookkeeping. Cards and rows left
 * empty go too, and a row that lost a card shares its width again. Loose Cards stay loose for the repair to place.
 */
function prune(rows: Node[], unwanted: (node: Node) => boolean): Node[] {
  return rows.flatMap((row) => {
    if (row.typeName === "Kpis") {
      const items = elements(row.props.items).filter((item) => !unwanted(item));
      return items.length ? [element("Kpis", { ...row.props, items })] : [];
    }
    const before = row.typeName === "Card" ? [row] : elements(row.props.items);
    const cards = before.flatMap((card) => {
      const content = elements(card.props.content).filter((item) => !unwanted(item));
      return content.length ? [element(card.typeName as Component, {
        ...card.props, content, subtitle: bookkeeping(card.props.subtitle) ? undefined : card.props.subtitle,
      })] : [];
    });
    if (row.typeName === "Card" || !cards.length) return cards;
    const columns = cards.reduce((sum, card) => sum + (columnsOf[card.props.width as typeof cardWidths[number]] ?? 0), 0);
    if (cards.length < before.length && columns !== 12) for (const card of cards) card.props.width = widthsFor(cards.length);
    return [element("Row", { ...row.props, items: cards })];
  });
}

function pruneSections(sections: Node[], unwanted: (node: Node) => boolean) {
  return sections.flatMap((section) => {
    const rows = prune(elements(section.props.rows), unwanted);
    return rows.length ? [element("Section", { ...section.props, rows })] : [];
  });
}

/** A place where one measurement shows on its own. */
export type MeasurementView = { id: string; form: "tile" | "trend" | "bars" | "table"; node: Node; place: string };

/**
 * Every place a single measurement shows on its own, in reading order: KPI tiles, Stats, and its own charts and
 * tables. A snapshot's Bars compare several measurements side by side, so they don't count.
 */
export function measurementViews(root: unknown): MeasurementView[] {
  const views: MeasurementView[] = [];
  const own = (value: unknown, field: string) => {
    const binding = bindingOf(value);
    return binding?.dataset === "measurements" && binding.field === field ? binding.id : undefined;
  };
  const visit = (value: unknown, card?: string) => {
    if (Array.isArray(value)) return value.forEach((item) => visit(item, card));
    if (!isElementNode(value)) return;
    const where = card === undefined ? "" : ` in the card "${card}"`;
    const add = (id: string | undefined, form: MeasurementView["form"], place: string) => {
      if (id) views.push({ id, form, node: value, place });
    };
    switch (value.typeName) {
      case "Kpi": return add(own(value.props.value, "latest"), "tile", `the Kpi "${text(value.props.label) ?? ""}"`);
      case "Stat": return add(own(value.props.value, "latest"), "tile", `a Stat${where}`);
      case "TimeSeries": return add(own(value.props.labels, "labels"), "trend", `a TimeSeries${where}`);
      case "Bars": return add(own(value.props.labels, "labels"), "bars", `Bars${where}`);
      case "Table": {
        const binding = elements(value.props.columns).map((column) => bindingOf(column.props.values)).find((item) => item?.dataset === "measurements");
        return add(binding?.dataset === "measurements" ? binding.id : undefined, "table", `a Table${where}`);
      }
    }
    const title = value.typeName === "Card" ? text(value.props.title) ?? "" : card;
    Object.values(value.props).forEach((prop) => visit(prop, title));
  };
  visit(root);
  return views;
}

/** The measurements shown in more than one place, each with every place it shows, in reading order. */
export function repeatedMeasurements(root: unknown) {
  const byId = new Map<string, MeasurementView[]>();
  for (const view of measurementViews(root)) byId.set(view.id, [...(byId.get(view.id) ?? []), view]);
  return [...byId].filter(([, views]) => views.length > 1);
}

/** A measurement's best form: a trend once it has the periods for one, otherwise a tile with its latest value. */
const formOrder = { trend: ["trend", "bars", "tile", "table"], single: ["tile", "table", "bars", "trend"] } as const;

/** Of the places a measurement shows, the one in its best form; the first of those in reading order. */
export function bestView(views: MeasurementView[], field: MeasurementField | undefined) {
  const order: readonly string[] = formOrder[hasTrend(field) ? "trend" : "single"];
  return views.reduce((best, view) => order.indexOf(view.form) < order.indexOf(best.form) ? view : best);
}

/** Keep each measurement in one place, in its best form. Returns the same sections when nothing repeats. */
function showEachOnce(sections: Node[], fields: Map<string, MeasurementField>) {
  const drop = new Set<Node>();
  for (const [id, views] of repeatedMeasurements(sections)) {
    const keep = bestView(views, fields.get(id));
    for (const view of views) if (view !== keep) drop.add(view.node);
  }
  return drop.size ? pruneSections(sections, (node) => drop.has(node)) : sections;
}

/** Give every value of a share its unit's format, so 0.08 reads 8%. Returns whether anything changed. */
function shareFormats(value: unknown, fields: Map<string, MeasurementField>, groups: Map<string, SnapshotGroup>): boolean {
  if (Array.isArray(value)) return value.map((item) => shareFormats(item, fields, groups)).some(Boolean);
  if (!isElementNode(value)) return false;
  const binding = bindingOf(value.typeName === "Kpi" || value.typeName === "Stat" ? value.props.value
    : value.typeName === "Bars" || value.typeName === "TimeSeries" ? value.props.labels : undefined);
  const field = binding?.dataset === "measurements" ? fields.get(binding.id)
    : binding?.dataset === "snapshots" ? groups.get(binding.id)?.fields[0] : undefined;
  const share = field && unitFormat(field);
  const changed = Boolean(share && value.props.format !== share);
  if (changed) value.props.format = share;
  return Object.values(value.props).map((prop) => shareFormats(prop, fields, groups)).some(Boolean) || changed;
}

/** Where a source can be named: titles and labels, then the sentences under them. */
const titleProps: Partial<Record<string, string>> = { Section: "title", Card: "title", Kpi: "label" };
const proseProps: Partial<Record<string, string>> = { Section: "description", Card: "subtitle" };
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Name each source by its display name where the model wrote its ID, such as a Section titled "oma-play". A title
 * or label that is exactly a source ID of the fields gets the name; in a sentence, only an ID with a separator
 * ("google-search-console") is replaced, since a one-word ID such as reddit can be a plain word. Returns whether
 * anything changed.
 */
function sourceTitles(value: unknown, names: Map<string, string>, prose: RegExp | undefined): boolean {
  if (Array.isArray(value)) return value.map((item) => sourceTitles(item, names, prose)).some(Boolean);
  if (!isElementNode(value)) return false;
  let changed = false;
  const title = titleProps[value.typeName];
  const name = title && typeof value.props[title] === "string" ? names.get(value.props[title].trim().toLowerCase()) : undefined;
  if (title && name && value.props[title] !== name) {
    value.props[title] = name;
    changed = true;
  }
  const sentence = proseProps[value.typeName];
  const words = sentence ? value.props[sentence] : undefined;
  if (prose && typeof words === "string") {
    const named = words.replace(prose, (id) => names.get(id.toLowerCase()) ?? id);
    if (named !== words) {
      value.props[sentence!] = named;
      changed = true;
    }
  }
  return Object.values(value.props).map((prop) => sourceTitles(prop, names, prose)).some(Boolean) || changed;
}

/**
 * What a saved dashboard shows its owner: measurements only, each once in its best form, shares as percents, and
 * sources by name.
 * Dashboards keep the program they were made with, so one saved with record counts, the records table, or a
 * measurement shown twice is cleaned when it is read. Returns the source unchanged when nothing applies.
 */
export function forOwners(source: string, fields: MeasurementField[] = []) {
  let root: Node | null | undefined;
  try {
    root = parser.parse(source).root;
  } catch {
    return source;
  }
  const top = root?.typeName === "Dashboard" ? elements(root.props.children) : [];
  if (!top.length || top.some((child) => child.typeName !== "FilterBar" && child.typeName !== "Section")) return source;
  const sections = top.filter((child) => child.typeName === "Section");
  const byId = new Map(fields.map((field) => [field.id, field]));
  const formats = shareFormats(sections, byId, new Map(snapshotGroups(fields).map((group) => [group.id, group])));
  const names = new Map(fields.filter((field) => field.source).map((field) => [field.source.toLowerCase(), sourceName(field.source)]));
  const separated = [...names.keys()].filter((id) => /[-_.]/.test(id));
  const prose = separated.length ? new RegExp(`(?<![\\w.-])(?:${separated.map(escapeRegExp).join("|")})(?![\\w-])`, "gi") : undefined;
  const named = sourceTitles(sections, names, prose);
  const cleaned = showEachOnce(pruneSections(sections, bookkeeping), byId);
  const output = printDashboard(cleaned);
  return formats || named || output !== printDashboard(sections) ? output : source;
}


// ---------------------------------------------------------------------------------------------------------
// Layout polish

/** The Stat inside a card that shows nothing else, or undefined. */
function soleStat(card: Node) {
  const content = card.typeName === "Card" ? elements(card.props.content) : [];
  return content.length === 1 && content[0].typeName === "Stat" ? content[0] : undefined;
}

/**
 * Turn rows of single-number cards into KPI strips. A Card that holds one Stat fills a whole row height
 * (240px or more) for one figure, so a dashboard of them reads as empty boxes. A strip shows the same
 * figures side by side, with change against the previous period. Rows that mix a Stat with a chart keep
 * their layout. Returns the source unchanged when nothing applies or the program is not section-shaped.
 */
export function compactStatCards(source: string, fields: MeasurementField[] = []) {
  let root: Node | null | undefined;
  try {
    root = parser.parse(source).root;
  } catch {
    return source;
  }
  const top = root?.typeName === "Dashboard" ? elements(root.props.children) : [];
  if (!top.length || top.some((child) => child.typeName !== "FilterBar" && child.typeName !== "Section")) return source;
  const byId = new Map(fields.map((field) => [field.id, field]));
  let changed = false;

  const kpiOf = (card: Node, stat: Node) => {
    const binding = bindingOf(stat.props.value);
    const field = binding?.dataset === "measurements" ? byId.get(binding.id) : undefined;
    return element("Kpi", {
      label: text(card.props.title) || (field ? labelOf(field) : "Value"), value: stat.props.value,
      format: stat.props.format ?? (field && formatFor(field)),
      previous: field?.numeric ? measurementPath(field, "previous") : undefined,
    });
  };

  const sections = top.filter((child) => child.typeName === "Section").map((section) => {
    const rows: Node[] = [];
    let strip: Node[] = [];
    const flush = () => {
      // Strips of up to four read as one line on a wide screen; longer runs split evenly.
      const lines = Math.ceil(strip.length / 4);
      const size = Math.ceil(strip.length / Math.max(lines, 1));
      for (let index = 0; index < strip.length; index += size) rows.push(element("Kpis", { items: strip.slice(index, index + size) }));
      strip = [];
    };
    for (const row of elements(section.props.rows)) {
      const cards = row.typeName === "Row" ? elements(row.props.items) : [];
      if (row.typeName === "Kpis") {
        strip.push(...elements(row.props.items));
        continue;
      }
      if (cards.length && cards.every(soleStat)) {
        strip.push(...cards.map((card) => kpiOf(card, soleStat(card)!)));
        changed = true;
        continue;
      }
      flush();
      rows.push(row);
    }
    flush();
    return element("Section", { ...section.props, rows });
  });
  return changed ? printDashboard(sections) : source;
}


// ---------------------------------------------------------------------------------------------------------
// Tooltips

/** Every binding anywhere inside a node, in reading order. */
function bindingsIn(value: unknown, found: Binding[] = []): Binding[] {
  const binding = bindingOf(value);
  if (binding) {
    found.push(binding);
  } else if (isElementNode(value)) {
    Object.values(value.props).forEach((prop) => bindingsIn(prop, found));
  } else if (Array.isArray(value)) {
    value.forEach((item) => bindingsIn(item, found));
  }
  return found;
}

/**
 * What each KPI tile and card shows, in one sentence for its hover tooltip, keyed by the tile's label or the
 * card's title: the description of the first measurement it binds. Computed on every read, so saved dashboards
 * get tooltips too and a new plan's descriptions apply at once.
 */
export function tooltipsFor(source: string, fields: MeasurementField[]): Record<string, string> {
  let root: Node | null | undefined;
  try {
    root = parser.parse(source).root;
  } catch {
    return {};
  }
  const byId = new Map(fields.map((field) => [field.id, field]));
  const tips: Record<string, string> = {};
  const infoOf = (node: Node) => {
    for (const binding of bindingsIn(node.typeName === "Kpi" ? node.props.value : node.props.content)) {
      if (binding.dataset === "measurements") {
        const field = byId.get(binding.id);
        if (field) return field.description ?? `${labelOf(field)} from ${sourceName(field.source)}.`;
      }
    }
  };
  const visit = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!isElementNode(value)) return;
    const name = text(value.typeName === "Kpi" ? value.props.label : value.typeName === "Card" ? value.props.title : undefined);
    const info = name && infoOf(value);
    if (name && info && !(name in tips)) tips[name] = info;
    Object.values(value.props).forEach(visit);
  };
  visit(root);
  return tips;
}
