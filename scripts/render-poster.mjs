/**
 * Renders the voice-level poster to a static PNG for the chart page <img> and its og:image.
 *
 *   npm run poster            build the site, then write public/images/classroom-voice-level-chart.png
 *   npm run poster -- --grey  also write a greyscale copy (black-and-white print check)
 *
 * Also writes a 620 px wide copy (…-620.png) that the chart page serves to phones via srcset, and
 * four printable PDFs in public/downloads/ (A4 and US Letter, colour and black and white), built with
 * pdf-lib from a ~300 dpi render with 10 mm margins. Copies go to dist/ too when it exists.
 *
 * It reads the poster <svg data-poster> from the built dist/voice-level-chart/index.html, so the PNG
 * always matches src/components/VoiceLevelPoster.astro. Run it again whenever the poster changes and
 * commit the new PNG. Fonts: resvg cannot read woff2, so it uses the system Arial.
 */
import { Resvg } from '@resvg/resvg-js';
import { PDFDocument } from 'pdf-lib';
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

/** Same poster in greyscale (for black-and-white printing). */
function greyscale(svg) {
	const open = svg.indexOf('>') + 1;
	return (
		svg.slice(0, open) +
		'<filter id="bw"><feColorMatrix type="saturate" values="0"/></filter><g filter="url(#bw)">' +
		svg.slice(open, -'</svg>'.length) +
		'</g></svg>'
	);
}

const PDF_WIDTH = 2400; // px; the poster is height-bound on both sizes, so this is about 300 dpi
const MARGIN = (10 / 25.4) * 72; // 10 mm in points
const PAGES = { a4: [595.28, 841.89], letter: [612, 792] };

function pngBytes(svg, width) {
	return new Resvg(svg, {
		fitTo: { mode: 'width', value: width },
		background: '#ffffff',
		font: { loadSystemFonts: true, defaultFontFamily: 'Arial', sansSerifFamily: 'Arial' },
	})
		.render()
		.asPng();
}

async function writePdf(png, [pw, ph], file) {
	const doc = await PDFDocument.create();
	doc.setTitle('Classroom Voice Level Chart (0–4)');
	doc.setAuthor('ClassNoiseMeter.com');
	doc.setCreator('ClassNoiseMeter.com');
	doc.setProducer('ClassNoiseMeter.com');
	doc.setSubject('Free printable classroom voice level chart, 0 (silent) to 4 (presenting)');
	doc.setCreationDate(new Date(0)); // keeps rebuilds byte-identical
	doc.setModificationDate(new Date(0));
	const img = await doc.embedPng(png);
	const page = doc.addPage([pw, ph]);
	const scale = Math.min((pw - 2 * MARGIN) / img.width, (ph - 2 * MARGIN) / img.height);
	const w = img.width * scale;
	const h = img.height * scale;
	page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
	const bytes = await doc.save();
	for (const dir of ['public', 'dist']) {
		if (dir === 'dist' && !existsSync(join(root, 'dist'))) continue;
		const out = join(root, dir, 'downloads', file);
		mkdirSync(dirname(out), { recursive: true });
		writeFileSync(out, bytes);
	}
	console.log(`public/downloads/${file}  ${(bytes.length / 1048576).toFixed(2)} MB`);
}

const colourPng = pngBytes(poster, PDF_WIDTH);
const greyPng = pngBytes(greyscale(poster), PDF_WIDTH);
for (const [size, dims] of Object.entries(PAGES)) {
	await writePdf(colourPng, dims, `${NAME}-${size}.pdf`);
	await writePdf(greyPng, dims, `${NAME}-${size}-bw.pdf`);
}

if (grey) render(greyscale(poster), join(root, `dist/${NAME}-greyscale.png`));
