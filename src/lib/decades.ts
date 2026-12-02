// The decade spectrum: the game is about *when*, so colour encodes the era.
// Eight decades, 1950–2029, each with its own hue along one continuous ramp.

export const DECADES = [
	{ start: 1950, color: '#2ec4b6' },
	{ start: 1960, color: '#9bd94a' },
	{ start: 1970, color: '#ffc23d' },
	{ start: 1980, color: '#ff6b4a' },
	{ start: 1990, color: '#ff3d9a' },
	{ start: 2000, color: '#a35cff' },
	{ start: 2010, color: '#4d7cff' },
	{ start: 2020, color: '#3dd9f5' }
] as const;

const FIRST_YEAR = DECADES[0].start;
const SPAN = DECADES.length * 10;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** The decade a year belongs to; years outside the range clamp to the ends. */
export function decadeOf(year: number) {
	const i = Math.floor((year - FIRST_YEAR) / 10);
	return DECADES[Math.min(DECADES.length - 1, Math.max(0, i))];
}

/** 0..1 position of a year along the spectrum (centre of its year slot). */
export function timelinePosition(year: number) {
	return clamp01((year - FIRST_YEAR + 0.5) / SPAN);
}

/** CSS gradient with each colour centred in its decade band. */
export const SPECTRUM = `linear-gradient(90deg, ${DECADES.map(
	(d, i) => `${d.color} ${((i + 0.5) / DECADES.length) * 100}%`
).join(', ')})`;
