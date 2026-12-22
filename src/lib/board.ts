// Board-game mode: a disco ball in the middle of five category tiles. Each
// round the ball's light runs around the ring, slows down and lands on the
// category everyone answers. Colours match the classic scorecard colours, so
// paper scorecards still work alongside the screen.

export const CATEGORIES = [
	{
		id: 'title',
		name: 'Sangtittel',
		short: 'Tittel',
		rule: 'Skriv ned tittelen. Nesten riktig? De andre avgjør om det gir poeng.',
		color: '#9bd94a'
	},
	{
		id: 'year',
		name: 'Nøyaktig år',
		short: 'Året',
		rule: 'Skriv ned året sangen kom ut. Poeng bare hvis det er helt riktig.',
		color: '#ff3d9a'
	},
	{
		id: 'artist',
		name: 'Artist eller band',
		short: 'Artist',
		rule: 'Skriv ned artisten. Ved samarbeid holder det med hovedartisten.',
		color: '#ffc23d'
	},
	{
		id: 'decade',
		name: 'Tiår',
		short: 'Tiår',
		rule: 'Skriv ned tiåret, for eksempel «80-tallet».',
		color: '#a35cff'
	},
	{
		id: 'range',
		name: '3 år opp eller ned',
		short: '± 3 år',
		rule: 'Skriv ned året. Poeng hvis du bommer med 3 år eller mindre.',
		color: '#3dd9f5'
	}
] as const;

export type Category = (typeof CATEGORIES)[number];

const FIRST_STEP_MS = 55;
const LAST_STEP_MS = 520;
const MIN_STEPS = 20; // four laps of the ring, at least

/**
 * Times (ms from start) at which the light moves one tile on. After the i-th
 * tick the light is on tile (from + i + 1) % n; the last tick lands on `to`.
 * Each step lasts longer than the one before: about 4.5 s in all.
 */
export function spinTicks(from: number, to: number, n = CATEGORIES.length) {
	const steps = MIN_STEPS + ((((to - from) % n) + n) % n);
	const growth = (LAST_STEP_MS / FIRST_STEP_MS) ** (1 / (steps - 1));
	const ticks: number[] = [];
	let t = 0;
	for (let i = 0; i < steps; i++)
		ticks.push((t += FIRST_STEP_MS * growth ** i));
	return ticks;
}

/** What counts as the right answer for a category, shown on the reveal. */
export function answerFor(
	category: Category,
	track: { name: string; artists: string[] },
	year: number
) {
	switch (category.id) {
		case 'title':
			return track.name;
		case 'artist':
			return track.artists[0] ?? '';
		case 'year':
			return String(year);
		case 'decade':
			return `${Math.floor(year / 10) * 10}-tallet`;
		case 'range':
			return `${year - 3}–${year + 3}`;
	}
}
