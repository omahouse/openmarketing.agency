/** Puts each table in a box, so a wide one scrolls on its own and the page doesn't. */
export function scrollingTables() {
  return (tree) => {
    const visit = (node) => {
      node.children?.forEach((child, index) => {
        if (child.type === 'element' && child.tagName === 'table') {
          node.children[index] = {
            type: 'element',
            tagName: 'div',
            properties: { className: ['table'], tabIndex: 0, role: 'region', ariaLabel: 'Table' },
            children: [child],
          };
        } else visit(child);
      });
    };
    visit(tree);
  };
}
