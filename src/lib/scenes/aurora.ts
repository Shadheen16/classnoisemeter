/**
 * Aurora: soft colour clouds drifting behind a liquid surface whose height
 * follows the noise level. Quiet = wide, colourful, slowly wandering clouds and
 * a low, gently moving liquid. Louder = the clouds pull in, shrink, lose colour
 * and drift more slowly, while the liquid rises and goes still.
 * Nothing gets faster, brighter or busier as noise rises.
 */
import type { Scene, SceneState } from './types';
import { clamp01, ColorTable, glowSprite, type RGB } from './util';

interface Palette {
	bg: [string, string];
	hues: [RGB, RGB, RGB]; // quiet, getting loud, too loud
	slate: RGB;
	accent: RGB;
}

const DARK: Palette = {
	bg: ['#0c1a22', '#132833'],
	hues: [
		[93, 202, 165],
		[239, 159, 39],
		[240, 140, 115],
	],
	slate: [104, 118, 132],
	accent: [120, 170, 232],
};
const LIGHT: Palette = {
	bg: ['#eaf4f1', '#d7e9e6'],
	hues: [
		[38, 166, 124],
		[222, 138, 22],
		[226, 104, 82],
	],
	slate: [150, 160, 170],
	accent: [86, 146, 222],
};

/** Normalised positions/sizes; phases advance with scene time. */
const BLOBS = [
	{ p: 0, r: 0.42, accent: false },
	{ p: 1.7, r: 0.48, accent: true },
	{ p: 3.4, r: 0.54, accent: false },
	{ p: 5.1, r: 0.6, accent: true },
];
const SPRITE = 160;
const NO_DASH: number[] = [];

