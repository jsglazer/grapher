import {
	create,
	EvalFunction,
	MathNode,
	compileDependencies,
	parseDependencies,
	addDependencies,
	subtractDependencies,
	multiplyDependencies,
	divideDependencies,
	powDependencies,
	unaryMinusDependencies,
	unaryPlusDependencies,
	modDependencies,
	factorialDependencies,
	largerDependencies,
	smallerDependencies,
	largerEqDependencies,
	smallerEqDependencies,
	equalDependencies,
	unequalDependencies,
	andDependencies,
	orDependencies,
	notDependencies,
	xorDependencies,
	sinDependencies,
	cosDependencies,
	tanDependencies,
	secDependencies,
	cscDependencies,
	cotDependencies,
	asinDependencies,
	acosDependencies,
	atanDependencies,
	atan2Dependencies,
	sinhDependencies,
	coshDependencies,
	tanhDependencies,
	sechDependencies,
	cschDependencies,
	cothDependencies,
	asinhDependencies,
	acoshDependencies,
	atanhDependencies,
	sqrtDependencies,
	cbrtDependencies,
	nthRootDependencies,
	absDependencies,
	expDependencies,
	expm1Dependencies,
	logDependencies,
	log10Dependencies,
	log2Dependencies,
	log1pDependencies,
	floorDependencies,
	ceilDependencies,
	roundDependencies,
	fixDependencies,
	signDependencies,
	minDependencies,
	maxDependencies,
	hypotDependencies,
	gammaDependencies,
	piDependencies,
	eDependencies,
	tauDependencies,
	phiDependencies,
	InfinityDependencies,
} from 'mathjs';

// Scoped mathjs instance: only the factories that plotting needs. This keeps the
// bundle small and, together with the AST allowlist below, means a note cannot
// call createUnit/import/evaluate/matrix constructors or other costly functions.
const math = create({
	compileDependencies,
	parseDependencies,
	addDependencies,
	subtractDependencies,
	multiplyDependencies,
	divideDependencies,
	powDependencies,
	unaryMinusDependencies,
	unaryPlusDependencies,
	modDependencies,
	factorialDependencies,
	largerDependencies,
	smallerDependencies,
	largerEqDependencies,
	smallerEqDependencies,
	equalDependencies,
	unequalDependencies,
	andDependencies,
	orDependencies,
	notDependencies,
	xorDependencies,
	sinDependencies,
	cosDependencies,
	tanDependencies,
	secDependencies,
	cscDependencies,
	cotDependencies,
	asinDependencies,
	acosDependencies,
	atanDependencies,
	atan2Dependencies,
	sinhDependencies,
	coshDependencies,
	tanhDependencies,
	sechDependencies,
	cschDependencies,
	cothDependencies,
	asinhDependencies,
	acoshDependencies,
	atanhDependencies,
	sqrtDependencies,
	cbrtDependencies,
	nthRootDependencies,
	absDependencies,
	expDependencies,
	expm1Dependencies,
	logDependencies,
	log10Dependencies,
	log2Dependencies,
	log1pDependencies,
	floorDependencies,
	ceilDependencies,
	roundDependencies,
	fixDependencies,
	signDependencies,
	minDependencies,
	maxDependencies,
	hypotDependencies,
	gammaDependencies,
	piDependencies,
	eDependencies,
	tauDependencies,
	phiDependencies,
	InfinityDependencies,
});

// Functions an equation may call (FunctionNode names). ln/arcsin/arccos/arctan
// are aliases emitted by latexToMathjs for \ln, \arcsin, \arccos, \arctan.
export const ALLOWED_FUNCTIONS: ReadonlySet<string> = new Set([
	'sin',
	'cos',
	'tan',
	'sec',
	'csc',
	'cot',
	'asin',
	'acos',
	'atan',
	'atan2',
	'arcsin',
	'arccos',
	'arctan',
	'sinh',
	'cosh',
	'tanh',
	'sech',
	'csch',
	'coth',
	'asinh',
	'acosh',
	'atanh',
	'sqrt',
	'cbrt',
	'nthRoot',
	'abs',
	'exp',
	'expm1',
	'log',
	'ln',
	'log10',
	'log2',
	'log1p',
	'floor',
	'ceil',
	'round',
	'fix',
	'sign',
	'mod',
	'min',
	'max',
	'hypot',
	'gamma',
	'factorial',
	'pow',
]);

