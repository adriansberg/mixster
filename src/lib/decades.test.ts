import { describe, expect, it } from 'vitest';
import { decadeOf, timelinePosition } from './decades';

describe('decadeOf', () => {
	it('maps a year to its decade', () => {
		expect(decadeOf(1985).start).toBe(1980);
		expect(decadeOf(2000).start).toBe(2000);
		expect(decadeOf(1999).start).toBe(1990);
	});

	it('clamps years outside 1950–2029 to the end decades', () => {
		expect(decadeOf(1938).start).toBe(1950);
		expect(decadeOf(2031).start).toBe(2020);
	});
});

describe('timelinePosition', () => {
	it('places years proportionally and clamps to 0..1', () => {
		expect(timelinePosition(1990)).toBeCloseTo(40.5 / 80);
		expect(timelinePosition(1900)).toBe(0);
		expect(timelinePosition(2100)).toBe(1);
	});
});
