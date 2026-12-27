import type { Complex, StateSpace, TransferFunction, ZeroPoleGain } from '../types/control';

export const EPS = 1e-12;

// ---------------------------------------------------------------------------
// Complex Arithmetic
// ---------------------------------------------------------------------------

export function c(re: number, im = 0): Complex {
  return { re, im };
}

export function cAdd(a: Complex, b: Complex): Complex {
  return { re: a.re + b.re, im: a.im + b.im };
}

export function cSub(a: Complex, b: Complex): Complex {
  return { re: a.re - b.re, im: a.im - b.im };
}

export function cMul(a: Complex, b: Complex): Complex {
  return {
    re: a.re * b.re - a.im * b.im,
    im: a.re * b.im + a.im * b.re,
  };
}

export function cDiv(a: Complex, b: Complex): Complex {
  const denom = b.re * b.re + b.im * b.im;
  if (denom < 1e-30) {
    return { re: NaN, im: NaN };
  }
  return {
    re: (a.re * b.re + a.im * b.im) / denom,
    im: (a.im * b.re - a.re * b.im) / denom,
  };
}

export function cAbs(a: Complex): number {
  return Math.hypot(a.re, a.im);
}

export function cArg(a: Complex): number {
  return Math.atan2(a.im, a.re);
}

export function cConj(a: Complex): Complex {
  return { re: a.re, im: -a.im };
}

export function cScale(a: Complex, s: number): Complex {
  return { re: a.re * s, im: a.im * s };
}

export function cPowInt(a: Complex, n: number): Complex {
  let result = c(1, 0);
  let base = a;
  let exp = n;
  while (exp > 0) {
    if (exp & 1) result = cMul(result, base);
    base = cMul(base, base);
    exp >>= 1;
  }
  return result;
}

export function formatComplex(z: Complex, digits = 3): string {
  const re = Math.abs(z.re) < 1e-9 ? 0 : z.re;
  const im = Math.abs(z.im) < 1e-9 ? 0 : z.im;
  const f = (n: number) => Number(n.toFixed(digits)).toString();
  if (im === 0) return f(re);
  if (re === 0) return `${f(im)}j`;
  return `${f(re)} ${im >= 0 ? '+' : '−'} ${f(Math.abs(im))}j`;
}

// ---------------------------------------------------------------------------
// Polynomial Operations (descending powers: [a_n, a_{n-1}, ..., a_0])
// ---------------------------------------------------------------------------

export function polyTrim(p: number[], tol = 1e-12): number[] {
  const out = p.map((v) => (Math.abs(v) < tol ? 0 : v));
  let idx = 0;
  while (idx < out.length - 1 && out[idx] === 0) idx++;
  return out.slice(idx);
}

export function polyScale(p: number[], s: number): number[] {
  return polyTrim(p.map((v) => v * s));
}

export function polyAdd(a: number[], b: number[]): number[] {
  const len = Math.max(a.length, b.length);
  const res = new Array(len).fill(0);
  for (let i = 0; i < a.length; i++) res[len - a.length + i] += a[i];
  for (let i = 0; i < b.length; i++) res[len - b.length + i] += b[i];
  return polyTrim(res);
}

export function polySub(a: number[], b: number[]): number[] {
  return polyAdd(a, b.map((v) => -v));
}

export function polyMul(a: number[], b: number[]): number[] {
  const ta = polyTrim(a);
  const tb = polyTrim(b);
  const res = new Array(ta.length + tb.length - 1).fill(0);
  for (let i = 0; i < ta.length; i++) {
    for (let j = 0; j < tb.length; j++) {
      res[i + j] += ta[i] * tb[j];
    }
  }
  return polyTrim(res);
}

export function polyPow(p: number[], n: number): number[] {
  let res = [1];
  for (let i = 0; i < n; i++) res = polyMul(res, p);
  return res;
}

