/**
 * Renders the voice-level poster to a static PNG for the chart page <img> and its og:image.
 *
 *   npm run poster            build the site, then write public/images/classroom-voice-level-chart.png
 *   npm run poster -- --grey  also write a greyscale copy (black-and-white print check)
 *
 * Also writes a 620 px wide copy (…-620.png) that the chart page serves to phones via srcset.
 *
 * It reads the poster <svg data-poster> from the built dist/voice-level-chart/index.html, so the PNG
 * always matches src/components/VoiceLevelPoster.astro. Run it again whenever the poster changes and
 * commit the new PNG. Fonts: resvg cannot read woff2, so it uses the system Arial.
 */
import { Resvg } from '@resvg/resvg-js';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WIDTH = 1240;
const NAME = 'classroom-voice-level-chart';
const grey = process.argv.includes('--grey');

const html = readFileSync(join(root, 'dist/voice-level-chart/index.html'), 'utf8');

/** The poster <svg>, including its nested icon <svg>s. */
function extractPoster(src) {
	const start = src.search(/<svg\b[^>]*\bdata-poster\b/);
	if (start < 0) throw new Error('Poster <svg data-poster> not found. Run `npm run build` first.');
	const tag = /<svg\b|<\/svg>/g;
	tag.lastIndex = start;
	let depth = 0;
	for (let m; (m = tag.exec(src)); ) {
		depth += m[0] === '</svg>' ? -1 : 1;
		if (depth === 0) return src.slice(start, m.index + m[0].length);
	}
	throw new Error('Unclosed poster <svg>.');
}

function render(svg, file, width = WIDTH) {
	const png = new Resvg(svg, {
		fitTo: { mode: 'width', value: width },
		background: '#ffffff',
		font: { loadSystemFonts: true, defaultFontFamily: 'Arial', sansSerifFamily: 'Arial' },
	}).render();
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, png.asPng());
	console.log(`${file.replace(root, '.')}  ${png.width}×${png.height}`);
}

const poster = extractPoster(html);

for (const [suffix, width] of [['', WIDTH], ['-620', 620]]) {
	render(poster, join(root, `public/images/${NAME}${suffix}.png`), width);
	if (existsSync(join(root, 'dist'))) render(poster, join(root, `dist/images/${NAME}${suffix}.png`), width);
}

if (grey) {
	const open = poster.indexOf('>') + 1;
	const greySvg =
		poster.slice(0, open) +
		'<filter id="bw"><feColorMatrix type="saturate" values="0"/></filter><g filter="url(#bw)">' +
		poster.slice(open, -'</svg>'.length) +
		'</g></svg>';
	render(greySvg, join(root, `dist/${NAME}-greyscale.png`));
}
