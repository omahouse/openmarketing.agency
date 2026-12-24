/**
 * The site's navigation: the tabs in the header, and the sidebar of each tab.
 *
 * To add a page, add its path under content/docs (without `.mdx`) to a group. A page can only be in one group.
 * `icon` is a name from components/Icon.astro. A page's sidebar text is its title, or `label` when that is too long.
 */

/**
 * @typedef {{ page: string, icon: string, label?: string }} Page
 * @typedef {{ label: string, pages: Page[] }} Group
 * @typedef {{ label: string, icon: string, href: string, groups: Group[] }} Tab
 */

/** @type {Tab[]} */
export const tabs = [
  {
    label: 'User guide',
    icon: 'book-open',
    href: '/docs/user',
    groups: [
      {
        label: 'Get started',
        pages: [
          { page: 'user', icon: 'sailboat' },
          { page: 'user/quickstart', icon: 'rocket' },
        ],
      },
      {
        label: 'Use OMA',
        pages: [
          { page: 'user/console', icon: 'layout-dashboard' },
          { page: 'user/campaigns', icon: 'megaphone' },
          { page: 'user/plays', icon: 'route' },
          { page: 'user/autopilot-and-approvals', icon: 'circle-check' },
        ],
      },
      {
        label: 'Connect',
        pages: [
          { page: 'user/models-and-tools', icon: 'cpu' },
          { page: 'user/composio', icon: 'plug' },
          { page: 'user/chat-channels', icon: 'message-circle' },
          { page: 'user/mcp-clients', icon: 'bot' },
          { page: 'user/apps', icon: 'layout-grid' },
        ],
      },
      {
        label: 'When something is wrong',
        pages: [
          { page: 'user/troubleshooting', icon: 'life-buoy' },
          { page: 'user/incidents-and-maintenance', icon: 'wrench' },
        ],
      },
      { label: 'Privacy', pages: [{ page: 'user/privacy', icon: 'lock' }] },
    ],
  },
  {
    label: 'Self-hosting',
    icon: 'server',
    href: '/docs/user/install',
    groups: [
      {
        label: 'Install and run',
        pages: [
          { page: 'user/install', icon: 'download' },
          { page: 'user/upgrade', icon: 'circle-arrow-up' },
          { page: 'user/auto-start', icon: 'power' },
          { page: 'user/data-and-backups', icon: 'database' },
          { page: 'user/macos', icon: 'laptop' },
        ],
      },
      {
        label: 'Public access',
        pages: [
          { page: 'user/hosting-modes', icon: 'network' },
          { page: 'user/ingress-and-domains', icon: 'globe' },
          { page: 'user/managed-tunnel', icon: 'cloud' },
        ],
      },
    ],
  },
  {
    label: 'Reference',
    icon: 'square-terminal',
    href: '/docs/user/cli-reference',
    groups: [
      {
        label: 'Reference',
        pages: [
          { page: 'user/cli-reference', icon: 'square-terminal' },
          { page: 'user/config-reference', icon: 'sliders-horizontal' },
          { page: 'user/environment-variables', icon: 'variable' },
        ],
      },
    ],
  },
  {
    label: 'Contributor guide',
    icon: 'heart-handshake',
    href: '/docs/developer',
    groups: [
      {
        label: 'Welcome aboard',
        pages: [
          { page: 'developer', icon: 'heart-handshake' },
          { page: 'developer/first-contribution', icon: 'sprout' },
          { page: 'developer/pull-requests', icon: 'git-pull-request' },
        ],
      },
      {
        label: 'Understand OMA',
        pages: [
          { page: 'developer/core-concepts', icon: 'lightbulb' },
          { page: 'developer/how-it-works', icon: 'workflow' },
          { page: 'developer/architecture', icon: 'map' },
          { page: 'developer/repository-layout', icon: 'folder-tree' },
        ],
      },
      {
        label: 'Everyday work',
        pages: [
          { page: 'developer/dev-environment', icon: 'hammer' },
          { page: 'developer/recipes', icon: 'chef-hat' },
          { page: 'developer/debugging', icon: 'bug' },
          { page: 'developer/testing', icon: 'flask-conical' },
        ],
      },
      {
        label: 'Work on one part',
        pages: [
          { page: 'developer/cli-development', icon: 'square-terminal' },
          { page: 'developer/console-development', icon: 'monitor' },
          { page: 'developer/agent-development', icon: 'bot' },
          { page: 'developer/writing-plays', icon: 'route' },
          { page: 'developer/hosting-controller', icon: 'cloud' },
          { page: 'developer/docs-site', icon: 'book-open' },
        ],
      },
      {
        label: 'MCP server',
        pages: [
          { page: 'developer/mcp', icon: 'plug', label: 'How it works' },
          { page: 'developer/mcp/tools', icon: 'wrench' },
          { page: 'developer/mcp/apps', icon: 'layout-grid' },
        ],
      },
      {
        label: 'Ship',
        pages: [
          { page: 'developer/releases', icon: 'tag' },
          { page: 'developer/packages', icon: 'package' },
        ],
      },
    ],
  },
];

/** The same navigation in the shape Starlight's `sidebar` option takes. */
export const sidebar = tabs.map((tab) => ({
  label: tab.label,
  items: tab.groups.map((group) => ({
    label: group.label,
    items: group.pages.map(({ page, icon, label }) => ({
      slug: `docs/${page}`,
      ...(label ? { label } : {}),
      attrs: { 'data-icon': icon },
    })),
  })),
}));

/**
 * The tab and group a page is in.
 * @param {string} id A page's id, such as `docs/user/install`.
 */
export function locate(id) {
  for (const tab of tabs) {
    for (const group of tab.groups) {
      const page = group.pages.find(({ page }) => `docs/${page}` === id);
      if (page) return { tab, group, page };
    }
  }
  return undefined;
}
