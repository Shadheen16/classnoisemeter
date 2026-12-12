/**
 * DEV ONLY (?simulate=1): a noise slider that feeds fake readings into the
 * real meter pipeline, so the zone hysteresis, goal, summary and scenes can be
 * tested without a microphone. Imported only behind `import.meta.env.DEV`, so
 * it never ships in a production build.
 */
import type { Reading } from '../lib/audio-engine';
import { SceneLoop } from './scene-loop';

const STEP_MS = 50;

export function startSimulation(
	onReading: (r: Reading) => void,
	getLimit: () => number,
	loop: SceneLoop,
): () => void {
	const root = document.getElementById('noise-meter')!;
	const box = document.createElement('div');
	box.setAttribute('data-nm-sim', '');
	box.style.cssText =
		'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:99;display:flex;gap:10px;align-items:center;' +
		'padding:8px 12px;border-radius:10px;background:rgba(15,23,42,.92);color:#fff;font:13px/1.2 system-ui,sans-serif;' +
		'box-shadow:0 2px 12px rgba(0,0,0,.4)';
	box.innerHTML = `
		<label style="display:flex;gap:6px;align-items:center">Sim
			<input type="range" min="-25" max="10" step="1" value="-20" style="width:220px" data-sim-range>
		</label>
		<span data-sim-db style="min-width:120px;font-variant-numeric:tabular-nums"></span>
		<button type="button" data-sim-cough style="padding:4px 8px;border-radius:6px;background:#334155;color:#fff;cursor:pointer">Cough</button>
		<span data-sim-stats style="color:#94a3b8;font-variant-numeric:tabular-nums"></span>`;
	root.appendChild(box);

	const range = box.querySelector<HTMLInputElement>('[data-sim-range]')!;
	const dbEl = box.querySelector<HTMLElement>('[data-sim-db]')!;
	const stats = box.querySelector<HTMLElement>('[data-sim-stats]')!;
	let coughUntil = 0;
	box.querySelector('[data-sim-cough]')!.addEventListener('click', () => (coughUntil = performance.now() + 600));
	// Keep the meter's keyboard shortcuts from firing while using the slider
	box.addEventListener('keydown', (e) => e.stopPropagation());

	const feed = window.setInterval(() => {
		const now = performance.now();
		const limit = getLimit();
		const db = limit + Number(range.value) + (now < coughUntil ? 22 : 0);
		dbEl.textContent = `${Math.round(db)} dB (limit ${limit})`;
		onReading({
			perfTime: now,
			wallTime: Date.now(),
			displayDb: db,
			instantDb: db,
			smoothedDbFS: db - 94,
			weighting: 'A',
		});
	}, STEP_MS);

	const report = window.setInterval(() => {
		stats.textContent = `${root.dataset.state} · render ${loop.renderMs.toFixed(2)} ms · loops ${SceneLoop.runningLoops}`;
	}, 500);

	return () => {
		clearInterval(feed);
		clearInterval(report);
		box.remove();
	};
}
