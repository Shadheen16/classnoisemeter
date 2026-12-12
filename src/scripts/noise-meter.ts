/**
 * Controller for the classroom noise meter (src/components/meter/NoiseMeter.astro).
 * It reads the mic through the shared audio engine, decides the meter state,
 * and sets data attributes on the root; meter.css does all the visuals.
 * Audio is analysed in memory only, never recorded or uploaded.
 */
import { track } from '../lib/analytics';
import { engine, FINE_TUNE_LIMIT, type Reading } from '../lib/audio-engine';
import { Chime } from '../lib/chime';
import {
	GOAL_PRESETS,
	GOAL_SCENE_DEFAULT,
	isGoalMinutes,
	loadSettings,
	readUrlOverrides,
	saveSettings,
	SCENES,
	type MeterSettings,
	type SceneId,
} from '../lib/meter-settings';
import {
	enterFullscreen,
	exitFullscreen,
	fullscreenMode,
	onFullscreenChange,
	ScreenWakeLock,
	supportsNativeFullscreen,
} from '../lib/screen';
import {
	getLevel,
	isLevelId,
	LOUD_BAND_DB,
	sceneLevelFor,
	stateFor,
	STATE_WORDS,
	type LevelId,
	type MeterState,
} from '../lib/voice-levels';
import { formatClock, QuietGoal } from '../lib/quiet-goal';
import {
	formatDate,
	formatMinutes,
	goalLine,
	SessionStats,
	summaryToText,
	type LessonSummaryData,
} from '../lib/session-stats';
import { ZoneTracker } from '../lib/zone-tracker';
import { SceneLoop, type LoopMode } from './scene-loop';

type Phase = 'idle' | 'learning' | 'live' | 'paused' | 'summary';

/** How the scene canvas behaves in each phase. */
const LOOP_MODE: Record<Phase, LoopMode> = {
	idle: 'idle',
	summary: 'idle',
	learning: 'frozen',
	live: 'live',
	paused: 'frozen',
};

/** DEV-only noise simulator (?simulate=1). The whole branch is dropped from production builds. */
const SIMULATE = import.meta.env.DEV && new URLSearchParams(location.search).has('simulate');

const ROOM_CHECK_MS = 5000;
const STATE_HOLD_MS = 1500;
const BAR_HIDE_MS = 3000;
const PAINT_MS = 125;
/** Longest time step counted per reading, so a hidden tab can't add a jump. */
const MAX_DT_MS = 250;
const CELEBRATE_MS = 6000;
const STONES = 10;
/** Calm-scene bar spans limit − 25 … limit + 10 dB (limit marker at 25/35). */
const BAR_BELOW = 25;
const BAR_SPAN = 35;

const ERROR_MSGS: Record<string, string> = {
	unsupported: 'Your browser can’t access the microphone here. Try a recent browser over HTTPS.',
	denied: 'Microphone access was blocked. Allow it in your browser’s site settings, then try again.',
	'no-mic': 'No microphone was found, or it’s being used by another app.',
};

