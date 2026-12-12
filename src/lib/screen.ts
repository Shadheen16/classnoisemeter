/**
 * Fullscreen (with a fill-the-window fallback for iPhone and refused requests)
 * and screen wake lock.
 */

type WebkitEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
type WebkitDoc = Document & {
	webkitFullscreenElement?: Element | null;
	webkitExitFullscreen?: () => Promise<void> | void;
};

const WINDOW_CLASS = 'pseudo-fullscreen';

export type FullscreenMode = 'native' | 'window' | 'none';

export function supportsNativeFullscreen(el: HTMLElement): boolean {
	const w = el as WebkitEl;
	return typeof w.requestFullscreen === 'function' || typeof w.webkitRequestFullscreen === 'function';
}

export function fullscreenMode(el: HTMLElement): FullscreenMode {
	const d = document as WebkitDoc;
	if ((d.fullscreenElement ?? d.webkitFullscreenElement) === el) return 'native';
	if (el.classList.contains(WINDOW_CLASS)) return 'window';
	return 'none';
}

function setWindowMode(el: HTMLElement, on: boolean) {
	el.classList.toggle(WINDOW_CLASS, on);
	document.documentElement.classList.toggle('nm-lock-scroll', on);
}

/** Try real fullscreen; fall back to filling the window. Returns the mode reached. */
export async function enterFullscreen(el: HTMLElement): Promise<FullscreenMode> {
	const w = el as WebkitEl;
	try {
		if (typeof w.requestFullscreen === 'function') await w.requestFullscreen();
		else if (typeof w.webkitRequestFullscreen === 'function') await w.webkitRequestFullscreen();
		else throw new Error('unsupported');
		setWindowMode(el, false);
		return 'native';
	} catch {
		setWindowMode(el, true);
		return 'window';
	}
}

export async function exitFullscreen(el: HTMLElement) {
	setWindowMode(el, false);
	const d = document as WebkitDoc;
	try {
		if (d.fullscreenElement) await d.exitFullscreen();
		else if (d.webkitFullscreenElement && d.webkitExitFullscreen) await d.webkitExitFullscreen();
	} catch {
		/* already exited */
	}
}

export function onFullscreenChange(cb: () => void) {
	document.addEventListener('fullscreenchange', cb);
	document.addEventListener('webkitfullscreenchange', cb);
}

/* ═══════ Wake lock ═══════ */
export class ScreenWakeLock {
	private sentinel: WakeLockSentinel | null = null;
	private wanted = false;

	constructor() {
		document.addEventListener('visibilitychange', () => {
			if (this.wanted && document.visibilityState === 'visible') void this.request();
		});
	}

	async acquire() {
		this.wanted = true;
		await this.request();
	}

	release() {
		this.wanted = false;
		this.sentinel?.release().catch(() => {});
		this.sentinel = null;
	}

	private async request() {
		if (!('wakeLock' in navigator)) return;
		try {
			this.sentinel = await navigator.wakeLock.request('screen');
		} catch {
			/* denied, or page not visible */
		}
	}
}
