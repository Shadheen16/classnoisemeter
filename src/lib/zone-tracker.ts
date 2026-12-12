import type { MeterState } from './voice-levels';

/**
 * Holds the displayed meter state and only changes it after a new state has
 * lasted `holdMs` without interruption, so short spikes (a clap, a dropped
 * book) are ignored. Times are performance.now() milliseconds.
 */
export class ZoneTracker {
	private current: MeterState;
	private pending: MeterState;
	private pendingSince = 0;

	constructor(
		private readonly holdMs = 1500,
		initial: MeterState = 'quiet',
	) {
		this.current = initial;
		this.pending = initial;
	}

	get state(): MeterState {
		return this.current;
	}

	reset(state: MeterState = 'quiet') {
		this.current = state;
		this.pending = state;
		this.pendingSince = 0;
	}

	/** Feed the state for the latest reading. Returns true when the displayed state changes. */
	update(target: MeterState, now: number): boolean {
		if (target !== this.pending) {
			this.pending = target;
			this.pendingSince = now;
		}
		if (this.pending !== this.current && now - this.pendingSince >= this.holdMs) {
			this.current = this.pending;
			return true;
		}
		return false;
	}
}
