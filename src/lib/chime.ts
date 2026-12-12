/**
 * Optional soft chime when the room becomes too loud.
 * Rules: off by default, at most once every 10 s, and the meter ignores the
 * microphone while it plays plus 1 s after, so the chime cannot trigger itself.
 * Times are performance.now() milliseconds.
 */

const COOLDOWN_MS = 10_000;
const TONE_MS = 400;
const BLANK_AFTER_MS = 1000;

export class Chime {
	enabled = false;
	private lastPlayed = -Infinity;
	private blankUntil = 0;

	/** True while readings should be ignored. */
	isBlanking(now: number): boolean {
		return now < this.blankUntil;
	}

	/** Play if enabled and the cooldown has passed. Returns true if it played. */
	maybePlay(now: number): boolean {
		if (!this.enabled || now - this.lastPlayed < COOLDOWN_MS) return false;
		this.lastPlayed = now;
		this.blankUntil = now + TONE_MS + BLANK_AFTER_MS;
		try {
			const ctx = new AudioContext();
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = 'sine';
			osc.frequency.value = 660;
			gain.gain.setValueAtTime(0.0001, ctx.currentTime);
			gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.03);
			gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + TONE_MS / 1000);
			osc.connect(gain).connect(ctx.destination);
			osc.start();
			osc.stop(ctx.currentTime + TONE_MS / 1000);
			osc.onended = () => void ctx.close();
		} catch {
			/* audio output unavailable */
		}
		return true;
	}
}
