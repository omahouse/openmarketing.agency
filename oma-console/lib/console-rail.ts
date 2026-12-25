/** The sidebar's destinations, and the one a page belongs to. The shell draws them with their icons. */

export type RailId = "home" | "campaigns" | "approvals" | "calendar" | "brand" | "channels" | "api-keys" | "settings";
export type RailDestination = { id: RailId; href: string; label: string };

/** The sidebar's groups, each under its title while the sidebar is open: what wins customers, then what sets OMA up. */
export const railGroups: { title: string; items: RailDestination[] }[] = [
  {
    title: "Win customers",
    items: [
      // Chat is the workspace chat's own page.
      { id: "home", href: "/home", label: "Chat" },
      { id: "campaigns", href: "/campaigns", label: "Campaigns" },
      { id: "approvals", href: "/approvals", label: "Approvals" },
      { id: "calendar", href: "/calendar", label: "Calendar" },
      { id: "brand", href: "/brand", label: "Brand" },
    ],
  },
  // Channels and API keys have their own places above Settings; Incidents, Apps and External MCPs are tabs of Settings.
  {
    title: "Set up",
    items: [
      { id: "channels", href: "/channels", label: "Channels" },
      { id: "api-keys", href: "/api-keys", label: "API keys" },
      { id: "settings", href: "/settings", label: "Settings" },
    ],
  },
];

const destinations = railGroups.flatMap(({ items }) => items);
const destination = (id: RailId) => destinations.find((item) => item.id === id);

/** Settings tabs that keep their own top-level address. */
const settingsTabs = ["/incidents", "/apps", "/external-mcps"];

/**
 * The sidebar item a path belongs to. A campaign's own pages, the assets it made and its agents belong to Campaigns;
 * the brand's and the playbook's records belong to Brand; Incidents, Apps and External MCPs belong to Settings.
 */
export function railDestinationOf(pathname: string) {
  if (/^\/workspace\/(?:brands|playbooks)\//.test(pathname)) return destination("brand");
  if (settingsTabs.some((href) => pathname === href || pathname.startsWith(`${href}/`))) return destination("settings");
  if (pathname.startsWith("/campaigns/") || pathname.startsWith("/workspace/") || pathname.startsWith("/previews/")) return destination("campaigns");
  return destinations.find(({ href }) => pathname === href || pathname.startsWith(`${href}/`));
}

/** Whether the person left the sidebar open. A cookie, so the server draws the sidebar the way they left it. */
export const railOpenCookie = "oma-sidebar-open";

/** The `document.cookie` value that saves the choice for a year, or clears it. */
export function railOpenCookieValue(open: boolean) {
  return `${railOpenCookie}=${open ? "1" : ""}; Path=/; Max-Age=${open ? 31_536_000 : 0}; SameSite=Lax`;
}
