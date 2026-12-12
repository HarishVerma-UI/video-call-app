// Regenerates every huddlex logo file from one mark and wordmark, so the app icons,
// favicon, email logo, share image and BIMI logo always match.
//   node scripts/brand-assets.mjs
// Needs Playwright's Chromium (already installed for the e2e tests).
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pub = `${root}web/public/`;
const font = (pkg, file) => readFileSync(`${root}node_modules/@fontsource-variable/${pkg}/files/${file}`).toString('base64');
const FONTS = `
@font-face { font-family: Jakarta; font-weight: 200 800; src: url(data:font/woff2;base64,${font('plus-jakarta-sans', 'plus-jakarta-sans-latin-wght-normal.woff2')}) format('woff2'); }
@font-face { font-family: Inter; font-weight: 100 900; src: url(data:font/woff2;base64,${font('inter', 'inter-latin-wght-normal.woff2')}) format('woff2'); }`;

const NAVY = '#0A194E';
/** The three-blade X mark (same paths as BrandMark in web/src/components/Brand.tsx). */
const MARK_PATHS = `
  <path d="M36 4L14 38C12.5 40.2 14 43 16.6 43H23.5L45.5 9C47 6.8 45.5 4 42.9 4H36Z" fill="#00D4A8"/>
  <path d="M32 14L44 33C45.3 35.1 43.8 38 41.3 38H34.5L25 23L32 14Z" fill="#FF6B57"/>
  <path d="M8 6L30 40C31.5 42.2 30 45 27.4 45H20.5L-1.5 11C-3 8.8 -1.5 6 1.1 6H8Z" fill="url(#hxg)"/>`;
const MARK_GRAD = `<linearGradient id="hxg" x1="0" y1="6" x2="30" y2="45" gradientUnits="userSpaceOnUse"><stop stop-color="#1E6BFF"/><stop offset="1" stop-color="#00A3FF"/></linearGradient>`;
const mark = (size) => `<svg width="${size}" height="${size * 45 / 52}" viewBox="-4 2 52 45" fill="none">${MARK_PATHS}<defs>${MARK_GRAD}</defs></svg>`;

/** Square icon: white tile with the mark centred. `pad` = share of the side left empty around the mark. */
const squareSvg = (pad, radius) => {
  const s = 64, w = s * (1 - pad), scale = w / 52, h = 45 * scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}"><rect width="${s}" height="${s}" rx="${radius}" fill="#FFFFFF"/>`
    + `<g transform="translate(${(s - w) / 2 + 4 * scale} ${(s - h) / 2 - 2 * scale}) scale(${scale})">${MARK_PATHS}</g><defs>${MARK_GRAD}</defs></svg>`;
};

const wordmark = (px, color = NAVY) => `<span style="font: 800 ${px}px/1 Jakarta; letter-spacing: -0.045em; color: ${color}">huddle<span style="background: linear-gradient(135deg, #1e6bff 10%, #00a3ff 55%, #00d4a8 100%); -webkit-background-clip: text; background-clip: text; color: transparent; padding-right: 0.04em">x</span></span>`;

const page = (body, css = '') => `<!doctype html><html><head><style>${FONTS} *{margin:0;box-sizing:border-box} html,body{background:transparent} ${css}</style></head><body>${body}</body></html>`;

const browser = await chromium.launch();
async function shot(html, width, height, out, { transparent = false } = {}) {
  const p = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await p.setContent(html);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: out, omitBackground: transparent });
  await p.close();
  console.log('wrote', out.replace(root, ''));
}

// 1. Favicon and app icons: white tile, the mark in the middle (matches the square logo).
writeFileSync(`${pub}favicon.svg`, squareSvg(0.22, 14));
console.log('wrote web/public/favicon.svg');
const tile = (size, pad, radius) => page(`<div style="width:${size}px;height:${size}px">${squareSvg(pad, radius).replace('<svg ', `<svg width="${size}" height="${size}" `)}</div>`);
await shot(tile(192, 0.24, 0), 192, 192, `${pub}icon-192.png`);
await shot(tile(512, 0.24, 0), 512, 512, `${pub}icon-512.png`);
await shot(tile(180, 0.24, 0), 180, 180, `${pub}apple-touch-icon.png`);
await shot(tile(512, 0.42, 0), 512, 512, `${pub}icon-maskable-512.png`); // mark inside the 80% safe zone

// 2. Email logo: mark + "huddlex", transparent, drawn at 2x (shown at 150 x 34 in emails).
await shot(page(`<div style="display:flex;align-items:center;gap:14px;height:68px;padding:0 4px">${mark(64)}${wordmark(50)}</div>`), 300, 68, `${pub}email-logo.png`, { transparent: true });
copyFileSync(`${pub}email-logo.png`, `${root}server/src/email-logo.png`);
console.log('wrote server/src/email-logo.png');

// 3. Share image (og:image) for links posted on WhatsApp, LinkedIn, X...
await shot(page(`
<div class="og">
  <div class="top"><div class="brand">${mark(64)}${wordmark(52, '#FFFFFF')}</div><span class="url">huddlex.io</span></div>
  <h1>More than a job board.<br><span>Where careers feel human.</span></h1>
  <p>Free AI CV builder, ATS resume checker, job match and video calls with recruiters.</p>
  <div class="chips"><b><i></i>ATS score</b><b>AI CV builder</b><b>One-click apply</b><b>Video interviews</b></div>
</div>`, `
.og { width: 1200px; height: 630px; padding: 64px 72px; color: #fff; font-family: Inter;
  background: radial-gradient(circle at 100% 0, rgba(0,163,255,.28), transparent 40%), radial-gradient(circle at 0 100%, rgba(30,107,255,.35), transparent 45%), #0b1a52; }
.top { display: flex; justify-content: space-between; align-items: center; }
.brand { display: flex; align-items: center; gap: 16px; }
.url { font: 700 26px Jakarta; color: #5eead4; }
h1 { font: 800 78px/1.05 Jakarta; letter-spacing: -0.035em; margin-top: 108px; }
h1 span { color: #6b9bff; }
p { font-size: 28px; line-height: 1.4; color: #c7d2fe; margin-top: 22px; max-width: 900px; }
.chips { display: flex; gap: 12px; margin-top: 30px; }
.chips b { font-weight: 600; font-size: 21px; padding: 11px 20px; border-radius: 999px; background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.18); display: flex; align-items: center; gap: 10px; }
.chips i { width: 9px; height: 9px; border-radius: 50%; background: #2dd4bf; }`), 1200, 630, `${pub}og-image.png`);

// 4. BIMI logo (the brand picture inboxes show beside our emails): SVG Tiny PS, square, solid background.
writeFileSync(`${pub}bimi-logo.svg`,
  `<svg xmlns="http://www.w3.org/2000/svg" version="1.2" baseProfile="tiny-ps" viewBox="0 0 64 64"><title>huddlex</title>`
  + squareSvg(0.3, 0).replace(/^<svg[^>]*>/, '').replace('</svg>', '') + '</svg>');
console.log('wrote web/public/bimi-logo.svg');

await browser.close();
