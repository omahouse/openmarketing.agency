import { parse } from 'acorn';
import { fileURLToPath } from 'node:url';

/** The components every page can use without an import, by the file that holds them in components/mdx/. */
const names = [
  'Accordion', 'Accordions', 'AnalyticsChoice', 'Callout', 'Card', 'Cards', 'Crew', 'Screenshot', 'Step', 'Steps', 'Tab', 'Tabs',
];
const folder = fileURLToPath(new URL('../components/mdx/', import.meta.url));

/** Adds the import of each docs component a page uses, so writers don't have to. */
export function docsComponents() {
  return (tree, file) => {
    if (!file.path?.endsWith('.mdx')) return;
    const used = new Set();
    const visit = (node) => {
      if (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') used.add(node.name);
      node.children?.forEach(visit);
    };
    visit(tree);
    const value = names
      .filter((name) => used.has(name))
      .map((name) => `import ${name} from ${JSON.stringify(`${folder}${name}.astro`)};`)
      .join('\n');
    if (!value) return;
    const estree = parse(value, { ecmaVersion: 'latest', sourceType: 'module' });
    tree.children.unshift({ type: 'mdxjsEsm', value, data: { estree } });
  };
}
