/**
 * Renders the Pinterest pin (1000×1500) from the current poster PNG.
 *
 *   npm run poster      rebuild the poster PNG first if the chart changed
 *   npm run pinterest   write marketing/images/pinterest-voice-level-chart-1000x1500.png
 *
 * Fonts: same as render-poster.mjs (system Arial).
 */
import { Resvg } from '@resvg/resvg-js';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const W = 1000;
const H = 1500;
const CARD = { x: 98, y: 193, w: 804, h: 1197, r: 24 };
const PAD = 0;

const posterFile = join(root, 'public/images/classroom-voice-level-chart.png');
const out = join(root, 'marketing/images/pinterest-voice-level-chart-1000x1500.png');

const posterBuf = readFileSync(posterFile);
// PNG header: width at byte 16, height at byte 20 (big-endian).
const pw = posterBuf.readUInt32BE(16);
const ph = posterBuf.readUInt32BE(20);

let iw = CARD.w - PAD * 2;
let ih = (iw * ph) / pw;
if (ih > CARD.h - PAD * 2) {
	ih = CARD.h - PAD * 2;
	iw = (ih * pw) / ph;
}
const ix = CARD.x + (CARD.w - iw) / 2;
const iy = CARD.y + (CARD.h - ih) / 2;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Arial, Helvetica, sans-serif">
<defs>
<clipPath id="card"><rect x="${CARD.x}" y="${CARD.y}" width="${CARD.w}" height="${CARD.h}" rx="${CARD.r}"/></clipPath>
<filter id="shadow" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="6" stdDeviation="10" flood-color="#0f172a" flood-opacity="0.14"/></filter>
</defs>
<rect width="${W}" height="${H}" fill="#eff3f8"/>
<text x="${W / 2}" y="98" text-anchor="middle" font-size="56" font-weight="800" fill="#0f172a">Classroom voice-level chart</text>
<text x="${W / 2}" y="152" text-anchor="middle" font-size="30" fill="#334155">Free printable · levels 0 to 4</text>
<rect x="${CARD.x}" y="${CARD.y}" width="${CARD.w}" height="${CARD.h}" rx="${CARD.r}" fill="#ffffff" filter="url(#shadow)"/>
<g clip-path="url(#card)"><image x="${ix}" y="${iy}" width="${iw}" height="${ih}" xlink:href="data:image/png;base64,${posterBuf.toString('base64')}"/></g>
<text x="${W / 2}" y="1452" text-anchor="middle" font-size="34" font-weight="700" fill="#0f172a">classnoisemeter.com</text>
</svg>`;

const png = new Resvg(svg, {
	background: '#eff3f8',
	font: { loadSystemFonts: true, defaultFontFamily: 'Arial', sansSerifFamily: 'Arial' },
}).render();
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, png.asPng());
console.log(`${out.replace(root, '.')}  ${png.width}×${png.height}`);
