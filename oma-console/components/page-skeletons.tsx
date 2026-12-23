/**
 * Each console page while it loads, drawn in the page's own shape: the parts that never change (its title, the line
 * under it, its tabs) as they will be, and bones where its data goes. Each page passes its skeleton to its Suspense.
 */

import Link from "next/link";
import { ArrowLeft, History as HistoryIcon } from "lucide-react";

import { OmaIcon } from "@/components/oma-icons";
import { SettingsNavigation, type SettingsTab } from "@/components/settings-navigation";
import { Bone, Busy, Dot, Lines } from "@/components/skeleton-parts";

const count = (length: number) => Array.from({ length }, (_, index) => index);

/** Any page without a shape of its own: a title, the line under it, and a card of rows. */
export function PageSkeleton({ label }: { label: string }) {
  return <Busy label={label} className="page-content sk-page">
    <Bone w={220} h={30} r={10} />
    <Bone w={360} h={13} />
    <span className="sk-section sk-rows">{count(4).map((index) => <span key={index} className="sk-row-item">
      <Bone w={36} h={36} r={10} />
      <span className="sk-grow sk-lines"><Bone w={["46%", "58%", "38%", "52%"][index]} h={13} /><Bone w={["72%", "64%", "80%", "60%"][index]} h={10} /></span>
      <Bone w={72} h={28} r={999} />
    </span>)}</span>
  </Busy>;
}

/** Tabs or filter buttons still loading: pills of the given widths. */
function Pills({ widths, h = 30 }: { widths: number[]; h?: number }) {
  return <span className="sk-pills">{widths.map((w, index) => <Bone key={index} w={w} h={h} r={999} />)}</span>;
}

/** A post in the Approvals grid: who wrote it, its words, its picture, then its buttons. */
function PostCard({ index }: { index: number }) {
  const picture = [176, 0, 220, 128][index % 4];
  return <span className="sk-card sk-post">
    <span className="sk-inline"><Dot size={28} /><span className="sk-grow sk-lines"><Bone w="48%" h={12} /><Bone w="30%" h={10} /></span></span>
    <Lines count={index % 2 ? 4 : 2} />
    {picture > 0 && <Bone h={picture} r={10} />}
    <span className="sk-inline"><Bone w={92} h={32} r={999} /><Bone w={72} h={32} r={999} /></span>
  </span>;
}

/** Approvals: its title, the filters and search, then the posts in two columns. */
export function ApprovalsSkeleton({ label = "Loading approvals…" }: { label?: string }) {
  return <div className="apx-page">
    <header className="apx-head">
      <div className="apx-title">
        <h1><OmaIcon name="railApprovals" />Approvals</h1>
        <p>See each post the way it will look on its platform, then approve it.</p>
      </div>
    </header>
    <Busy label={label}>
      <div className="apx-toolbar"><Pills widths={[52, 132, 84]} h={28} /><Bone w={220} h={38} r={12} /></div>
      <div className="apx-grid">{count(4).map((index) => <PostCard key={index} index={index} />)}</div>
    </Busy>
  </div>;
}

/** A campaign's card: its coloured band, name and description, its tools and agents, and its foot. */
function CampaignCard() {
  return <span className="sk-card sk-campaign">
    <Bone h={104} r={0} />
    <span className="sk-campaign-body">
      <Bone w="58%" h={18} />
      <Lines count={2} />
      <span className="sk-inline"><Bone w={24} h={24} r={6} /><Bone w={24} h={24} r={6} /><Bone w={24} h={24} r={6} /></span>
      <span className="sk-inline"><Dot size={26} /><Dot size={26} /><Dot size={26} /></span>
    </span>
    <span className="sk-campaign-foot"><Bone h={8} r={999} /><Bone w={120} h={34} r={999} /></span>
  </span>;
}

