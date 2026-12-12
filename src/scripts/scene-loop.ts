/**
 * The one animation loop for the canvas scenes (src/lib/scenes/).
 * - One shared canvas, one requestAnimationFrame, capped at 30 fps.
 * - devicePixelRatio capped at 2 (and a pixel budget for very large screens).
 * - Stops when the tab is hidden, the stage is off screen, an overlay covers it,
 *   the meter is paused, or the current scene isn't a canvas scene.
 * - Reduced motion: no rAF at all; a still frame that re-renders at most twice
 *   a second, and only when its colour or level has changed.
 * The meter tells it the phase, zone and level; it never reads the mic itself.
 */
import type { SceneId } from '../lib/meter-settings';
import { CANVAS_SCENES, type Scene, type SceneState } from '../lib/scenes';
import { approach } from '../lib/scenes/util';
import type { MeterState } from '../lib/voice-levels';

export type LoopMode = 'idle' | 'live' | 'frozen';

const FRAME_MS = 1000 / 30;
const STILL_MS = 500;
const MAX_DPR = 2;
const MAX_PIXELS = 4_200_000;
const IDLE_SPEED = 0.35;
/** Level eases toward its target over about 1 s, so a cough never twitches the scene. */
const LEVEL_TAU = 0.45;
/** Zone colour settles over well over 1 s (no flashing). */
const TINT_TAU = 0.45;
const ZONE_TINT: Record<MeterState, number> = { quiet: 0, loud: 0.5, 'too-loud': 1 };

/** DEV only: how many loops are running (should never exceed 1). */
let runningLoops = 0;

export class SceneLoop {
	private readonly ctx: CanvasRenderingContext2D;
	private scene: Scene | null = null;
	private sceneId: SceneId | null = null;
	private raf = 0;
	private stillTimer = 0;
	private last = 0;
	private w = 0;
	private h = 0;

	private mode: LoopMode = 'idle';
	private ready = false;
	private covered = false;
	private onScreen = true;
	private reduced: boolean;
	private levelTarget = 0;
	private zone: MeterState = 'quiet';
	private drawn = { level: -1, tint: -1, key: '' };
	private readonly state: SceneState = {
		level: 0,
		zone: 'quiet',
		tint: 0,
		t: 0,
		dt: 0,
		speed: 1,
		reducedMotion: false,
		dark: false,
		projector: false,
	};

	/** DEV only: average render time in ms. */
	renderMs = 0;

	constructor(
		private readonly stage: HTMLElement,
		private readonly canvas: HTMLCanvasElement,
	) {
		this.ctx = canvas.getContext('2d', { alpha: false })!;
		const mq = matchMedia('(prefers-reduced-motion: reduce)');
		this.reduced = mq.matches;
		mq.addEventListener('change', () => {
			this.reduced = mq.matches;
			this.sync();
		});

		const html = document.documentElement;
		this.state.dark = html.classList.contains('dark');
		new MutationObserver(() => {
			const dark = html.classList.contains('dark');
			if (dark === this.state.dark) return;
			this.state.dark = dark;
			this.redraw();
		}).observe(html, { attributes: true, attributeFilter: ['class'] });

		new ResizeObserver(() => this.resize()).observe(stage);
		new IntersectionObserver((entries) => {
			this.onScreen = entries[entries.length - 1].isIntersecting;
			this.sync();
		}).observe(stage);
		document.addEventListener('visibilitychange', () => this.sync());

		// Start the idle animation once the page has settled (protects load performance).
		const go = () => {
			this.ready = true;
			this.resize();
		};
		const idle = () => ('requestIdleCallback' in window ? requestIdleCallback(go, { timeout: 1500 }) : setTimeout(go, 200));
		if (document.readyState === 'complete') idle();
		else addEventListener('load', idle, { once: true });
	}

	/* ═══════ Inputs from the meter ═══════ */
	setScene(id: SceneId) {
		if (id === this.sceneId) return;
		this.sceneId = id;
		this.scene?.destroy();
		const make = CANVAS_SCENES[id];
		this.scene = make ? make() : null;
		this.canvas.hidden = !this.scene;
		if (this.scene) {
			this.scene.init(this.canvas, this.ctx);
			if (this.w) this.scene.resize(this.w, this.h);
			this.redraw();
		}
		this.sync();
	}