export function polyDeriv(p: number[]): number[] {
  const tp = polyTrim(p);
  if (tp.length <= 1) return [0];
  const n = tp.length - 1;
  return tp.slice(0, n).map((coeff, i) => coeff * (n - i));
}

export function polyEval(p: number[], x: number): number {
  let acc = 0;
  for (const coeff of p) acc = acc * x + coeff;
  return acc;
}

export function polyEvalC(p: number[], z: Complex): Complex {
  let acc = c(0, 0);
  for (const coeff of p) {
    acc = cAdd(cMul(acc, z), c(coeff, 0));
  }
  return acc;
}

export function polyFromRoots(roots: Complex[]): number[] {
  // Multiply (x - r_i) and return real coefficients
  let poly: Complex[] = [c(1, 0)];
  for (const r of roots) {
    const next: Complex[] = new Array(poly.length + 1).fill(null).map(() => c(0, 0));
    for (let i = 0; i < poly.length; i++) {
      next[i] = cAdd(next[i], poly[i]);
      next[i + 1] = cSub(next[i + 1], cMul(poly[i], r));
    }
    poly = next;
  }
  return polyTrim(poly.map((z) => z.re));
}

/**
 * Find all roots of a real polynomial using exact formulas for degree 1 & 2,
 * and Aberth-Ehrlich iteration for degree >= 3.
 */
export function polyRoots(input: number[]): Complex[] {
  const p = polyTrim(input);
  if (p.length <= 1) return [];
  const lead = p[0];
  if (Math.abs(lead) < EPS) return [];

  const norm = p.map((v) => v / lead);
  const n = norm.length - 1;

  // Handle trailing zeros (roots at 0)
  let zeroCount = 0;
  while (zeroCount < n && Math.abs(norm[norm.length - 1 - zeroCount]) < 1e-13) {
    zeroCount++;
  }
  const roots: Complex[] = [];
  for (let i = 0; i < zeroCount; i++) roots.push(c(0, 0));

  const reduced = norm.slice(0, norm.length - zeroCount);
  const deg = reduced.length - 1;

  if (deg === 0) return roots;
  if (deg === 1) {
    roots.push(c(-reduced[1] / reduced[0], 0));
    return sortComplexRoots(roots);
  }
  if (deg === 2) {
    const b = reduced[1];
    const cc = reduced[2];
    const disc = b * b - 4 * cc;
    if (disc >= 0) {
      const sd = Math.sqrt(disc);
      roots.push(c((-b + sd) / 2, 0), c((-b - sd) / 2, 0));
    } else {
      const sd = Math.sqrt(-disc);
      roots.push(c(-b / 2, sd / 2), c(-b / 2, -sd / 2));
    }
    return sortComplexRoots(roots);
  }

  // Cauchy root bound for initial radius
  const maxCoeff = Math.max(...reduced.slice(1).map((v) => Math.abs(v)));
  const radius = 1 + maxCoeff;
  const dp = polyDeriv(reduced);

  // Asymmetric circle initial guesses avoid symmetry stagnation
  const z: Complex[] = [];
  for (let k = 0; k < deg; k++) {
    const angle = (2 * Math.PI * k) / deg + 0.1234567;
    const r = radius * (0.6 + 0.25 * ((k % 3) / 3));
    z.push(c(r * Math.cos(angle), r * Math.sin(angle)));
  }

  // Aberth-Ehrlich method
  for (let iter = 0; iter < 500; iter++) {
    let maxStep = 0;
    for (let i = 0; i < deg; i++) {
      const pz = polyEvalC(reduced, z[i]);
      if (cAbs(pz) < 1e-14) continue;
      const dpz = polyEvalC(dp, z[i]);
      if (cAbs(dpz) < 1e-18) {
        z[i] = cAdd(z[i], c(1e-4, 1e-4));
        continue;
      }
      const ratio = cDiv(pz, dpz);
      let sum = c(0, 0);
      for (let j = 0; j < deg; j++) {
        if (i === j) continue;
        const diff = cSub(z[i], z[j]);
        if (cAbs(diff) > 1e-18) {
          sum = cAdd(sum, cDiv(c(1, 0), diff));
        }
      }
      const denom = cSub(c(1, 0), cMul(ratio, sum));
      const w = cAbs(denom) > 1e-18 ? cDiv(ratio, denom) : ratio;
      if (Number.isFinite(w.re) && Number.isFinite(w.im)) {
        z[i] = cSub(z[i], w);
        maxStep = Math.max(maxStep, cAbs(w));
      }
    }
    if (maxStep < 1e-12) break;
  }

  // Clean tiny imaginary parts
  for (const r of z) {
    if (Math.abs(r.im) < 1e-7) {
      roots.push(c(r.re, 0));
    } else {
      roots.push(r);
    }
  }

  return sortComplexRoots(roots);
}

