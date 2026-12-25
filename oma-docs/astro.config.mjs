import { unified } from '@astrojs/markdown-remark';
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import { docsComponents } from './lib/remark-docs-components.mjs';
import { scrollingTables } from './lib/rehype-tables.mjs';
import { sidebar } from './navigation.mjs';

export default defineConfig({
  site: 'https://docs.openmarketing.agency',
  // Pages live in content/docs, components in components/, routes in pages/: there is no src/ folder.
  srcDir: '.',
  outDir: './out',
  // `/docs/user/install` is served from `out/docs/user/install.html`, with no trailing slash, so published links keep working.
  trailingSlash: 'never',
  build: { format: 'preserve' },
  devToolbar: { enabled: false },
  markdown: { processor: unified({ remarkPlugins: [docsComponents], rehypePlugins: [scrollingTables] }) },
  integrations: [
    starlight({
      title: 'OMA Docs',
      description: 'Documentation for Open Marketing Agency, an open-source marketing agency that runs on your own server.',
      favicon: '/favicon.ico',
      sidebar,
      disable404Route: true,
      tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 3 },
      editLink: { baseUrl: 'https://github.com/useoma/openmarketing.agency/edit/main/oma-docs/' },
      customCss: ['./styles/theme.css', './styles/layout.css', './styles/content.css'],
      components: {
        Footer: './components/overrides/Footer.astro',
        Head: './components/overrides/Head.astro',
        Header: './components/overrides/Header.astro',
        PageFrame: './components/overrides/PageFrame.astro',
        PageTitle: './components/overrides/PageTitle.astro',
        Sidebar: './components/overrides/Sidebar.astro',
        ThemeProvider: './components/overrides/ThemeProvider.astro',
        TwoColumnContent: './components/overrides/TwoColumnContent.astro',
      },
      expressiveCode: {
        themes: ['vitesse-dark', 'vitesse-light'],
        useStarlightUiThemeColors: true,
        // Every block is a plain card. A title shows as its header; no fake terminal windows.
        defaultProps: { frame: 'code' },
        styleOverrides: {
          borderRadius: '0.875rem',
          borderColor: 'var(--oma-border)',
          codeBackground: 'var(--oma-code)',
          codeFontFamily: 'var(--__sl-font-mono)',
          codeFontSize: '0.84rem',
          codeLineHeight: '1.7',
          codePaddingBlock: '1rem',
          codePaddingInline: '1.15rem',
          uiFontFamily: 'var(--__sl-font)',
          uiFontSize: '0.8125rem',
          frames: {
            shadowColor: 'transparent',
            editorTabBarBackground: 'var(--oma-code-bar)',
            editorTabBarBorderColor: 'var(--oma-border)',
            editorTabBarBorderBottomColor: 'var(--oma-border)',
            editorActiveTabBackground: 'transparent',
            editorActiveTabForeground: 'var(--oma-muted)',
            editorActiveTabBorderColor: 'transparent',
            editorActiveTabIndicatorTopColor: 'transparent',
            editorActiveTabIndicatorBottomColor: 'transparent',
          },
        },
      },
    }),
  ],
});
