// The disco-ball timer: the light flickers fast, slows down like a roulette
// wheel, and lands on red. Red never shows up in the flicker, so it only ever
// means "stop".

import { DECADES } from './decades';

/** The decade colours, minus the 80s orange-red that reads too close to stop. */
export const DISCO_COLORS = DECADES.filter((d) => d.start !== 1980).map(
	(d) => d.color
);
export const STOP_COLOR = '#ff2d40';

const FLICKER_MS = 140; // ~7 colour changes a second
const FLICKER_FOR_MS = 21_000;
const SLOWDOWN = 1.15; // each slow step lasts 15% longer than the last
const LAST_STEP_MS = 1_200; // keep slowing until steps take this long

/**
 * Times (ms from start) at which the colour changes. The last one is the
 * landing on red: ~21 s of flicker plus ~9 s of slowdown, about 30 s in all.
 */
export function discoTicks(): number[] {
	const ticks: number[] = [];
	let t = 0;
	let step = FLICKER_MS;
	while (t < FLICKER_FOR_MS) ticks.push((t += step));
	while (step < LAST_STEP_MS) ticks.push((t += step *= SLOWDOWN));
	return ticks;
}