export function initNoiseMeter(root: HTMLElement) {
	const q = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
	const qa = <T extends Element = HTMLElement>(sel: string) => root.querySelectorAll<T>(sel);

	/* ═══════ Settings ═══════
	 * `saved` is what's in localStorage; `settings` is this visit (saved + URL
	 * overrides). A teacher's own change updates both, so ?level= / ?scene=
	 * links never overwrite the saved choice on their own. */
	const saved = loadSettings();
	const settings: MeterSettings = { ...saved, ...readUrlOverrides(location.search) };
	function update<K extends keyof MeterSettings>(key: K, value: MeterSettings[K]) {
		settings[key] = value;
		saved[key] = value;
		saveSettings(saved);
	}

	const zone = new ZoneTracker(STATE_HOLD_MS);
	const chime = new Chime();
	chime.enabled = settings.chime;
	const wakeLock = new ScreenWakeLock();
	const goal = new QuietGoal();
	let stats: SessionStats | null = null;
	let summaryData: LessonSummaryData | null = null;

	let phase: Phase = 'idle';
	let learnStart = 0;
	let learnPowerSum = 0;
	let learnCount = 0;
	let baseline: number | null = null;
	let tipDismissed = false;
	let lastPaint = 0;
	let lastT = 0;
	let barTimer = 0;
	let celebrateTimer = 0;

	/* ═══════ DOM ═══════ */
	const startBtn = q<HTMLButtonElement>('[data-nm-start-btn]');
	const errorEl = q('[data-nm-error]');
	const dbEl = q('[data-nm-db]');
	const liveEl = q('[data-nm-live]');
	const tipEl = q('[data-nm-tip]');
	const tipText = q('[data-nm-tip-text]');
	const fsHint = q('[data-nm-fs-hint]');
	const pauseBtn = q<HTMLButtonElement>('[data-nm-pause]');
	const fsBtn = q<HTMLButtonElement>('[data-nm-fs]');
	const dialog = q<HTMLDialogElement>('dialog');
	const fineTune = q<HTMLInputElement>('[data-nm-finetune]');
	const fineTuneVal = q('[data-nm-finetune-val]');
	const micWrap = q('[data-nm-mic-wrap]');
	const micSelect = q<HTMLSelectElement>('[data-nm-mic]');
	const goalText = q('[data-nm-goal-text]');
	const goalCustom = q<HTMLInputElement>('[data-nm-goal-custom]');
	const celebrateEl = q('[data-nm-celebrate]');
	const celebrateSub = q('[data-nm-celebrate-sub]');
	const stones = [...qa<SVGElement>('[data-stone]')];
	const sumStatus = q('[data-nm-sum-status]');
	const scenes = new SceneLoop(q('.nm-stage'), q<HTMLCanvasElement>('[data-nm-canvas]'));
	let simStop: (() => void) | null = null;

	/* ═══════ Rendering helpers ═══════ */
	function setPhase(p: Phase) {
		phase = p;
		root.dataset.phase = p;
		scenes.setMode(LOOP_MODE[p]);
		pauseBtn.textContent = p === 'paused' ? 'Resume' : 'Pause';
		pauseBtn.setAttribute('aria-pressed', String(p === 'paused'));
		showBar();
	}

	function showState(s: MeterState) {
		root.dataset.state = s;
		scenes.setZone(s);
		qa('[data-nm-state-word]').forEach((el) => (el.textContent = STATE_WORDS[s]));
	}

	function applyLevel() {
		const lvl = getLevel(settings.level);
		root.dataset.level = String(lvl.id);
		qa('[data-nm-level-name]').forEach((el) => (el.textContent = lvl.name));
		qa('[data-nm-level-num]').forEach((el) => (el.textContent = String(lvl.id)));
		qa<HTMLInputElement>('input[name="nm-level"]').forEach((r) => (r.checked = Number(r.value) === lvl.id));
		qa('[data-nm-level-btn]').forEach((b) =>
			b.setAttribute('aria-pressed', String(Number(b.dataset.nmLevelBtn) === lvl.id)),
		);
		updateTip();
	}

	function applyScene() {
		root.dataset.scene = settings.scene;
		scenes.setScene(settings.scene);
		qa<HTMLInputElement>('input[name="nm-scene"]').forEach((r) => (r.checked = r.value === settings.scene));
		qa('[data-nm-scene-btn]').forEach((b) =>
			b.setAttribute('aria-pressed', String(b.dataset.nmSceneBtn === settings.scene)),
		);
	}

	function applyToggles() {
		root.dataset.projector = settings.projector ? 'on' : 'off';
		scenes.setProjector(settings.projector);
		root.dataset.showdb = settings.showDb ? 'on' : 'off';
		qa<HTMLInputElement>('[data-nm-setting]').forEach((cb) => {
			const key = cb.dataset.nmSetting as 'chime' | 'projector' | 'showDb';
			cb.checked = settings[key];
		});
	}

	function announce(msg: string) {
		liveEl.textContent = '';
		requestAnimationFrame(() => (liveEl.textContent = msg));
	}

	function updateTip() {
		const limit = getLevel(settings.level).limit;
		const show = baseline !== null && !tipDismissed && baseline > limit - LOUD_BAND_DB;
		if (show) {
			tipText.textContent =
				`Your room is already fairly loud (about ${Math.round(baseline!)} dB) for ${getLevel(settings.level).name}. ` +
				'Try a higher level, or lower the fine-tune in Settings.';
		}
		tipEl.hidden = !show;
	}

	function showError(msg: string) {
		errorEl.textContent = msg;
		errorEl.classList.remove('hidden');
	}

	/* ═══════ Quiet-time goal ═══════ */
	function applyGoal() {
		goal.setMinutes(settings.goal);
		root.dataset.goal = goal.active ? 'on' : 'off';
		const preset = (GOAL_PRESETS as readonly number[]).includes(settings.goal);
		qa<HTMLInputElement>('input[name="nm-goal"]').forEach((r) => {
			r.checked = preset ? r.value === String(settings.goal) : r.value === 'custom';
		});
		if (!preset) goalCustom.value = String(settings.goal);
		updateGoalUi();
	}

	/** The goal belongs to one lesson, so it is never saved. */
	function setGoal(minutes: number) {
		if (!isGoalMinutes(minutes)) return;
		settings.goal = minutes;
		applyGoal();
	}

	function readGoalChoice(): number | null {
		const checked = root.querySelector<HTMLInputElement>('input[name="nm-goal"]:checked');
		if (!checked) return null;
		if (checked.value !== 'custom') return Number(checked.value);
		const n = Math.round(Number(goalCustom.value));
		return Number.isFinite(n) && n >= 1 && isGoalMinutes(n) ? n : null;
	}

	function updateGoalUi() {
		// Countdown: time left, from the chosen length down to 0:00
		goalText.textContent = goal.active ? formatClock(goal.targetMs - goal.elapsedMs) : '';
		const held = goal.active && !goal.reached && (phase === 'paused' || zone.state === 'too-loud');
		root.dataset.goalHold = held ? 'on' : 'off';

		const filled = goal.reached ? STONES : Math.floor(goal.progress * STONES);
		stones.forEach((st, i) => {
			st.classList.toggle('is-filled', i < filled);
			st.classList.toggle('is-next', i === filled);
		});
	}

	function celebrate() {
		stats?.noteGoalReached();
		celebrateSub.textContent = `${goal.minutes} quiet minute${goal.minutes === 1 ? '' : 's'}`;
		root.dataset.celebrate = 'on';
		scenes.setCovered(true);
		announce(`Goal reached! ${celebrateSub.textContent}`);
		track('goal_reached', { goal_minutes: goal.minutes });
		clearTimeout(celebrateTimer);
		celebrateTimer = window.setTimeout(closeCelebration, CELEBRATE_MS);
	}

	function closeCelebration() {
		clearTimeout(celebrateTimer);
		root.dataset.celebrate = 'off';
		scenes.setCovered(false);
	}

	/* ═══════ Lesson summary ═══════ */
	function renderSummary(d: LessonSummaryData) {
		const set = (sel: string, text: string) => (q(sel).textContent = text);
		set('[data-nm-sum-date]', formatDate(d.startedAt));
		q('[data-nm-sum-short]').classList.toggle('hidden', !d.short);
		set('[data-nm-sum-duration]', formatClock(d.liveMs));
		set('[data-nm-sum-within]', `${d.withinPct}%`);
		set('[data-nm-sum-loud]', String(d.loudMoments));
		if (!d.goal) {
			set('[data-nm-sum-goal]', 'None');
			set('[data-nm-sum-goal-detail]', 'No goal set');
		} else if (d.goal.reachedAtMs !== null) {
			set('[data-nm-sum-goal]', 'Reached');
			set('[data-nm-sum-goal-detail]', goalLine(d.goal));
		} else {
			set('[data-nm-sum-goal]', `${Math.floor((d.goal.doneMs / (d.goal.minutes * 60_000)) * 100)}%`);
			set('[data-nm-sum-goal-detail]', goalLine(d.goal));
		}
		const list = q('[data-nm-sum-levels]');
		list.innerHTML = '';
		if (!d.levels.length) {
			const li = document.createElement('li');
			li.textContent = 'The meter stopped before the room check finished.';
			list.appendChild(li);
		}
		for (const l of d.levels) {
			const li = document.createElement('li');
			li.textContent = `Level ${l.id} ${l.name} · ${formatMinutes(l.ms)}`;
			list.appendChild(li);
		}
		sumStatus.textContent = '';
	}

	async function copySummary() {
		if (!summaryData) return;
		const text = summaryToText(summaryData);
		let ok = false;
		try {
			await navigator.clipboard.writeText(text);
			ok = true;
		} catch {
			// Fallback for browsers or settings that block the clipboard API
			const ta = document.createElement('textarea');
			ta.value = text;
			ta.setAttribute('readonly', '');
			ta.style.position = 'fixed';
			ta.style.opacity = '0';
			document.body.appendChild(ta);
			ta.select();
			try {
				ok = document.execCommand('copy');
			} catch {
				ok = false;
			}
			ta.remove();
		}
		sumStatus.textContent = ok ? 'Copied to clipboard.' : 'Could not copy. Select the text and copy it by hand.';
		if (ok) track('summary_copied');
	}

	/* ═══════ Control bar auto-hide (fullscreen only) ═══════ */
	function showBar() {
		root.dataset.bar = 'shown';
		clearTimeout(barTimer);
		if (root.dataset.fs === 'on' && (phase === 'learning' || phase === 'live' || phase === 'paused') && !dialog.open) {
			barTimer = window.setTimeout(() => (root.dataset.bar = 'hidden'), BAR_HIDE_MS);
		}
	}
	root.addEventListener('pointermove', showBar);
	root.addEventListener('pointerdown', showBar);
	root.addEventListener('focusin', showBar);

	/* ═══════ Fullscreen ═══════ */
	function updateFsUi() {
		const mode = fullscreenMode(root);
		root.dataset.fs = mode === 'none' ? 'off' : 'on';
		fsBtn.textContent = mode === 'none' ? 'Full screen' : 'Exit full screen';
		fsBtn.setAttribute('aria-pressed', String(mode !== 'none'));
		if (mode === 'native') fsHint.hidden = true;
		showBar();
	}

	async function toggleFullscreen() {
		const mode = fullscreenMode(root);
		if (mode === 'native') await exitFullscreen(root);
		else if (mode === 'window' && supportsNativeFullscreen(root)) await enterFullscreen(root);
		else if (mode === 'window') await exitFullscreen(root);
		else await enterFullscreen(root);
		updateFsUi();
	}
	onFullscreenChange(updateFsUi);

	/* ═══════ Audio ═══════ */
	function onReading(r: Reading) {
		const now = r.perfTime;
		const db = r.displayDb;
		const dt = lastT ? Math.min(MAX_DT_MS, now - lastT) : 0;
		lastT = now;

		if (phase === 'learning') {
			learnPowerSum += Math.pow(10, db / 10);
			learnCount++;
			const progress = Math.min(1, (now - learnStart) / ROOM_CHECK_MS);
			root.style.setProperty('--nm-progress', progress.toFixed(3));
			if (progress >= 1) finishRoomCheck();
			return;
		}
		if (phase !== 'live') return;
		// Ignore the mic while the chime plays (and 1 s after) so it can't trigger itself.
		if (chime.isBlanking(now)) return;

		const limit = getLevel(settings.level).limit;
		scenes.setLevelTarget(sceneLevelFor(db, limit));
		if (zone.update(stateFor(db, limit), now)) {
			showState(zone.state);
			announce(STATE_WORDS[zone.state]);
			if (zone.state === 'too-loud') {
				stats?.noteLoudMoment();
				chime.maybePlay(now);
			}
			updateGoalUi();
		}

		// Lesson stats, and goal time only while within the limit
		stats?.record(dt, zone.state, settings.level);
		if (zone.state !== 'too-loud' && goal.add(dt)) celebrate();

		if (now - lastPaint >= PAINT_MS) {
			lastPaint = now;
			updateGoalUi();
			dbEl.textContent = `${Math.round(db)} dB`;
			const ratio = Math.max(0, Math.min(1, (db - (limit - BAR_BELOW)) / BAR_SPAN));
			root.style.setProperty('--nm-ratio', ratio.toFixed(3));
		}
	}

	function startRoomCheck() {
		learnStart = performance.now();
		learnPowerSum = 0;
		learnCount = 0;
		baseline = null;
		tipDismissed = false;
		updateTip();
		zone.reset('quiet');
		showState('quiet');
		goal.reset();
		closeCelebration();
		updateGoalUi();
		root.style.setProperty('--nm-progress', '0');
		root.style.setProperty('--nm-ratio', '0');
		setPhase('learning');
		announce('Listening to your room');
	}

	function finishRoomCheck() {
		baseline = learnCount > 0 ? 10 * Math.log10(learnPowerSum / learnCount) : null;
		zone.reset('quiet');
		showState('quiet');
		setPhase('live');
		updateTip();
		announce(`${STATE_WORDS.quiet}. Level ${settings.level}, ${getLevel(settings.level).name}`);
	}

	async function start() {
		errorEl.classList.add('hidden');
		startBtn.disabled = true;
		if (SIMULATE) {
			const sim = await import('./scene-simulator');
			simStop = sim.startSimulation(onReading, () => getLevel(settings.level).limit, scenes);
		} else {
			try {
				await engine.start();
			} catch (err) {
				showError(ERROR_MSGS[(err as Error).message] || 'Something went wrong starting the microphone.');
				startBtn.disabled = false;
				return;
			}
			engine.subscribe(onReading);
		}
		stats = new SessionStats();
		summaryData = null;
		lastT = 0;
		track('meter_start', { level: settings.level, scene: settings.scene, goal_minutes: settings.goal });
		void wakeLock.acquire();
		void populateMicSelector();
		startRoomCheck();
		const mode = await enterFullscreen(root);
		// Window mode on a browser that has real fullscreen = the request was refused
		// (e.g. the permission prompt took too long). Offer F / the button instead.
		fsHint.hidden = !(mode === 'window' && supportsNativeFullscreen(root));
		updateFsUi();
		startBtn.disabled = false;
	}

	async function stop() {
		simStop?.();
		simStop = null;
		engine.unsubscribe(onReading);
		engine.stop();
		wakeLock.release();
		if (dialog.open) dialog.close();
		await exitFullscreen(root);
		closeCelebration();
		baseline = null;
		tipEl.hidden = true;
		fsHint.hidden = true;
		summaryData = (stats ?? new SessionStats()).summary(goal);
		stats = null;
		renderSummary(summaryData);
		zone.reset('quiet');
		showState('quiet');
		goal.reset();
		updateGoalUi();
		setPhase('summary');
		updateFsUi();
		clearTimeout(barTimer);
		root.dataset.bar = 'shown';
		root.scrollIntoView({ block: 'start', behavior: 'smooth' });
		q('#nm-sum-title').focus({ preventScroll: true });
	}

	function startAgain() {
		summaryData = null;
		setPhase('idle');
		startBtn.focus();
	}

	function togglePause() {
		if (phase === 'live') {
			setPhase('paused');
			updateGoalUi();
			announce('Paused');
		} else if (phase === 'paused') {
			zone.reset(zone.state);
			setPhase('live');
			announce('Resumed');
		}
	}

	function resetMeter() {
		if (phase === 'idle') return;
		startRoomCheck();
	}

	function setLevel(id: LevelId) {
		const from = settings.level;
		update('level', id);
		if (from !== id) track('level_change', { from, to: id });
		applyLevel();
		announce(`Level ${id}, ${getLevel(id).name}`);
	}

	function setScene(id: SceneId) {
		update('scene', id);
		applyScene();
		// The goal path needs something to fill
		if (id === 'goal' && settings.goal === 0) setGoal(GOAL_SCENE_DEFAULT);
	}

	/* ═══════ Fine-tune & microphone ═══════ */
	function showFineTune(v: number) {
		fineTune.value = String(v);
		fineTuneVal.textContent = `${v > 0 ? '+' : ''}${v} dB`;
	}
	function syncFineTune() {
		showFineTune(Math.max(-FINE_TUNE_LIMIT, Math.min(FINE_TUNE_LIMIT, Math.round(engine.userOffset))));
	}
	fineTune.addEventListener('input', () => {
		const v = parseInt(fineTune.value, 10);
		showFineTune(v);
		if (v !== 0) engine.saveCalibration(v, engine.weighting);
		else engine.clearCalibration();
	});
	q('[data-nm-finetune-reset]').addEventListener('click', () => {
		engine.clearCalibration();
		showFineTune(0);
	});

	async function populateMicSelector() {
		const inputs = await engine.enumerateInputs();
		if (inputs.length <= 1) {
			micWrap.classList.add('hidden');
			return;
		}
		micSelect.innerHTML = '';
		for (const inp of inputs) {
			const opt = document.createElement('option');
			opt.value = inp.deviceId;
			opt.textContent = inp.label;
			if (inp.deviceId === engine.deviceId) opt.selected = true;
			micSelect.appendChild(opt);
		}
		micWrap.classList.remove('hidden');
	}
	micSelect.addEventListener('change', async () => {
		if (!micSelect.value) return;
		try {
			await engine.switchDevice(micSelect.value);
		} catch {
			showError('Could not switch microphone.');
		}
	});
	// Each device keeps its own fine-tune.
	engine.onDeviceChange(() => {
		engine.loadCalibration();
		syncFineTune();
	});

	/* ═══════ Settings dialog ═══════ */
	function openSettings() {
		if (engine.running) void populateMicSelector();
		dialog.showModal();
		clearTimeout(barTimer);
	}
	q('[data-nm-open-settings]').addEventListener('click', openSettings);
	q('[data-nm-settings-btn]').addEventListener('click', openSettings);
	q('[data-nm-settings-close]').addEventListener('click', () => dialog.close());
	dialog.addEventListener('click', (e) => {
		if (e.target === dialog) dialog.close(); // backdrop click
	});
	dialog.addEventListener('close', showBar);
	qa<HTMLInputElement>('[data-nm-setting]').forEach((cb) =>
		cb.addEventListener('change', () => {
			const key = cb.dataset.nmSetting as 'chime' | 'projector' | 'showDb';
			update(key, cb.checked);
			if (key === 'chime') chime.enabled = cb.checked;
			applyToggles();
		}),
	);

	/* ═══════ Controls ═══════ */
	startBtn.addEventListener('click', () => void start());
	q('[data-nm-stop]').addEventListener('click', () => void stop());
	pauseBtn.addEventListener('click', togglePause);
	fsBtn.addEventListener('click', () => void toggleFullscreen());
	q('[data-nm-tip-close]').addEventListener('click', () => {
		tipDismissed = true;
		updateTip();
	});
	q('[data-nm-fs-hint-close]').addEventListener('click', () => (fsHint.hidden = true));

	qa<HTMLInputElement>('input[name="nm-level"]').forEach((r) =>
		r.addEventListener('change', () => {
			const n = Number(r.value);
			if (isLevelId(n)) setLevel(n);
		}),
	);
	qa<HTMLInputElement>('input[name="nm-scene"]').forEach((r) =>
		r.addEventListener('change', () => {
			if ((SCENES as readonly string[]).includes(r.value)) setScene(r.value as SceneId);
		}),
	);
	qa('[data-nm-level-btn]').forEach((b) =>
		b.addEventListener('click', () => {
			const n = Number(b.dataset.nmLevelBtn);
			if (isLevelId(n)) setLevel(n);
		}),
	);
	qa('[data-nm-scene-btn]').forEach((b) =>
		b.addEventListener('click', () => setScene(b.dataset.nmSceneBtn as SceneId)),
	);

	qa<HTMLInputElement>('input[name="nm-goal"]').forEach((r) =>
		r.addEventListener('change', () => {
			const n = readGoalChoice();
			if (n !== null) setGoal(n);
		}),
	);
	const selectCustomGoal = () => {
		const custom = root.querySelector<HTMLInputElement>('input[name="nm-goal"][value="custom"]')!;
		custom.checked = true;
		const n = readGoalChoice();
		if (n !== null) setGoal(n);
	};
	// Only typing (or the spinner) picks Custom; focusing the box alone must not,
	// or tabbing past it to Start would set a goal nobody chose.
	goalCustom.addEventListener('input', selectCustomGoal);
	goalCustom.addEventListener('change', () => {
		// Snap an out-of-range entry back into 1-60
		const n = Math.min(60, Math.max(1, Math.round(Number(goalCustom.value)) || 1));
		goalCustom.value = String(n);
		selectCustomGoal();
	});

	celebrateEl.addEventListener('click', closeCelebration);
	q('[data-nm-sum-copy]').addEventListener('click', () => void copySummary());
	q('[data-nm-sum-print]').addEventListener('click', () => window.print());
	q('[data-nm-sum-again]').addEventListener('click', startAgain);

	/* ═══════ Keyboard: Space pause, R reset, 0–4 level, F fullscreen, Esc exit ═══════ */
	document.addEventListener('keydown', (e) => {
		if (phase === 'idle' || phase === 'summary' || dialog.open) return;
		if (e.ctrlKey || e.metaKey || e.altKey) return;
		const target = e.target as HTMLElement | null;
		if (target?.closest('input, select, textarea, [contenteditable="true"]')) return;
		showBar();

		const k = e.key;
		if (k === ' ' || e.code === 'Space') {
			e.preventDefault();
			togglePause();
		} else if (k === 'r' || k === 'R') {
			e.preventDefault();
			resetMeter();
		} else if (k === 'f' || k === 'F') {
			e.preventDefault();
			void toggleFullscreen();
		} else if (/^[0-4]$/.test(k)) {
			e.preventDefault();
			setLevel(Number(k) as LevelId);
		} else if (k === 'Escape' && fullscreenMode(root) === 'window') {
			// Real fullscreen exits on Esc by itself; the window fallback needs help.
			e.preventDefault();
			void exitFullscreen(root).then(updateFsUi);
		}
	});

	/* ═══════ Init ═══════ */
	engine.loadCalibration();
	syncFineTune();
	applyLevel();
	applyScene();
	applyToggles();
	// The goal isn't saved between visits; the Goal path scene still needs one.
	if (settings.scene === 'goal' && settings.goal === 0) settings.goal = GOAL_SCENE_DEFAULT;
	applyGoal();
	showState('quiet');
	setPhase('idle');
}
