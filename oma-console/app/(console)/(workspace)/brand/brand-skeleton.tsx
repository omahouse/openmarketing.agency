/**
 * A Brand page while it loads: the frame as it will be (the brand's name and site still loading, Edit brand, the five
 * tabs with the open one marked), then the open tab's shape.
 */

import type { ReactNode } from "react";
import Link from "next/link";

import { OmaIcon } from "@/components/oma-icons";
import { Bone, Busy, Dot, Lines } from "@/components/skeleton-parts";

import { brandTabs, type BrandTab } from "./brand-page";

const count = (length: number) => Array.from({ length }, (_, index) => index);

/** A white card with a heading, the grey line under it, and lines of text. */
function Card({ lines = 3, title = "40%" }: { lines?: number; title?: string }) {
  return <span className="bp-card sk-lines"><Bone w={title} h={18} /><Bone w="58%" h={12} /><Lines count={lines} /></span>;
}

/** The menu down the left of Research and Playbook, and the open item beside it. */
function Library() {
  return <span className="bp-lib">
    <span className="sk-lines sk-menu">{count(6).map((index) => <Bone key={index} w={["86%", "70%", "78%", "64%", "82%", "58%"][index]} h={14} />)}</span>
    <span className="bp-panel sk-lines"><Bone w="46%" h={22} r={8} /><Bone w="64%" h={12} /><Lines count={5} /><Lines count={4} /></span>
  </span>;
}

const bodies: Record<BrandTab, () => ReactNode> = {
  overview: () => <>
    <Bone h={220} r={20} />
    <span className="bp-tiles">{count(3).map((index) => <span key={index} className="bp-tile">
      <span className="sk-lines sk-grow"><Bone w={80} h={11} /><Bone w="60%" h={20} r={8} /><Bone w="44%" h={11} /></span><Bone w={40} h={40} r={12} />
    </span>)}</span>
    <span className="bp-two"><Card /><Card lines={2} /></span>
    <Card lines={4} title="30%" />
  </>,
  channels: () => <>
    {count(3).map((index) => <span key={index} className="bp-card bp-site"><Bone w={44} h={44} r={12} />
      <span className="sk-lines"><Bone w={110} h={14} /><Bone w={160} h={11} /></span><Bone w={72} h={24} r={999} /></span>)}
    <span className="bp-card sk-lines"><Bone w="30%" h={18} /><Bone w="54%" h={12} />
      <span className="sk-chip-grid">{count(6).map((index) => <span key={index} className="sk-inline"><Dot size={32} /><Bone w="50%" h={13} /></span>)}</span>
    </span>
  </>,
  research: Library,
  playbook: Library,
  assets: () => <>
    <span className="sk-pills">{[48, 70, 64, 66, 56].map((w, index) => <Bone key={index} w={w} h={32} r={999} />)}</span>
    <span className="sk-tiles">{count(8).map((index) => <span key={index} className="sk-tile"><Bone h={[132, 110, 132, 120][index % 4]} r={12} /><Bone w="60%" h={13} /><Bone w="34%" h={10} /></span>)}</span>
  </>,
};

export function BrandSkeleton({ tab, label }: { tab: BrandTab; label: string }) {
  const Body = bodies[tab];
  return (
    <div className="bp">
      <header className="bp-h">
        <div className="sk-lines">
          <h1><OmaIcon name="railBrand" size={22} /><Bone w={180} h={26} r={8} className="sk-inline-bone" /></h1>
          <Bone w={280} h={13} />
        </div>
        <Link className="bp-primary" href="/brand?edit=1">Edit brand</Link>
      </header>
      <nav className="bp-tabs" aria-label="Brand">
        {brandTabs.map(({ id, href, label: name }) => (
          <Link key={id} href={href} aria-current={id === tab ? "page" : undefined} scroll={false}>{name}</Link>
        ))}
      </nav>
      <Busy label={label} className="sk-brand"><Body /></Busy>
    </div>
  );
}