/** Campaigns: its title and New campaign, the filters and search, then a card for each campaign. */
export function CampaignsSkeleton() {
  return <div className="camp-page">
    <header className="camp-head">
      <div className="camp-title">
        <h1><OmaIcon name="railCampaigns" />Campaigns</h1>
        <p>See what’s running, explore campaign ideas, or start your own with OMA.</p>
      </div>
      <Link className="camp-new-button" href="/campaigns?chat=new" scroll={false}><OmaIcon name="plus" />New campaign</Link>
    </header>
    <Busy label="Loading campaigns…">
      <div className="camp-toolbar"><Pills widths={[124, 92, 88]} h={32} /><Bone w={220} h={38} r={12} /></div>
      <div className="camp-grid">{count(3).map((index) => <CampaignCard key={index} />)}</div>
    </Busy>
  </div>;
}

/** One campaign: the way back, its name and tabs, then its Overview's figures and cards. */
export function CampaignSkeleton() {
  return <div className="cmp-page campaign-detail">
    <header className="cmp-topbar">
      <nav className="cmp-crumb" aria-label="Breadcrumb">
        <Link className="cmp-back" href="/campaigns" aria-label="Back to Campaigns"><ArrowLeft size={16} strokeWidth={2} aria-hidden="true" /></Link>
        <Link href="/campaigns">Campaigns</Link> <span aria-hidden="true">/</span> <Bone w={140} h={14} className="sk-inline-bone" />
      </nav>
      <Bone w={132} h={38} r={999} className="sk-end" />
    </header>
    <Busy label="Loading campaign…">
      <div className="cmp-top">
        <div className="cmp-title sk-lines sk-title">
          <Bone w={96} h={12} />
          <Bone w={340} h={36} r={10} />
          <Bone w={480} h={14} />
        </div>
        <Pills widths={[84, 64, 76, 70, 92, 64]} h={34} />
      </div>
      <div className="sk-stats">{count(4).map((index) => <span key={index} className="sk-card"><Bone w="50%" h={11} /><Bone w={64} h={28} r={8} /><Bone w="70%" h={10} /></span>)}</div>
      <div className="sk-cards sk-two">
        <span className="sk-card"><Bone w="40%" h={16} /><Lines count={4} /></span>
        <span className="sk-card"><Bone w="52%" h={16} /><Lines count={3} /></span>
      </div>
    </Busy>
  </div>;
}

/** The step before a campaign starts: its name, then a card for each tool to connect. */
export function ConnectSkeleton() {
  return <div className="cnx-page">
    <header className="cnx-top"><Link href="/campaigns">Back to campaigns</Link></header>
    <main className="cnx-main">
      <Busy label="Checking the campaign’s tools…" className="sk-connect">
        <span className="sk-connect-title"><Bone w={96} h={96} r={24} /><Bone w={140} h={13} /><Bone w={320} h={34} r={10} /></span>
        <span className="sk-cards sk-three">{count(3).map((index) => <span key={index} className="sk-card">
          <span className="sk-inline"><Bone w={40} h={40} r={12} /><span className="sk-grow sk-lines"><Bone w="60%" h={14} /><Bone w="40%" h={10} /></span></span>
          <Lines count={2} />
          <Bone h={38} r={999} />
        </span>)}</span>
      </Busy>
    </main>
  </div>;
}

/** A draft's editor: the way back, its title, the words on the left and the post as its platform shows it. */
export function DraftSkeleton() {
  return <div className="de">
    <header className="de-top"><Bone w={220} h={16} /><span className="sk-inline sk-end"><Bone w={72} h={36} r={999} /><Bone w={124} h={36} r={999} /></span></header>
    <Busy label="Loading the draft…">
      <div className="de-intro sk-lines sk-title"><Bone w={200} h={12} /><Bone w={260} h={34} r={10} /><Bone w={380} h={14} /></div>
      <div className="sk-cards sk-two">
        <span className="sk-card"><Bone w={80} h={11} /><Bone h={240} r={12} /><span className="sk-inline"><Bone w={32} h={32} r={8} /><Bone w={32} h={32} r={8} /></span></span>
        <span className="sk-card"><span className="sk-inline"><Dot size={36} /><span className="sk-grow sk-lines"><Bone w="44%" h={12} /><Bone w="28%" h={10} /></span></span>
          <Lines count={3} /><Bone h={220} r={10} /></span>
      </div>
    </Busy>
  </div>;
}

