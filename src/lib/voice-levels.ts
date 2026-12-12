/**
 * Classroom voice levels 0–4 and the three meter states.
 * Limits are estimated dBA; the per-device fine-tune shifts the reading, not the limit.
 */

export type LevelId = 0 | 1 | 2 | 3 | 4;

export interface VoiceLevel {
	id: LevelId;
	name: string;
	useFor: string;
	/** Above this (estimated dBA) the room is "Too loud". */
	limit: number;
}

export const VOICE_LEVELS: readonly VoiceLevel[] = [
	{ id: 0, name: 'Silent', useFor: 'Tests, silent reading', limit: 45 },
	{ id: 1, name: 'Whisper', useFor: 'Quiet work', limit: 50 },
	{ id: 2, name: 'Partner talk', useFor: 'Pair work', limit: 60 },
	{ id: 3, name: 'Group work', useFor: 'Table groups', limit: 68 },
	{ id: 4, name: 'Presenting', useFor: 'Whole-class talk', limit: 75 },
];

export const DEFAULT_LEVEL: LevelId = 2;

/** "Getting loud" covers the last few dB below the limit. */
export const LOUD_BAND_DB = 5;

export type MeterState = 'quiet' | 'loud' | 'too-loud';

export const STATE_WORDS: Record<MeterState, string> = {
	quiet: 'Quiet',
	loud: 'Getting loud',
	'too-loud': 'Too loud',
};

export function isLevelId(n: unknown): n is LevelId {
	return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 4;
}

export function getLevel(id: LevelId): VoiceLevel {
	return VOICE_LEVELS[id];
}

/** State for a single reading at a given limit (before the 1.5 s hold). */
export function stateFor(db: number, limit: number): MeterState {
	if (db > limit) return 'too-loud';
	if (db > limit - LOUD_BAND_DB) return 'loud';
	return 'quiet';
}

/**
 * Noise for the animated scenes, 0..1 relative to the limit:
 * limit − 15 dB = 0, getting loud (limit − 5) = 0.5, limit = 0.75, limit + 5 = 1.
 */
export function sceneLevelFor(db: number, limit: number): number {
	const v = (db - (limit - 15)) / 20;
	return v < 0 ? 0 : v > 1 ? 1 : v;
}
