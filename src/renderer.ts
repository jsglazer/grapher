import { DEFAULT_X_MAX, DEFAULT_X_MIN, EquationConfig, GraphConfig } from './types';
import { Evaluator } from './evaluator';

const STEPS = 800;
// Plot padding in CSS pixels. Exported so main.ts positions the label overlay
// against the same plot box (top uses topTitle when the graph has a title).
export const PLOT_PAD = { top: 20, topTitle: 38, right: 20, bottom: 42, left: 58 } as const;
const DOT_RADIUS = 4;
// Hard cap on grid lines / ticks per axis, whatever the range.
export const MAX_TICKS = 200;
// Grid lines are the axis colour at this opacity (was a hex alpha suffix '28').
export const GRID_ALPHA = 0x28 / 255;

function getLineDash(style: string | undefined): number[] {
	switch (style) {
		case 'dash':
			return [8, 4];
		case 'dash-double':
			return [10, 4, 4, 4];
		default:
			return [];
	}
}

function niceTickSpacing(range: number, targetTicks = 8): number {
	const rough = range / targetTicks;
	const exp = Math.floor(Math.log10(rough));
	const f = rough / Math.pow(10, exp);
	let nice: number;
	if (f < 1.5) nice = 1;
	else if (f < 3.5) nice = 2;
	else if (f < 7.5) nice = 5;
	else nice = 10;
	return nice * Math.pow(10, exp);
}

// Tick values k*spacing inside [min, max], generated from an integer index so the
// loop always terminates (a float-accumulating loop stalls when spacing is below
// the ULP of the axis values). Returns [] for unusable input or more than maxTicks.
export function tickValues(
	min: number,
	max: number,
	spacing: number,
	maxTicks = MAX_TICKS,
): number[] {
	if (!isFinite(min) || !isFinite(max) || !isFinite(spacing) || spacing <= 0 || max < min)
		return [];
	const first = Math.ceil(min / spacing);
	const last = Math.floor(max / spacing + 1e-9);
	const count = last - first + 1;
	if (!isFinite(count) || count <= 0 || count > maxTicks) return [];
	const ticks: number[] = [];
	for (let i = 0; i < count; i++) {
		const v = (first + i) * spacing;
		if (ticks.length > 0 && v === ticks[ticks.length - 1]) continue;
		ticks.push(v);
	}
	return ticks;
}

function isValidRange(lo: number, hi: number): boolean {
	const span = hi - lo;
	return isFinite(lo) && isFinite(hi) && isFinite(span) && span > 0;
}

function formatLabel(value: number): string {
	if (Math.abs(value) < 1e-10) return '0';
	if (Math.abs(value) >= 10000 || Math.abs(value) < 0.01) return value.toExponential(1);
	return parseFloat(value.toPrecision(4)).toString();
}

function formatCoord(n: number): string {
	if (Math.abs(n) < 1e-10) return '0';
	return parseFloat(n.toPrecision(4)).toString();
}

function drawDot(ctx: CanvasRenderingContext2D, cx: number, cy: number, color: string) {
	ctx.save();
	ctx.fillStyle = color;
	ctx.strokeStyle = '#ffffff';
	ctx.lineWidth = 1.5;
	ctx.beginPath();
	ctx.arc(cx, cy, DOT_RADIUS, 0, Math.PI * 2);
	ctx.fill();
	ctx.stroke();
	ctx.restore();
}

function drawOpenCircle(ctx: CanvasRenderingContext2D, cx: number, cy: number, color: string) {
	ctx.save();
	ctx.fillStyle = '#ffffff';
	ctx.strokeStyle = color;
	ctx.lineWidth = 2;
	ctx.beginPath();
	ctx.arc(cx, cy, DOT_RADIUS, 0, Math.PI * 2);
	ctx.fill();
	ctx.stroke();
	ctx.restore();
}

function drawCoordLabel(
	ctx: CanvasRenderingContext2D,
	text: string,
	dotX: number,
	dotY: number,
	color = '#000000',
) {
	ctx.save();
	ctx.font = 'bold 10px monospace';
	const tw = ctx.measureText(text).width;
	const th = 11;
	const px = 3,
		py = 2;
	const lx = dotX + DOT_RADIUS + 3;
	const ly = dotY - th - DOT_RADIUS - 1;
	ctx.fillStyle = '#ffffff';
	ctx.fillRect(lx - px, ly - py, tw + px * 2, th + py * 2);
	ctx.fillStyle = color;
	ctx.textAlign = 'left';
	ctx.textBaseline = 'top';
	ctx.fillText(text, lx, ly);
	ctx.restore();
}

