import { describe, it, expect } from 'vitest';
import { Evaluator, rationalApprox, realPow, DEFAULT_EVAL_BUDGET_MS } from '../src/evaluator';

describe('rationalApprox', () => {
	it('finds simple fractions', () => {
		expect(rationalApprox(1 / 3)).toEqual([1, 3]);
		expect(rationalApprox(-2 / 5)).toEqual([-2, 5]);
		expect(rationalApprox(0.75)).toEqual([3, 4]);
	});

	it('handles integers and zero', () => {
		expect(rationalApprox(4)).toEqual([4, 1]);
		expect(rationalApprox(0)).toEqual([0, 1]);
	});

	it('returns null for irrationals beyond the denominator limit', () => {
		expect(rationalApprox(Math.PI, 100)).toBeNull();
	});
});

describe('realPow / pow override', () => {
	it('returns the real cube root of a negative base', () => {
		expect(realPow(-8, 1 / 3)).toBeCloseTo(-2);
		expect(new Evaluator('x^(1/3)').evaluate(-8)).toBeCloseTo(-2);
	});

	it('returns positive results for even numerators', () => {
		expect(new Evaluator('x^(2/3)').evaluate(-8)).toBeCloseTo(4);
	});

	it('returns NaN for even roots of negatives', () => {
		expect(new Evaluator('x^(1/2)').evaluate(-4)).toBeNaN();
	});

	it('behaves normally for non-negative bases', () => {
		expect(new Evaluator('x^2').evaluate(3)).toBe(9);
		expect(new Evaluator('x^0.5').evaluate(9)).toBe(3);
	});

	// Regression: non-number operands used to fall back to Math.pow(object, object) → NaN.
	it('delegates non-number operands to the original typed pow', () => {
		// sqrt(-4) is Complex 2i; (2i)^2 = -4 → re part, so abs((2i)^2) = 4
		expect(new Evaluator('abs(sqrt(-4)^2)').evaluate(0)).toBeCloseTo(4);
	});
});

describe('Evaluator', () => {
	it('evaluates with params', () => {
		expect(new Evaluator('a*x + b', { a: 2, b: 1 }).evaluate(3)).toBe(7);
	});

	it('returns NaN for non-number results', () => {
		expect(new Evaluator('x > 1').evaluate(2)).toBeNaN();
		expect(new Evaluator('sqrt(x)').evaluate(-1)).toBeNaN();
	});

	it('supports the aliases latexToMathjs emits (ln, arcsin, arccos, arctan)', () => {
		expect(new Evaluator('ln(x)').evaluate(Math.E)).toBeCloseTo(1);
		expect(new Evaluator('arcsin(x)').evaluate(1)).toBeCloseTo(Math.PI / 2);
		expect(new Evaluator('arccos(x)').evaluate(1)).toBeCloseTo(0);
		expect(new Evaluator('arctan(x)').evaluate(1)).toBeCloseTo(Math.PI / 4);
	});

	it('supports ternaries and chained comparisons', () => {
		const ev = new Evaluator('((0 < x < 2) ? (x) : (NaN))');
		expect(ev.evaluate(1)).toBe(1);
		expect(ev.evaluate(3)).toBeNaN();
	});

	it('samples steps+1 evenly spaced points', () => {
		const s = new Evaluator('x').sample(0, 10, 10);
		expect(s).toHaveLength(11);
		expect(s[0]).toBe(0);
		expect(s[10]).toBe(10);
	});

	it('finds x-intercepts', () => {
		const roots = new Evaluator('x^2 - 4').findXIntercepts(-10, 10);
		expect(roots).toHaveLength(2);
		expect(roots[0]).toBeCloseTo(-2, 6);
		expect(roots[1]).toBeCloseTo(2, 6);
	});

	it('finds a root that lands exactly on a grid point', () => {
		const roots = new Evaluator('x').findXIntercepts(-10, 10);
		expect(roots).toHaveLength(1);
		expect(roots[0]).toBeCloseTo(0, 9);
	});

	it('finds the y-intercept or null', () => {
		expect(new Evaluator('x + 3').findYIntercept()).toBe(3);
		expect(new Evaluator('1/x').findYIntercept()).toBeNull();
	});
});

// Regression (Security Medium + Low): expressions run on a restricted instance.
describe('Evaluator expression allowlist', () => {
	const rejected = [
		'sum(zeros(1500,1500)) + x',
		'zeros(10)',
		'ones(3,3)',
		'matrix([1,2])',
		'range(1,10)',
		'createUnit("aa")',
		'import({}, {})',
		'evaluate("1+1")',
		'parse("x")',
		'simplify("x")',
		'derivative("x^2", "x")',
		'f(t) = t^2',
		'a = 1',
		'[1, 2, 3]',
		'1:10',
		'x.constructor',
		'cos.constructor("return process")()',
		'y + 1',
	];
	for (const expr of rejected) {
		it(`rejects ${expr}`, () => {
			expect(() => new Evaluator(expr)).toThrow();
		});
	}

	it('createUnit from one expression cannot affect another', () => {
		expect(() => new Evaluator('createUnit("aa")')).toThrow();
		expect(() => new Evaluator('aa*2')).toThrow(/Unknown symbol/);
	});

	it('accepts declared params and constants', () => {
		expect(new Evaluator('k*pi + e - tau + phi', { k: 1 }).evaluate(0)).toBeCloseTo(
			Math.PI + Math.E - 2 * Math.PI + (1 + Math.sqrt(5)) / 2,
		);
	});
});

describe('Evaluator time budget', () => {
	it('has a sane default', () => {
		expect(DEFAULT_EVAL_BUDGET_MS).toBeGreaterThan(0);
	});

	it('stops sampling and flags budgetExceeded when out of time', () => {
		const ev = new Evaluator('x', {}, -1); // already past the deadline
		const s = ev.sample(0, 1, 100);
		expect(s).toHaveLength(101);
		expect(s.every((v) => Number.isNaN(v))).toBe(true);
		expect(ev.budgetExceeded).toBe(true);
	});

	it('stops root finding when out of time', () => {
		const ev = new Evaluator('x', {}, -1);
		expect(ev.findXIntercepts(-1, 1)).toEqual([]);
		expect(ev.budgetExceeded).toBe(true);
	});
});

// Regression (Performance Low): results are cached per range; grid points evaluated once.
describe('Evaluator caching', () => {
	function counting(expr: string) {
		const ev = new Evaluator(expr);
		let calls = 0;
		const orig = ev.evaluate.bind(ev);
		ev.evaluate = (x: number) => {
			calls++;
			return orig(x);
		};
		return { ev, calls: () => calls };
	}

	it('reuses samples for the same range', () => {
		const { ev, calls } = counting('x^2');
		const a = ev.sample(-1, 1, 50);
		const n = calls();
		const b = ev.sample(-1, 1, 50);
		expect(b).toBe(a);
		expect(calls()).toBe(n);
		ev.sample(-2, 2, 50);
		expect(calls()).toBeGreaterThan(n);
	});

	it('evaluates each grid point once in findXIntercepts', () => {
		const { ev, calls } = counting('x^2 + 1'); // no roots → no bisection
		ev.findXIntercepts(-10, 10, 100);
		expect(calls()).toBe(101);
		ev.findXIntercepts(-10, 10, 100);
		expect(calls()).toBe(101);
	});
});