function sortComplexRoots(roots: Complex[]): Complex[] {
  return [...roots].sort((a, b) => {
    if (Math.abs(a.re - b.re) > 1e-6) return b.re - a.re;
    return b.im - a.im;
  });
}

export function formatPoly(p: number[], variable: 's' | 'z' = 's', digits = 3): string {
  const tp = polyTrim(p, 1e-10);
  if (tp.length === 0 || (tp.length === 1 && Math.abs(tp[0]) < 1e-10)) return '0';
  const deg = tp.length - 1;
  const parts: string[] = [];

  for (let i = 0; i < tp.length; i++) {
    const val = tp[i];
    if (Math.abs(val) < 1e-10) continue;
    const power = deg - i;
    const absVal = Math.abs(val);
    const numStr = Number(absVal.toFixed(digits)).toString();
    const sign = val < 0 ? '−' : '+';
    const showNum = !(Math.abs(absVal - 1) < 1e-9 && power > 0);
    const varStr = power === 0 ? '' : power === 1 ? variable : `${variable}^${power}`;
    const term = `${showNum ? numStr : ''}${showNum && varStr ? '·' : ''}${varStr}`;
    if (parts.length === 0) {
      parts.push(val < 0 ? `−${term}` : term);
    } else {
      parts.push(`${sign} ${term}`);
    }
  }

  return parts.join(' ');
}

export function parseNumberList(raw: unknown): number[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => Number(v)).filter((v) => Number.isFinite(v));
  }
  if (typeof raw === 'number') return Number.isFinite(raw) ? [raw] : [];
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[\[\]]/g, '').trim();
    if (!cleaned) return [];
    return cleaned
      .split(/[\s,;]+/)
      .map((s) => Number(s))
      .filter((v) => Number.isFinite(v));
  }
  return [];
}

export function parseMatrix(raw: unknown): number[][] {
  if (Array.isArray(raw) && raw.every((r) => Array.isArray(r))) {
    return (raw as number[][]).map((row) => row.map((v) => Number(v)));
  }
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/^\[|\]$/g, '').trim();
    if (!cleaned) return [[0]];
    return cleaned
      .split(';')
      .map((row) =>
        row
          .trim()
          .split(/[\s,]+/)
          .map((s) => Number(s))
          .filter((v) => Number.isFinite(v))
      )
      .filter((r) => r.length > 0);
  }
  return [[0]];
}

// ---------------------------------------------------------------------------
// Matrix Algebra
// ---------------------------------------------------------------------------

export function matZeros(rows: number, cols: number): number[][] {
  return Array.from({ length: rows }, () => new Array(cols).fill(0));
}

export function matIdentity(n: number): number[][] {
  const I = matZeros(n, n);
  for (let i = 0; i < n; i++) I[i][i] = 1;
  return I;
}

export function matAdd(A: number[][], B: number[][]): number[][] {
  return A.map((row, i) => row.map((v, j) => v + B[i][j]));
}

