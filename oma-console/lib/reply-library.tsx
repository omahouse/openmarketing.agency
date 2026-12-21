"use client";

/**
 * The OpenUI components a team-lead reply in the Console can carry. Names, props and their order are OpenUI's own
 * where OpenUI has the component: words and structure from its chat library, numbers and charts from its dashboard
 * library (the parts campaign Results use, in the same Harbor theme). The rest are OMA's: blocks that read the
 * workspace by ID and period, so the names, times, links and pictures they show are never written by the model, and
 * a few for media and quotes. The drawings are in `components/reply-blocks.tsx` and `components/reply-media.tsx`.
 */

import { library as dashboard } from "@openuidev/dashboard-library";
import { action, createLibrary, defineComponent, type ElementNode } from "@openuidev/react-lang";
import type { ComponentType, ReactNode } from "react";
import { z } from "zod/v4";

import {
  CampaignBlock, CampaignsBlock, ComingUpBlock, ConnectChannelBlock, listIcons, NeedsYouBlock, ReplyCallout, ReplyCard, ReplyFollowUps, ReplyHeader,
  ReplyList, ReplySections, ReplySteps, ReplyTags, ReplyText, WaitingBlock, WentOutBlock,
} from "@/components/reply-blocks";
import { AssetBlock, PublicationBlock, ReplyCode, ReplyGallery, ReplyQuote, ReplyTabs, ReplyVideo } from "@/components/reply-media";
import {
  ChatAccordion, ChatButton, ChatButtons, ChatCarousel, ChatEntityList, ChatIconButton, ChatIconText, ChatInlineHeader, ChatMarkdown,
  ChatMetric, ChatSeparator, ChatStack, ChatTag, ChatText, ChatTextCallout, chatIcons,
} from "@/components/reply-openui";
import { nextPeriods, pastPeriods } from "@/lib/reply-blocks";

const words = (max: number) => z.string().max(max);
const slug = z.string().max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

/** The props of each child of one kind that has its required words, so a part still streaming in shows nothing yet. */
function childProps<T>(value: unknown, typeName: string, required: keyof T): T[] {
  return (Array.isArray(value) ? value : []).flatMap((node) => {
    const element = node as ElementNode | null;
    const props = element?.type === "element" && element.typeName === typeName ? element.props as T : null;
    return props && typeof props[required] === "string" && props[required] ? [props] : [];
  });
}
const campaignId = slug.describe("A campaign's ID, such as \"launch-week\".");

/* Words */

const CardHeader = defineComponent({
  name: "CardHeader",
  description: "A short title, and a subtitle under it. Use one at most, at the top, and only when the reply has several parts.",
  props: z.object({ title: words(80).optional(), subtitle: words(160).optional() }),
  component: ({ props }) => <ReplyHeader title={props.title} subtitle={props.subtitle} />,
});

const TextContent = defineComponent({
  name: "TextContent",
  description: "A few plain sentences. Supports bold, italics and links. size small for a side note.",
  props: z.object({ text: words(1200), size: z.enum(["small", "default", "large", "small-heavy", "large-heavy"]).optional() }),
  component: ({ props }) => <ReplyText text={props.text} size={props.size} />,
});

const Callout = defineComponent({
  name: "Callout",
  description: "One thing to notice, with a title and a sentence: success for a win, warning for a risk, danger for something broken, info for news. At most one per reply.",
  props: z.object({ variant: z.enum(["info", "warning", "danger", "error", "success", "neutral"]), title: words(80), description: words(400) }),
  component: ({ props }) => <ReplyCallout variant={props.variant} title={props.title} description={props.description} />,
});

const iconNames = Object.keys(listIcons) as [string, ...string[]];

