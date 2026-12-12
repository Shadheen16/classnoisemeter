/**
 * Teacher pages, in one place: used by the footer, the homepage link row and the
 * "More for teachers" block at the end of each page.
 */

export interface TeacherPage {
	href: string;
	/** Short link text. */
	title: string;
	blurb: string;
}

export const TEACHER_PAGES: readonly TeacherPage[] = [
	{
		href: '/voice-level-chart/',
		title: 'Voice level chart',
		blurb: 'A free printable 0–4 poster that matches the meter. Print it or download a PNG.',
	},
	{
		href: '/how-to-use-a-noise-meter-in-class/',
		title: 'How to use a noise meter in class',
		blurb: 'Set-up, picking the right level, stopping false alarms and routines for every grade.',
	},
	{
		href: '/quiet-time-challenge/',
		title: 'Quiet-time challenge',
		blurb: 'Turn quiet work into a class goal, with free reward ideas that really work.',
	},
	{
		href: '/calm-mode/',
		title: 'Calm mode for older classes',
		blurb: 'A minimal meter with no cartoons, for middle school, high school, exams and libraries.',
	},
];
