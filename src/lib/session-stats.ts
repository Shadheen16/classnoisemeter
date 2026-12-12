/**
 * Lesson statistics for the summary shown on Stop.
 * Kept in memory only: never stored or sent anywhere.
 */
import { formatClock, type QuietGoal } from './quiet-goal';
import { getLevel, type LevelId, type MeterState } from './voice-levels';

export const SHORT_SESSION_MS = 60_000;

export interface LessonSummaryData {
	startedAt: Date;
	liveMs: number;
	withinPct: number;
	loudMoments: number;
	goal: { minutes: number; doneMs: number; reachedAtMs: number | null } | null;
	levels: { id: LevelId; name: string; ms: number }[];
	short: boolean;
}

export class SessionStats {
	readonly startedAt = new Date();
	private liveMs = 0;
	private withinMs = 0;
	private loudMoments = 0;
	private goalReachedAtMs: number | null = null;
	private levelMs = new Map<LevelId, number>();

	/** Add live time. `state` is the displayed state, judged against the level active now. */
	record(dtMs: number, state: MeterState, level: LevelId) {
		if (dtMs <= 0) return;
		this.liveMs += dtMs;
		if (state !== 'too-loud') this.withinMs += dtMs;
		this.levelMs.set(level, (this.levelMs.get(level) ?? 0) + dtMs);
	}

	noteLoudMoment() {
		this.loudMoments++;
	}

	noteGoalReached() {
		if (this.goalReachedAtMs === null) this.goalReachedAtMs = this.liveMs;
	}

	summary(goal: QuietGoal): LessonSummaryData {
		const levels = [...this.levelMs.entries()]
			.sort((a, b) => a[0] - b[0])
			.map(([id, ms]) => ({ id, name: getLevel(id).name, ms }));
		return {
			startedAt: this.startedAt,
			liveMs: this.liveMs,
			withinPct: this.liveMs > 0 ? Math.round((this.withinMs / this.liveMs) * 100) : 0,
			loudMoments: this.loudMoments,
			goal: goal.active
				? { minutes: goal.minutes, doneMs: goal.elapsedMs, reachedAtMs: this.goalReachedAtMs }
				: null,
			levels,
			short: this.liveMs < SHORT_SESSION_MS,
		};
	}
}

export function formatMinutes(ms: number): string {
	if (ms < 60_000) return 'under 1 min';
	return `${Math.round(ms / 60_000)} min`;
}

export function formatDate(d: Date): string {
	return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function goalLine(g: LessonSummaryData['goal']): string {
	if (!g) return 'No goal set';
	if (g.reachedAtMs !== null) return `Reached at ${formatClock(g.reachedAtMs)} (${g.minutes} quiet min)`;
	return `${formatClock(g.doneMs)} of ${formatClock(g.minutes * 60_000)} quiet`;
}

/** Plain text for "Copy summary". */
export function summaryToText(d: LessonSummaryData): string {
	const lines = [
		'Lesson summary (ClassNoiseMeter.com)',
		`Started: ${formatDate(d.startedAt)}`,
		`Duration: ${formatClock(d.liveMs)}${d.short ? ' (short session, under 1 min)' : ''}`,
		`Within the limit: ${d.withinPct}% of the time`,
		`Loud moments: ${d.loudMoments}`,
		`Goal: ${goalLine(d.goal)}`,
	];
	if (d.levels.length) {
		lines.push(`Levels used: ${d.levels.map((l) => `Level ${l.id} ${l.name} (${formatMinutes(l.ms)})`).join(', ')}`);
	}
	return lines.join('\n');
}