function drawTitle(ctx: CanvasRenderingContext2D, title: string, plotX: number, plotW: number) {
	ctx.save();
	ctx.font = 'bold 13px sans-serif';
	const tw = ctx.measureText(title).width;
	const boxW = tw + 16;
	const boxH = 22;
	const bx = plotX + (plotW - boxW) / 2;
	const by = 5;
	ctx.fillStyle = '#ffffff';
	ctx.fillRect(bx, by, boxW, boxH);
	ctx.strokeStyle = '#cccccc';
	ctx.lineWidth = 0.5;
	ctx.strokeRect(bx, by, boxW, boxH);
	ctx.fillStyle = '#000000';
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.fillText(title, bx + boxW / 2, by + boxH / 2);
	ctx.restore();
}

interface Frame {
	ctx: CanvasRenderingContext2D;
	pad: { top: number; right: number; bottom: number; left: number };
	plotW: number;
	plotH: number;
	xMin: number;
	xMax: number;
	yMin: number;
	yMax: number;
	toX: (x: number) => number;
	toY: (y: number) => number;
	axisX: number;
	axisY: number;
	axisColor: string;
}

// y range: explicit bounds when both are set, otherwise fitted to the samples.
export function computeYRange(config: GraphConfig, allSamples: number[][]): [number, number] {
	if (
		config.yMin !== undefined &&
		config.yMax !== undefined &&
		isValidRange(config.yMin, config.yMax)
	) {
		return [config.yMin, config.yMax];
	}
	let lo = Infinity,
		hi = -Infinity;
	for (const samples of allSamples) {
		for (const v of samples) {
			if (!isFinite(v)) continue;
			if (v < lo) lo = v;
			if (v > hi) hi = v;
		}
	}
	let yMin: number, yMax: number;
	if (lo > hi) {
		yMin = -10;
		yMax = 10;
	} else {
		const pad = (hi - lo) * 0.12 || 1;
		yMin = config.yMin ?? lo - pad;
		yMax = config.yMax ?? hi + pad;
	}
	if (!isValidRange(yMin, yMax)) {
		// One-sided bound on the wrong side of the data, or an overflowing span.
		if (config.yMin !== undefined && isFinite(config.yMin)) return [config.yMin, config.yMin + 20];
		if (config.yMax !== undefined && isFinite(config.yMax)) return [config.yMax - 20, config.yMax];
		return [-10, 10];
	}
	return [yMin, yMax];
}

function drawGrid(f: Frame, xTicks: number[], yTicks: number[]) {
	const { ctx, pad, plotW, plotH } = f;
	ctx.save();
	ctx.strokeStyle = f.axisColor;
	ctx.globalAlpha = GRID_ALPHA;
	ctx.lineWidth = 0.5;
	for (const x of xTicks) {
		const cx = f.toX(x);
		ctx.beginPath();
		ctx.moveTo(cx, pad.top);
		ctx.lineTo(cx, pad.top + plotH);
		ctx.stroke();
	}
	for (const y of yTicks) {
		const cy = f.toY(y);
		ctx.beginPath();
		ctx.moveTo(pad.left, cy);
		ctx.lineTo(pad.left + plotW, cy);
		ctx.stroke();
	}
	ctx.restore();
}

function drawAxes(f: Frame) {
	const { ctx, pad, plotW, plotH } = f;
	ctx.save();
	ctx.strokeStyle = f.axisColor;
	ctx.lineWidth = 1.5;
	ctx.beginPath();
	ctx.moveTo(pad.left, f.axisY);
	ctx.lineTo(pad.left + plotW, f.axisY);
	ctx.stroke();
	ctx.beginPath();
	ctx.moveTo(f.axisX, pad.top);
	ctx.lineTo(f.axisX, pad.top + plotH);
	ctx.stroke();
	ctx.restore();
}

