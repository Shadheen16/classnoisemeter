/** Small helpers shared by the canvas scenes. */

export type RGB = readonly [number, number, number];

/** Seeded PRNG (mulberry32) so layouts look the same on every visit and resize. */
export function seeded(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Frame-rate independent ease of `current` toward `target` with time constant `tau` (s). */
export function approach(current: number, target: number, dt: number, tau: number): number {
	if (dt <= 0) return current;
	return current + (target - current) * (1 - Math.exp(-dt / tau));
}

export function mixRgb(a: RGB, b: RGB, k: number): [number, number, number] {
	return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Colour at position k (0..1) along evenly spaced stops. */
export function rampRgb(stops: readonly RGB[], k: number): [number, number, number] {
	const x = clamp01(k) * (stops.length - 1);
	const i = Math.min(stops.length - 2, Math.floor(x));
	return mixRgb(stops[i], stops[i + 1], x - i);
}

export const rgba = (c: readonly number[], a: number) =>
	`rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a.toFixed(3)})`;

/**
 * A colour ramp turned into a table of ready-made CSS colour strings, so a frame
 * can pick a fill without building a new string.
 */
export class ColorTable {
	private readonly table: string[];
	constructor(
		stops: readonly RGB[],
		alpha = 1,
		private readonly steps = 64,
	) {
		this.table = Array.from({ length: steps + 1 }, (_, i) => rgba(rampRgb(stops, i / steps), alpha));
	}
	at(k: number): string {
		return this.table[Math.round(clamp01(k) * this.steps)];
	}
}

/** An offscreen canvas for pre-rendered sprites. */
export function makeCanvas(w: number, h: number): HTMLCanvasElement {
	const c = document.createElement('canvas');
	c.width = Math.max(1, Math.ceil(w));
	c.height = Math.max(1, Math.ceil(h));
	return c;
}

/** A soft round glow: colour at the centre fading to transparent. */
export function glowSprite(size: number, color: RGB, coreAlpha = 1): HTMLCanvasElement {
	const c = makeCanvas(size, size);
	const x = c.getContext('2d')!;
	const r = size / 2;
	const g = x.createRadialGradient(r, r, 0, r, r, r);
	g.addColorStop(0, rgba(color, coreAlpha));
	g.addColorStop(0.45, rgba(color, coreAlpha * 0.45));
	g.addColorStop(1, rgba(color, 0));
	x.fillStyle = g;
	x.fillRect(0, 0, size, size);
	return c;
}
