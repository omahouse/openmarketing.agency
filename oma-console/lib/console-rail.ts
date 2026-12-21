/** The rail's destinations, and the one a page belongs to. The shell draws them with their icons. */

export type RailId = "home" | "campaigns" | "approvals" | "calendar" | "history" | "assets" | "brand" | "channels" | "settings";
export type RailDestination = { id: RailId; href: string; label: string };

/** The rail's groups, separated by a rule. */
export const railGroups: RailDestination[][] = [
  [
    // Home is the workspace chat's own page.
    { id: "home", href: "/home", label: "Home" },
    { id: "campaigns", href: "/campaigns", label: "Campaigns" },
    { id: "approvals", href: "/approvals", label: "Approvals" },
    { id: "calendar", href: "/calendar", label: "Calendar" },
    { id: "history", href: "/history", label: "History" },
    { id: "assets", href: "/previews", label: "Assets" },
    { id: "brand", href: "/brand", label: "Brand" },
  ],
  // Channels has its own @ above Settings; Incidents, Apps and External MCPs are tabs of Settings.
  [{ id: "channels", href: "/channels", label: "Channels" }, { id: "settings", href: "/settings", label: "Settings" }],
];

const destinations = railGroups.flat();
const destination = (id: RailId) => destinations.find((item) => item.id === id);

/** Settings tabs that keep their own top-level address. */
const settingsTabs = ["/incidents", "/apps", "/external-mcps"];

/**
 * The rail item a path belongs to. A campaign's own pages and its agents belong to Campaigns; the brand's and the
 * playbook's records belong to Brand; Incidents, Apps and External MCPs belong to Settings.
 */
export function railDestinationOf(pathname: string) {
  if (/^\/workspace\/(?:brands|playbooks)\//.test(pathname)) return destination("brand");
  if (settingsTabs.some((href) => pathname === href || pathname.startsWith(`${href}/`))) return destination("settings");
  if (pathname.startsWith("/campaigns/") || pathname.startsWith("/workspace/")) return destination("campaigns");
  return destinations.find(({ href }) => pathname === href || pathname.startsWith(`${href}/`));
}