const ListItem = defineComponent({
  name: "ListItem",
  description: "One item of a ListBlock: a few words, an optional subtitle with a detail or one or two numbers, and an optional icon: check for done or good, x for missing or bad, alert for a risk, trending-up or trending-down for a change, or one that names its subject. With an action, the row is a button: a press sends its title as the person's next message.",
  props: z.object({ title: words(120), subtitle: words(200).optional(), icon: z.enum(iconNames).optional(), action: action().optional() }),
  component: () => null,
});

const ListBlock = defineComponent({
  name: "ListBlock",
  description: "Items such as findings, points or options, each with its icon when it has one. variant number numbers them, only when their order matters, as in a ranking.",
  props: z.object({ items: z.array(ListItem.ref).min(1).max(8), variant: z.enum(["number", "plain"]).optional() }),
  component: ({ props }) => <ReplyList items={childProps<{ title: string; subtitle?: string; icon?: string; action?: unknown }>(props.items, "ListItem", "title")}
    variant={props.variant} />,
});

const StepsItem = defineComponent({
  name: "StepsItem",
  description: "One step: what happens, and a short detail such as who does it or when. state done or current only when a tool or the workspace says so; leave it out for steps still to come.",
  props: z.object({ title: words(80), details: words(240), state: z.enum(["done", "current", "upcoming"]).optional() }),
  component: () => null,
});

const Steps = defineComponent({
  name: "Steps",
  description: "What happens next, in order.",
  props: z.object({ items: z.array(StepsItem.ref).min(1).max(6) }),
  component: ({ props }) => <ReplySteps items={childProps<{ title: string; details: string; state?: "done" | "current" | "upcoming" }>(props.items, "StepsItem", "title")} />,
});

const TagBlock = defineComponent({
  name: "TagBlock",
  description: "Short labels, such as channels, communities or words to avoid.",
  props: z.object({ tags: z.array(words(40)).min(1).max(12), size: z.enum(["sm", "md", "lg"]).optional() }),
  component: ({ props }) => <ReplyTags tags={props.tags} size={props.size} />,
});

const Quote = defineComponent({
  name: "Quote",
  description: "Words someone else wrote, exactly as a tool gave them, such as a comment, a review or a reply, with who wrote them, where, and its link.",
  props: z.object({ text: words(600), author: words(80).optional(), source: words(80).optional(), url: z.string().max(500).optional() }),
  component: ({ props }) => <ReplyQuote text={props.text} author={props.author} source={props.source} url={props.url} />,
});

const CodeBlock = defineComponent({
  name: "CodeBlock",
  description: "Text the person pastes exactly, such as a redirect rule, a meta tag or a DNS record, with a Copy button. language names it, such as \"html\" or \"nginx\".",
  props: z.object({ language: words(30), codeString: words(4000) }),
  component: ({ props }) => <ReplyCode language={props.language} code={props.codeString} />,
});

const InlineHeader = defineComponent({
  name: "InlineHeader",
  description: "A small heading for a group inside the card, with an optional one-line description.",
  props: z.object({ heading: words(80), description: words(160).optional() }),
  component: ({ props }) => <ChatInlineHeader heading={props.heading} description={props.description} />,
});

const MarkDownRenderer = defineComponent({
  name: "MarkDownRenderer",
  description: "A few short paragraphs, a small heading or a bullet list in Markdown, in the chat's message style. variant sunk puts them on a grey surface.",
  props: z.object({ textMarkdown: words(2000), variant: z.enum(["clear", "card", "sunk"]).optional() }),
  component: ({ props }) => <ChatMarkdown text={props.textMarkdown} variant={props.variant} />,
});

const TextCallout = defineComponent({
  name: "TextCallout",
  description: "A quiet note beside the answer, such as a platform's limit: a title and a sentence, nothing to do about it.",
  props: z.object({ variant: z.enum(["neutral", "info", "success", "warning", "danger"]).optional(), title: words(80).optional(), description: words(300).optional() }),
  component: ({ props }) => <ChatTextCallout variant={props.variant} title={props.title} description={props.description} />,
});