export function matSub(A: number[][], B: number[][]): number[][] {
  return A.map((row, i) => row.map((v, j) => v - B[i][j]));
}

export function matScale(A: number[][], s: number): number[][] {
  return A.map((row) => row.map((v) => v * s));
}

export function matMul(A: number[][], B: number[][]): number[][] {
  const m = A.length;
  const k = A[0]?.length ?? 0;
  const n = B[0]?.length ?? 0;
  const C = matZeros(m, n);
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      let sum = 0;
      for (let p = 0; p < k; p++) {
        sum += A[i][p] * B[p][j];
      }
      C[i][j] = sum;
    }
  }
  return C;
}

export function matVecMul(A: number[][], x: number[]): number[] {
  return A.map((row) => row.reduce((acc, v, j) => acc + v * (x[j] ?? 0), 0));
}

export function matTrace(A: number[][]): number {
  let s = 0;
  for (let i = 0; i < A.length; i++) s += A[i][i];
  return s;
}

export function matNormInf(A: number[][]): number {
  let maxRow = 0;
  for (const row of A) {
    const sum = row.reduce((acc, v) => acc + Math.abs(v), 0);
    if (sum > maxRow) maxRow = sum;
  }
  return maxRow;
}

export function matInverse(input: number[][]): number[][] | null {
  const n = input.length;
  if (n === 0 || input.some((r) => r.length !== n)) return null;
  const aug = input.map((row, i) => [...row, ...matIdentity(n)[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let pivotVal = Math.abs(aug[col][col]);
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(aug[r][col]) > pivotVal) {
        pivotVal = Math.abs(aug[r][col]);
        pivotRow = r;
      }
    }
    if (pivotVal < 1e-12) return null; // Singular
    if (pivotRow !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }
    const diag = aug[col][col];
    for (let j = 0; j < 2 * n; j++) aug[col][j] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      for (let j = 0; j < 2 * n; j++) aug[r][j] -= factor * aug[col][j];
    }
  }
  return aug.map((row) => row.slice(n));
}

export function matDet(input: number[][]): number {
  const n = input.length;
  if (n === 0 || input.some((r) => r.length !== n)) return NaN;
  const M = input.map((r) => [...r]);
  let det = 1;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-14) return 0;
    if (pivot !== col) {
      [M[col], M[pivot]] = [M[pivot], M[col]];
      det = -det;
    }
    det *= M[col][col];
    for (let r = col + 1; r < n; r++) {
      const f = M[r][col] / M[col][col];
      for (let j = col; j < n; j++) M[r][j] -= f * M[col][j];
    }
  }
  return det;
}

/**
 * Matrix exponential exp(A) via Padé [6/6] approximation with scaling and squaring.
 */
export function matExp(A: number[][]): number[][] | null {
  const n = A.length;
  if (n === 0) return [];
  const norm = matNormInf(A);
  const s = Math.max(0, Math.ceil(Math.log2(norm / 0.5)));
  const scaled = matScale(A, 1 / Math.pow(2, s));

  // Padé [6/6] coefficients
  const coeffs = [
    1,
    1 / 2,
    5 / 44,
    1 / 66,
    1 / 792,
    1 / 15840,
    1 / 665280,
  ];
  const I = matIdentity(n);
  let X = matIdentity(n);
  let N = matScale(I, coeffs[0]);
  let D = matScale(I, coeffs[0]);

  for (let k = 1; k <= 6; k++) {
    X = matMul(X, scaled);
    N = matAdd(N, matScale(X, coeffs[k]));
    D = matAdd(D, matScale(X, k % 2 === 0 ? coeffs[k] : -coeffs[k]));
  }

  const invD = matInverse(D);
  if (!invD) return null;
  let E = matMul(invD, N);
  for (let i = 0; i < s; i++) {
    E = matMul(E, E);
  }
  return E;
}