// Operators (OperatorNode.fn) an equation may use.
const ALLOWED_OPERATORS: ReadonlySet<string> = new Set([
	'add',
	'subtract',
	'multiply',
	'divide',
	'pow',
	'mod',
	'factorial',
	'unaryMinus',
	'unaryPlus',
	'larger',
	'smaller',
	'largerEq',
	'smallerEq',
	'equal',
	'unequal',
	'and',
	'or',
	'not',
	'xor',
]);

// Constant symbols available in every equation.
const ALLOWED_CONSTANTS: ReadonlySet<string> = new Set([
	'pi',
	'e',
	'tau',
	'phi',
	'Infinity',
	'NaN',
	'true',
	'false',
]);

// Find the best rational approximation p/q for y with |q| <= maxDen.
// Returns null if none is found within tolerance.
export function rationalApprox(y: number, maxDen = 100): [number, number] | null {
	const sign = y < 0 ? -1 : 1;
	const x = Math.abs(y);
	if (x < 1e-10) return [0, 1];

	let h0 = 1,
		k0 = 0,
		h1 = Math.floor(x),
		k1 = 1;
	let rem = x - Math.floor(x);
	if (rem < 1e-10) return [sign * Math.round(x), 1];

	for (let iter = 0; iter < 30; iter++) {
		rem = 1 / rem;
		const a = Math.floor(rem);
		const h2 = a * h1 + h0;
		const k2 = a * k1 + k0;
		if (k2 > maxDen) break;
		h0 = h1;
		k0 = k1;
		h1 = h2;
		k1 = k2;
		rem -= a;
		if (Math.abs(x - h1 / k1) < 1e-10) break;
		if (rem < 1e-10) break;
	}

	return Math.abs(y - (sign * h1) / k1) < 1e-9 ? [sign * h1, k1] : null;
}

// Real-valued power for numbers: x^(p/q) with x < 0 and q odd returns the real
// root instead of a Complex number, e.g. (-8)^(1/3) = -2.
export function realPow(base: number, exp: number): number {
	if (!isFinite(base) || !isFinite(exp)) return NaN;
	if (base >= 0) return Math.pow(base, exp);

	// base < 0: return real result only when the denominator of the
	// reduced fraction p/q is odd.
	const rational = rationalApprox(exp);
	if (rational) {
		const [p, q] = rational;
		if (q % 2 === 1) {
			// (-|x|)^(p/q) = (-1)^|p| * |x|^(p/q)
			const absResult = Math.pow(Math.abs(base), exp);
			return Math.abs(p) % 2 === 0 ? absResult : -absResult;
		}
	}
	return NaN;
}

// Override pow for number operands only; every other type (Complex, BigNumber,
// Matrix, …) is delegated to mathjs' original typed pow.
// mathjs typed functions never use `this`, so passing them around unbound is safe.
/* eslint-disable @typescript-eslint/unbound-method -- mathjs typed functions never use `this` */
const originalPow = math.pow;
math.import(
	{
		pow: function (base: unknown, exp: unknown): unknown {
			if (typeof base === 'number' && typeof exp === 'number') return realPow(base, exp);
			return originalPow(base as number, exp as number);
		},
		ln: math.log,
		arcsin: math.asin,
		arccos: math.acos,
		arctan: math.atan,
	},
	{ override: true },
);
/* eslint-enable @typescript-eslint/unbound-method -- end of the pow override */

// Walks the parsed expression and throws if it uses anything outside the
// allowlist: unknown functions, assignments, matrices, ranges, property access, …
export function validateExpression(node: MathNode, variables: ReadonlySet<string>): void {
	const n = node as MathNode & Record<string, unknown>;
	switch (node.type) {
		case 'ConstantNode':
			return;
		case 'SymbolNode': {
			const name = n.name as string;
			if (!variables.has(name) && !ALLOWED_CONSTANTS.has(name)) {
				throw new Error(`Unknown symbol "${name}"`);
			}
			return;
		}
		case 'ParenthesisNode':
			validateExpression(n.content as MathNode, variables);
			return;
		case 'OperatorNode': {
			const fn = n.fn as string;
			if (!ALLOWED_OPERATORS.has(fn))
				throw new Error(`Operator "${n.op as string}" is not allowed`);
			for (const arg of n.args as MathNode[]) validateExpression(arg, variables);
			return;
		}
		case 'ConditionalNode':
			validateExpression(n.condition as MathNode, variables);
			validateExpression(n.trueExpr as MathNode, variables);
			validateExpression(n.falseExpr as MathNode, variables);
			return;
		case 'RelationalNode':
			for (const p of n.params as MathNode[]) validateExpression(p, variables);
			return;
		case 'FunctionNode': {
			const fnNode = n.fn as MathNode & { name?: string };
			if (fnNode.type !== 'SymbolNode' || !fnNode.name || !ALLOWED_FUNCTIONS.has(fnNode.name)) {
				throw new Error(`Function "${fnNode.name ?? fnNode.toString()}" is not allowed`);
			}
			for (const arg of n.args as MathNode[]) validateExpression(arg, variables);
			return;
		}
		default:
			throw new Error(`Unsupported expression syntax (${node.type})`);
	}
}

