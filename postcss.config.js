import tailwindcss from '@tailwindcss/postcss';

// Chrome 110 supports RGB alpha but not color-mix(). Tailwind otherwise emits
// an opaque fallback for the RGB triplets in tokens.css. Mixing a single color
// with transparent is just alpha, including for shades generated under :hover.
const tokenOpacity = {
  postcssPlugin: 'tabah-token-opacity',
  OnceExit(root) {
    root.walkAtRules('supports', (guard) => {
      if (!guard.params.includes('color-mix') || guard.nodes?.length !== 1) return;
      const node = guard.first;
      const decl = node.type === 'rule' && node.nodes.length === 1 ? node.first : node;
      if (decl.type !== 'decl') return;
      const match = decl.value.match(
        /^color-mix\(in oklab, rgb\(var\((--c-[\w-]+)\) \/ 1\) ([\d.]+%), transparent\)$/,
      );
      if (!match) return;
      decl.value = `rgb(var(${match[1]}) / ${match[2]})`;
      guard.replaceWith(node);
    });
  },
};

export default {
  // Keep the generated syntax stable for the pass above. Vite minifies last.
  plugins: [tailwindcss({ optimize: false }), tokenOpacity],
};
