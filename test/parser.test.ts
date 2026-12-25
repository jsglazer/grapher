import { describe, it, expect } from 'vitest';
import { parseGrapherBlock } from '../src/parser';
import { parsePiecewiseLatex, parseDomainRestriction } from '../src/latexToMathjs';
import { Evaluator } from '../src/evaluator';

describe('parseGrapherBlock', () => {
	it('strips "y =" before a domain restriction, but not a comparison', () => {
		expect(parseGrapherBlock('eq: y = x+3 : x < 1').equations[0].equation).toBe(
			parseGrapherBlock('eq: x+3 : x < 1').equations[0].equation,
		);
		for (const op of ['<=', '>=', '!=', '=='])
			expect(parseGrapherBlock(`eq: (x ${op} 1) : x < 1`).equations[0].equation).toContain(
				`(x ${op} 1)`,
			);
	});

	it('requires an equation', () => {
		expect(() => parseGrapherBlock('title: x')).toThrow(/Missing required parameter: eq/);
	});

	it('parses a single equation with defaults', () => {
		const c = parseGrapherBlock('eq: y = x^2');
		expect(c.equations).toHaveLength(1);
		expect(c.equations[0].equation).toBe('x^2');
		expect(c.equations[0].lineColor).toBe('#1e56d9');
		expect(c.equations[0].lineWidth).toBe(2);
		expect(c.axisColor).toBe('#888888');
		expect(c.renderWidth).toBe('100%');
	});

	it('strips f(x) = prefixes and // labels', () => {
		const c = parseGrapherBlock('eq: f(x) = 2x + 1 // line');
		expect(c.equations[0].equation).toBe('2x + 1');
		expect(c.equations[0].label).toBe('line');
		expect(c.equations[0].rawEquation).toBe('f(x) = 2x + 1');
	});

	it('rejects eq: alongside eq1:', () => {
		expect(() => parseGrapherBlock('eq: x\neq1: x^2')).toThrow(/eq1:/);
	});

	it('parses multiple equations with sub-options and global fallbacks', () => {
		const c = parseGrapherBlock(
			[
				'linecolor: red',
				'eq1: y = x',
				'- linewidth: 3px',
				'- intx: true',
				'eq2: y = -x',
				'- points: {1,2} {3,4}',
			].join('\n'),
		);
		expect(c.equations[0].lineColor).toBe('red');
		expect(c.equations[0].lineWidth).toBe(3);
		expect(c.equations[0].showIntX).toBe(true);
		expect(c.equations[1].showIntX).toBe(false);
		expect(c.equations[1].points).toEqual([
			{ x: 1, y: 2 },
			{ x: 3, y: 4 },
		]);
	});

	it('parses params, eqloc, title and global points', () => {
		const c = parseGrapherBlock(
			'eq: a*x\nparams: a=2, b = 3.5\neqloc: LEFT\ntitle: T\npoints: {0,0}',
		);
		expect(c.params).toEqual({ a: 2, b: 3.5 });
		expect(c.eqLoc).toBe('left');
		expect(c.title).toBe('T');
		expect(c.globalPoints).toEqual([{ x: 0, y: 0 }]);
	});

	it('parses scalex/scaley (symmetric and min,max with blank side)', () => {
		const c = parseGrapherBlock('eq: x\nscalex: 5\nscaley: -2,');
		expect([c.xMin, c.xMax]).toEqual([-5, 5]);
		expect(c.yMin).toBe(-2);
		expect(c.yMax).toBeUndefined();
	});

	it('parses explicit axis bounds', () => {
		const c = parseGrapherBlock('eq: x\nxmin: -1\nxmax: 1e3\nymin: 0\nymax: 2');
		expect([c.xMin, c.xMax, c.yMin, c.yMax]).toEqual([-1, 1000, 0, 2]);
	});

	// Regression (Reliability Low): axis bounds are validated and surface an error.
	describe('axis bound validation', () => {
		it('rejects non-numeric bounds', () => {
			expect(() => parseGrapherBlock('eq: x\nxmin: abc')).toThrow(/Invalid xmin/);
			expect(() => parseGrapherBlock('eq: x\nymax: 1..2')).toThrow(/Invalid ymax/);
			expect(() => parseGrapherBlock('eq: x\nscalex: foo')).toThrow(/Invalid scalex/);
		});

		it('rejects infinite bounds', () => {
			expect(() => parseGrapherBlock('eq: x\nxmax: Infinity')).toThrow(/Invalid xmax/);
		});

		it('rejects reversed or empty ranges', () => {
			expect(() => parseGrapherBlock('eq: x\nxmin: 5\nxmax: 1')).toThrow(/Invalid x range/);
			expect(() => parseGrapherBlock('eq: x\nymin: 2\nymax: 2')).toThrow(/Invalid y range/);
			expect(() => parseGrapherBlock('eq: x\nscalex: 0')).toThrow(/non-zero/);
		});

		it('validates a one-sided x bound against the default range', () => {
			expect(() => parseGrapherBlock('eq: x\nxmin: 20')).toThrow(/Invalid x range/);
			expect(parseGrapherBlock('eq: x\nxmin: 5').xMin).toBe(5);
		});
	});

	// Regression (Architecture Low): boundary y-values are resolved by the parser.
	it('resolves piecewise boundary y-values using params', () => {
		const c = parseGrapherBlock('eq: y = a*x : x < 1\nparams: a=3');
		const b = c.equations[0].piecewiseBoundaries;
		expect(b).toHaveLength(1);
		expect(b![0]).toMatchObject({ x: 1, open: true, y: 3 });
	});

	it('leaves boundary y undefined when it is not finite', () => {
		const c = parseGrapherBlock('eq: y = 1/x : x >= 0');
		expect(c.equations[0].piecewiseBoundaries![0].y).toBeUndefined();
	});
});