function drawTicks(
	f: Frame,
	xTicks: number[],
	yTicks: number[],
	xSpacing: number,
	ySpacing: number,
) {
	const { ctx, pad, plotH, axisX, axisY } = f;
	ctx.save();
	ctx.strokeStyle = f.axisColor;
	ctx.fillStyle = f.axisColor;
	ctx.lineWidth = 1;
	ctx.font = '11px monospace';

	const xLabelBelow = axisY <= pad.top + plotH - 20;
	ctx.textAlign = 'center';
	ctx.textBaseline = xLabelBelow ? 'top' : 'bottom';
	for (const x of xTicks) {
		if (Math.abs(x) < xSpacing * 0.01) continue;
		const cx = f.toX(x);
		ctx.beginPath();
		ctx.moveTo(cx, axisY - 4);
		ctx.lineTo(cx, axisY + 4);
		ctx.stroke();
		ctx.fillText(formatLabel(x), cx, xLabelBelow ? axisY + 6 : axisY - 6);
	}

	const yLabelLeft = axisX >= pad.left + 20;
	ctx.textAlign = yLabelLeft ? 'right' : 'left';
	ctx.textBaseline = 'middle';
	for (const y of yTicks) {
		if (Math.abs(y) < ySpacing * 0.01) continue;
		const cy = f.toY(y);
		ctx.beginPath();
		ctx.moveTo(axisX - 4, cy);
		ctx.lineTo(axisX + 4, cy);
		ctx.stroke();
		ctx.fillText(formatLabel(y), yLabelLeft ? axisX - 8 : axisX + 8, cy);
	}

	if (f.yMin < 0 && f.yMax > 0 && f.xMin < 0 && f.xMax > 0) {
		ctx.textAlign = 'right';
		ctx.textBaseline = 'top';
		ctx.fillText('0', axisX - 6, axisY + 4);
	}
	ctx.restore();
}

function drawCurve(f: Frame, eq: EquationConfig, samples: number[]) {
	const { ctx } = f;
	const jumpThreshold = 0.4 * (f.yMax - f.yMin);
	const xStep = (f.xMax - f.xMin) / STEPS;

	ctx.strokeStyle = eq.lineColor;
	ctx.lineWidth = eq.lineWidth;
	ctx.lineJoin = 'round';
	ctx.lineCap = 'round';
	ctx.setLineDash(getLineDash(eq.lineStyle));
	ctx.beginPath();
	let penDown = false;

	for (let i = 0; i <= STEPS; i++) {
		const y = samples[i];
		if (!isFinite(y)) {
			penDown = false;
			continue;
		}
		if (penDown && i > 0 && isFinite(samples[i - 1])) {
			if (Math.abs(y - samples[i - 1]) > jumpThreshold) penDown = false;
		}
		const cx = f.toX(f.xMin + i * xStep);
		const cy = f.toY(y);
		if (!penDown) {
			ctx.moveTo(cx, cy);
			penDown = true;
		} else ctx.lineTo(cx, cy);
	}

	if (eq.lineStyle === 'double') {
		ctx.save();
		ctx.translate(-1.5, 0);
		ctx.stroke();
		ctx.restore();
		ctx.save();
		ctx.translate(1.5, 0);
		ctx.stroke();
		ctx.restore();
	} else {
		ctx.stroke();
	}
	ctx.setLineDash([]);
}

function drawPoints(f: Frame, points: Array<{ x: number; y: number }>, color: string) {
	for (const pt of points) {
		if (pt.x < f.xMin || pt.x > f.xMax || pt.y < f.yMin || pt.y > f.yMax) continue;
		const cx = f.toX(pt.x);
		const cy = f.toY(pt.y);
		drawDot(f.ctx, cx, cy, color);
		drawCoordLabel(f.ctx, `(${formatCoord(pt.x)}, ${formatCoord(pt.y)})`, cx, cy, color);
	}
}