const Separator = defineComponent({
  name: "Separator",
  description: "A hairline between parts. vertical between numbers in a row Stack.",
  props: z.object({ orientation: z.enum(["horizontal", "vertical"]).optional(), decorative: z.boolean().optional() }),
  component: ({ props }) => <ChatSeparator orientation={props.orientation} decorative={props.decorative} />,
});

const iconName = z.enum(Object.keys(chatIcons) as [string, ...string[]]);

const Tag = defineComponent({
  name: "Tag",
  description: "One or two words of status on a pill, such as \"Posted\" or \"Waiting\". Neutral unless the state matters: success, warning, danger or info.",
  props: z.object({
    text: words(30), icon: iconName.optional(), size: z.enum(["sm", "md", "lg"]).optional(),
    variant: z.enum(["neutral", "info", "success", "warning", "danger"]).optional(),
  }),
  component: ({ props }) => <ChatTag text={props.text} icon={props.icon} size={props.size} variant={props.variant} />,
});

const pair = z.object({ left: words(60), right: words(40), rightVariant: z.enum(["text", "number"]).optional() });

const EntityList = defineComponent({
  name: "EntityList",
  description: "Label and value pairs, like a receipt, such as each job and when it runs. header names the two columns; footer is a total. Values are a few words or a number, never a sentence.",
  props: z.object({ rows: z.array(pair).min(1).max(10), size: z.enum(["small", "default"]).optional(), header: pair.optional(), footer: pair.optional() }),
  component: ({ props }) => <ChatEntityList rows={props.rows} size={props.size} header={props.header} footer={props.footer} />,
});

const Text = defineComponent({
  name: "Text",
  description: "A value with a quiet line under it, such as 17 over \"replies this week\". bold for a number that matters; variant number for tabular figures.",
  props: z.object({
    primary: words(40), secondary: words(80).optional(), size: z.enum(["xs", "sm", "md", "lg"]).optional(), bold: z.boolean().optional(),
    variant: z.enum(["text", "number"]).optional(),
  }),
  component: ({ props }) => <ChatText primary={props.primary} secondary={props.secondary} size={props.size} bold={props.bold} variant={props.variant} />,
});

const tone = z.enum(["neutral", "info", "success", "warning", "danger", "inverted", "soft"]);

const IconText = defineComponent({
  name: "IconText",
  description: "An icon on a tile with a title and a quiet line, such as \"Five agents\" over \"Working on your plan\". iconVariant groups related items by tone.",
  props: z.object({
    title: words(60), subtitle: words(120).optional(), icon: iconName.optional(), iconVariant: tone.optional(),
    iconSize: z.enum(["xs", "s", "m", "l", "xl"]).optional(), layout: z.enum(["horizontal", "vertical"]).optional(),
  }),
  component: ({ props }) => <ChatIconText title={props.title} subtitle={props.subtitle} icon={props.icon} iconVariant={props.iconVariant}
    iconSize={props.iconSize} layout={props.layout} />,
});

const Metric = defineComponent({
  name: "Metric",
  description: "One number that matters, as a tool gave it, with the period's earlier value struck through and how it moved: Metric(\"1,284\", \"1,102\", {direction: \"up\", value: \"12%\"}, \"replies this month\"). Always pair it with the period it covers.",
  props: z.object({
    value: words(24), previousValue: words(24).optional(),
    trend: z.object({ direction: z.enum(["up", "down"]), value: z.union([words(12), z.number()]) }).optional(), subtitle: words(80).optional(),
  }),
  component: ({ props }) => <ChatMetric value={props.value} previousValue={props.previousValue} trend={props.trend} subtitle={props.subtitle} />,
});