// ---------------------------------------------------------------------------
// Representation Conversions: TF <-> ZPK <-> State-Space
// ---------------------------------------------------------------------------

export function normalizeTF(tf: TransferFunction): TransferFunction {
  const den = polyTrim(tf.den);
  const num = polyTrim(tf.num);
  if (den.length === 0 || Math.abs(den[0]) < EPS) {
    return { ...tf, num, den };
  }
  const lead = den[0];
  return {
    ...tf,
    num: polyTrim(num.map((v) => v / lead)),
    den: polyTrim(den.map((v) => v / lead)),
  };
}

export function tfToZpk(tf: TransferFunction): ZeroPoleGain {
  const ntf = normalizeTF(tf);
  const numLead = Math.abs(ntf.num[0] ?? 0) < EPS ? 0 : ntf.num[0];
  const denLead = ntf.den[0] ?? 1;
  return {
    zeros: numLead === 0 ? [] : polyRoots(ntf.num),
    poles: polyRoots(ntf.den),
    gain: denLead !== 0 ? numLead / denLead : NaN,
    domain: ntf.domain,
    Ts: ntf.Ts,
  };
}

export function zpkToTf(zpk: ZeroPoleGain): TransferFunction {
  const numPoly = polyScale(polyFromRoots(zpk.zeros), zpk.gain);
  const denPoly = polyFromRoots(zpk.poles);
  return normalizeTF({
    num: numPoly,
    den: denPoly,
    domain: zpk.domain,
    Ts: zpk.Ts,
  });
}

/**
 * Convert a proper SISO Transfer Function into Controllable Canonical State-Space.
 * Returns null if denominator is zero or system is improper.
 */
export function tfToStateSpace(tf: TransferFunction): StateSpace | null {
  const ntf = normalizeTF(tf);
  if (ntf.den.length === 0 || Math.abs(ntf.den[0]) < EPS) return null;
  const n = ntf.den.length - 1;
  const m = ntf.num.length - 1;
  if (m > n) return null; // Improper transfer function

  if (n === 0) {
    return {
      A: [],
      B: [],
      C: [],
      D: [[ntf.num[0] ?? 0]],
      domain: ntf.domain,
      Ts: ntf.Ts,
    };
  }

  // Pad numerator to length n + 1
  const numPadded = new Array(n + 1).fill(0);
  for (let i = 0; i < ntf.num.length; i++) {
    numPadded[n + 1 - ntf.num.length + i] = ntf.num[i];
  }
  const b0 = numPadded[0];
  const A = matZeros(n, n);
  const B = matZeros(n, 1);
  const C = matZeros(1, n);
  const D = [[b0]];

  // Companion form (observable/controllable canonical with states x_0..x_{n-1})
  for (let i = 0; i < n - 1; i++) {
    A[i][i + 1] = 1;
  }
  for (let j = 0; j < n; j++) {
    // den = [1, a_{n-1}, a_{n-2}, ..., a_0]
    A[n - 1][j] = -ntf.den[n - j];
  }
  B[n - 1][0] = 1;
  for (let j = 0; j < n; j++) {
    const bj = numPadded[n - j];
    const aj = ntf.den[n - j];
    C[0][j] = bj - aj * b0;
  }

  return { A, B, C, D, domain: ntf.domain, Ts: ntf.Ts };
}

/**
 * Convert SISO State-Space to Transfer Function via Faddeev-LeVerrier algorithm.
 */
