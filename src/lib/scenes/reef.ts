/**
 * Living reef: light rays, swaying kelp, rising bubbles, a sandy floor and an
 * original sea turtle seen from above. Quiet = the turtle swims a long straight
 * run, hovers briefly at the side, then makes a slow turn (alternating left and
 * right, a crossing figure-eight belt), blinks now and then, bubbles rise.
 * Getting loud = it stops and looks up.
 * Too loud = it pulls head and flippers into its shell and sinks, bubbles stop,
 * kelp slows and the water turns murky. When it's quiet again it slowly comes
 * back out (about 1.5 s). Nothing gets livelier as noise rises.
 */
import type { Scene, SceneState } from './types';
import { approach, makeCanvas, seeded } from './util';

/* ═══════ Colours ═══════ */
const WATER = {
	dark: ['#2a8fb8', '#0b3a57'],
	light: ['#5cc4e4', '#1b6f9c'],
	darkP: ['#1f8fc4', '#062f4a'],
	lightP: ['#3fb8e3', '#0d5a85'],
} as const;
const SAND = '#dcc893';
const SAND_SHADE = '#b9a26a';
const ROCK = '#5c707b';
const ROCK_LIGHT = '#7d939e';
const CORAL = '#ef8f7d';
const KELP = '#2f6b2a';
const KELP_LIGHT = '#5b9c3c';
const MURK = '#26302e';

const SHELL_RIM = '#d6a85c';
const SHELL_RIM_SEAM = '#a57636';
const SHELL_PLATE = '#7b5426';
const SHELL_VERT = '#906531';
const SHELL_SEAM = '#f1d79b';
const OUTLINE = 'rgba(14,28,36,0.85)';
const SKIN = '#9fc66a';
const SKIN_LIGHT = '#c4dd8f';
const SKIN_SPOT = '#6f9640';
const EYE = '#13222b';

/* ═══════ Turtle geometry (units; head points to +x; ~130 units long) ═══════ */
const SHELL_CX = -4;
const SHELL_RX = 54;
const SHELL_RY = 39;
const PLATE_RX = 43;
const PLATE_RY = 30;
/** Sprite box for the shell, in units. */
const SB = { x: -62, y: -44, w: 116, h: 88 };

const HEAD_D = 'M47 -9 C56 -14 70 -12 76 -4 C78 -2 78 2 76 4 C70 12 56 14 47 9 Z';
const FRONT_D = 'M4 2 C10 -8 8 -26 -2 -40 C-7 -47 -15 -48 -17 -42 C-18 -30 -12 -12 -6 0 Z';
const REAR_D = 'M3 0 C3 -9 -6 -19 -15 -19 C-21 -18 -20 -11 -16 -6 C-11 -1 -4 2 3 0 Z';
const TAIL_D = 'M-55 -3 L-68 0 L-55 3 Z';

const KELP_SEGS = 10;
const BUBBLES = 22;
const RAYS = 5;

interface Kelp {
	x: number; // 0..1 of width
	hgt: number; // 0..1 of height
	width: number; // 0..1 of min(w,h)
	phase: number;
	pts: Float32Array; // x,y pairs, reused every frame
}
interface Bubble {
	x: number;
	y: number;
	r: number;
	v: number;
	wob: number;
	alive: boolean;
	wait: number;
}

