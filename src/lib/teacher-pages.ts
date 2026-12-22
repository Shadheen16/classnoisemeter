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
		title: 'Printable voice level chart',
		blurb: 'A free 0–4 chart to download as a PDF (A4 or US Letter) or PNG.',
	},
	{
		href: '/classroom-voice-levels/',
		title: 'Classroom voice levels explained',
		blurb: 'What each level from 0 to 4 means and how to teach it in the first week.',
	},
	{
		href: '/classroom-noise-level-chart/',
		title: 'Classroom noise level chart',
		blurb: 'How loud each activity should be, with decibel ranges and meter settings.',
	},
	{
		href: '/how-to-use-a-noise-meter-in-class/',
		title: 'How to use a noise meter in class',
		blurb: 'Set-up, choosing thresholds and routines for every grade.',
	},
	{
		href: '/classroom-voice-level-meter/',
		title: 'Classroom voice level meter',
		blurb: 'Pair the 0–4 chart with a live meter and get reliable readings.',
	},
	{
		href: '/quiet-time-challenge/',
		title: 'Quiet Challenge timer',
		blurb: 'Turn quiet work into a class goal, with free reward ideas.',
	},
	{
		href: '/quiet-games-for-the-classroom/',
		title: 'Quiet games for the classroom',
		blurb: 'Calm games for transitions, wet play and older students.',
	},
	{
		href: '/calm-mode/',
		title: 'Calm classroom noise monitor',
		blurb: 'A minimal meter for older students, exams and libraries.',
	},
];
