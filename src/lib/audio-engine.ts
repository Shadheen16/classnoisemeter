/**
 * Shared audio pipeline singleton.
 * mic → FFT → A/C/Z weighting → power-domain smoothing → calibrated dB.
 * Audio is analysed live in memory only: never recorded, stored or uploaded.
 * The classroom meter subscribes to readings; "fine-tune" is the per-device
 * calibration offset, saved in localStorage.
 */

export const CALIBRATION_OFFSET = 94;
export const MAX_DB = 130;
/** Fine-tune (per-device calibration offset) range, ± dB. */
export const FINE_TUNE_LIMIT = 10;
const FFT_SIZE = 8192;
const STORAGE_KEY = 'cnm_finetune';
const DEVICE_KEY = 'cnm_mic';

export type Weighting = 'A' | 'C' | 'Z';
export type ResponseMode = 'fast' | 'slow';

export interface Reading {
	/** performance.now() */
	perfTime: number;
	/** Date.now() — epoch ms */
	wallTime: number;
	/** Smoothed + calibrated, clamped 0–130 (for meter display) */
	displayDb: number;
	/** Un-smoothed + calibrated, clamped 0–130 (for per-second Leq logging) */
	instantDb: number;
	/** Smoothed weighted dBFS before calibration offsets (for match-my-meter) */
	smoothedDbFS: number;
	/** Currently selected weighting */
	weighting: Weighting;
}

export interface AudioInput {
	deviceId: string;
	label: string;
}

type ReadingCb = (r: Reading) => void;
type StateCb = (running: boolean) => void;
type DeviceCb = (device: AudioInput | null) => void;

/* ═══════ Weighting formulas ═══════ */
// 12194² = 148693636, 20.6² = 424.36, 107.7² = 11599.29, 737.9² = 544496.41

function aWeightDb(f: number): number {
	if (f < 10) return -200;
	const f2 = f * f;
	const num = 148693636 * f2 * f2;
	const den =
		(f2 + 424.36) *
		Math.sqrt((f2 + 11599.29) * (f2 + 544496.41)) *
		(f2 + 148693636);
	return 20 * Math.log10(num / den) + 2.0;
}

function cWeightDb(f: number): number {
	if (f < 10) return -200;
	const f2 = f * f;
	const num = 148693636 * f2;
	const den = (f2 + 424.36) * (f2 + 148693636);
	return 20 * Math.log10(num / den) + 0.06;
}

class AudioEngine {
	/* ── private audio state ── */
	private ctx: AudioContext | null = null;
	private stream: MediaStream | null = null;
	private analyser: AnalyserNode | null = null;
	private freqBuf: Float32Array | null = null;
	private aCorrTable: Float64Array | null = null;
	private cCorrTable: Float64Array | null = null;
	private frame = 0;
	private lastTickTime = 0;
	private smoothPow = { Z: 0, A: 0, C: 0 };

	/* ── settings ── */
	private _weighting: Weighting = 'A';
	private _response: ResponseMode = 'fast';
	private _userOffset = 0;
	private _isCalibrated = false;
	private _running = false;
	private _deviceId: string | null = null;
	private _deviceLabel = '';

	/* ── subscribers ── */
	private readingCbs = new Set<ReadingCb>();
	private stateCbs = new Set<StateCb>();
	private deviceCbs = new Set<DeviceCb>();

	/* ── public getters / setters ── */
	get running() {
		return this._running;
	}
	get weighting() {
		return this._weighting;
	}
	set weighting(w: Weighting) {
		this._weighting = w;
	}
	get responseMode() {
		return this._response;
	}
	set responseMode(m: ResponseMode) {
		this._response = m;
	}
	get userOffset() {
		return this._userOffset;
	}
	set userOffset(v: number) {
		this._userOffset = v;
	}
	get isCalibrated() {
		return this._isCalibrated;
	}
	set isCalibrated(v: boolean) {
		this._isCalibrated = v;
	}

	get deviceId() {
		return this._deviceId;
	}
	get deviceLabel() {
		return this._deviceLabel;
	}

	/* ── subscribe / unsubscribe ── */
	subscribe(cb: ReadingCb) {
		this.readingCbs.add(cb);
	}
	unsubscribe(cb: ReadingCb) {
		this.readingCbs.delete(cb);
	}
	onStateChange(cb: StateCb) {
		this.stateCbs.add(cb);
	}
	offStateChange(cb: StateCb) {
		this.stateCbs.delete(cb);
	}
	onDeviceChange(cb: DeviceCb) {
		this.deviceCbs.add(cb);
	}
	offDeviceChange(cb: DeviceCb) {
		this.deviceCbs.delete(cb);
	}