const Button = defineComponent({
  name: "Button",
  description: "A button that lets the person act on the reply. Its label starts with a verb, such as \"Approve plan\"; a press sends the label as their next message, or opens a link with @OpenUrl. One primary per reply; secondary for the alternative, tertiary for \"Not now\". type destructive for delete or remove.",
  props: z.object({
    label: words(40), action: action().optional(), variant: z.enum(["primary", "secondary", "tertiary"]).optional(),
    type: z.enum(["normal", "destructive"]).optional(), size: z.enum(["extra-small", "small", "medium", "large"]).optional(),
  }),
  component: ({ props }) => <ChatButton label={props.label} action={props.action} variant={props.variant} type={props.type} size={props.size} />,
});

const Buttons = defineComponent({
  name: "Buttons",
  description: "Buttons side by side, the primary first. direction column stacks them full width, such as one Connect button per account.",
  props: z.object({ buttons: z.array(Button.ref).min(1).max(4), direction: z.enum(["row", "column"]).optional() }),
  component: ({ props, renderNode }) => <ChatButtons direction={props.direction}>{renderNode(props.buttons)}</ChatButtons>,
});

const IconButton = defineComponent({
  name: "IconButton",
  description: "A button with one icon. name is what it does, read by screen readers and sent as the person's next message.",
  props: z.object({
    name: words(40), icon: iconName, action: action().optional(), variant: z.enum(["primary", "secondary", "tertiary"]).optional(),
    size: z.enum(["extra-small", "small", "medium", "large"]).optional(), shape: z.enum(["square", "circle"]).optional(),
  }),
  component: ({ props }) => <ChatIconButton name={props.name} icon={props.icon} action={props.action} variant={props.variant}
    size={props.size} shape={props.shape} />,
});

/* Numbers: the dashboard parts campaign Results use, with notes for the chat, where they sit in a Chart, not a dashboard. */

/** The dashboard part with the chat's own note. The copy keeps its schema and ref, as Results' copies do. */
function noted<T extends { description: string }>(base: T, description: string): T {
  return { ...base, description };
}

const shared = dashboard.components;
type View = ComponentType<{ props: Record<string, unknown>; renderNode: (value: unknown) => ReactNode }>;

/**
 * The dashboard's own root, around one part: it adds the parts' style classes, the theme and the compare state, which
 * the parts read and which only the root provides. Its page padding is taken off in `reply-blocks.css`.
 */
const DashboardRoot = shared.Dashboard.component as View;
function InDashboard({ children }: { children: ReactNode }) {
  return <div className="rb-chart"><DashboardRoot props={{ children: [children] }} renderNode={() => children} /></div>;
}

const KpisView = shared.Kpis.component as View;
const d = {
  Kpis: { ...noted(shared.Kpis, "A row of 2 to 6 headline numbers as tiles, each with its change."),
    component: ((input) => <InDashboard><KpisView {...input} /></InDashboard>) as typeof shared.Kpis.component },
  Kpi: noted(shared.Kpi, "One headline number, only inside Kpis. value is the raw number with its format; previous is the same measure one period earlier, so the tile shows the change. hint is a short subtitle. chart is at most one Trend, Progress, Split or States. A short text value, such as a status, takes no format or previous."),
  Trend: noted(shared.Trend, "A Kpi's sparkline: 7 to 13 points, oldest first."),
  Progress: noted(shared.Progress, "A Kpi's progress toward its target."),
  Split: noted(shared.Split, "What a Kpi's total is made of: up to 3 parts, one label and one value each."),
  States: noted(shared.States, "A Kpi's status per period: one dot each, null for no data."),
  TimeSeries: noted(shared.TimeSeries, "A number over days or weeks: labels are the days, one Series per line. type \"bar\" for counts per day, \"area\" for volumes. markers flag events such as a launch."),
  Bars: noted(shared.Bars, "Numbers across items, such as visits per channel. Horizontal (the default) suits long labels; \"vertical\" suits short ones such as the days of a week."),
  Series: noted(shared.Series, "One line or set of bars: its name and one value per label, null for a gap."),
  Reference: noted(shared.Reference, "A target line on a chart, such as Reference(\"Goal\", 40)."),
  Marker: noted(shared.Marker, "An event on a TimeSeries at one of its labels, such as Marker(\"Launch\", \"Nov 12\")."),
  Donut: noted(shared.Donut, "Parts of a whole, up to 8, with the total in the middle."),
  Funnel: noted(shared.Funnel, "Steps where people drop off, such as visits, signups and paid plans, with the rate between each."),
  Leaderboard: noted(shared.Leaderboard, "A ranked list with bars, such as the top pages, posts or channels. limit keeps the top N."),
  Goal: noted(shared.Goal, "Progress toward a target; stack several in one Chart. For one headline number with a target, use a Kpi with Progress."),
  Table: noted(shared.Table, "Several numbers per item, sortable. Each Column holds one value per row."),
  Column: noted(shared.Column, "One column of a Table: its label and one value per row. kind: primary for the bold first column such as a name, number, bar for a number with a bar, delta for a change coloured by goodWhen, badge for a status, chip for a category, date as \"2026-11-08\", link for an address, progress for 0 to 100."),
  Card: shared.Card,
};
const DashboardCard = d.Card.component as View;