describe('piecewise parsing', () => {
	it('parses domain restrictions into a NaN-else ternary', () => {
		const p = parseDomainRestriction('x+3 : x < 1')!;
		expect(p.mathExpr).toBe('((x < 1) ? (x+3) : (NaN))');
		expect(p.boundaries).toEqual([{ x: 1, open: true, pieceExpr: 'x+3' }]);
		expect(parseDomainRestriction('x+3')).toBeNull();
	});

	it('parses cases with an otherwise row as the else branch', () => {
		const p = parsePiecewiseLatex(
			'\\begin{cases} x^2 & x \\le 0 \\\\ 1 & \\text{otherwise} \\end{cases}',
		)!;
		const ev = new Evaluator(p.mathExpr);
		expect(ev.evaluate(-2)).toBe(4);
		expect(ev.evaluate(5)).toBe(1);
		expect(p.boundaries).toEqual([{ x: 0, open: false, pieceExpr: 'x^2' }]);
	});

	// Regression (Reliability Low): the last row's explicit condition is honoured.
	it('honours an explicit condition on the last cases row', () => {
		const p = parsePiecewiseLatex('\\begin{cases} x & x < 0 \\\\ 2 & x > 2 \\end{cases}')!;
		const ev = new Evaluator(p.mathExpr);
		expect(ev.evaluate(-1)).toBe(-1);
		expect(ev.evaluate(3)).toBe(2);
		expect(ev.evaluate(1)).toBeNaN();
		expect(p.boundaries.map((b) => b.x)).toEqual([0, 2]);
	});

	it('returns null for fewer than two rows', () => {
		expect(parsePiecewiseLatex('\\begin{cases} x & x < 0 \\end{cases}')).toBeNull();
		expect(parsePiecewiseLatex('x^2')).toBeNull();
	});

	it('is used by parseGrapherBlock for cases blocks', () => {
		const c = parseGrapherBlock(
			'eq: f(x) = \\begin{cases} -x & x < 0 \\\\ x & x \\geq 0 \\end{cases}',
		);
		const ev = new Evaluator(c.equations[0].equation);
		expect(ev.evaluate(-3)).toBe(3);
		expect(ev.evaluate(2)).toBe(2);
		expect(c.equations[0].piecewiseBoundaries).toHaveLength(2);
	});
});

// Regression: "y = expr : cond" used to keep "y = expr" and only plotted because the
// old evaluator executed the assignment; the allowlist now rejects assignments.
describe('domain restriction with a y = prefix', () => {
	it('strips the y = prefix before the expression', () => {
		const c = parseGrapherBlock('eq: y = x+3 : x <= 1');
		expect(c.equations[0].equation).toBe('((x <= 1) ? (x+3) : (NaN))');
		expect(new Evaluator(c.equations[0].equation).evaluate(0)).toBe(3);
	});

	it('leaves an = inside the condition alone', () => {
		expect(parseGrapherBlock('eq: x+3 : x >= 1').equations[0].equation).toBe(
			'((x >= 1) ? (x+3) : (NaN))',
		);
	});
});