/** Calendar: the month and its filters on the left, then the title and the week, each day in its morning, afternoon and evening. */
export function CalendarSkeleton() {
  const parts = [[0, 1, 2, 3, 4, 5, 6], [0, 2, 3, 4], []];
  return <div className="cal-page">
    <aside className="cal-side" aria-hidden="true">
      <span className="sk-lines sk-calendar-side">
        <Bone w="70%" h={16} />
        <Bone h={196} r={14} />
        <Bone w={70} h={11} />
        {count(4).map((index) => <Bone key={index} w={["80%", "64%", "72%", "56%"][index]} h={14} />)}
        <Bone w={90} h={11} />
        {count(3).map((index) => <Bone key={index} w={["74%", "60%", "68%"][index]} h={14} />)}
      </span>
    </aside>
    <div className="cal-main">
      <header className="cal-head">
        <div>
          <h1><OmaIcon name="railCalendar" />Calendar</h1>
          <p>Every Plan OMA will post, publish or send, on the day it goes live.</p>
        </div>
        <span className="cal-head-side"><Bone w={139} h={38} r={14} /><Bone w={126} h={36} r={8} /></span>
      </header>
      <Busy label="Loading calendar…" className="sk-week">
        <span className="sk-week-head"><span />{count(7).map((day) => <span key={day} className="sk-lines sk-center"><Bone w={28} h={10} /><Bone w={24} h={22} r={8} /></span>)}</span>
        {parts.map((busy, part) => <span key={part} className="sk-week-part">
          <span className="sk-lines"><Bone w={44} h={10} /><Bone w={32} h={8} /></span>
          {count(7).map((day) => <span key={day} className="sk-week-day">
            {busy.includes(day) && <><Bone w={46} h={9} /><Bone h={part || day > 1 ? 50 : 66} r={12} /></>}
          </span>)}
        </span>)}
      </Busy>
    </div>
  </div>;
}

/** History: its title, the filters, then the days, each with what happened in it. */
export function HistorySkeleton() {
  return <div className="history-page">
    <header className="history-heading">
      <h1><HistoryIcon size={22} strokeWidth={1.5} aria-hidden="true" />History</h1>
      <p>Who did what in your campaigns, newest first.</p>
    </header>
    <Busy label="Loading History…" className="sk-history">
      <span className="sk-filters"><Pills widths={[96, 64, 76]} /><Pills widths={[140, 88, 52, 60]} /></span>
      {[4, 3].map((rows, day) => <span key={day} className="sk-day">
        <Bone w={day ? 90 : 64} h={14} />
        <span className="sk-section sk-rows">{count(rows).map((index) => <span key={index} className="sk-row-item">
          <Dot size={36} />
          <span className="sk-grow sk-lines"><Bone w={["62%", "48%", "70%", "54%"][index]} h={13} /><Bone w={["30%", "24%", "36%", "28%"][index]} h={10} /></span>
          {index % 2 === 0 && <Bone w={76} h={30} r={999} />}
        </span>)}</span>
      </span>)}
    </Busy>
  </div>;
}

/** Channels: its title, then the card with the map of messaging apps and its legend. */
export function ChannelsSkeleton() {
  return <div className="chn-page">
    <header className="chn-head">
      <div>
        <h1><OmaIcon name="railMention" />Channels</h1>
        <p>Message your agents from the apps you already use, and get their alerts there too.</p>
      </div>
      <Bone w={140} h={40} r={999} />
    </header>
    <Busy label="Loading channels…" className="chn-card sk-channels">
      <span className="sk-inline sk-between"><Bone w={280} h={13} /><Bone w={132} h={34} r={999} /></span>
      <span className="sk-orbit">{count(8).map((index) => <Bone key={index} w={56} h={56} r="50%" />)}</span>
      <span className="sk-inline"><Bone w={120} h={13} /><Bone w={90} h={11} /><Bone w={100} h={11} /></span>
    </Busy>
  </div>;
}

