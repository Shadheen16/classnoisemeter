/**
 * GA4 events. Does nothing unless GA_MEASUREMENT_ID (src/site-config.ts) is set,
 * because Layout.astro only defines window.gtag when it is. GA also only loads
 * on the production hostname (SITE_URL), not localhost or preview deploys.
 * Never send audio data, student data or free text.
 */

type Gtag = (command: 'event', name: string, params?: Record<string, string | number | boolean>) => void;

export type MeterEvent =
	| 'meter_start'
	| 'level_change'
	| 'goal_reached'
	| 'summary_copied'
	| 'poster_download'
	| 'poster_print';

export type PosterFormat = 'png' | 'pdf_a4' | 'pdf_letter' | 'pdf_a4_bw' | 'pdf_letter_bw';

export function track(name: MeterEvent, params: Record<string, string | number | boolean> = {}) {
	const gtag = (window as unknown as { gtag?: Gtag }).gtag;
	if (typeof gtag !== 'function') return;
	try {
		gtag('event', name, params);
	} catch {
		/* analytics must never break the meter */
	}
}