const Chart = defineComponent({
  name: "Chart",
  description: "One chart with its title, and a subtitle for its period or unit: TimeSeries for a number over days or weeks, Bars to compare items, Donut for parts of a whole, Funnel for steps where people drop off, Leaderboard for a top list, Goal for progress toward targets, Table for several numbers per item.",
  props: z.object({
    title: words(80),
    content: z.array(z.union([d.TimeSeries.ref, d.Bars.ref, d.Donut.ref, d.Funnel.ref, d.Leaderboard.ref, d.Goal.ref, d.Table.ref])).min(1).max(3),
    subtitle: words(120).optional(),
  }),
  component: ({ props, renderNode }) => <InDashboard>
    <DashboardCard props={{ title: props.title, subtitle: props.subtitle, content: props.content, width: "full" }} renderNode={renderNode} />
  </InDashboard>,
});

/* Media: pictures come from the workspace or from YouTube's stills, never from an address the model writes. */

const Video = defineComponent({
  name: "Video",
  description: "A video as its still with a play mark, its title and a short detail such as its views, opening it in a new tab. url is its YouTube link as a tool gave it.",
  props: z.object({ url: z.string().max(500), title: words(120), detail: words(120).optional() }),
  component: ({ props }) => <ReplyVideo url={props.url} title={props.title} detail={props.detail} />,
});

const Asset = defineComponent({
  name: "Asset",
  description: "Something the agents made, shown as itself from Assets: a picture, a video or a page, opening its preview. campaign and name as the preview's folder names them.",
  props: z.object({ campaign: campaignId, name: slug.describe("The preview's name, such as \"launch-thumbnail\".") }),
  component: ({ props }) => <AssetBlock campaign={props.campaign} name={props.name} />,
});

const Publication = defineComponent({
  name: "Publication",
  description: "One post, email or reply drawn the way it looks where it goes out, with its status, filled by the Console. While it waits for the person's OK it carries Approve, Ask for changes and Edit, so they can approve it here. For \"show me tomorrow's post\", or one draft you ask them to approve. id is the publication's ID.",
  props: z.object({ campaign: campaignId, id: z.string().max(64).regex(/^[A-Za-z0-9_-]+$/) }),
  component: ({ props }) => <PublicationBlock campaign={props.campaign} id={props.id} />,
});

const Gallery = defineComponent({
  name: "Gallery",
  description: "Two to six Videos or Assets side by side, such as a campaign's videos or the thumbnails to choose from.",
  props: z.object({ items: z.array(z.union([Video.ref, Asset.ref])).min(2).max(6) }),
  component: ({ props, renderNode }) => <ReplyGallery>{renderNode(props.items)}</ReplyGallery>,
});

/* Workspace facts: the Console fills these from the workspace. */

