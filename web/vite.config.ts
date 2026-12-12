import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { build, defineConfig, type Plugin } from 'vite';

// In development the web app runs on :5173 and the Node server on :3001.
// These proxies make /ws and /api look same-origin, so no CORS or URL juggling.
const SERVER = process.env.VITE_DEV_SERVER ?? 'http://localhost:3001';
// Public address used in canonical links, Open Graph and the sitemap.
const SITE_URL = (process.env.SITE_URL ?? 'https://huddlex.io').replace(/\/+$/, '');

// Site-wide description for the app's structured data.
const LANDING_DESC = 'Free AI CV builder and ATS resume checker with job matching, one-click apply, public CV links and in-browser video calls with recruiters.';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * After the client build, render every public landing page to static HTML
 * (dist/landing/*.html) with full SEO tags, plus sitemap.xml and robots.txt.
 * The Node server serves these files for /, /for-job-seekers, … (see server/src/app.js).
 */
function prerenderLanding(): Plugin {
  let root = '';
  let outDir = '';
  let skip = false;
  // The landing screen's own JS and CSS files: the static pages link them in
  // <head> so they arrive with the HTML, styled, instead of after the app starts.
  let landingAssets: { js: string[]; css: string[] } = { js: [], css: [] };
  return {
    name: 'huddle-prerender-landing',
    apply: 'build',
    writeBundle(_opts, bundle) {
      const js = new Set<string>();
      const css = new Set<string>();
      const visit = (file: string) => {
        const c = bundle[file];
        if (!c || c.type !== 'chunk' || js.has(file)) return;
        js.add(file);
        c.viteMetadata?.importedCss.forEach((f) => css.add(f));
        c.imports.forEach(visit);
      };
      const entry = Object.values(bundle).find((c) => c.type === 'chunk' && c.facadeModuleId?.endsWith('/landing/Landing.jsx'));
      if (entry) visit(entry.fileName);
      landingAssets = { js: [...js], css: [...css] };
    },
    configResolved(c) {
      root = c.root;
      outDir = path.resolve(c.root, c.build.outDir);
      skip = !!c.build.ssr || process.env.HUDDLE_SKIP_PRERENDER === '1';
    },
    async closeBundle() {
      if (skip) return;
      const ssrOut = path.resolve(root, 'node_modules/.huddle-prerender');
      await build({
        configFile: false,
        root,
        logLevel: 'warn',
        plugins: [react(), tailwindcss()],
        build: { ssr: 'src/components/landing/entry-server.jsx', outDir: ssrOut, emptyOutDir: true, sourcemap: false },
      });
      const entry = fs.readdirSync(ssrOut).find((f) => /^entry-server\.(m?js)$/.test(f));
      if (!entry) throw new Error('prerender: SSR entry not built');
      const mod = await import(pathToFileURL(path.join(ssrOut, entry)).href + `?t=${Date.now()}`);
      const shell = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
      if (!landingAssets.js.length) throw new Error('prerender: landing chunk not found');
      const landingLinks = [
        ...landingAssets.css.filter((f) => !shell.includes(`/${f}"`)).map((f) => `<link rel="stylesheet" crossorigin href="/${f}">`),
        ...landingAssets.js.filter((f) => !shell.includes(`/${f}"`)).map((f) => `<link rel="modulepreload" crossorigin href="/${f}">`),
      ].join('\n    ');
      const template = shell.replace('</head>', `    ${landingLinks}\n  </head>`);
      const routes = mod.LANDING_ROUTES as Record<string, { path: string; title: string; description: string; keywords: string[]; crumb: string; appWhenSignedIn?: boolean }>;
      const topics = mod.TOPIC_PAGES as Record<string, { faq: [string, string][] }>;
      const faq = mod.FAQ_ITEMS as { q: string; a: string }[];
      fs.mkdirSync(path.join(outDir, 'landing'), { recursive: true });

      for (const [id, r] of Object.entries(routes)) {
        const url = `${SITE_URL}${r.path}`;
        const ctx = 'https://schema.org';
        const jsonLd: object[] = [
          { '@context': ctx, '@type': 'Organization', name: 'huddlex', alternateName: 'Huddle', url: SITE_URL, logo: `${SITE_URL}/icon-512.png` },
          { '@context': ctx, '@type': 'WebSite', name: 'huddlex', alternateName: ['Huddle', 'huddlex.io'], url: SITE_URL, inLanguage: 'en-IN' },
          { '@context': ctx, '@type': 'WebPage', name: r.title, description: r.description, url, keywords: r.keywords.join(', '), inLanguage: 'en-IN' },
          {
            '@context': ctx, '@type': 'WebApplication', name: 'huddlex', url: SITE_URL, applicationCategory: 'BusinessApplication',
            operatingSystem: 'Any (web browser)', browserRequirements: 'Requires JavaScript',
            description: LANDING_DESC, offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
            featureList: ['AI CV builder', 'ATS resume score and keyword check', 'CV templates', 'Job match against any job description', 'One-click apply', 'Public CV link', 'In-browser video calls with recruiters'],
          },
        ];
        if (id !== 'home') {
          jsonLd.push({
            '@context': ctx, '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
              { '@type': 'ListItem', position: 2, name: r.crumb, item: url },
            ],
          });
        }
        const pageFaq = id === 'home' ? faq : (topics[id]?.faq ?? []).map(([q, a]) => ({ q, a }));
        if (id !== 'home' && pageFaq.length) {
          jsonLd.push({
            '@context': ctx, '@type': 'FAQPage',
            mainEntity: pageFaq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
          });
        }
        if (id === 'home') {
          jsonLd.push({
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
          });
        }
        const head = [
          `<title>${esc(r.title)}</title>`,
          `<meta name="description" content="${esc(r.description)}" />`,
          `<meta name="keywords" content="${esc(r.keywords.join(', '))}" />`,
          `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />`,
          `<link rel="canonical" href="${url}" />`,
          `<meta property="og:site_name" content="huddlex" />`,
          `<meta property="og:type" content="website" />`,
          `<meta property="og:url" content="${url}" />`,
          `<meta property="og:title" content="${esc(r.title)}" />`,
          `<meta property="og:description" content="${esc(r.description)}" />`,
          `<meta property="og:locale" content="en_IN" />`,
          `<meta property="og:image" content="${SITE_URL}/og-image.png" />`,
          `<meta property="og:image:width" content="1200" />`,
          `<meta property="og:image:height" content="630" />`,
          `<meta property="og:image:alt" content="huddlex: AI CV builder, ATS resume checker and jobs" />`,
          `<meta name="twitter:card" content="summary_large_image" />`,
          `<meta name="twitter:image" content="${SITE_URL}/og-image.png" />`,
          `<meta name="twitter:title" content="${esc(r.title)}" />`,
          `<meta name="twitter:description" content="${esc(r.description)}" />`,
          `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`,
          // Signed-in visitors to "/" and "/jobs" go straight to the app: hide the static page until React decides.
          r.appWhenSignedIn
            ? `<script>try{if(localStorage.getItem('huddle:session'))document.documentElement.classList.add('hl-session')}catch(e){}</script><style>.hl-session #root>.hl{visibility:hidden}</style>`
            : '',
        ].join('\n    ');
        const html = template
          // drop the app shell's generic SEO tags; the page gets its own
          .replace(/<title>[\s\S]*?<\/title>\s*/, '')
          .replace(/<meta (name|property)="(description|keywords|robots|og:[a-z_:]+|twitter:[a-z_]+)"[^>]*>\s*/g, '')
          .replace('</head>', `    ${head}\n  </head>`)
          // the static page replaces the loading spinner inside #root
          .replace(/<div id="root"><!--boot-->[\s\S]*?<!--\/boot--><\/div>/, () => `<div id="root">${mod.render(r.path)}</div>`);
        if (html.includes('<!--boot-->')) throw new Error(`prerender: #root not filled for ${id}`);
        fs.writeFileSync(path.join(outDir, 'landing', `${id}.html`), html);
      }

      const today = new Date().toISOString().slice(0, 10);
      fs.writeFileSync(
        path.join(outDir, 'sitemap.xml'),
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.values(routes)
          .map((r) => `  <url><loc>${SITE_URL}${r.path}</loc><lastmod>${today}</lastmod><priority>${r.path === '/' ? '1.0' : '0.8'}</priority></url>`)
          .join('\n')}\n  <url><loc>${SITE_URL}/register</loc><priority>0.5</priority></url>\n  <url><loc>${SITE_URL}/login</loc><priority>0.3</priority></url>\n  <url><loc>${SITE_URL}/privacy</loc><priority>0.2</priority></url>\n  <url><loc>${SITE_URL}/terms</loc><priority>0.2</priority></url>\n</urlset>\n`,
      );
      fs.writeFileSync(
        path.join(outDir, 'robots.txt'),
        [
          'User-agent: *',
          'Allow: /',
          // /jobs (public list of open jobs) and /jobs/<id> postings are for search engines
          // (Google for Jobs); the signed-in app areas and the API are not
          ...['/api/', '/admin', '/recruiter', '/career', '/profile', '/network', '/messages', '/calls', '/chat', '/meet', '/r/', '/logs'].map((p) => `Disallow: ${p}`),
          '',
          `Sitemap: ${SITE_URL}/sitemap.xml`,
          '',
        ].join('\n'),
      );
      fs.rmSync(ssrOut, { recursive: true, force: true });
      console.log(`✓ prerendered ${Object.keys(routes).length} landing pages + sitemap.xml + robots.txt`);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), prerenderLanding()],
  server: {
    host: true, // expose on your LAN so phones/other laptops can open it
    port: 5173,
    proxy: {
      '/ws': { target: SERVER.replace(/^http/, 'ws'), ws: true },
      '/api': SERVER,
      '/health': SERVER,
    },
  },
  build: {
    outDir: 'dist',
    // No .map files in production: they double the download size of a deploy and
    // publish the readable source. Set SOURCEMAP=1 to build them for debugging.
    sourcemap: process.env.SOURCEMAP === '1',
    rollupOptions: {
      output: {
        // React rarely changes, so it gets its own file that browsers keep
        // cached across deploys while the app code updates.
        manualChunks(id) {
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react';
          if (/[\\/]node_modules[\\/](i18next|react-i18next)[\\/]/.test(id)) return 'i18n';
        },
      },
    },
  },
});