export function createAurora(): Scene {
	let ctx!: CanvasRenderingContext2D;
	let w = 0;
	let h = 0;
	let dash: number[] = [10, 8];
	let bg: CanvasGradient | null = null;
	let bgKey = '';
	let spriteKey = '';
	let sprites: HTMLCanvasElement[] = []; // 3 hues, slate, accent
	let phase = 0;
	let wavePhase = 0;

	// Liquid colours, one table per look (built once).
	const liquid = {
		dark: { front: new ColorTable(DARK.hues, 0.55), back: new ColorTable(DARK.hues, 0.28) },
		light: { front: new ColorTable(LIGHT.hues, 0.62), back: new ColorTable(LIGHT.hues, 0.3) },
		darkP: { front: new ColorTable(DARK.hues, 0.8), back: new ColorTable(DARK.hues, 0.4) },
		lightP: { front: new ColorTable(LIGHT.hues, 0.85), back: new ColorTable(LIGHT.hues, 0.42) },
	};

	function ensureLook(dark: boolean, projector: boolean) {
		const pal = dark ? DARK : LIGHT;
		const sk = dark ? 'd' : 'l';
		if (sk !== spriteKey) {
			spriteKey = sk;
			sprites = [...pal.hues, pal.slate, pal.accent].map((c) => glowSprite(SPRITE, c));
		}
		const bk = `${sk}${projector ? 'p' : ''}${w}x${h}`;
		if (bk !== bgKey) {
			bgKey = bk;
			bg = ctx.createLinearGradient(0, 0, 0, h);
			bg.addColorStop(0, projector && dark ? '#071117' : pal.bg[0]);
			bg.addColorStop(1, projector && dark ? '#0d1d26' : pal.bg[1]);
		}
	}

	function blob(spr: HTMLCanvasElement, cx: number, cy: number, r: number, a: number) {
		if (a < 0.01) return;
		ctx.globalAlpha = a;
		ctx.drawImage(spr, cx - r, cy - r, r * 2, r * 2);
	}

	/** The liquid's top edge: two slow sine waves, flattened as it gets louder. */
	function surface(top: number, amp: number, k1: number, k2: number, ph: number) {
		const step = Math.max(6, w / 160);
		ctx.moveTo(0, top + Math.sin(ph) * amp);
		for (let x = step; x < w + step; x += step) {
			ctx.lineTo(x, top + Math.sin(x * k1 + ph) * amp + Math.sin(x * k2 - ph * 0.7) * amp * 0.4);
		}
	}

	return {
		init(_canvas, c) {
			ctx = c;
		},
		resize(nw, nh) {
			w = nw;
			h = nh;
			const d = Math.max(6, Math.min(w, h) / 45);
			dash = [d, d * 0.8];
			bgKey = '';
		},
		render(s: SceneState) {
			if (!w || !h) return;
			ensureLook(s.dark, s.projector);
			const lv = s.level;
			const tint = s.tint;

			ctx.globalCompositeOperation = 'source-over';
			ctx.globalAlpha = 1;
			ctx.fillStyle = bg!;
			ctx.fillRect(0, 0, w, h);

			// ── Clouds ── slower, smaller and greyer as it gets louder
			const md = s.dt * s.speed;
			phase += md * 0.22 * (1 - lv * 0.6);
			const drain = clamp01((tint - 0.35) / 0.65) * 0.65;
			const hx = tint * 2;
			const hi = Math.min(1, Math.floor(hx));
			const hf = hx - hi;
			const base = Math.max(w, h * 1.2);
			const alpha = (s.dark ? 0.55 : 0.42) * (s.projector ? 1.25 : 1) * (1 - lv * 0.35);
			ctx.globalCompositeOperation = s.dark ? 'lighter' : 'source-over';
			for (const b of BLOBS) {
				const cx = w / 2 + Math.cos(phase * 0.6 + b.p) * w * (0.36 - lv * 0.22);
				const cy = h * 0.4 + Math.sin(phase * 0.8 + b.p * 1.3) * h * (0.26 - lv * 0.14);
				const r = base * b.r * 0.5 * (1 - lv * 0.4);
				const accentW = b.accent ? 0.45 * (1 - lv) : 0;
				const hueW = (1 - accentW) * (1 - drain) * alpha;
				blob(sprites[hi], cx, cy, r, hueW * (1 - hf));
				blob(sprites[hi + 1], cx, cy, r, hueW * hf);
				blob(sprites[3], cx, cy, r, (1 - accentW) * drain * alpha);
				blob(sprites[4], cx, cy, r, accentW * alpha);
			}
			ctx.globalCompositeOperation = 'source-over';
			ctx.globalAlpha = 1;

			// ── Liquid ── height follows the level; waves calm down as it rises
			wavePhase += md * 1.2 * (1 - lv * 0.5);
			const top = h - h * (0.15 + lv * 0.6);
			const amp = (2 + h * 0.012) * (1 - lv * 0.6);
			const k1 = 9 / w;
			const k2 = 21 / w;
			const look = liquid[`${s.dark ? 'dark' : 'light'}${s.projector ? 'P' : ''}` as keyof typeof liquid];

			ctx.beginPath();
			surface(top + amp * 1.5, amp * 1.2, k1 * 0.8, k2 * 0.9, wavePhase * 0.8 + 1.7);
			ctx.lineTo(w, h);
			ctx.lineTo(0, h);
			ctx.closePath();
			ctx.fillStyle = look.back.at(tint);
			ctx.fill();

			ctx.beginPath();
			surface(top, amp, k1, k2, wavePhase);
			ctx.lineTo(w, h);
			ctx.lineTo(0, h);
			ctx.closePath();
			ctx.fillStyle = look.front.at(tint);
			ctx.fill();

			ctx.beginPath();
			surface(top, amp, k1, k2, wavePhase);
			ctx.lineWidth = Math.max(1.5, h / 300) * (s.projector ? 1.6 : 1);
			ctx.strokeStyle = s.dark ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.7)';
			ctx.stroke();

			// ── Limit line ── the liquid touches it exactly at the voice-level limit
			const limitY = h - h * (0.15 + 0.75 * 0.6);
			ctx.setLineDash(dash);
			ctx.lineWidth = Math.max(1.5, h / 260) * (s.projector ? 1.6 : 1);
			ctx.strokeStyle = s.dark ? '#ffffff' : '#0f172a';
			ctx.globalAlpha = s.dark ? (s.projector ? 0.7 : 0.38) : s.projector ? 0.65 : 0.32;
			ctx.beginPath();
			ctx.moveTo(0, limitY);
			ctx.lineTo(w, limitY);
			ctx.stroke();
			ctx.setLineDash(NO_DASH);
			ctx.globalAlpha = 1;
		},
		destroy() {
			sprites = [];
			bg = null;
			bgKey = spriteKey = '';
		},
	};
}
