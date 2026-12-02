import { describe, it, expect } from 'vitest';
import {
	renderGraph,
	tickValues,
	computeYRange,
	PLOT_PAD,
	MAX_TICKS,
	GRID_ALPHA,
} from '../src/renderer';
import { parseGrapherBlock } from '../src/parser';
import { Evaluator } from '../src/evaluator';
import type { GraphConfig } from '../src/types';

// Records every call and property assignment made on a 2D context.
function stubContext() {
	const calls: string[] = [];
	const props: Array<[string, unknown]> = [];
	const target: Record<string, unknown> = {};
	const ctx = new Proxy(target, {
		get(_t, key: string) {
			if (key === 'measureText') return () => ({ width: 10 });
			if (key in target) return target[key];
			return (...args: unknown[]) => {
				calls.push(`${key}(${args.join(',')})`);
			};
		},
		set(_t, key: string, value: unknown) {
			target[key] = value;
			props.push([key, value]);
			return true;
		},
	}) as unknown as CanvasRenderingContext2D;
	return { ctx, calls, props };
}

function render(block: string) {
	const config = parseGrapherBlock(block);
	const evaluators = config.equations.map((eq) => new Evaluator(eq.equation, config.params ?? {}));
	const stub = stubContext();
	renderGraph(stub.ctx, 600, 390, config, evaluators);
	return stub;
}

describe('renderGraph smoke test', () => {
	it('draws a simple graph', () => {
		const { calls } = render('eq: y = x^2\n- intx: true\n- inty: true\ntitle: Parabola');
		expect(calls.some((c) => c.startsWith('clearRect'))).toBe(true);
		expect(calls.filter((c) => c.startsWith('lineTo')).length).toBeGreaterThan(100);
		expect(calls.filter((c) => c.startsWith('arc')).length).toBeGreaterThan(0); // intercept dots
		expect(calls.some((c) => c.startsWith('fillText(Parabola'))).toBe(true);
	});

	it('draws piecewise, points, styles and multiple equations', () => {
		const { calls } = render(
			[
				'eq1: y = x : x < 1',
				'- linestyle: dash',
				'eq2: y = -x',
				'- linestyle: double',
				'- points: {1,-1}',
				'points: {0,0}',
				'scaley: -5,5',
			].join('\n'),
		);
		expect(calls.some((c) => c === 'setLineDash(8,4)')).toBe(true);
		expect(calls.filter((c) => c.startsWith('arc')).length).toBeGreaterThanOrEqual(3);
	});

	it('exports the padding used for the label overlay', () => {
		expect(PLOT_PAD).toEqual({ top: 20, topTitle: 38, right: 20, bottom: 42, left: 58 });
	});

	// Regression (Reliability Low): grid alpha uses globalAlpha, not a hex suffix.
	it('applies grid alpha via globalAlpha and keeps the axis colour intact', () => {
		const { props } = render('eq: x\naxis: #ccc');
		expect(props).toContainEqual(['globalAlpha', GRID_ALPHA]);
		const strokes = props.filter(([k]) => k === 'strokeStyle').map(([, v]) => v);
		expect(strokes).toContain('#ccc');
		expect(strokes.some((s) => typeof s === 'string' && s.startsWith('#ccc') && s !== '#ccc')).toBe(
			false,
		);
	});

	// Regression (Reliability Medium): extreme ranges no longer hang the tick loops.
	it('terminates for a range below the floating-point ULP of its values', () => {
		const config: GraphConfig = {
			equations: parseGrapherBlock('eq: x').equations,
			axisColor: '#888888',
			renderWidth: '100%',
			xMin: 1e17,
			xMax: 100000000000000016,
			yMin: 1e17,
			yMax: 100000000000000016,
		};
		const stub = stubContext();
		renderGraph(stub.ctx, 600, 390, config, [new Evaluator('x')]);
		expect(stub.calls.length).toBeGreaterThan(0);
	});

	it('draws a message instead of a graph for an invalid x range', () => {
		const config: GraphConfig = {
			equations: parseGrapherBlock('eq: x').equations,
			axisColor: '#888888',
			renderWidth: '100%',
			xMin: 5,
			xMax: 5,
		};
		const stub = stubContext();
		renderGraph(stub.ctx, 600, 390, config, [new Evaluator('x')]);
		expect(stub.calls.some((c) => c.startsWith('fillText(Grapher: invalid x range'))).toBe(true);
		expect(stub.calls.some((c) => c.startsWith('lineTo'))).toBe(false);
	});

	it('warns when the evaluation budget is exceeded', () => {
		const config = parseGrapherBlock('eq: x');
		const stub = stubContext();
		renderGraph(stub.ctx, 600, 390, config, [new Evaluator('x', {}, -1)]);
		expect(stub.calls.some((c) => c.includes('too slow'))).toBe(true);
	});
});

describe('tickValues', () => {
	it('returns multiples of the spacing inside the range', () => {
		expect(tickValues(-10, 10, 5)).toEqual([-10, -5, 0, 5, 10]);
		expect(tickValues(0.3, 2.1, 0.5)).toEqual([0.5, 1, 1.5, 2]);
	});

	it('terminates and stays bounded when spacing is below the ULP', () => {
		const ticks = tickValues(1e17, 100000000000000016, 2);
		expect(ticks.length).toBeLessThanOrEqual(MAX_TICKS);
	});

	it('returns [] for unusable input or too many ticks', () => {
		expect(tickValues(0, 10, 0)).toEqual([]);
		expect(tickValues(0, 10, -1)).toEqual([]);
		expect(tickValues(NaN, 10, 1)).toEqual([]);
		expect(tickValues(10, 0, 1)).toEqual([]);
		expect(tickValues(0, 1e6, 1)).toEqual([]);
	});
});

describe('computeYRange', () => {
	const base = { equations: [], axisColor: '#888', renderWidth: '100%' };

	it('uses explicit bounds', () => {
		expect(computeYRange({ ...base, yMin: -1, yMax: 1 }, [[100]])).toEqual([-1, 1]);
	});

	it('fits the samples with padding', () => {
		const [lo, hi] = computeYRange(base, [[0, 10]]);
		expect(lo).toBeCloseTo(-1.2);
		expect(hi).toBeCloseTo(11.2);
	});

	it('falls back when there are no finite samples', () => {
		expect(computeYRange(base, [[NaN, Infinity]])).toEqual([-10, 10]);
	});

	it('repairs a one-sided bound on the wrong side of the data', () => {
		expect(computeYRange({ ...base, yMin: 50 }, [[0, 1]])).toEqual([50, 70]);
	});
});
