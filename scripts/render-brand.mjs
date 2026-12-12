/**
 * Renders every brand image from the mark in scripts/brand/mark.svg.
 *
 *   npm run brand     writes the favicons, app icons and the social preview image into public/
 *
 * Run it again whenever the mark or the preview image changes, and commit the files it writes.
 * Fonts: resvg cannot read woff2, so text in og-image.png uses the system Arial (like the poster PNG).
 */
import { Resvg } from '@resvg/resvg-js';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = (name) => join(root, 'public', name);

const INK = '#0a0a0a';
const WHITE = '#ffffff';

/** The mark's inner shapes (24×24 units), comments stripped, colour still `currentColor`. */
const markSrc = readFileSync(join(root, 'scripts/brand/mark.svg'), 'utf8');
const MARK = markSrc
	.slice(markSrc.indexOf('>') + 1, markSrc.lastIndexOf('</svg>'))
	.replace(/<!--[\s\S]*?-->/g, '')
	.trim();

/** The mark at (x, y), `size` px square, in one colour. */
function mark(color, x, y, size) {
	return `<g transform="translate(${x} ${y}) scale(${size / 24})">${MARK.replaceAll('currentColor', color)}</g>`;
}

/** A square icon: background (optionally rounded) with the mark centred at `scale` of the size. */
function tile(size, { radius = 0, scale }) {
	const m = size * scale;
	const o = (size - m) / 2;
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
<rect width="${size}" height="${size}" rx="${radius}" fill="${INK}"/>${mark(WHITE, o, o, m)}</svg>`;
}

function png(svg) {
	return new Resvg(svg, {
		font: { loadSystemFonts: true, defaultFontFamily: 'Arial', sansSerifFamily: 'Arial' },
	})
		.render()
		.asPng();
}

function save(name, data) {
	writeFileSync(out(name), data);
	const w = data.readUInt32BE?.(16);
	const h = data.readUInt32BE?.(20);
	console.log(`public/${name}${name.endsWith('.png') ? `  ${w}×${h}` : ''}  ${data.length} B`);
}

/** A one-image .ico that wraps a PNG (supported by every current browser). */
function ico(pngData, size) {
	const head = Buffer.alloc(22);
	head.writeUInt16LE(0, 0); // reserved
	head.writeUInt16LE(1, 2); // type: icon
	head.writeUInt16LE(1, 4); // one image
	head.writeUInt8(size, 6);
	head.writeUInt8(size, 7);
	head.writeUInt8(0, 8); // no palette
	head.writeUInt8(0, 9);
	head.writeUInt16LE(1, 10); // colour planes
	head.writeUInt16LE(32, 12); // bits per pixel
	head.writeUInt32LE(pngData.length, 14);
	head.writeUInt32LE(22, 18); // image data offset
	return Buffer.concat([head, pngData]);
}

/* ═══════ Favicons and app icons ═══════ */
save(
	'favicon.svg',
	Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">
  ${MARK.replace(/\n\s*/g, '\n  ')}
  <style>
    svg { color: #171717; }
    @media (prefers-color-scheme: dark) { svg { color: #ededed; } }
  </style>
</svg>
`),
);

const fav32 = png(tile(32, { radius: 7, scale: 0.84 }));
save('favicon-32.png', fav32);
save('favicon.ico', ico(fav32, 32));
save('favicon-192.png', png(tile(192, { radius: 42, scale: 0.7 })));
save('favicon-512.png', png(tile(512, { radius: 112, scale: 0.7 })));
// Maskable: full-bleed background; the mark's square (diagonal 0.56·√2 ≈ 0.79) sits inside the 80% safe circle.
save('favicon-512-maskable.png', png(tile(512, { scale: 0.56 })));
// iOS rounds the corners itself and shows transparency as black, so: square and opaque.
save('apple-touch-icon.png', png(tile(180, { scale: 0.64 })));

/* ═══════ Social preview image (og:image), 1200×630 ═══════ */
/** Voice-level colours from src/components/VoiceLevelPoster.astro (Tailwind 100 tint / 800 accent). */
const LEVELS = [
	{ n: 0, name: 'Silent', tint: '#e0e7ff', accent: '#3730a3' },
	{ n: 1, name: 'Whisper', tint: '#e0f2fe', accent: '#075985' },
	{ n: 2, name: 'Partner talk', tint: '#ccfbf1', accent: '#115e59' },
	{ n: 3, name: 'Group work', tint: '#fef3c7', accent: '#92400e' },
	{ n: 4, name: 'Presenting', tint: '#ffedd5', accent: '#9a3412' },
];
const X0 = 96;
const CHIP_W = 188;
const GAP = 17;
const CHIP_Y = 414;

const chips = LEVELS.map(({ n, name, tint, accent }, i) => {
	const x = X0 + i * (CHIP_W + GAP);
	return `<rect x="${x}" y="${CHIP_Y}" width="${CHIP_W}" height="108" rx="18" fill="${tint}" stroke="${accent}" stroke-width="3"/>
<text x="${x + 22}" y="${CHIP_Y + 54}" font-size="44" font-weight="700" fill="${accent}">${n}</text>
<text x="${x + 22}" y="${CHIP_Y + 88}" font-size="22" font-weight="700" fill="#1e293b">${name}</text>`;
}).join('\n');

const stripe = LEVELS.map(({ accent }, i) => `<rect x="${i * 240}" y="618" width="240" height="12" fill="${accent}"/>`).join('');

const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" font-family="Arial, Helvetica, sans-serif">
<rect width="1200" height="630" fill="${WHITE}"/>
<rect x="${X0}" y="72" width="88" height="88" rx="20" fill="${INK}"/>${mark(WHITE, X0 + 12, 84, 64)}
<text x="${X0 + 112}" y="130" font-size="40" font-weight="700" fill="${INK}" letter-spacing="-0.5">ClassNoiseMeter</text>
<text x="${X0}" y="276" font-size="76" font-weight="700" fill="${INK}" letter-spacing="-2">Free noise meter</text>
<text x="${X0}" y="360" font-size="76" font-weight="700" fill="${INK}" letter-spacing="-2">for your classroom</text>
${chips}
<text x="${X0}" y="582" font-size="26" fill="#4d4d4d">classnoisemeter.com  ·  Voice levels 0–4  ·  No sign-up  ·  Audio never leaves your device</text>
${stripe}
</svg>`;

save('og-image.png', png(og));
