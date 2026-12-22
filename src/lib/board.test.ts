import { describe, expect, it } from 'vitest';
import { CATEGORIES, answerFor, spinTicks } from './board';

describe('spinTicks', () => {
	const n = CATEGORIES.length;

	it('lands on the target tile from any start', () => {
		for (let from = 0; from < n; from++) {
			for (let to = 0; to < n; to++) {
				expect((from + spinTicks(from, to).length) % n).toBe(to);
			}
		}
	});

	it('runs at least four laps and only ever slows down', () => {
		const ticks = spinTicks(2, 4);
		const steps = ticks.map((t, i) => t - (ticks[i - 1] ?? 0));
		expect(ticks.length).toBeGreaterThanOrEqual(20);
		for (let i = 1; i < steps.length; i++) {
			expect(steps[i]).toBeGreaterThan(steps[i - 1]);
		}
		expect(steps.at(-1)).toBeCloseTo(520);
	});

	it('takes a few seconds, not more', () => {
		for (let to = 0; to < n; to++) {
			const end = spinTicks(0, to).at(-1)!;
			expect(end).toBeGreaterThan(3_500);
			expect(end).toBeLessThan(5_500);
		}
	});
});

describe('answerFor', () => {
	const track = { name: 'Take On Me', artists: ['a-ha', 'Someone'] };
	const by = (id: string) => CATEGORIES.find((c) => c.id === id)!;

	it('answers each category', () => {
		expect(answerFor(by('title'), track, 1985)).toBe('Take On Me');
		expect(answerFor(by('artist'), track, 1985)).toBe('a-ha');
		expect(answerFor(by('year'), track, 1985)).toBe('1985');
		expect(answerFor(by('decade'), track, 1985)).toBe('1980-tallet');
		expect(answerFor(by('range'), track, 1985)).toBe('1982–1988');
	});

	it('does not clamp decades outside the spectrum', () => {
		expect(answerFor(by('decade'), track, 1949)).toBe('1940-tallet');
	});
});