function drawAnnotations(f: Frame, eq: EquationConfig, ev: Evaluator) {
	const { ctx } = f;

	// Piecewise boundary circles
	for (const b of eq.piecewiseBoundaries ?? []) {
		if (b.y === undefined || !isFinite(b.y)) continue;
		if (b.x < f.xMin || b.x > f.xMax) continue;
		const cx = f.toX(b.x);
		const cy = f.toY(b.y);
		if (b.open) drawOpenCircle(ctx, cx, cy, eq.lineColor);
		else drawDot(ctx, cx, cy, eq.lineColor);
	}

	// X-intercept dots + coord labels
	if (eq.showIntX) {
		for (const rootX of ev.findXIntercepts(f.xMin, f.xMax)) {
			const cx = f.toX(rootX);
			const cy = f.toY(0);
			drawDot(ctx, cx, cy, eq.lineColor);
			drawCoordLabel(ctx, `(${formatCoord(rootX)}, 0)`, cx, cy, eq.lineColor);
		}
	}

	// Y-intercept dot + coord label
	if (eq.showIntY && f.xMin <= 0 && f.xMax >= 0) {
		const yi = ev.findYIntercept();
		if (yi !== null) {
			const cx = f.toX(0);
			const cy = f.toY(yi);
			drawDot(ctx, cx, cy, eq.lineColor);
			drawCoordLabel(ctx, `(0, ${formatCoord(yi)})`, cx, cy, eq.lineColor);
		}
	}

	// User-defined points (per-equation)
	if (eq.points) drawPoints(f, eq.points, eq.pointColor ?? eq.lineColor);
}

function drawMessage(ctx: CanvasRenderingContext2D, text: string, x: number, y: number) {
	ctx.save();
	ctx.font = '12px sans-serif';
	ctx.fillStyle = '#c0392b';
	ctx.textAlign = 'left';
	ctx.textBaseline = 'top';
	ctx.fillText(text, x, y);
	ctx.restore();
}

export function renderGraph(
	ctx: CanvasRenderingContext2D,
	width: number,
	height: number,
	config: GraphConfig,
	evaluators: Evaluator[],
): void {
	ctx.clearRect(0, 0, width, height);

	const pad = {
		top: config.title ? PLOT_PAD.topTitle : PLOT_PAD.top,
		right: PLOT_PAD.right,
		bottom: PLOT_PAD.bottom,
		left: PLOT_PAD.left,
	};

	const xMin = config.xMin ?? DEFAULT_X_MIN;
	const xMax = config.xMax ?? DEFAULT_X_MAX;
	if (!isValidRange(xMin, xMax)) {
		drawMessage(ctx, `Grapher: invalid x range [${xMin}, ${xMax}]`, pad.left, pad.top);
		return;
	}

	const allSamples = evaluators.map((ev) => ev.sample(xMin, xMax, STEPS));
	const [yMin, yMax] = computeYRange(config, allSamples);

	const plotW = width - pad.left - pad.right;
	const plotH = height - pad.top - pad.bottom;
	const toX = (x: number) => pad.left + ((x - xMin) / (xMax - xMin)) * plotW;
	const toY = (y: number) => pad.top + plotH - ((y - yMin) / (yMax - yMin)) * plotH;

	const f: Frame = {
		ctx,
		pad,
		plotW,
		plotH,
		xMin,
		xMax,
		yMin,
		yMax,
		toX,
		toY,
		axisY: Math.max(pad.top, Math.min(pad.top + plotH, toY(0))),
		axisX: Math.max(pad.left, Math.min(pad.left + plotW, toX(0))),
		axisColor: config.axisColor,
	};

	const xSpacing = niceTickSpacing(xMax - xMin);
	const ySpacing = niceTickSpacing(yMax - yMin);
	const xTicks = tickValues(xMin, xMax, xSpacing);
	const yTicks = tickValues(yMin, yMax, ySpacing);

	drawGrid(f, xTicks, yTicks);
	drawAxes(f);
	drawTicks(f, xTicks, yTicks, xSpacing, ySpacing);

	// Curves + annotations (clipped to the plot box)
	ctx.save();
	ctx.beginPath();
	ctx.rect(pad.left, pad.top, plotW, plotH);
	ctx.clip();
	for (let ei = 0; ei < config.equations.length; ei++) {
		drawCurve(f, config.equations[ei], allSamples[ei]);
		drawAnnotations(f, config.equations[ei], evaluators[ei]);
	}
	// Standalone global points — black dot, black text
	if (config.globalPoints) drawPoints(f, config.globalPoints, '#000000');
	ctx.restore();

	// --- Title (drawn on top, outside clip) ---
	if (config.title) drawTitle(ctx, config.title, pad.left, plotW);

	if (evaluators.some((ev) => ev.budgetExceeded)) {
		drawMessage(
			ctx,
			'Grapher: equation too slow to evaluate; graph is incomplete',
			pad.left + 4,
			pad.top + 4,
		);
	}
}