export function createReef(): Scene {
	let canvas!: HTMLCanvasElement;
	let ctx!: CanvasRenderingContext2D;
	let w = 0;
	let h = 0;
	let dpr = 1;
	let sc = 1; // turtle units → CSS px

	const rng = seeded(7);
	const kelp: Kelp[] = [0.05, 0.13, 0.21, 0.79, 0.88, 0.95].map((x, i) => ({
		x,
		hgt: 0.36 + rng() * 0.24,
		width: 0.018 + rng() * 0.01,
		phase: i * 1.3,
		pts: new Float32Array((KELP_SEGS + 1) * 2),
	}));
	const bubbles: Bubble[] = Array.from({ length: BUBBLES }, () => ({
		x: rng(),
		y: rng(),
		r: 0.004 + rng() * 0.008,
		v: 0.05 + rng() * 0.07,
		wob: rng() * 6,
		alive: true,
		wait: 0,
	}));

	let headPath!: Path2D;
	let frontPath!: Path2D;
	let rearPath!: Path2D;
	let tailPath!: Path2D;

	// Cached layers, rebuilt on resize or look change
	let floor: HTMLCanvasElement | null = null; // water + sand + rocks + coral
	let shell: HTMLCanvasElement | null = null;
	let rayGrad: CanvasGradient | null = null;
	let lookKey = '';

	// Motion state
	let clock = 0;
	// Path: seg 0..5 = legA, holdA, arc1, legB, holdB, arc2; segT = 0..1 within it
	let seg = 0;
	let segT = 0.3;
	let turnS = 0;
	// Smoothed follower of the path point (two-stage chase), smoothed heading, and
	// last frame's heading for the turn cue. snap = jump straight to the target.
	let fx1 = 0;
	let fy1 = 0;
	let fx2 = 0;
	let fy2 = 0;
	let hS = 0;
	let hPrev = 0;
	let snap = true;
	let paddle = 1;
	let flap = 0;
	let sway = 0;
	let rayPhase = 0;
	let retract = 0;
	let lookUp = 0;
	let murk = 0;
	let blinkAt = 3;

	function buildFloor(key: keyof typeof WATER) {
		const c = makeCanvas(w * dpr, h * dpr);
		const x = c.getContext('2d')!;
		x.scale(dpr, dpr);
		const g = x.createLinearGradient(0, 0, 0, h);
		g.addColorStop(0, WATER[key][0]);
		g.addColorStop(1, WATER[key][1]);
		x.fillStyle = g;
		x.fillRect(0, 0, w, h);

		// Sand bank
		x.fillStyle = SAND_SHADE;
		x.beginPath();
		x.ellipse(w / 2, h * 1.04, w * 0.78, h * 0.19, 0, 0, Math.PI * 2);
		x.fill();
		x.fillStyle = SAND;
		x.beginPath();
		x.ellipse(w / 2, h * 1.06, w * 0.74, h * 0.18, 0, 0, Math.PI * 2);
		x.fill();

		// Rocks and coral, seeded so they never move between visits
		const r = seeded(21);
		const m = Math.min(w, h);
		for (let i = 0; i < 5; i++) {
			const rx = w * (0.08 + r() * 0.84);
			const ry = h * (0.9 + r() * 0.05);
			const s = m * (0.025 + r() * 0.03);
			x.fillStyle = ROCK;
			x.beginPath();
			x.ellipse(rx, ry, s * 1.4, s, 0, 0, Math.PI * 2);
			x.fill();
			x.fillStyle = ROCK_LIGHT;
			x.beginPath();
			x.ellipse(rx - s * 0.35, ry - s * 0.35, s * 0.6, s * 0.35, -0.3, 0, Math.PI * 2);
			x.fill();
		}
		x.strokeStyle = CORAL;
		x.lineCap = 'round';
		for (const cx of [0.3, 0.68]) {
			const bx = w * cx;
			const by = h * 0.93;
			const s = m * 0.07;
			x.lineWidth = Math.max(2, s * 0.14);
			x.beginPath();
			for (let k = -2; k <= 2; k++) {
				const a = -Math.PI / 2 + k * 0.38;
				const ex = bx + Math.cos(a) * s;
				const ey = by + Math.sin(a) * s;
				x.moveTo(bx, by);
				x.quadraticCurveTo(bx + Math.cos(a) * s * 0.5 - k * 2, by + Math.sin(a) * s * 0.6, ex, ey);
				x.moveTo(ex, ey);
				x.lineTo(ex + Math.cos(a - 0.5) * s * 0.3, ey + Math.sin(a - 0.5) * s * 0.3);
			}
			x.stroke();
		}
		return c;
	}

	function buildShell(projector: boolean) {
		const f = sc * dpr;
		const c = makeCanvas(SB.w * f, SB.h * f);
		const x = c.getContext('2d')!;
		x.scale(f, f);
		x.translate(-SB.x, -SB.y);
		x.lineJoin = 'round';
		x.lineCap = 'round';

		// Lighter rim (marginal scutes)
		x.beginPath();
		x.ellipse(SHELL_CX, 0, SHELL_RX, SHELL_RY, 0, 0, Math.PI * 2);
		x.fillStyle = SHELL_RIM;
		x.fill();
		x.strokeStyle = SHELL_RIM_SEAM;
		x.lineWidth = 1.6;
		x.beginPath();
		for (let k = 0; k < 24; k++) {
			const a = (k / 24) * Math.PI * 2;
			x.moveTo(SHELL_CX + Math.cos(a) * PLATE_RX, Math.sin(a) * PLATE_RY);
			x.lineTo(SHELL_CX + Math.cos(a) * SHELL_RX, Math.sin(a) * SHELL_RY);
		}
		x.stroke();

		// Darker centre plates
		x.beginPath();
		x.ellipse(SHELL_CX, 0, PLATE_RX, PLATE_RY, 0, 0, Math.PI * 2);
		x.fillStyle = SHELL_PLATE;
		x.fill();

		// Vertebral scutes down the middle (hexagons), a shade lighter
		const hex = new Path2D();
		for (let k = 0; k < 5; k++) {
			const cx = -32 + k * 14.5;
			hex.moveTo(cx - 7.25, 0);
			hex.lineTo(cx - 3.6, -9);
			hex.lineTo(cx + 3.6, -9);
			hex.lineTo(cx + 7.25, 0);
			hex.lineTo(cx + 3.6, 9);
			hex.lineTo(cx - 3.6, 9);
			hex.closePath();
		}
		x.fillStyle = SHELL_VERT;
		x.fill(hex);

		// Costal seams: from the vertebral joins out to the plate edge, fanning out
		x.strokeStyle = SHELL_SEAM;
		x.lineWidth = 1.7;
		x.beginPath();
		for (let k = 0; k < 4; k++) {
			const jx = -32 + k * 14.5 + 7.25;
			const ex = SHELL_CX + (jx - SHELL_CX) * 1.3;
			const t = Math.min(0.98, Math.abs(ex - SHELL_CX) / PLATE_RX);
			const ey = PLATE_RY * Math.sqrt(1 - t * t);
			x.moveTo(jx, -4.5);
			x.lineTo(ex, -ey);
			x.moveTo(jx, 4.5);
			x.lineTo(ex, ey);
		}
		x.stroke();
		x.stroke(hex);
		x.beginPath();
		x.ellipse(SHELL_CX, 0, PLATE_RX, PLATE_RY, 0, 0, Math.PI * 2);
		x.stroke();

		// Soft gloss
		const gl = x.createRadialGradient(-14, -16, 0, -14, -16, 34);
		gl.addColorStop(0, 'rgba(255,255,255,0.22)');
		gl.addColorStop(1, 'rgba(255,255,255,0)');
		x.fillStyle = gl;
		x.beginPath();
		x.ellipse(SHELL_CX, 0, SHELL_RX, SHELL_RY, 0, 0, Math.PI * 2);
		x.fill();

		// Soft outline
		x.strokeStyle = OUTLINE;
		x.lineWidth = projector ? 4.5 : 3;
		x.stroke();
		return c;
	}

	function ensureLook(dark: boolean, projector: boolean) {
		const key = `${dark ? 'dark' : 'light'}${projector ? 'P' : ''}` as keyof typeof WATER;
		const k = `${key}|${w}x${h}`;
		if (k === lookKey) return;
		lookKey = k;
		floor = buildFloor(key);
		shell = buildShell(projector);
		rayGrad = ctx.createLinearGradient(0, 0, 0, h * 0.9);
		rayGrad.addColorStop(0, '#ffffff');
		rayGrad.addColorStop(1, 'rgba(255,255,255,0)');
	}

	function limb(path: Path2D, ax: number, ay: number, angle: number, scale: number, lw: number) {
		ctx.save();
		ctx.translate(ax, ay);
		ctx.rotate(angle);
		ctx.scale(scale, scale);
		ctx.lineWidth = lw / Math.max(0.2, scale);
		ctx.fill(path);
		ctx.stroke(path);
		ctx.restore();
	}

	function drawTurtle(tx: number, ty: number, heading: number, turn: number, blink: number, projector: boolean) {
		ctx.save();
		ctx.translate(tx, ty);
		ctx.rotate(heading);
		ctx.scale(sc, sc);
		ctx.fillStyle = SKIN;
		ctx.strokeStyle = OUTLINE;
		ctx.lineJoin = 'round';
		const lw = projector ? 3.6 : 2.4;

		const out = 1 - retract;
		const stroke = Math.sin(flap) * 0.55 * out;
		const limbScale = 1 - retract * 0.85;
		const tuck = retract * 6;
		// -1..1, positive = turning toward local +y; fades as it pulls in
		const bend = turn * out;

		// Rear flippers and tail (under the shell)
		for (const side of [-1, 1]) {
			ctx.save();
			ctx.scale(1, side);
			limb(rearPath, -40 + tuck, -25 + tuck, Math.sin(flap + 1) * 0.2 * out, limbScale, lw);
			ctx.restore();
		}
		limb(tailPath, tuck * 1.5, 0, 0, 1 - retract * 0.9, lw);

		// Front flippers paddle together; the outer one strokes wider in a turn
		for (const side of [-1, 1]) {
			ctx.save();
			ctx.scale(1, side);
			limb(frontPath, 24 - tuck, -28 + tuck, stroke * (1 + side * bend * 0.3) - 0.1, limbScale, lw);
			ctx.restore();
		}

		// Head: leans into turns, looks up when getting loud, hides when too loud
		ctx.save();
		ctx.translate(47, 0);
		ctx.rotate(bend * 0.2 - 0.35 * lookUp * out);
		ctx.translate(-47 - retract * 26, 0);
		const hs = 1 - retract * 0.45;
		ctx.translate(47 * (1 - hs), 0);
		ctx.scale(hs, hs);
		ctx.lineWidth = lw;
		ctx.fill(headPath);
		ctx.stroke(headPath);
		ctx.fillStyle = SKIN_LIGHT;
		ctx.beginPath();
		ctx.ellipse(61, 0, 7.5, 5, 0, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = SKIN_SPOT;
		ctx.beginPath();
		ctx.ellipse(54, -5, 2.2, 1.6, 0, 0, Math.PI * 2);
		ctx.ellipse(54, 5, 2.2, 1.6, 0, 0, Math.PI * 2);
		ctx.fill();
		// Eyes, with a blink (the lid closes to a line)
		const open = 1 - blink * 0.88;
		ctx.fillStyle = EYE;
		ctx.beginPath();
		ctx.ellipse(67, -7, 2.8, 2.8 * open, 0, 0, Math.PI * 2);
		ctx.ellipse(67, 7, 2.8, 2.8 * open, 0, 0, Math.PI * 2);
		ctx.fill();
		if (open > 0.6) {
			ctx.fillStyle = '#ffffff';
			ctx.beginPath();
			ctx.arc(67.9, -7.9, 0.9, 0, Math.PI * 2);
			ctx.arc(67.9, 6.1, 0.9, 0, Math.PI * 2);
			ctx.fill();
		}
		ctx.restore();

		// Shell on top hides whatever has been pulled in
		ctx.drawImage(shell!, SB.x, SB.y, SB.w, SB.h);
		ctx.restore();
	}

	return {
		init(cv, c) {
			canvas = cv;
			ctx = c;
			headPath = new Path2D(HEAD_D);
			frontPath = new Path2D(FRONT_D);
			rearPath = new Path2D(REAR_D);
			tailPath = new Path2D(TAIL_D);
		},
		resize(nw, nh) {
			w = nw;
			h = nh;
			dpr = canvas.width / Math.max(1, w);
			sc = Math.min(w * 0.24, h * 0.34) / 135;
			lookKey = '';
			snap = true;
		},
		render(s: SceneState) {
			if (!w || !h) return;
			ensureLook(s.dark, s.projector);
			const md = s.dt * s.speed;
			const still = s.reducedMotion;

			// Motion easing (snaps when motion is off); colour easing always runs
			const rTarget = s.zone === 'too-loud' ? 1 : 0;
			const lTarget = s.zone === 'loud' ? 1 : 0;
			if (still) {
				retract = rTarget;
				lookUp = lTarget;
			} else {
				// In ~0.8 s, back out over ~1.5 s
				retract = approach(retract, rTarget, md, rTarget > retract ? 0.27 : 0.5);
				lookUp = approach(lookUp, lTarget, md, 0.4);
			}
			murk = approach(murk, s.zone === 'too-loud' ? 1 : s.zone === 'loud' ? 0.2 : 0, s.dt, 0.5);

			clock += md;
			const busy = 1 - Math.max(retract, lookUp * 0.85);
			if (still) flap += md * 1.6 * busy;
			sway += md * 0.8 * (1 - retract * 0.7);
			rayPhase += md * 0.3;

			ctx.globalCompositeOperation = 'source-over';
			ctx.globalAlpha = 1;
			ctx.drawImage(floor!, 0, 0, w, h);

			// Light rays
			ctx.globalCompositeOperation = 'lighter';
			ctx.globalAlpha = (s.dark ? 0.07 : 0.09) * (1 - murk * 0.85);
			ctx.fillStyle = rayGrad!;
			ctx.beginPath();
			for (let i = 0; i < RAYS; i++) {
				const ox = w * (0.12 + i * 0.19) + Math.sin(rayPhase + i) * w * 0.02;
				const spread = w * 0.04 + Math.sin(rayPhase * 1.3 + i) * w * 0.012;
				ctx.moveTo(ox - w * 0.012, 0);
				ctx.lineTo(ox + w * 0.014, 0);
				ctx.lineTo(ox + spread + w * 0.03, h * 0.9);
				ctx.lineTo(ox - spread * 0.2, h * 0.9);
				ctx.closePath();
			}
			ctx.fill();
			ctx.globalCompositeOperation = 'source-over';
			ctx.globalAlpha = 1;

			// Kelp: tapering ribbons that sway more toward the tip
			const m = Math.min(w, h);
			const amp = h * 0.035 * (1 - retract * 0.6);
			for (const k of kelp) {
				const bx = k.x * w;
				const len = k.hgt * h;
				const p = k.pts;
				for (let j = 0; j <= KELP_SEGS; j++) {
					const f = j / KELP_SEGS;
					p[j * 2] = bx + Math.sin(sway + k.phase + j * 0.35) * amp * f * Math.sqrt(f);
					p[j * 2 + 1] = h * 0.97 - len * f;
				}
				const bw = k.width * m;
				ctx.beginPath();
				ctx.moveTo(p[0] - bw, p[1]);
				for (let j = 1; j <= KELP_SEGS; j++) ctx.lineTo(p[j * 2] - bw * (1 - (j / KELP_SEGS) * 0.8), p[j * 2 + 1]);
				for (let j = KELP_SEGS; j >= 0; j--) ctx.lineTo(p[j * 2] + bw * (1 - (j / KELP_SEGS) * 0.8), p[j * 2 + 1]);
				ctx.closePath();
				ctx.fillStyle = KELP;
				ctx.fill();
				ctx.beginPath();
				ctx.moveTo(p[0], p[1]);
				for (let j = 1; j < KELP_SEGS; j++) ctx.lineTo(p[j * 2], p[j * 2 + 1]);
				ctx.lineWidth = Math.max(1.5, bw * 0.35);
				ctx.strokeStyle = KELP_LIGHT;
				ctx.stroke();
			}

			// Bubbles: rise while it's calm; when too loud no new ones start
			const calm = retract < 0.3;
			ctx.beginPath();
			for (const b of bubbles) {
				if (b.alive) {
					b.y -= b.v * md;
					if (b.y < -0.03) {
						b.alive = false;
						b.wait = rng() * 2.5;
					}
				} else if (calm) {
					b.wait -= md;
					if (b.wait <= 0) {
						b.alive = true;
						b.y = 0.92 + rng() * 0.06;
						b.x = 0.05 + rng() * 0.9;
					}
				}
				if (!b.alive) continue;
				const r = b.r * m;
				const bxp = b.x * w + Math.sin(clock * 1.4 + b.wob) * m * 0.006;
				const byp = b.y * h;
				ctx.moveTo(bxp + r, byp);
				ctx.arc(bxp, byp, r, 0, Math.PI * 2);
			}
			ctx.strokeStyle = '#ffffff';
			ctx.globalAlpha = 0.65 * (1 - murk * 0.7);
			ctx.lineWidth = s.projector ? 2.2 : 1.4;
			ctx.stroke();
			ctx.globalAlpha = 1;

			// Turtle: long straight run, a short hover, then a slow turn (about 30 s a loop).
			// Stops and holds its heading when loud, sinks when too loud.
			const tcx = w / 2;
			const tcy = h * 0.52;
			const D = w * 0.22;
			const R = Math.min(h * 0.16, D * 0.55);
			const th = Math.asin(R / D);
			const half = Math.sqrt(D * D - R * R); // half the leg length
			const sweep = Math.PI + 2 * th;
			const cth = Math.cos(th);
			const sth = Math.sin(th);
			let tx = tcx;
			let ty = tcy;
			let heading = 0;
			const v = w * 0.085;
			let speedF = 1;
			if (!still) {
				const dtE = md * busy;
				const ss = (x: number) => x * x * (3 - 2 * x);
				let advance: number;
				if (seg === 0 || seg === 3) {
					// Leg: full speed, then eases down to 0.12 for the hover
					speedF = segT < 0.7 ? 1 : 1 - 0.88 * ss((segT - 0.7) / 0.3);
					advance = (v * speedF * dtE) / (2 * half);
				} else if (seg === 1 || seg === 4) {
					advance = dtE / 1.5;
				} else {
					// Arc: starts at 0.12, eases up to 0.8, holds, then eases back to 1.0
					// over the last 25% to match the start of the next leg
					speedF =
						segT < 0.35
							? 0.12 + 0.68 * ss(segT / 0.35)
							: segT < 0.75
								? 0.8
								: 0.8 + 0.2 * ss((segT - 0.75) / 0.25);
					advance = (v * speedF * dtE) / (R * sweep);
				}
				segT += advance;
				if (segT >= 1) {
					seg = (seg + 1) % 6;
					segT = 0;
				}
				const t = segT;
				if (seg === 0 || seg === 1) {
					// Leg A: top-left to bottom-right, heading +th
					const k = seg === 0 ? t : 1;
					tx = tcx + (k * 2 - 1) * half * cth;
					ty = tcy + (k * 2 - 1) * half * sth;
					heading = th;
					if (seg === 1) ty += 3 * Math.sin(Math.PI * t) ** 2;
				} else if (seg === 2) {
					const phi = Math.PI / 2 + th - sweep * t;
					tx = tcx + D + R * Math.cos(phi);
					ty = tcy + R * Math.sin(phi);
					heading = phi - Math.PI / 2;
				} else if (seg === 3 || seg === 4) {
					// Leg B: top-right to bottom-left, heading PI - th
					const k = seg === 3 ? t : 1;
					tx = tcx + (1 - k * 2) * half * cth;
					ty = tcy + (k * 2 - 1) * half * sth;
					heading = Math.PI - th;
					if (seg === 4) ty += 3 * Math.sin(Math.PI * t) ** 2;
				} else {
					const phi = Math.PI / 2 - th + sweep * t;
					tx = tcx - D + R * Math.cos(phi);
					ty = tcy + R * Math.sin(phi);
					heading = phi + Math.PI / 2;
				}
				paddle = approach(paddle, Math.max(0.35, speedF), md, 0.3);
				flap += md * 1.6 * busy * paddle;
			}
			// Draw a smoothed follower of the path point, not the exact point. Uses md
			// (not md * busy) so it glides to a stop when it gets loud.
			const shortest = (a: number) => {
				const tau = Math.PI * 2;
				let r = a % tau;
				if (r > Math.PI) r -= tau;
				else if (r <= -Math.PI) r += tau;
				return r;
			};
			if (snap || still) {
				fx1 = fx2 = tx;
				fy1 = fy2 = ty;
				hS = heading;
				turnS = 0;
			} else {
				fx1 = approach(fx1, tx, md, 0.25);
				fy1 = approach(fy1, ty, md, 0.25);
				fx2 = approach(fx2, fx1, md, 0.25);
				fy2 = approach(fy2, fy1, md, 0.25);
				hS += shortest(heading - hS) * (1 - Math.exp(-md / 0.45));
				// Turn cue from the real rotation rate, normalised to the arc's rate
				let turnTarget = 0;
				if (md > 0) {
					const rate = shortest(hS - hPrev) / md;
					turnTarget = Math.max(-1, Math.min(1, rate / ((v * 0.8) / R)));
				}
				turnS = approach(turnS, turnTarget, md, 0.3);
			}
			hPrev = hS;
			snap = false;
			const turn = still ? 0 : turnS;
			// Sink offset and bottom clamp apply to the smoothed position
			let dy = fy2 + retract * h * 0.17;
			// Keep the sunk turtle fully on screen
			dy = Math.min(dy, h - 70 * sc - h * 0.03);
			let blink = 0;
			if (clock >= blinkAt) {
				const bt = (clock - blinkAt) / 0.16;
				if (bt >= 1) blinkAt = clock + 4 + rng() * 3;
				else blink = 1 - Math.abs(bt * 2 - 1);
			}
			drawTurtle(fx2, dy, hS, turn, blink, s.projector);

			// Murky water when too loud (eased over more than 1 s)
			if (murk > 0.005) {
				ctx.globalAlpha = murk * 0.5;
				ctx.fillStyle = MURK;
				ctx.fillRect(0, 0, w, h);
				ctx.globalAlpha = 1;
			}
		},
		destroy() {
			floor = shell = null;
			rayGrad = null;
			lookKey = '';
		},
	};
}