const WentOut = defineComponent({
  name: "WentOut",
  description: "What went out in a period, as rows the Console fills from the workspace: each post, email or reply, its campaign, its time and its live link. For \"what went out yesterday?\". campaign narrows it to one campaign.",
  props: z.object({ period: z.enum(pastPeriods), campaign: campaignId.optional() }),
  component: ({ props }) => <WentOutBlock period={props.period} campaign={props.campaign} />,
});

const ComingUp = defineComponent({
  name: "ComingUp",
  description: "What is approved and goes out in a period, as rows the Console fills: each item, its campaign and its time. For \"what's going out tomorrow?\".",
  props: z.object({ period: z.enum(nextPeriods), campaign: campaignId.optional() }),
  component: ({ props }) => <ComingUpBlock period={props.period} campaign={props.campaign} />,
});

const Waiting = defineComponent({
  name: "Waiting",
  description: "The drafts waiting for the person's OK, as rows filled by the Console. Review opens a draft in the chat, with Approve and Ask for changes. Use it whenever drafts wait for them.",
  props: z.object({ campaign: campaignId.optional() }),
  component: ({ props }) => <WaitingBlock campaign={props.campaign} />,
});

const NeedsYou = defineComponent({
  name: "NeedsYou",
  description: "The tasks an agent stopped on that wait for the person: a question, a review or a step only they can take, filled by the Console. Answer opens a stopped task in the chat, with the answers its agent offered. Use it whenever such a task waits for them.",
  props: z.object({ campaign: campaignId.optional() }),
  component: ({ props }) => <NeedsYouBlock campaign={props.campaign} />,
});

const Campaign = defineComponent({
  name: "Campaign",
  description: "One campaign at a glance, filled by the Console: running or paused, how much went out in the last 7 days, what goes out next, and what waits for the person.",
  props: z.object({ campaign: campaignId }),
  component: ({ props }) => <CampaignBlock campaign={props.campaign} />,
});

const Campaigns = defineComponent({
  name: "Campaigns",
  description: "Every campaign with whether it is running or paused, filled by the Console. For \"what's running?\".",
  props: z.object({}),
  component: () => <CampaignsBlock />,
});

const ConnectChannel = defineComponent({
  name: "ConnectChannel",
  description: "A platform OMA can't post to until the person connects it, as a card with Connect that opens the campaign's "
    + "Tools. Use it when posting or approving waits on that connection, such as \"publish it\" while Instagram isn't "
    + "connected; say why in a sentence above it. platform is the platform's ID, such as \"instagram\" or \"linkedin\".",
  props: z.object({ platform: slug.describe("The platform's ID, such as \"instagram\"."), campaign: campaignId }),
  component: ({ props }) => <ConnectChannelBlock platform={props.platform} campaign={props.campaign} />,
});

/* Structure */

/** The small parts a slide, a stack or an accordion row holds. */
const innerContent = [
  CardHeader, InlineHeader, TextContent, MarkDownRenderer, TextCallout, Tag, TagBlock, Text, IconText, Metric, Separator, ListBlock,
  EntityList, Buttons, IconButton,
];

/** What a section or a tab can hold: everything but sections, tabs and the follow-up chips, which end the reply. */
const partContent = [
  CardHeader, InlineHeader, TextContent, MarkDownRenderer, Callout, TextCallout, ListBlock, Steps, TagBlock, Tag, EntityList, Text,
  IconText, Metric, Separator, Buttons, IconButton, Quote, CodeBlock, d.Kpis, Chart, Video, Gallery, Asset, Publication,
  WentOut, ComingUp, Waiting, NeedsYou, Campaign, Campaigns, ConnectChannel,
];

const SectionItem = defineComponent({
  name: "SectionItem",
  description: "One section of a SectionBlock: an ID, its heading, and its content.",
  props: z.object({ value: words(40), trigger: words(80), content: z.array(z.union(partContent.map((block) => block.ref))).min(1).max(6) }),
  component: () => null,
});