export function stateSpaceToTf(ss: StateSpace): TransferFunction | null {
  const n = ss.A.length;
  if (n === 0) {
    return {
      num: [ss.D[0]?.[0] ?? 0],
      den: [1],
      domain: ss.domain,
      Ts: ss.Ts,
    };
  }
  if (ss.B[0]?.length !== 1 || ss.C.length !== 1) return null; // Only SISO supported

  const aCoeffs = new Array(n + 1).fill(0);
  aCoeffs[0] = 1;
  let M = matZeros(n, n);
  const numCoeffs = new Array(n + 1).fill(0);
  const Dval = ss.D[0]?.[0] ?? 0;
  numCoeffs[0] = Dval;

  for (let k = 1; k <= n; k++) {
    if (k === 1) {
      M = matIdentity(n);
    } else {
      M = matAdd(matMul(ss.A, M), matScale(matIdentity(n), aCoeffs[k - 1]));
    }
    const AM = matMul(ss.A, M);
    aCoeffs[k] = -matTrace(AM) / k;

    const CMB = matMul(matMul(ss.C, M), ss.B);
    numCoeffs[k] = (CMB[0]?.[0] ?? 0) + aCoeffs[k] * Dval;
  }

  return normalizeTF({
    num: numCoeffs,
    den: aCoeffs,
    domain: ss.domain,
    Ts: ss.Ts,
  });
}

// ---------------------------------------------------------------------------
// Transfer Function Algebra
// ---------------------------------------------------------------------------

export function tfSeries(g1: TransferFunction, g2: TransferFunction): TransferFunction {
  return normalizeTF({
    num: polyMul(g1.num, g2.num),
    den: polyMul(g1.den, g2.den),
    domain: g1.domain,
    Ts: g1.Ts ?? g2.Ts,
  });
}

export function tfParallel(g1: TransferFunction, g2: TransferFunction, sign = 1): TransferFunction {
  const num = polyAdd(polyMul(g1.num, g2.den), polyScale(polyMul(g2.num, g1.den), sign));
  const den = polyMul(g1.den, g2.den);
  return normalizeTF({
    num,
    den,
    domain: g1.domain,
    Ts: g1.Ts ?? g2.Ts,
  });
}

/**
 * Feedback interconnection: T(s) = G(s) / (1 - sign * G(s) * H(s))
 * For standard negative feedback, pass sign = -1 (default).
 */
export function tfFeedback(
  G: TransferFunction,
  H: TransferFunction = { num: [1], den: [1], domain: G.domain, Ts: G.Ts },
  feedbackSign: -1 | 1 = -1
): TransferFunction {
  const num = polyMul(G.num, H.den);
  const den = polyAdd(polyMul(G.den, H.den), polyScale(polyMul(G.num, H.num), -feedbackSign));
  return normalizeTF({
    num,
    den,
    domain: G.domain,
    Ts: G.Ts ?? H.Ts,
  });
}

export function tfEval(tf: TransferFunction, z: Complex): Complex {
  return cDiv(polyEvalC(tf.num, z), polyEvalC(tf.den, z));
}

export function tfDcGain(tf: TransferFunction): number | null {
  const ntf = normalizeTF(tf);
  if (ntf.domain === 's') {
    const den0 = ntf.den[ntf.den.length - 1] ?? 0;
    const num0 = ntf.num[ntf.num.length - 1] ?? 0;
    if (Math.abs(den0) < 1e-12) return null; // Integrator / pure pole at origin
    return num0 / den0;
  }
  const den1 = polyEval(ntf.den, 1);
  const num1 = polyEval(ntf.num, 1);
  if (Math.abs(den1) < 1e-12) return null;
  return num1 / den1;
}

// ---------------------------------------------------------------------------
// Continuous-to-Discrete Conversion (ZOH & Tustin)
// ---------------------------------------------------------------------------

/**
 * Exact Zero-Order Hold (ZOH) discretization using augmented matrix exponential:
 * exp([[A, B], [0, 0]] * Ts) = [[Ad, Bd], [0, I]]
 */