	setMode(mode: LoopMode) {
		this.mode = mode;
		if (mode === 'live') this.ready = true;
		this.sync();
	}

	setZone(zone: MeterState) {
		this.zone = zone;
	}

	setLevelTarget(level: number) {
		this.levelTarget = level;
	}

	setProjector(on: boolean) {
		if (on === this.state.projector) return;
		this.state.projector = on;
		this.redraw();
	}

	/** True while a full-cover overlay (the goal celebration) hides the stage. */
	setCovered(on: boolean) {
		this.covered = on;
		this.sync();
	}

	/* ═══════ Loop control ═══════ */
	private canDraw() {
		return this.ready && !!this.scene && this.w > 0 && document.visibilityState === 'visible' && this.onScreen;
	}

	private sync() {
		const active = this.canDraw() && !this.covered && this.mode !== 'frozen';
		const animate = active && !this.reduced;
		const still = active && this.reduced;

		if (animate && !this.raf) {
			this.last = performance.now();
			this.raf = requestAnimationFrame(this.tick);
			if (import.meta.env.DEV) runningLoops++;
		} else if (!animate && this.raf) {
			cancelAnimationFrame(this.raf);
			this.raf = 0;
			if (import.meta.env.DEV) runningLoops--;
		}

		if (still && !this.stillTimer) {
			this.last = performance.now();
			this.stillTimer = window.setInterval(this.stillTick, STILL_MS);
			this.redraw();
		} else if (!still && this.stillTimer) {
			clearInterval(this.stillTimer);
			this.stillTimer = 0;
		}
	}

	private readonly tick = (now: number) => {
		this.raf = requestAnimationFrame(this.tick);
		const elapsed = now - this.last;
		if (elapsed < FRAME_MS - 2) return;
		this.last = now;
		this.frame(Math.min(0.1, elapsed / 1000));
	};

	private readonly stillTick = () => {
		const now = performance.now();
		const dt = Math.min(0.5, (now - this.last) / 1000);
		this.last = now;
		this.ease(dt);
		const s = this.state;
		const key = `${s.zone}${s.dark}${s.projector}`;
		const d = this.drawn;
		if (Math.abs(s.level - d.level) < 0.004 && Math.abs(s.tint - d.tint) < 0.004 && key === d.key) return;
		this.render(dt);
	};

	/** Draw one frame now without advancing motion (after resize, scene or look change). */
	private redraw() {
		if (!this.scene || !this.w || !this.ready) return;
		this.render(0);
	}

	private ease(dt: number) {
		const s = this.state;
		const idle = this.mode === 'idle';
		s.level = approach(s.level, idle ? 0 : this.levelTarget, dt, LEVEL_TAU);
		s.zone = idle ? 'quiet' : this.zone;
		s.tint = approach(s.tint, ZONE_TINT[s.zone], dt, TINT_TAU);
	}

	private frame(dt: number) {
		this.ease(dt);
		this.render(dt);
	}

	private render(dt: number) {
		const s = this.state;
		s.dt = dt;
		s.reducedMotion = this.reduced;
		s.speed = this.reduced ? 0 : this.mode === 'idle' ? IDLE_SPEED : 1;
		s.t += dt * s.speed;
		const t0 = import.meta.env.DEV ? performance.now() : 0;
		this.scene!.render(s);
		if (import.meta.env.DEV) this.renderMs = this.renderMs * 0.9 + (performance.now() - t0) * 0.1;
		if (this.reduced) {
			this.drawn.level = s.level;
			this.drawn.tint = s.tint;
			this.drawn.key = `${s.zone}${s.dark}${s.projector}`;
		}
	}

	private resize() {
		const w = this.stage.clientWidth;
		const h = this.stage.clientHeight;
		if (!w || !h) {
			this.w = this.h = 0;
			this.sync();
			return;
		}
		const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (w * h)));
		const bw = Math.round(w * dpr);
		const bh = Math.round(h * dpr);
		if (bw !== this.canvas.width || bh !== this.canvas.height || w !== this.w || h !== this.h) {
			this.canvas.width = bw;
			this.canvas.height = bh;
			this.ctx.setTransform(bw / w, 0, 0, bh / h, 0, 0);
			this.w = w;
			this.h = h;
			this.scene?.resize(w, h);
			this.redraw();
		}
		this.sync();
	}

	/** DEV only. */
	static get runningLoops() {
		return runningLoops;
	}
}
