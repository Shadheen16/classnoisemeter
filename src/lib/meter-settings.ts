import { DEFAULT_LEVEL, isLevelId, type LevelId } from './voice-levels';

/**
 * Meter preferences, saved in localStorage only (never on a server).
 * Fine-tune and microphone choice are stored per device by the audio engine.
 */

export type SceneId = 'aurora' | 'traffic' | 'turtles' | 'calm' | 'goal';
export const SCENES: readonly SceneId[] = ['aurora', 'traffic', 'turtles', 'calm', 'goal'];

/** Quiet-time goal limits, in minutes (0 = no goal). */
export const GOAL_MAX = 60;
export const GOAL_PRESETS = [0, 5, 10, 15] as const;
export const GOAL_SCENE_DEFAULT = 10;

export interface MeterSettings {
	level: LevelId;
	scene: SceneId;
	chime: boolean;
	projector: boolean;
	showDb: boolean;
	/** Quiet-time goal in minutes, 0 = none. */
	goal: number;
}

export const DEFAULT_SETTINGS: MeterSettings = {
	level: DEFAULT_LEVEL,
	scene: 'aurora',
	chime: false,
	projector: false,
	showDb: false,
	goal: 0,
};

const KEY = 'cnm_settings';

const SCENE_ALIASES: Record<string, SceneId> = {
	aurora: 'aurora',
	meter: 'aurora',
	main: 'aurora',
	traffic: 'traffic',
	'traffic-light': 'traffic',
	turtles: 'turtles',
	turtle: 'turtles',
	playful: 'turtles',
	reef: 'turtles',
	calm: 'calm',
	constellation: 'calm',
	stars: 'calm',
	goal: 'goal',
	path: 'goal',
	'goal-path': 'goal',
};

export function isGoalMinutes(v: unknown): v is number {
	return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= GOAL_MAX;
}

function isScene(v: unknown): v is SceneId {
	return typeof v === 'string' && (SCENES as readonly string[]).includes(v);
}

/** Merge unknown stored data onto defaults, keeping only valid values. */
function sanitize(raw: unknown): MeterSettings {
	const out = { ...DEFAULT_SETTINGS };
	if (!raw || typeof raw !== 'object') return out;
	const r = raw as Record<string, unknown>;
	if (isLevelId(r.level)) out.level = r.level;
	if (isScene(r.scene)) out.scene = r.scene;
	if (typeof r.chime === 'boolean') out.chime = r.chime;
	if (typeof r.projector === 'boolean') out.projector = r.projector;
	if (typeof r.showDb === 'boolean') out.showDb = r.showDb;
	// `goal` is per lesson: a stored value is ignored (only ?goal= sets it on load).
	return out;
}

export function loadSettings(): MeterSettings {
	try {
		const raw = localStorage.getItem(KEY);
		return sanitize(raw ? JSON.parse(raw) : null);
	} catch {
		return { ...DEFAULT_SETTINGS };
	}
}

export function saveSettings(s: MeterSettings) {
	try {
		localStorage.setItem(KEY, JSON.stringify(s));
	} catch {
		/* storage unavailable (private mode, quota): settings just won't persist */
	}
}

type UrlOverrides = Partial<Pick<MeterSettings, 'level' | 'scene' | 'goal'>>;

/** Read ?level=, ?scene= and ?goal= overrides. Invalid values are ignored. */
export function readUrlOverrides(search: string): UrlOverrides {
	const params = new URLSearchParams(search);
	const out: UrlOverrides = {};
	const levelRaw = params.get('level');
	if (levelRaw !== null && /^\d$/.test(levelRaw)) {
		const n = Number(levelRaw);
		if (isLevelId(n)) out.level = n;
	}
	const sceneRaw = params.get('scene')?.toLowerCase();
	if (sceneRaw && SCENE_ALIASES[sceneRaw]) out.scene = SCENE_ALIASES[sceneRaw];
	const goalRaw = params.get('goal');
	if (goalRaw !== null && /^\d{1,2}$/.test(goalRaw)) {
		const n = Number(goalRaw);
		if (n >= 1 && isGoalMinutes(n)) out.goal = n;
	}
	return out;
}
