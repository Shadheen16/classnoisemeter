/**
 * Constellation: slow drifting stars that link into a network when the room
 * is quiet. As it gets louder the links break, the stars ease apart and dim.
 * Drift never speeds up and nothing flickers. No cartoons.
 */
import type { Scene, SceneState } from './types';
import { approach, clamp01, glowSprite, makeCanvas, seeded } from './util';

const STARS = 48;
const BUCKETS = 5;
const SKY = {
	dark: ['#0b0f24', '#171c3c'],
	light: ['#1d2352', '#3a3478'], // twilight: still dark enough for stars and white text
	darkP: ['#05071a', '#0e1230'],
	lightP: ['#141a45', '#2c2766'],
} as const;
const LINK = '#afa9ec';

interface Star {
	x: number;
	y: number;
	vx: number;
	vy: number;
	tw: number;
	size: number;
	px: number; // drawn position (CSS px), reused for links
	py: number;
}

export function createConstellation(): Scene {
	let canvas!: HTMLCanvasElement;
	let ctx!: CanvasRenderingContext2D;
	let w = 0;
	let h = 0;
	let dpr = 1;
	let sky: HTMLCanvasElement | null = null;
	let lookKey = '';
	let glow: HTMLCanvasElement | null = null;

	const rng = seeded(42);
	const stars: Star[] = Array.from({ length: STARS }, () => ({
		x: rng(),
		y: rng(),
		vx: (rng() - 0.5) * 0.012,
		vy: (rng() - 0.5) * 0.012,
		tw: rng() * Math.PI * 2,
		size: 0.7 + rng() * 0.7,
		px: 0,
		py: 0,
	}));
	const pairBucket = new Int8Array((STARS * (STARS - 1)) / 2);
	let scatter = 0;
	let dim = 0;
	let twClock = 0;

	function ensureLook(dark: boolean, projector: boolean) {
		const key = `${dark ? 'dark' : 'light'}${projector ? 'P' : ''}` as keyof typeof SKY;
		const k = `${key}|${w}x${h}`;
		if (k === lookKey) return;
		lookKey = k;
		const c = makeCanvas(w * dpr, h * dpr);
		const x = c.getContext('2d')!;
		x.scale(dpr, dpr);
		const g = x.createLinearGradient(0, 0, 0, h);
		g.addColorStop(0, SKY[key][0]);
		g.addColorStop(1, SKY[key][1]);
		x.fillStyle = g;
		x.fillRect(0, 0, w, h);
		// Two faint, still nebula glows for depth
		const m = Math.max(w, h);
		for (const [cx, cy, col] of [
			[0.22, 0.3, 'rgba(120,100,220,0.16)'],
			[0.8, 0.72, 'rgba(70,170,190,0.12)'],
		] as const) {
			const ng = x.createRadialGradient(w * cx, h * cy, 0, w * cx, h * cy, m * 0.45);
			ng.addColorStop(0, col);
			ng.addColorStop(1, 'rgba(0,0,0,0)');
			x.fillStyle = ng;
			x.fillRect(0, 0, w, h);
		}
		sky = c;
	}

	return {
		init(cv, c) {
			canvas = cv;
			ctx = c;
			glow = glowSprite(48, [238, 237, 254]);
		},
		resize(nw, nh) {
			w = nw;
			h = nh;
			dpr = canvas.width / Math.max(1, w);
			lookKey = '';
		},
		render(s: SceneState) {
			if (!w || !h) return;
			ensureLook(s.dark, s.projector);
			const md = s.dt * s.speed;

			// Scatter is movement (snaps with reduced motion); dimming is colour (always eased)
			const sTarget = s.zone === 'too-loud' ? 0.35 : s.zone === 'loud' ? 0.12 : 0;
			scatter = s.reducedMotion ? sTarget : approach(scatter, sTarget, md, 0.6);
			dim = approach(dim, s.tint, s.dt, 0.5);
			twClock += md;

			ctx.globalCompositeOperation = 'source-over';
			ctx.globalAlpha = 1;
			ctx.drawImage(sky!, 0, 0, w, h);

			// Drift (constant, slow) and place each star, pushed out from the centre when loud
			for (const p of stars) {
				p.x += p.vx * md;
				p.y += p.vy * md;
				if (p.x < 0 || p.x > 1) p.vx = -p.vx;
				if (p.y < 0 || p.y > 1) p.vy = -p.vy;
				p.px = (p.x + (p.x - 0.5) * scatter) * w;
				p.py = (p.y + (p.y - 0.5) * scatter) * h;
			}

			// Links: radius shrinks with the level, so the network breaks apart
			const m = Math.min(w, h);
			const linkR = m * 0.24 * (1 - clamp01((s.level - 0.3) / 0.5));
			if (linkR > 1) {
				let idx = 0;
				for (let i = 0; i < STARS; i++) {
					const a = stars[i];
					for (let j = i + 1; j < STARS; j++, idx++) {
						const b = stars[j];
						const dx = a.px - b.px;
						const dy = a.py - b.py;
						const d = Math.sqrt(dx * dx + dy * dy);
						pairBucket[idx] = d < linkR ? Math.min(BUCKETS - 1, Math.floor((1 - d / linkR) * BUCKETS)) : -1;
					}
				}
				ctx.strokeStyle = LINK;
				ctx.lineWidth = s.projector ? 1.8 : 1;
				const maxA = (s.projector ? 0.8 : 0.55) * (1 - dim * 0.6);
				for (let bk = 0; bk < BUCKETS; bk++) {
					ctx.beginPath();
					let any = false;
					idx = 0;
					for (let i = 0; i < STARS; i++) {
						for (let j = i + 1; j < STARS; j++, idx++) {
							if (pairBucket[idx] !== bk) continue;
							ctx.moveTo(stars[i].px, stars[i].py);
							ctx.lineTo(stars[j].px, stars[j].py);
							any = true;
						}
					}
					if (!any) continue;
					ctx.globalAlpha = ((bk + 1) / BUCKETS) * maxA;
					ctx.stroke();
				}
			}

			// Stars: soft glow sprites with a slow twinkle; dimmer when loud
			ctx.globalCompositeOperation = 'lighter';
			const base = (s.projector ? 1.35 : 1) * m * 0.024;
			for (const p of stars) {
				const tw = 0.7 + Math.sin(twClock * 1.1 + p.tw) * 0.2 * (1 - dim);
				ctx.globalAlpha = clamp01(tw * (1 - dim * 0.55));
				const r = base * p.size;
				ctx.drawImage(glow!, p.px - r, p.py - r, r * 2, r * 2);
			}
			ctx.globalCompositeOperation = 'source-over';
			ctx.globalAlpha = 1;
		},
		destroy() {
			sky = glow = null;
			lookKey = '';
		},
	};
}