/** A Settings tab: the shared top with its tabs, then cards of fields. For pages that draw the top themselves. */
export function SettingsSkeleton({ current, label }: { current: SettingsTab; label: string }) {
  return <div className="stg-page">
    <SettingsNavigation current={current} />
    <SettingsBodySkeleton label={label} />
  </div>;
}

/** A Settings tab's own content while it loads: two cards with a heading, a line under it and fields. */
export function SettingsBodySkeleton({ label }: { label: string }) {
  return <Busy label={label} className="sk-settings">
    {[3, 2].map((fields, index) => <span key={index} className="sk-card">
      <Bone w={index ? 160 : 200} h={18} />
      <Bone w="64%" h={12} />
      {count(fields).map((field) => <span key={field} className="sk-field"><Bone w={[110, 150, 90][field]} h={11} /><Bone h={40} r={10} /></span>)}
    </span>)}
  </Busy>;
}

/** An agent's profile: the way back, its name, then its profile beside its configuration. */
export function AgentProfileSkeleton() {
  return <div className="agent-playbook-page record-detail">
    <Link className="back-link" href="/campaigns"><ArrowLeft size={14} aria-hidden="true" /> Campaigns</Link>
    <Busy label="Loading agent profile…" className="sk-record">
      <span className="sk-inline"><Bone w={48} h={48} r={14} /><span className="sk-grow sk-lines"><Bone w={240} h={28} r={8} /><Bone w={360} h={13} /></span></span>
      <Pills widths={[110, 130]} h={30} />
      <span className="sk-aside-grid">
        <span className="sk-card"><Bone w={140} h={16} /><Lines count={5} /><Lines count={3} /></span>
        <span className="sk-card"><Bone w={120} h={16} />{count(4).map((index) => <span key={index} className="sk-lines"><Bone w={80} h={10} /><Bone w="70%" h={13} /></span>)}</span>
      </span>
    </Busy>
  </div>;
}

/** One asset: its title and buttons, the asset itself, and the cards beside it. */
export function AssetSkeleton() {
  return <Busy label="Loading asset…" className="sk-asset">
    <Bone w={160} h={14} />
    <span className="sk-inline sk-between">
      <span className="sk-lines sk-grow"><Bone w={320} h={32} r={10} /><span className="sk-inline"><Bone w={64} h={22} r={999} /><Bone w={120} h={12} /></span></span>
      <span className="sk-inline"><Bone w={128} h={40} r={999} /><Bone w={112} h={40} r={999} /></span>
    </span>
    <span className="sk-aside-grid">
      <Bone h={440} r={16} />
      <span className="sk-lines">{[4, 3].map((rows, index) => <span key={index} className="sk-card"><Bone w={90} h={14} />
        {count(rows).map((row) => <span key={row} className="sk-inline sk-between"><Bone w={70} h={11} /><Bone w={96} h={11} /></span>)}</span>)}</span>
    </span>
  </Busy>;
}

/** Home's column beside the chat: the campaign that did the most this week, then a line for each campaign. */
export function HomeColumnSkeleton() {
  return <Busy label="Loading your campaigns…" className="chat-camps sk-home">
    <span className="sk-lines">
      <Bone w={140} h={11} />
      <Bone w="80%" h={20} r={8} />
      <span className="sk-inline"><Bone w={56} h={56} r={14} /><Bone w={56} h={56} r={14} /><Bone w={56} h={56} r={14} /></span>
    </span>
    <span className="sk-lines sk-home-list">
      <Bone w={110} h={14} />
      {count(4).map((index) => <span key={index} className="sk-lines sk-home-line">
        <span className="sk-inline sk-between"><Bone w={["64%", "52%", "70%", "48%"][index]} h={13} /><Bone w={54} h={18} r={999} /></span>
        <Bone w={["86%", "74%", "80%", "68%"][index]} h={10} />
      </span>)}
    </span>
  </Busy>;
}

