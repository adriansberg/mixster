import { describe, expect, it } from 'vitest';
import { DISCO_COLORS, STOP_COLOR, discoTicks } from './disco';

describe('discoTicks', () => {
	const ticks = discoTicks();
	const steps = ticks.map((t, i) => t - (ticks[i - 1] ?? 0));

	it('lands on red after about 30 seconds', () => {
		expect(ticks.at(-1)).toBeGreaterThan(29_000);
		expect(ticks.at(-1)).toBeLessThan(31_000);
	});

	it('flickers fast, then only ever slows down', () => {
		expect(steps[0]).toBeLessThan(200);
		expect(steps.at(-1)).toBeGreaterThan(1_000);
		for (let i = 1; i < steps.length; i++) {
			expect(steps[i]).toBeGreaterThanOrEqual(steps[i - 1]);
		}
	});

	it('keeps red out of the flicker', () => {
		expect(DISCO_COLORS).not.toContain(STOP_COLOR);
		expect(DISCO_COLORS).not.toContain('#ff6b4a');
	});
});