const SectionBlock = defineComponent({
  name: "SectionBlock",
  description: "Parts of a longer answer under their own headings. isFoldable true (the default) folds all but the first.",
  props: z.object({ sections: z.array(SectionItem.ref).min(2).max(5), isFoldable: z.boolean().optional() }),
  component: ({ props, renderNode }) => <ReplySections foldable={props.isFoldable}
    sections={childProps<{ trigger: string; content: unknown }>(props.sections, "SectionItem", "trigger").map((section) => ({
      trigger: section.trigger, content: renderNode(section.content),
    }))} />,
});

const TabItem = defineComponent({
  name: "TabItem",
  description: "One tab of Tabs: an ID, its label, and its content.",
  props: z.object({ value: words(40), trigger: words(40), content: z.array(z.union(partContent.map((block) => block.ref))).min(1).max(4) }),
  component: () => null,
});

const Tabs = defineComponent({
  name: "Tabs",
  description: "Two to four alternatives the person compares one at a time, such as one draft per channel or three subject lines.",
  props: z.object({ items: z.array(TabItem.ref).min(2).max(4) }),
  component: ({ props, renderNode }) => <ReplyTabs
    tabs={childProps<{ trigger: string; content: unknown }>(props.items, "TabItem", "trigger").map((tab) => ({
      trigger: tab.trigger, content: renderNode(tab.content),
    }))} />,
});

const AccordionItem = defineComponent({
  name: "AccordionItem",
  description: "One row of an Accordion: an ID, its title, and what shows when it opens.",
  props: z.object({ value: words(40), trigger: words(80), content: z.array(z.union(innerContent.map((block) => block.ref))).min(1).max(4) }),
  component: () => null,
});

const Accordion = defineComponent({
  name: "Accordion",
  description: "Rows that open in place, for details the person may not need: rules, limits, reasons. Never hide the main answer in one.",
  props: z.object({ items: z.array(AccordionItem.ref).min(1).max(6) }),
  component: ({ props, renderNode }) => <ChatAccordion
    items={childProps<{ trigger: string; content: unknown }>(props.items, "AccordionItem", "trigger").map((item) => ({
      trigger: item.trigger, content: renderNode(item.content),
    }))} />,
});

const Carousel = defineComponent({
  name: "Carousel",
  description: "Slides that scroll sideways, one inner list of parts per slide, such as a CardHeader and a Tag for each community. variant sunk puts the slides on grey.",
  props: z.object({
    children: z.array(z.array(z.union(innerContent.map((block) => block.ref))).min(1).max(4)).min(1).max(8),
    variant: z.enum(["card", "sunk"]).optional(),
  }),
  component: ({ props, renderNode }) => <ChatCarousel variant={props.variant}
    slides={(props.children as unknown[][]).map((slide) => renderNode(slide))} />,
});

const Stack = defineComponent({
  name: "Stack",
  description: "Lays parts out in a row or a column with no surface of its own, such as three Text values in a row with vertical Separators between them.",
  props: z.object({
    children: z.array(z.union(innerContent.map((block) => block.ref))).min(1).max(6),
    direction: z.enum(["row", "column"]).optional(), gap: z.enum(["none", "xs", "s", "m", "l", "xl", "2xl"]).optional(),
    align: z.enum(["start", "center", "end", "stretch", "baseline"]).optional(),
    justify: z.enum(["start", "center", "end", "between", "around", "evenly"]).optional(), wrap: z.boolean().optional(),
  }),
  component: ({ props, renderNode }) => <ChatStack direction={props.direction} gap={props.gap} align={props.align} justify={props.justify}
    wrap={props.wrap}>{renderNode(props.children)}</ChatStack>,
});

const FollowUpItem = defineComponent({
  name: "FollowUpItem",
  description: "A next message the person may want to send, in their own words, such as \"Pause X this week\".",
  props: z.object({ text: words(60) }),
  component: () => null,
});

