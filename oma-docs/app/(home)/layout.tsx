import { source } from '@/lib/source';
import { DocsLayout } from 'fumadocs-ui/layouts/docs';
import { baseOptions } from '@/lib/layout.shared';
import { ThemeSwitch } from '@/components/theme-switch';
import type * as PageTree from 'fumadocs-core/page-tree';

// The root shows the user guide's first page (see page.tsx), so it uses the docs layout. The sidebar picks its
// guide from where the current URL sits in the page tree, and "/" is not in the tree. Give this layout a copy of
// the tree where that page's URL is "/", so the User guide sidebar shows with "What OMA is" selected.
function rootTree(): PageTree.Root {
  const tree = source.getPageTree();
  const toRoot = (node: PageTree.Node): PageTree.Node => {
    if (node.type === 'page') return node.url === '/docs/user' ? { ...node, url: '/' } : node;
    if (node.type === 'folder') {
      return {
        ...node,
        index: node.index?.url === '/docs/user' ? { ...node.index, url: '/' } : node.index,
        children: node.children.map(toRoot),
      };
    }
    return node;
  };
  return { ...tree, children: tree.children.map(toRoot) };
}

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <DocsLayout tree={rootTree()} {...baseOptions()} slots={{ themeSwitch: ThemeSwitch }}>
      {children}
    </DocsLayout>
  );
}