	/* ── precompute weighting correction tables ── */
	private precompute(sampleRate: number) {
		const n = FFT_SIZE / 2;
		const binHz = sampleRate / FFT_SIZE;
		this.aCorrTable = new Float64Array(n);
		this.cCorrTable = new Float64Array(n);
		for (let i = 0; i < n; i++) {
			const f = i * binHz;
			this.aCorrTable[i] = Math.pow(10, aWeightDb(f) / 10);
			this.cCorrTable[i] = Math.pow(10, cWeightDb(f) / 10);
		}
	}

	/* ── main tick (arrow to preserve `this`) ── */
	private tick = (now: number): void => {
		if (!this.analyser || !this.freqBuf || !this.aCorrTable || !this.cCorrTable) return;

		const dt = this.lastTickTime ? (now - this.lastTickTime) / 1000 : 0;
		this.lastTickTime = now;

		this.analyser.getFloatFrequencyData(this.freqBuf);

		// Weighted power sums — all three from the same FFT
		let powZ = 0,
			powA = 0,
			powC = 0;
		const numBins = this.freqBuf.length;
		const binHz = this.ctx!.sampleRate / FFT_SIZE;
		for (let i = 1; i < numBins; i++) {
			const f = i * binHz;
			if (f > 20000) break;
			const bp = Math.pow(10, this.freqBuf[i] / 10);
			powZ += bp;
			powA += bp * this.aCorrTable[i];
			powC += bp * this.cCorrTable[i];
		}

		// Instant (un-smoothed) dBFS per weighting
		const dbZ = 10 * Math.log10(Math.max(powZ, 1e-20));
		const dbA = 10 * Math.log10(Math.max(powA, 1e-20));
		const dbC = 10 * Math.log10(Math.max(powC, 1e-20));

		// Smooth in power domain: alpha = 1 - exp(-dt / tau)
		const tau = this._response === 'fast' ? 0.125 : 1.0;
		const alpha = dt > 0 ? 1 - Math.exp(-dt / tau) : 1;
		this.smoothPow.Z += alpha * (Math.pow(10, dbZ / 10) - this.smoothPow.Z);
		this.smoothPow.A += alpha * (Math.pow(10, dbA / 10) - this.smoothPow.A);
		this.smoothPow.C += alpha * (Math.pow(10, dbC / 10) - this.smoothPow.C);

		// Select weighting
		const w = this._weighting;
		const instantRaw = w === 'A' ? dbA : w === 'C' ? dbC : dbZ;
		const smoothedRaw = 10 * Math.log10(Math.max(this.smoothPow[w], 1e-20));

		const cal = CALIBRATION_OFFSET + this._userOffset;
		const displayDb = Math.min(MAX_DB, Math.max(0, smoothedRaw + cal));
		const instantDb = Math.min(MAX_DB, Math.max(0, instantRaw + cal));

		const reading: Reading = {
			perfTime: now,
			wallTime: Date.now(),
			displayDb,
			instantDb,
			smoothedDbFS: smoothedRaw,
			weighting: w,
		};

		for (const cb of this.readingCbs) cb(reading);

		this.frame = requestAnimationFrame(this.tick);
	};

	/* ── start ── */
	async start(): Promise<void> {
		if (this._running) return;

		if (!navigator.mediaDevices?.getUserMedia) {
			throw new Error('unsupported');
		}
		// Load preferred device from localStorage
		if (!this._deviceId) {
			try {
				const saved = localStorage.getItem(DEVICE_KEY);
				if (saved) this._deviceId = saved;
			} catch {}
		}

		try {
			const constraints: MediaStreamConstraints = {
				audio: {
					echoCancellation: false,
					noiseSuppression: false,
					autoGainControl: false,
					...(this._deviceId ? { deviceId: { exact: this._deviceId } } : {}),
				},
			};
			try {
				this.stream = await navigator.mediaDevices.getUserMedia(constraints);
			} catch {
				// Preferred device may be gone — fall back to default
				this.stream = await navigator.mediaDevices.getUserMedia({
					audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
				});
			}
		} catch (err) {
			if (err instanceof DOMException && err.name === 'NotAllowedError') {
				throw new Error('denied');
			}
			throw new Error('no-mic');
		}

		// Track active device
		const track = this.stream.getAudioTracks()[0];
		if (track) {
			const settings = track.getSettings();
			this._deviceId = settings.deviceId || null;
			this._deviceLabel = track.label || 'Default microphone';
			for (const cb of this.deviceCbs) cb({ deviceId: this._deviceId!, label: this._deviceLabel });
		}

		// Resume or create AudioContext (iOS requires resume after user gesture)
		if (this.ctx && this.ctx.state === 'suspended') {
			await this.ctx.resume();
		} else {
			this.ctx = new AudioContext();
		}

		this.analyser = this.ctx.createAnalyser();
		this.analyser.fftSize = FFT_SIZE;
		this.analyser.smoothingTimeConstant = 0;
		this.freqBuf = new Float32Array(this.analyser.frequencyBinCount);
		this.ctx.createMediaStreamSource(this.stream).connect(this.analyser);

		this.precompute(this.ctx.sampleRate);
		this.smoothPow = { Z: 0, A: 0, C: 0 };
		this.lastTickTime = 0;

		this._running = true;
		for (const cb of this.stateCbs) cb(true);
		this.frame = requestAnimationFrame(this.tick);
	}

