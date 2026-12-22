/**
 * Voice-level chart page: Print and a high-resolution PNG download (A4 at 300 dpi),
 * drawn in the browser from the inline poster SVG. No server involved.
 * Without JavaScript, the download link still serves the static PNG in public/images/.
 * The PDF links ([data-pdf-format]) download natively; we only record the click.
 */
import { track, type PosterFormat } from '../lib/analytics';

const PNG_W = 2480;
const PNG_H = 3508;
const FILE_NAME = 'classroom-voice-level-chart.png';

const svg = document.querySelector<SVGSVGElement>('svg[data-poster]');
const downloadLink = document.querySelector<HTMLAnchorElement>('[data-poster-download]');
const printBtn = document.querySelector<HTMLButtonElement>('[data-poster-print]');
const status = document.querySelector<HTMLElement>('[data-poster-status]');

document.querySelectorAll<HTMLAnchorElement>('[data-pdf-format]').forEach((a) => {
	a.addEventListener('click', () => track('poster_download', { format: a.dataset.pdfFormat as PosterFormat }));
});

printBtn?.addEventListener('click', () => {
	track('poster_print');
	window.print();
});

/** Geist as a data URI, so the exported image uses the same font as the page. */
async function fontFaceCss(): Promise<string> {
	try {
		const res = await fetch('/fonts/GeistSans.woff2');
		if (!res.ok) return '';
		const bytes = new Uint8Array(await res.arrayBuffer());
		let bin = '';
		for (let i = 0; i < bytes.length; i += 0x8000) {
			bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
		}
		return `@font-face{font-family:Geist;src:url(data:font/woff2;base64,${btoa(bin)}) format("woff2");font-weight:100 900;}`;
	} catch {
		return ''; // falls back to Arial
	}
}

async function renderPng(source: SVGSVGElement): Promise<Blob> {
	const clone = source.cloneNode(true) as SVGSVGElement;
	clone.setAttribute('width', String(PNG_W));
	clone.setAttribute('height', String(PNG_H));
	const css = await fontFaceCss();
	if (css) {
		const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
		style.textContent = css;
		clone.insertBefore(style, clone.firstChild);
	}

	const markup = new XMLSerializer().serializeToString(clone);
	const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
	try {
		const img = new Image();
		img.decoding = 'async';
		img.src = url;
		await img.decode();

		const canvas = document.createElement('canvas');
		canvas.width = PNG_W;
		canvas.height = PNG_H;
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('no canvas');
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, PNG_W, PNG_H);
		ctx.drawImage(img, 0, 0, PNG_W, PNG_H);

		return await new Promise<Blob>((resolve, reject) =>
			canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no blob'))), 'image/png'),
		);
	} finally {
		URL.revokeObjectURL(url);
	}
}

let busy = false;

downloadLink?.addEventListener('click', async (e) => {
	if (!svg) return; // let the link download the static PNG
	e.preventDefault();
	if (busy) return;
	busy = true;
	const label = downloadLink.querySelector('[data-label]');
	const original = label?.textContent ?? '';
	if (label) label.textContent = 'Preparing…';
	downloadLink.setAttribute('aria-busy', 'true');
	if (status) status.textContent = '';

	try {
		const blob = await renderPng(svg);
		const href = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = href;
		a.download = FILE_NAME;
		document.body.append(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(href), 10_000);
		track('poster_download', { format: 'png' satisfies PosterFormat });
		if (status) status.textContent = 'Downloaded. Check your Downloads folder.';
	} catch {
		// Fall back to the ready-made PNG.
		if (status) status.textContent = 'Downloading the standard-size PNG instead.';
		window.location.href = downloadLink.href;
	} finally {
		if (label) label.textContent = original;
		downloadLink.removeAttribute('aria-busy');
		busy = false;
	}
});
