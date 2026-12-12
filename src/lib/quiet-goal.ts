/**
 * Quiet-time goal: counts time only when the caller says the room is within
 * the limit. Progress pauses when it's loud and is never lost.
 */

export class QuietGoal {
	private target = 0;
	private done = 0;
	private reachedFlag = false;

	/** Goal length in minutes (0 = no goal). Keeps progress already made. */
	setMinutes(minutes: number) {
		this.target = Math.max(0, minutes) * 60_000;
		this.done = Math.min(this.done, this.target);
		this.reachedFlag = this.active && this.done >= this.target;
	}

	get active(): boolean {
		return this.target > 0;
	}
	get minutes(): number {
		return this.target / 60_000;
	}
	get targetMs(): number {
		return this.target;
	}
	get elapsedMs(): number {
		return this.done;
	}
	get progress(): number {
		return this.active ? Math.min(1, this.done / this.target) : 0;
	}
	get reached(): boolean {
		return this.reachedFlag;
	}

	/** Add quiet time. Returns true only at the moment the goal is reached. */
	add(dtMs: number): boolean {
		if (!this.active || this.reachedFlag || dtMs <= 0) return false;
		this.done = Math.min(this.target, this.done + dtMs);
		if (this.done >= this.target) {
			this.reachedFlag = true;
			return true;
		}
		return false;
	}

	reset() {
		this.done = 0;
		this.reachedFlag = false;
	}
}

/** 754000 → "12:34" */
export function formatClock(ms: number): string {
	const total = Math.max(0, Math.floor(ms / 1000));
	const m = Math.floor(total / 60);
	const s = total % 60;
	return `${m}:${String(s).padStart(2, '0')}`;
}