// Wall-clock budget for one sample/root-finding pass. When exceeded, the remaining
// values are NaN and `budgetExceeded` is set so the renderer can say so.
export const DEFAULT_EVAL_BUDGET_MS = 2000;
const BUDGET_CHECK_INTERVAL = 32;

export class Evaluator {
	private compiled: EvalFunction;
	private scope: Record<string, number>;
	private budgetMs: number;
	private sampleCache: { key: string; values: number[] } | null = null;
	private rootCache: { key: string; values: number[] } | null = null;
	budgetExceeded = false;

	constructor(
		equation: string,
		params: Record<string, number> = {},
		budgetMs: number = DEFAULT_EVAL_BUDGET_MS,
	) {
		const node = math.parse(equation);
		validateExpression(node, new Set(['x', ...Object.keys(params)]));
		this.compiled = node.compile();
		this.scope = { ...params, x: 0 };
		this.budgetMs = budgetMs;
	}

	evaluate(x: number): number {
		try {
			this.scope.x = x;
			const result: unknown = this.compiled.evaluate(this.scope);
			if (typeof result !== 'number') return NaN;
			return result;
		} catch {
			return NaN;
		}
	}

	// Returns y values for evenly spaced x in [xMin, xMax]. Cached per range.
	sample(xMin: number, xMax: number, steps: number): number[] {
		const key = `${xMin}|${xMax}|${steps}`;
		if (this.sampleCache?.key === key) return this.sampleCache.values;

		const results: number[] = [];
		const step = (xMax - xMin) / steps;
		const deadline = Date.now() + this.budgetMs;
		let outOfTime = false;
		for (let i = 0; i <= steps; i++) {
			if (!outOfTime && i % BUDGET_CHECK_INTERVAL === 0 && Date.now() > deadline) {
				outOfTime = true;
				this.budgetExceeded = true;
			}
			results.push(outOfTime ? NaN : this.evaluate(xMin + i * step));
		}
		this.sampleCache = { key, values: results };
		return results;
	}

	// Finds x-intercepts (roots) in [xMin, xMax] using sign-change + bisection.
	// Cached per range; each grid point is evaluated once.
	findXIntercepts(xMin: number, xMax: number, steps = 1000): number[] {
		const key = `${xMin}|${xMax}|${steps}`;
		if (this.rootCache?.key === key) return this.rootCache.values;

		const roots: number[] = [];
		const step = (xMax - xMin) / steps;
		const deadline = Date.now() + this.budgetMs;

		let xa = xMin;
		let ya = this.evaluate(xa);
		for (let i = 0; i < steps; i++) {
			if (i % BUDGET_CHECK_INTERVAL === 0 && Date.now() > deadline) {
				this.budgetExceeded = true;
				break;
			}
			const xb = xMin + (i + 1) * step;
			const yb = this.evaluate(xb);
			const curXa = xa,
				curYa = ya;
			xa = xb;
			ya = yb;

			if (!isFinite(curYa) || !isFinite(yb)) continue;

			if (Math.abs(curYa) < 1e-10) {
				if (!roots.some((r) => Math.abs(r - curXa) < 1e-6)) roots.push(curXa);
				continue;
			}
			if (Math.sign(curYa) === Math.sign(yb)) continue;

			// Bisection refinement
			let lo = curXa,
				hi = xb,
				ylo = curYa;
			for (let j = 0; j < 50; j++) {
				const mid = (lo + hi) / 2;
				const ymid = this.evaluate(mid);
				if (!isFinite(ymid)) break;
				if (Math.abs(ymid) < 1e-12) {
					lo = hi = mid;
					break;
				}
				if (Math.sign(ymid) === Math.sign(ylo)) {
					lo = mid;
					ylo = ymid;
				} else hi = mid;
			}

			const root = (lo + hi) / 2;
			if (!roots.some((r) => Math.abs(r - root) < 1e-6)) {
				roots.push(root);
			}
		}

		this.rootCache = { key, values: roots };
		return roots;
	}

	// Returns f(0), or null if x=0 is undefined.
	findYIntercept(): number | null {
		const y = this.evaluate(0);
		return isFinite(y) ? y : null;
	}
}
