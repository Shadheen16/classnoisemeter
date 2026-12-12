import type { MeterState } from '../voice-levels';

/**
 * What a canvas scene gets each frame. Produced by src/scripts/scene-loop.ts.
 * Scenes only draw: they never read the mic or decide the zone.
 */
export interface SceneState {
	/** Noise relative to the current voice-level limit, 0..1, eased over about 1 s. */
	level: number;
	/** Displayed state from the meter's 1.5 s hysteresis (ZoneTracker). */
	zone: MeterState;
	/** Eased zone colour: 0 quiet, 0.5 getting loud, 1 too loud. Settles over more than 1 s. */
	tint: number;
	/** Scene time in seconds: the sum of dt × speed. */
	t: number;
	/** Real seconds since the previous render (capped). Use it for colour easing. */
	dt: number;
	/**
	 * Motion multiplier: 1 live, about 0.35 idle, 0 with reduced motion.
	 * Multiply dt by it for anything that moves.
	 */
	speed: number;
	reducedMotion: boolean;
	dark: boolean;
	projector: boolean;
}

export interface Scene {
	init(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): void;
	/** CSS pixel size. The context is already scaled for devicePixelRatio. */
	resize(w: number, h: number): void;
	render(state: SceneState): void;
	destroy(): void;
}

export type SceneFactory = () => Scene;