const FollowUpBlock = defineComponent({
  name: "FollowUpBlock",
  description: "Two to four next steps as chips at the end of the reply. A click sends the chip's text as the person's next message.",
  props: z.object({ items: z.array(FollowUpItem.ref).min(1).max(4) }),
  component: ({ props }) => <ReplyFollowUps items={childProps<{ text: string }>(props.items, "FollowUpItem", "text").map(({ text }) => text)} />,
});

const Card = defineComponent({
  name: "Card",
  description: "The components under the reply's words, top to bottom. sources lists where facts came from, such as Google "
    + "Analytics. A source's url is a web address, or for a fact from the workspace the Console page that shows it: /brand "
    + "(brand profile and research), /brand/playbook (playbook and strategy), /brand/assets, /campaigns/<campaign id>, "
    + "/calendar, /approvals or /tasks.",
  props: z.object({
    children: z.array(z.union([...partContent, SectionBlock, Tabs, Accordion, Carousel, Stack, FollowUpBlock].map((block) => block.ref))).min(1).max(8),
    sources: z.array(z.object({ url: z.string().max(500).optional(), title: words(80), sourceName: words(60) })).max(6).optional(),
  }),
  component: ({ props, renderNode }) => {
    // A part the program couldn't build, such as a name with a hyphen in it ("at-risk" reads as a sum), comes through
    // as a bare value: leave it out, and the card too when that was all it had.
    const parts = (props.children as unknown[]).filter((child) => typeof child === "object" && child !== null);
    return parts.length || props.sources?.length ? <ReplyCard sources={props.sources}>{renderNode(parts)}</ReplyCard> : null;
  },
});

export const replyLibrary = createLibrary({
  root: "Card",
  componentGroups: [
    { name: "Words", components: ["CardHeader", "InlineHeader", "TextContent", "MarkDownRenderer", "Callout", "TextCallout", "ListBlock", "ListItem", "Steps", "StepsItem", "Quote", "CodeBlock", "Separator"] },
    { name: "Data display", components: ["Tag", "TagBlock", "EntityList", "Text", "IconText", "Metric"] },
    { name: "Buttons", components: ["Button", "Buttons", "IconButton"] },
    { name: "Numbers", components: ["Kpis", "Kpi", "Trend", "Progress", "Split", "States", "Chart", "TimeSeries", "Bars", "Series", "Reference", "Marker", "Donut", "Funnel", "Leaderboard", "Goal", "Table", "Column"] },
    { name: "Media", components: ["Video", "Gallery", "Asset", "Publication"] },
    { name: "Workspace facts", components: ["WentOut", "ComingUp", "Waiting", "NeedsYou", "Campaign", "Campaigns", "ConnectChannel"] },
    { name: "Structure", components: ["Card", "SectionBlock", "SectionItem", "Tabs", "TabItem", "Accordion", "AccordionItem", "Carousel", "Stack", "FollowUpBlock", "FollowUpItem"] },
  ],
  components: [
    Card, CardHeader, InlineHeader, TextContent, MarkDownRenderer, Callout, TextCallout, ListBlock, ListItem, Steps, StepsItem, Quote, CodeBlock, Separator,
    Tag, TagBlock, EntityList, Text, IconText, Metric, Button, Buttons, IconButton,
    d.Kpis, d.Kpi, d.Trend, d.Progress, d.Split, d.States, Chart, d.TimeSeries, d.Bars, d.Series, d.Reference, d.Marker, d.Donut,
    d.Funnel, d.Leaderboard, d.Goal, d.Table, d.Column,
    Video, Gallery, Asset, Publication,
    WentOut, ComingUp, Waiting, NeedsYou, Campaign, Campaigns, ConnectChannel,
    SectionBlock, SectionItem, Tabs, TabItem, Accordion, AccordionItem, Carousel, Stack, FollowUpBlock, FollowUpItem,
  ],
});