	/* ── stop ── */
	stop() {
		if (!this._running) return;
		cancelAnimationFrame(this.frame);
		if (this.stream) {
			this.stream.getTracks().forEach((t) => t.stop());
			this.stream = null;
		}
		if (this.ctx) {
			this.ctx.close();
			this.ctx = null;
		}
		this.analyser = null;
		this.freqBuf = null;
		this._running = false;
		for (const cb of this.stateCbs) cb(false);
	}

	/* ── device management ── */
	async enumerateInputs(): Promise<AudioInput[]> {
		try {
			const devices = await navigator.mediaDevices.enumerateDevices();
			return devices
				.filter((d) => d.kind === 'audioinput' && d.deviceId)
				.map((d) => ({ deviceId: d.deviceId, label: d.label || `Microphone (${d.deviceId.slice(0, 8)})` }));
		} catch {
			return [];
		}
	}

	async switchDevice(deviceId: string): Promise<void> {
		// Save preference
		this._deviceId = deviceId;
		try { localStorage.setItem(DEVICE_KEY, deviceId); } catch {}

		if (!this._running) return;

		// Hot-swap: stop current stream and reconnect
		cancelAnimationFrame(this.frame);
		if (this.stream) {
			this.stream.getTracks().forEach((t) => t.stop());
		}

		try {
			this.stream = await navigator.mediaDevices.getUserMedia({
				audio: {
					echoCancellation: false,
					noiseSuppression: false,
					autoGainControl: false,
					deviceId: { exact: deviceId },
				},
			});
		} catch {
			// Fall back to default if exact fails
			this.stream = await navigator.mediaDevices.getUserMedia({
				audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
			});
		}

		const track = this.stream.getAudioTracks()[0];
		if (track) {
			const settings = track.getSettings();
			this._deviceId = settings.deviceId || deviceId;
			this._deviceLabel = track.label || 'Default microphone';
		}

		// Reconnect to existing AudioContext
		if (this.ctx && this.ctx.state !== 'closed') {
			this.analyser = this.ctx.createAnalyser();
			this.analyser.fftSize = FFT_SIZE;
			this.analyser.smoothingTimeConstant = 0;
			this.freqBuf = new Float32Array(this.analyser.frequencyBinCount);
			this.ctx.createMediaStreamSource(this.stream).connect(this.analyser);
			this.smoothPow = { Z: 0, A: 0, C: 0 };
			this.lastTickTime = 0;
		}

		// Load per-device calibration
		this.loadCalibration();

		for (const cb of this.deviceCbs) cb({ deviceId: this._deviceId!, label: this._deviceLabel });
		this.frame = requestAnimationFrame(this.tick);
	}

	/* ── calibration persistence ── */
	private calKey(): string {
		return this._deviceId ? `${STORAGE_KEY}_${this._deviceId}` : STORAGE_KEY;
	}

	loadCalibration() {
		this._userOffset = 0;
		this._isCalibrated = false;
		try {
			// Try per-device key first, fall back to global
			let raw = localStorage.getItem(this.calKey());
			if (!raw && this._deviceId) raw = localStorage.getItem(STORAGE_KEY);
			if (!raw) return;
			const data = JSON.parse(raw);
			const off = Number(data.offset);
			if (Number.isFinite(off)) {
				// Fine-tune range is ±10 dB
				this._userOffset = Math.max(-FINE_TUNE_LIMIT, Math.min(FINE_TUNE_LIMIT, off));
				this._isCalibrated = this._userOffset !== 0;
			}
		} catch {
			/* storage unavailable or corrupt */
		}
	}

	saveCalibration(offset: number, weighting: string) {
		try {
			localStorage.setItem(this.calKey(), JSON.stringify({ offset, weighting }));
		} catch {
			/* quota or private mode */
		}
		this._userOffset = offset;
		this._isCalibrated = true;
	}

	clearCalibration() {
		try {
			localStorage.removeItem(this.calKey());
		} catch {}
		this._userOffset = 0;
		this._isCalibrated = false;
	}
}

export const engine = new AudioEngine();