export function c2dZoh(tf: TransferFunction, Ts: number): TransferFunction | null {
  if (Ts <= 0 || !Number.isFinite(Ts)) return null;
  const ss = tfToStateSpace(tf);
  if (!ss) return null;
  const n = ss.A.length;
  if (n === 0) {
    return { num: [...tf.num], den: [...tf.den], domain: 'z', Ts };
  }
  const aug = matZeros(n + 1, n + 1);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) aug[i][j] = ss.A[i][j] * Ts;
    aug[i][n] = ss.B[i][0] * Ts;
  }
  const expAug = matExp(aug);
  if (!expAug) return null;

  const Ad = matZeros(n, n);
  const Bd = matZeros(n, 1);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) Ad[i][j] = expAug[i][j];
    Bd[i][0] = expAug[i][n];
  }
  return stateSpaceToTf({
    A: Ad,
    B: Bd,
    C: ss.C,
    D: ss.D,
    domain: 'z',
    Ts,
  });
}

/**
 * Tustin's bilinear transformation: s = (2/Ts) * (z - 1) / (z + 1)
 */
export function c2dTustin(tf: TransferFunction, Ts: number): TransferFunction | null {
  if (Ts <= 0 || !Number.isFinite(Ts)) return null;
  const ntf = normalizeTF(tf);
  const n = ntf.den.length - 1;
  const m = ntf.num.length - 1;
  if (m > n) return null;

  const k = 2 / Ts;
  const zMinus1 = [1, -1];
  const zPlus1 = [1, 1];

  let numZ: number[] = [0];
  let denZ: number[] = [0];

  for (let i = 0; i <= m; i++) {
    const power = m - i;
    const term = polyScale(
      polyMul(polyPow(zMinus1, power), polyPow(zPlus1, n - power)),
      ntf.num[i] * Math.pow(k, power)
    );
    numZ = polyAdd(numZ, term);
  }

  for (let i = 0; i <= n; i++) {
    const power = n - i;
    const term = polyScale(
      polyMul(polyPow(zMinus1, power), polyPow(zPlus1, n - power)),
      ntf.den[i] * Math.pow(k, power)
    );
    denZ = polyAdd(denZ, term);
  }

  return normalizeTF({ num: numZ, den: denZ, domain: 'z', Ts });
}

export function formatDifferenceEquation(dtf: TransferFunction, digits = 4): string {
  const ntf = normalizeTF(dtf);
  const a = ntf.den;
  const b = ntf.num;
  const f = (v: number) => Number(v.toFixed(digits)).toString();
  const rhsTerms: string[] = [];

  for (let i = 1; i < a.length; i++) {
    if (Math.abs(a[i]) < 1e-10) continue;
    const val = -a[i];
    const term = `${f(Math.abs(val))}·y[k−${i}]`;
    rhsTerms.push(rhsTerms.length === 0 ? (val < 0 ? `−${term}` : term) : `${val < 0 ? '−' : '+'} ${term}`);
  }

  const degDiff = a.length - b.length;
  for (let j = 0; j < b.length; j++) {
    if (Math.abs(b[j]) < 1e-10) continue;
    const lag = j + degDiff;
    const uTerm = lag === 0 ? 'u[k]' : `u[k−${lag}]`;
    const term = `${f(Math.abs(b[j]))}·${uTerm}`;
    rhsTerms.push(rhsTerms.length === 0 ? (b[j] < 0 ? `−${term}` : term) : `${b[j] < 0 ? '−' : '+'} ${term}`);
  }

  return `y[k] = ${rhsTerms.length ? rhsTerms.join(' ') : '0'}`;
}

export function eigenvaluesOfMatrix(A: number[][]): Complex[] {
  const n = A.length;
  if (n === 0) return [];
  // Faddeev-LeVerrier characteristic polynomial
  const coeffs = new Array(n + 1).fill(0);
  coeffs[0] = 1;
  let M = matZeros(n, n);
  for (let k = 1; k <= n; k++) {
    M = k === 1 ? matIdentity(n) : matAdd(matMul(A, M), matScale(matIdentity(n), coeffs[k - 1]));
    coeffs[k] = -matTrace(matMul(A, M)) / k;
  }
  return polyRoots(coeffs);
}
