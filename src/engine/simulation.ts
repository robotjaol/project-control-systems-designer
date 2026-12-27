import type {
  BlockNode,
  ConnectionEdge,
  ModelDocument,
  SimulationResult,
  SimulationTrace,
  StateSpace,
  ValidationIssue,
} from '../types/control';
import { computeStepMetrics } from './analysis';
import { getBlockDef } from './blocks';
import {
  matVecMul,
  parseMatrix,
  parseNumberList,
  polyFromRoots,
  tfToStateSpace,
} from './math';

// Safe expression evaluator for custom_signal without eval() of arbitrary globals
function evalCustomExpression(expr: string, t: number): number {
  const cleaned = String(expr ?? '0').trim();
  if (!cleaned) return 0;
  try {
    // Allowlist math tokens only
    const stripped = cleaned.replace(
      /\b(t|sin|cos|tan|exp|abs|sqrt|pow|min|max|log|floor|ceil|round|sign|pi|e)\b/g,
      ''
    );
    if (/[^0-9+\-*/().,?:<>=!&|\s]/.test(stripped)) {
      return 0;
    }
    const fn = new Function(
      't',
      'sin',
      'cos',
      'tan',
      'exp',
      'abs',
      'sqrt',
      'pow',
      'min',
      'max',
      'log',
      'floor',
      'ceil',
      'round',
      'sign',
      'pi',
      'e',
      `"use strict"; return Number(${cleaned});`
    );
    const val = fn(
      t,
      Math.sin,
      Math.cos,
      Math.tan,
      Math.exp,
      Math.abs,
      Math.sqrt,
      Math.pow,
      Math.min,
      Math.max,
      Math.log,
      Math.floor,
      Math.ceil,
      Math.round,
      Math.sign,
      Math.PI,
      Math.E
    );
    return Number.isFinite(val) ? val : 0;
  } catch {
    return 0;
  }
}

interface CompiledBlockRuntime {
  node: BlockNode;
  ss?: StateSpace | null;
  stateSize: number;
  directFeedthrough: boolean;
  domain: 'continuous' | 'discrete' | 'hybrid' | 'static';
  inputMap: Record<string, { sourceId: string; sourcePort: string }>;
  discreteState: {
    lastSampleTime: number;
    heldValue: number;
    buffer: number[];
    yHist: number[];
    uHist: number[];
    prevInput: number;
    q: number;
    relayOn: boolean;
  };
}

/**
 * Validate a model structurally and mathematically before simulation.
 */
export function validateModel(model: ModelDocument): {
  issues: ValidationIssue[];
  algebraicLoops: string[][];
} {
  const issues: ValidationIssue[] = [];
  const blockMap = new Map(model.blocks.map((b) => [b.id, b]));

  if (model.blocks.length === 0) {
    issues.push({
      id: 'EMPTY_MODEL',
      severity: 'error',
      code: 'EMPTY_MODEL',
      message: 'The model canvas is empty. Add blocks from the library to simulate.',
    });
    return { issues, algebraicLoops: [] };
  }

  // Per-block validation
  for (const node of model.blocks) {
    const def = getBlockDef(node.type);
    if (!def) {
      issues.push({
        id: `UNKNOWN_${node.id}`,
        severity: 'error',
        blockId: node.id,
        code: 'UNKNOWN_BLOCK',
        message: `Block "${node.label}" has unknown type "${node.type}".`,
      });
      continue;
    }
    if (def.validate) {
      const blockIssues = def.validate(node.params);
      for (const bi of blockIssues) {
        issues.push({ ...bi, id: `${bi.code}_${node.id}`, blockId: node.id });
      }
    }
    if (node.type === 'state_space') {
      const A = parseMatrix(node.params.A);
      if (A.length > 0 && A.every((r) => r.length === A.length)) {
        const isZeroRow = A.some((row) => row.every((v) => Math.abs(v) < 1e-12));
        if (isZeroRow) {
          issues.push({
            id: `SINGULAR_A_${node.id}`,
            severity: 'warning',
            blockId: node.id,
            code: 'SINGULAR_STATE_MATRIX',
            message: `State matrix A in "${node.label}" has a zero row (singular / integrating mode).`,
            suggestion: 'Verify open-loop DC gain and stability explicitly.',
          });
        }
      }
    }
  }

  // Connection validation
  const seenTargets = new Map<string, ConnectionEdge>();
  for (const conn of model.connections) {
    const src = blockMap.get(conn.sourceId);
    const tgt = blockMap.get(conn.targetId);
    if (!src || !tgt) {
      issues.push({
        id: `DANGLING_${conn.id}`,
        severity: 'error',
        connectionId: conn.id,
        code: 'DANGLING_CONNECTION',
        message: 'A signal wire references a missing block.',
      });
      continue;
    }
    const srcDef = getBlockDef(src.type);
    const tgtDef = getBlockDef(tgt.type);
    const outPort = srcDef?.outputs.find((p) => p.id === conn.sourcePort);
    const inPort = tgtDef?.inputs.find((p) => p.id === conn.targetPort);
    if (!outPort || !inPort) {
      issues.push({
        id: `INVALID_PORT_${conn.id}`,
        severity: 'error',
        connectionId: conn.id,
        code: 'INVALID_PORT',
        message: `Invalid port connection from ${src.label}.${conn.sourcePort} to ${tgt.label}.${conn.targetPort}.`,
      });
      continue;
    }
    if (
      outPort.dimension > 0 &&
      inPort.dimension > 0 &&
      outPort.dimension !== inPort.dimension
    ) {
      issues.push({
        id: `DIM_MISMATCH_${conn.id}`,
        severity: 'error',
        connectionId: conn.id,
        code: 'DIMENSION_MISMATCH',
        message: `Signal dimension mismatch between ${src.label} (${outPort.dimension}) and ${tgt.label} (${inPort.dimension}).`,
      });
    }
    const key = `${conn.targetId}:${conn.targetPort}`;
    if (seenTargets.has(key)) {
      issues.push({
        id: `MULTI_DRIVER_${conn.id}`,
        severity: 'warning',
        connectionId: conn.id,
        code: 'MULTIPLE_DRIVERS',
        message: `Input port "${inPort.label}" on "${tgt.label}" has multiple incoming wires; the last wire takes precedence.`,
      });
    }
    seenTargets.set(key, conn);
  }

  // Solver config validation
  if (model.config.duration <= 0 || !Number.isFinite(model.config.duration)) {
    issues.push({
      id: 'INVALID_DURATION',
      severity: 'error',
      code: 'INVALID_DURATION',
      message: 'Simulation duration must be strictly positive.',
    });
  }
  if (model.config.dt <= 0 || !Number.isFinite(model.config.dt)) {
    issues.push({
      id: 'INVALID_DT',
      severity: 'error',
      code: 'INVALID_DT',
      message: 'Integration step size dt must be strictly positive.',
    });
  }

  // Detect algebraic loops using Tarjan's SCC on direct-feedthrough edges
  const algebraicLoops = detectAlgebraicLoops(model);
  if (algebraicLoops.length > 0) {
    for (let i = 0; i < algebraicLoops.length; i++) {
      const names = algebraicLoops[i].map((id) => blockMap.get(id)?.label ?? id).join(' → ');
      issues.push({
        id: `ALG_LOOP_${i}`,
        severity: model.config.algebraicLoopMode === 'error' ? 'error' : 'warning',
        code: 'ALGEBRAIC_LOOP',
        message: `Algebraic loop detected across direct-feedthrough blocks: ${names}.`,
        suggestion:
          model.config.algebraicLoopMode === 'error'
            ? 'Break the loop with a Unit Delay (z⁻¹) or dynamic block, or enable iterative solving.'
            : 'Using iterative damped fixed-point relaxation inside each time step.',
      });
    }
  }

  // Check sampling-time consistency among discrete blocks
  const discreteBlocks = model.blocks.filter((b) => getBlockDef(b.type)?.domain === 'discrete' && b.params.Ts !== undefined);
  const uniqueTs = Array.from(new Set(discreteBlocks.map((b) => Number(b.params.Ts)).filter((v) => v > 0)));
  if (uniqueTs.length > 1) {
    issues.push({
      id: 'MULTI_RATE_TS',
      severity: 'info',
      code: 'MULTI_RATE_SAMPLING',
      message: `Multiple discrete sample times detected (${uniqueTs.map((v) => `${v}s`).join(', ')}).`,
      suggestion: 'Verify intentional multi-rate execution or insert a Rate Transition block.',
    });
  }

  return { issues, algebraicLoops };
}

function isDirectFeedthrough(node: BlockNode): boolean {
  const def = getBlockDef(node.type);
  if (!def) return false;
  if (node.type === 'transfer_fcn') {
    const num = parseNumberList(node.params.numerator);
    const den = parseNumberList(node.params.denominator);
    return den.length > 0 && num.length === den.length;
  }
  if (node.type === 'state_space') {
    const D = parseMatrix(node.params.D);
    return D.some((r) => r.some((v) => Math.abs(v) > 1e-12));
  }
  if (node.type === 'pid' || node.type === 'pi' || node.type === 'pd') {
    if (node.params.mode === 'manual') return false;
    return true;
  }
  return def.directFeedthrough;
}

export function detectAlgebraicLoops(model: ModelDocument): string[][] {
  const adj = new Map<string, string[]>();
  const feedthrough = new Map<string, boolean>();
  for (const b of model.blocks) {
    adj.set(b.id, []);
    feedthrough.set(b.id, isDirectFeedthrough(b));
  }
  for (const c of model.connections) {
    if (feedthrough.get(c.targetId) && feedthrough.get(c.sourceId)) {
      adj.get(c.sourceId)?.push(c.targetId);
    }
  }

  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const loops: string[][] = [];

  function strongConnect(v: string) {
    indices.set(v, index);
    lowlink.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);

    for (const w of adj.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const scc: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
      } while (w !== v);
      if (scc.length > 1) {
        loops.push(scc.reverse());
      } else if (scc.length === 1 && (adj.get(v) ?? []).includes(v)) {
        loops.push(scc);
      }
    }
  }

  for (const b of model.blocks) {
    if (feedthrough.get(b.id) && !indices.has(b.id)) {
      strongConnect(b.id);
    }
  }
  return loops;
}

function buildRuntimeBlocks(model: ModelDocument): Map<string, CompiledBlockRuntime> {
  const map = new Map<string, CompiledBlockRuntime>();

  for (const node of model.blocks) {
    const def = getBlockDef(node.type);
    const inputMap: Record<string, { sourceId: string; sourcePort: string }> = {};
    for (const conn of model.connections) {
      if (conn.targetId === node.id) {
        inputMap[conn.targetPort] = { sourceId: conn.sourceId, sourcePort: conn.sourcePort };
      }
    }

    let ss: StateSpace | null = null;
    let stateSize = 0;

    switch (node.type) {
      case 'transfer_fcn': {
        const num = parseNumberList(node.params.numerator);
        const den = parseNumberList(node.params.denominator);
        ss = tfToStateSpace({ num, den, domain: 's' });
        stateSize = ss?.A.length ?? 0;
        break;
      }
      case 'zero_pole': {
        const z = parseNumberList(node.params.zeros).map((re) => ({ re, im: 0 }));
        const p = parseNumberList(node.params.poles).map((re) => ({ re, im: 0 }));
        const k = Number(node.params.gain ?? 1);
        const num = polyFromRoots(z).map((v) => v * k);
        const den = polyFromRoots(p);
        ss = tfToStateSpace({ num, den, domain: 's' });
        stateSize = ss?.A.length ?? 0;
        break;
      }
      case 'state_space': {
        const A = parseMatrix(node.params.A);
        const B = parseMatrix(node.params.B);
        const C = parseMatrix(node.params.C);
        const D = parseMatrix(node.params.D);
        ss = { A, B, C, D, domain: 's' };
        stateSize = A.length;
        break;
      }
      case 'integrator':
      case 'first_order_lag':
      case 'lowpass_filter':
      case 'highpass_filter':
      case 'derivative':
      case 'lead_lag':
      case 'rate_limiter':
      case 'backlash':
        stateSize = 1;
        break;
      case 'pid':
      case 'pd':
        stateSize = 2; // [integral, filterState]
        break;
      case 'pi':
        stateSize = 1; // [integral]
        break;
      default:
        stateSize = 0;
    }

    const windowSize = Math.max(1, Math.min(256, Math.round(Number(node.params.windowSize ?? 8))));
    const delaySteps = Math.max(
      1,
      Math.round(Number(node.params.delay ?? 0) / Math.max(1e-5, model.config.dt))
    );
    const initVal = Number(node.params.initialOutput ?? node.params.x0 ?? 0);

    map.set(node.id, {
      node,
      ss,
      stateSize,
      directFeedthrough: isDirectFeedthrough(node),
      domain: def?.domain ?? 'static',
      inputMap,
      discreteState: {
        lastSampleTime: -1e9,
        heldValue: initVal,
        buffer:
          node.type === 'transport_delay'
            ? new Array(delaySteps).fill(initVal)
            : new Array(windowSize).fill(0),
        yHist: new Array(16).fill(0),
        uHist: new Array(16).fill(0),
        prevInput: 0,
        q: Number(node.params.initialQ ?? 0) ? 1 : 0,
        relayOn: false,
      },
    });
  }

  return map;
}

function hashNumbers(values: number[]): string {
  let h = 2166136261;
  const stride = Math.max(1, Math.floor(values.length / 40));
  for (let i = 0; i < values.length; i += stride) {
    const v = Math.round((Number.isFinite(values[i]) ? values[i] : 0) * 1e4);
    h ^= v & 0xffffffff;
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function evalSource(node: BlockNode, t: number): number {
  const p = node.params;
  switch (node.type) {
    case 'step':
      return t >= Number(p.stepTime ?? 0) ? Number(p.finalValue ?? 1) : Number(p.initialValue ?? 0);
    case 'impulse': {
      const t0 = Number(p.startTime ?? 0);
      const w = Math.max(1e-4, Number(p.width ?? 0.02));
      const area = Number(p.area ?? 1);
      return t >= t0 && t < t0 + w ? area / w : 0;
    }
    case 'ramp':
      return Number(p.initialValue ?? 0) + Number(p.slope ?? 1) * Math.max(0, t - Number(p.startTime ?? 0));
    case 'sine':
      return (
        Number(p.amplitude ?? 1) * Math.sin(Number(p.frequency ?? 1) * t + Number(p.phase ?? 0)) +
        Number(p.bias ?? 0)
      );
    case 'square': {
      const s = Math.sin(2 * Math.PI * Number(p.frequencyHz ?? 0.5) * t);
      return (s >= 0 ? 1 : -1) * Number(p.amplitude ?? 1) + Number(p.bias ?? 0);
    }
    case 'pulse': {
      const T = Math.max(0.01, Number(p.period ?? 2));
      const d = Number(p.delay ?? 0);
      const duty = Math.max(0, Math.min(1, Number(p.dutyCycle ?? 50) / 100));
      if (t < d) return 0;
      const mod = ((t - d) % T + T) % T;
      return mod < duty * T ? Number(p.amplitude ?? 1) : 0;
    }
    case 'constant':
      return Number(p.value ?? 0);
    case 'inport':
      return Number(p.defaultValue ?? 1);
    case 'custom_signal':
      return evalCustomExpression(String(p.expression ?? '0'), t);
    default:
      return 0;
  }
}

function linearInterp(xs: number[], ys: number[], x: number): number {
  if (xs.length === 0 || ys.length === 0) return x;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  for (let i = 1; i < xs.length; i++) {
    if (x <= xs[i]) {
      const frac = (x - xs[i - 1]) / (xs[i] - xs[i - 1] || 1e-12);
      return ys[i - 1] + frac * (ys[i] - ys[i - 1]);
    }
  }
  return ys[ys.length - 1];
}

function evalBlockOutput(
  rt: CompiledBlockRuntime,
  xSlice: number[],
  getInput: (portId: string) => number,
  t: number
): number {
  const { node, ss, discreteState } = rt;
  const p = node.params;

  switch (node.type) {
    // Sources
    case 'step':
    case 'impulse':
    case 'ramp':
    case 'sine':
    case 'square':
    case 'pulse':
    case 'constant':
    case 'inport':
    case 'custom_signal':
      return evalSource(node, t);

    // Sinks (pass-through for display)
    case 'scope':
    case 'display':
    case 'to_workspace':
    case 'outport':
      return getInput(node.type === 'scope' ? 'u1' : 'u');
    case 'xy_graph':
      return getInput('y');

    // Continuous
    case 'transfer_fcn':
    case 'zero_pole':
    case 'state_space': {
      if (!ss) return 0;
      const u = getInput('u');
      const D = ss.D[0]?.[0] ?? 0;
      if (ss.A.length === 0) return D * u;
      const Cx = ss.C[0].reduce((acc, c, i) => acc + c * (xSlice[i] ?? 0), 0);
      return Cx + D * u;
    }
    case 'integrator': {
      let y = xSlice[0] ?? 0;
      if (p.limitOutput) {
        y = Math.max(Number(p.lowerLimit ?? -100), Math.min(Number(p.upperLimit ?? 100), y));
      }
      return y;
    }
    case 'first_order_lag':
    case 'lowpass_filter':
    case 'rate_limiter':
    case 'backlash':
      return xSlice[0] ?? 0;
    case 'highpass_filter': {
      const wc = Math.max(0.01, Number(p.cutoffRad ?? 2));
      return getInput('u') - wc * (xSlice[0] ?? 0);
    }
    case 'derivative': {
      const tau = Math.max(0.001, Number(p.filterTau ?? 0.05));
      return (getInput('u') - (xSlice[0] ?? 0)) / tau;
    }
    case 'transport_delay':
      return discreteState.buffer[0] ?? Number(p.initialOutput ?? 0);
    case 'lead_lag': {
      const K = Number(p.gain ?? 1);
      const tz = Number(p.tz ?? 0.4);
      const tp = Math.max(1e-4, Number(p.tp ?? 0.1));
      const u = getInput('e');
      const x = xSlice[0] ?? 0;
      return K * ((tz / tp) * u + (1 - tz / tp) * x);
    }

    // Controllers
    case 'pid': {
      if (p.mode === 'manual') return Number(p.manualOutput ?? 0);
      const e = getInput('e');
      const kp = Number(p.kp ?? 0);
      const ki = Number(p.ki ?? 0);
      const kd = Number(p.kd ?? 0);
      const N = Math.max(1, Number(p.filterN ?? 20));
      const xInt = xSlice[0] ?? 0;
      const xD = xSlice[1] ?? 0;
      const dTerm = kd * N * (e - xD);
      let u = kp * e + ki * xInt + dTerm;
      if (p.limitOutput) {
        u = Math.max(Number(p.uMin ?? -100), Math.min(Number(p.uMax ?? 100), u));
      }
      return u;
    }
    case 'pi': {
      if (p.mode === 'manual') return Number(p.manualOutput ?? 0);
      const e = getInput('e');
      const kp = Number(p.kp ?? 0);
      const ki = Number(p.ki ?? 0);
      const xInt = xSlice[0] ?? 0;
      let u = kp * e + ki * xInt;
      if (p.limitOutput) {
        u = Math.max(Number(p.uMin ?? -100), Math.min(Number(p.uMax ?? 100), u));
      }
      return u;
    }
    case 'pd': {
      const e = getInput('e');
      const kp = Number(p.kp ?? 0);
      const kd = Number(p.kd ?? 0);
      const N = Math.max(1, Number(p.filterN ?? 20));
      const xD = xSlice[1] ?? 0;
      let u = kp * e + kd * N * (e - xD);
      if (p.limitOutput) {
        u = Math.max(Number(p.uMin ?? -100), Math.min(Number(p.uMax ?? 100), u));
      }
      return u;
    }

    // Discrete
    case 'discrete_tf':
    case 'unit_delay':
    case 'discrete_integrator':
    case 'discrete_derivative':
    case 'zoh':
    case 'rate_transition':
    case 'moving_average':
    case 'fft_spectrum':
    case 's_r_flipflop':
    case 'edge_detect':
      return discreteState.heldValue;

    // Math
    case 'sum': {
      const signs = String(p.signs ?? '+-');
      const s1 = signs[0] === '-' ? -1 : 1;
      const s2 = signs[1] === '-' ? -1 : 1;
      return s1 * getInput('u1') + s2 * getInput('u2');
    }
    case 'gain':
      return Number(p.gain ?? 1) * getInput('u');
    case 'product':
      return getInput('u1') * getInput('u2');
    case 'divide': {
      const num = getInput('u1');
      const den = getInput('u2');
      const eps = Number(p.epsilon ?? 1e-6);
      if (Math.abs(den) < eps) return num >= 0 ? num / eps : num / -eps;
      return num / den;
    }
    case 'abs':
      return Math.abs(getInput('u'));
    case 'bias':
      return getInput('u') + Number(p.bias ?? 0);
    case 'minmax':
      return p.mode === 'min'
        ? Math.min(getInput('u1'), getInput('u2'))
        : Math.max(getInput('u1'), getInput('u2'));
    case 'weighted_sum':
      return Number(p.w1 ?? 1) * getInput('u1') + Number(p.w2 ?? 1) * getInput('u2');
    case 'math_fcn': {
      const u = getInput('u');
      switch (p.fn) {
        case 'square':
          return u * u;
        case 'sqrt':
          return Math.sqrt(Math.abs(u));
        case 'exp':
          return Math.exp(Math.min(50, u));
        case 'log':
          return Math.log(Math.abs(u) + 1e-9);
        case 'sin':
          return Math.sin(u);
        case 'cos':
          return Math.cos(u);
        case 'tanh':
          return Math.tanh(u);
        default:
          return u;
      }
    }

    // Logic
    case 'relational': {
      const a = getInput('u1');
      const b = getInput('u2');
      switch (p.operator) {
        case '>':
          return a > b ? 1 : 0;
        case '>=':
          return a >= b ? 1 : 0;
        case '<':
          return a < b ? 1 : 0;
        case '<=':
          return a <= b ? 1 : 0;
        case '==':
          return Math.abs(a - b) < 1e-6 ? 1 : 0;
        case '!=':
          return Math.abs(a - b) >= 1e-6 ? 1 : 0;
        default:
          return 0;
      }
    }
    case 'logical': {
      const a = Math.abs(getInput('u1')) > 0.5;
      const b = Math.abs(getInput('u2')) > 0.5;
      switch (p.operator) {
        case 'AND':
          return a && b ? 1 : 0;
        case 'OR':
          return a || b ? 1 : 0;
        case 'XOR':
          return a !== b ? 1 : 0;
        case 'NAND':
          return !(a && b) ? 1 : 0;
        case 'NOR':
          return !(a || b) ? 1 : 0;
        case 'NOT':
          return !a ? 1 : 0;
        default:
          return 0;
      }
    }
    case 'switch':
      return getInput('c') >= Number(p.threshold ?? 0.5) ? getInput('u1') : getInput('u3');
    case 'multiport_switch':
      return Math.round(getInput('c')) <= 1 ? getInput('u1') : getInput('u2');

    // Signal Processing
    case 'signal_mux': {
      const u1 = getInput('u1');
      const u2 = getInput('u2');
      if (p.mode === 'norm') return Math.hypot(u1, u2);
      if (p.mode === 'pass1') return u1;
      return 0.5 * (u1 + u2);
    }

    // Nonlinear
    case 'saturation':
      return Math.max(Number(p.lowerLimit ?? -10), Math.min(Number(p.upperLimit ?? 10), getInput('u')));
    case 'dead_zone': {
      const u = getInput('u');
      const a = Number(p.start ?? -0.2);
      const b = Number(p.end ?? 0.2);
      if (u > b) return u - b;
      if (u < a) return u - a;
      return 0;
    }
    case 'relay':
      return discreteState.relayOn ? Number(p.onValue ?? 1) : Number(p.offValue ?? -1);

    // Utilities
    case 'lookup_1d':
      return linearInterp(
        parseNumberList(p.breakpoints),
        parseNumberList(p.tableData),
        getInput('u')
      );

    default:
      return getInput('u');
  }
}

function evalBlockDeriv(
  rt: CompiledBlockRuntime,
  xSlice: number[],
  getInput: (portId: string) => number
): number[] {
  const { node, ss } = rt;
  const p = node.params;

  switch (node.type) {
    case 'transfer_fcn':
    case 'zero_pole':
    case 'state_space': {
      if (!ss || ss.A.length === 0) return [];
      const u = getInput('u');
      const Ax = matVecMul(ss.A, xSlice);
      return Ax.map((v, i) => v + (ss.B[i]?.[0] ?? 0) * u);
    }
    case 'integrator': {
      const u = getInput('u');
      const x = xSlice[0] ?? 0;
      if (p.limitOutput) {
        if (x >= Number(p.upperLimit ?? 100) && u > 0) return [0];
        if (x <= Number(p.lowerLimit ?? -100) && u < 0) return [0];
      }
      return [u];
    }
    case 'first_order_lag': {
      const K = Number(p.gain ?? 1);
      const tau = Math.max(1e-4, Number(p.tau ?? 0.5));
      return [(K * getInput('u') - (xSlice[0] ?? 0)) / tau];
    }
    case 'lowpass_filter': {
      const wc = Math.max(0.01, Number(p.cutoffRad ?? 10));
      return [wc * (getInput('u') - (xSlice[0] ?? 0))];
    }
    case 'highpass_filter': {
      const wc = Math.max(0.01, Number(p.cutoffRad ?? 2));
      return [getInput('u') - wc * (xSlice[0] ?? 0)];
    }
    case 'derivative': {
      const tau = Math.max(0.001, Number(p.filterTau ?? 0.05));
      return [(getInput('u') - (xSlice[0] ?? 0)) / tau];
    }
    case 'lead_lag': {
      const tp = Math.max(1e-4, Number(p.tp ?? 0.1));
      return [(getInput('e') - (xSlice[0] ?? 0)) / tp];
    }
    case 'rate_limiter': {
      const u = getInput('u');
      const y = xSlice[0] ?? 0;
      const err = (u - y) * 200; // Stiff tracking rate clamped to slew bounds
      const rise = Number(p.risingSlew ?? 10);
      const fall = Number(p.fallingSlew ?? -10);
      return [Math.max(fall, Math.min(rise, err))];
    }
    case 'backlash': {
      const u = getInput('u');
      const y = xSlice[0] ?? 0;
      const half = Math.max(0, Number(p.width ?? 0.2) / 2);
      if (u > y + half) return [(u - half - y) * 200];
      if (u < y - half) return [(u + half - y) * 200];
      return [0];
    }
    case 'pid': {
      if (p.mode === 'manual') return [0, 0];
      const e = getInput('e');
      const kp = Number(p.kp ?? 0);
      const ki = Number(p.ki ?? 0);
      const kd = Number(p.kd ?? 0);
      const N = Math.max(1, Number(p.filterN ?? 20));
      const xInt = xSlice[0] ?? 0;
      const xD = xSlice[1] ?? 0;
      const rawU = kp * e + ki * xInt + kd * N * (e - xD);
      let dxInt = e;
      if (p.antiWindup && p.limitOutput) {
        const uMax = Number(p.uMax ?? 100);
        const uMin = Number(p.uMin ?? -100);
        if ((rawU >= uMax && e > 0) || (rawU <= uMin && e < 0)) {
          dxInt = 0;
        }
      }
      return [dxInt, N * (e - xD)];
    }
    case 'pi': {
      if (p.mode === 'manual') return [0];
      const e = getInput('e');
      const kp = Number(p.kp ?? 0);
      const ki = Number(p.ki ?? 0);
      const xInt = xSlice[0] ?? 0;
      const rawU = kp * e + ki * xInt;
      let dxInt = e;
      if (p.antiWindup && p.limitOutput) {
        const uMax = Number(p.uMax ?? 100);
        const uMin = Number(p.uMin ?? -100);
        if ((rawU >= uMax && e > 0) || (rawU <= uMin && e < 0)) {
          dxInt = 0;
        }
      }
      return [dxInt];
    }
    case 'pd': {
      const e = getInput('e');
      const N = Math.max(1, Number(p.filterN ?? 20));
      return [0, N * (e - (xSlice[1] ?? 0))];
    }
    default:
      return [];
  }
}

export function runSimulation(model: ModelDocument): SimulationResult {
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const { issues, algebraicLoops } = validateModel(model);
  const fatalErrors = issues.filter((i) => i.severity === 'error');

  if (fatalErrors.length > 0) {
    return {
      success: false,
      time: [],
      traces: {},
      metrics: null,
      issues,
      algebraicLoops,
      executionTimeMs: 0,
      solverUsed: model.config.solver,
      dtUsed: model.config.dt,
      stepsComputed: 0,
      numericalInstability: false,
      determinismHash: '00000000',
    };
  }

  const duration = Math.max(0.1, Math.min(200, model.config.duration));
  const rawDt = Math.max(1e-4, model.config.dt);
  // Ensure total steps stay fast and crisp in browser (max 6000 internal steps)
  const dt = duration / rawDt > 6000 ? duration / 6000 : rawDt;
  const numSteps = Math.max(2, Math.floor(duration / dt));
  const recordStride = Math.max(1, Math.floor(numSteps / 500));

  const runtime = buildRuntimeBlocks(model);
  const blockIds = model.blocks.map((b) => b.id);

  // Assign contiguous state vector offsets
  const stateOffset = new Map<string, number>();
  let totalStates = 0;
  for (const id of blockIds) {
    stateOffset.set(id, totalStates);
    totalStates += runtime.get(id)!.stateSize;
  }

  // Initialize continuous state vector
  let state = new Array(totalStates).fill(0);
  for (const id of blockIds) {
    const rt = runtime.get(id)!;
    const off = stateOffset.get(id)!;
    const scale = model.config.initialConditionScale ?? 1;
    if (rt.node.type === 'integrator' || rt.node.type === 'first_order_lag') {
      state[off] = Number(rt.node.params.x0 ?? 0) * scale;
    } else if (rt.node.type === 'backlash') {
      state[off] = Number(rt.node.params.initialOutput ?? 0) * scale;
    } else if (rt.node.type === 'state_space' && rt.node.params.x0) {
      const x0 = parseNumberList(rt.node.params.x0);
      for (let i = 0; i < Math.min(x0.length, rt.stateSize); i++) {
        state[off + i] = x0[i] * scale;
      }
    }
  }

  // Compute outputs across all blocks at (t, stateVec), iterating if algebraic loops exist
  const computeAllOutputs = (t: number, xVec: number[], prevOutputs: Record<string, number>) => {
    const out: Record<string, number> = { ...prevOutputs };
    const maxIter = algebraicLoops.length > 0 ? Math.max(2, model.config.maxLoopIterations) : 2;
    const relax = algebraicLoops.length > 0 ? 0.55 : 1.0;

    // Evaluate non-feedthrough blocks first
    for (const id of blockIds) {
      const rt = runtime.get(id)!;
      if (!rt.directFeedthrough) {
        const off = stateOffset.get(id)!;
        const xSlice = xVec.slice(off, off + rt.stateSize);
        out[id] = evalBlockOutput(
          rt,
          xSlice,
          (portId) => {
            const link = rt.inputMap[portId];
            return link ? out[link.sourceId] ?? 0 : 0;
          },
          t
        );
      }
    }

    // Iterate feedthrough blocks to settle dependencies & algebraic loops
    for (let iter = 0; iter < maxIter; iter++) {
      let maxDelta = 0;
      for (const id of blockIds) {
        const rt = runtime.get(id)!;
        if (rt.directFeedthrough) {
          const off = stateOffset.get(id)!;
          const xSlice = xVec.slice(off, off + rt.stateSize);
          const next = evalBlockOutput(
            rt,
            xSlice,
            (portId) => {
              const link = rt.inputMap[portId];
              return link ? out[link.sourceId] ?? 0 : 0;
            },
            t
          );
          const prev = out[id] ?? 0;
          const blended = iter === 0 || algebraicLoops.length === 0 ? next : prev + relax * (next - prev);
          maxDelta = Math.max(maxDelta, Math.abs(blended - prev));
          out[id] = blended;
        }
      }
      if (maxDelta < 1e-7) break;
    }

    return out;
  };

  const computeDerivatives = (t: number, xVec: number[], outGuess: Record<string, number>) => {
    const outputs = computeAllOutputs(t, xVec, outGuess);
    const dx = new Array(totalStates).fill(0);
    for (const id of blockIds) {
      const rt = runtime.get(id)!;
      if (rt.stateSize === 0) continue;
      const off = stateOffset.get(id)!;
      const xSlice = xVec.slice(off, off + rt.stateSize);
      const localDx = evalBlockDeriv(rt, xSlice, (portId) => {
        const link = rt.inputMap[portId];
        return link ? outputs[link.sourceId] ?? 0 : 0;
      });
      for (let i = 0; i < localDx.length; i++) dx[off + i] = localDx[i];
    }
    return { dx, outputs };
  };

  // Trace initialization
  const time: number[] = [];
  const traces: Record<string, SimulationTrace> = {};
  for (const node of model.blocks) {
    traces[node.id] = {
      blockId: node.id,
      label: node.label,
      portId: 'y',
      unit: node.unit || (typeof node.params.unit === 'string' ? node.params.unit : undefined),
      values: [],
    };
  }

  let outputs: Record<string, number> = {};
  let numericalInstability = false;
  const solver = model.config.solver;

  for (let step = 0; step <= numSteps; step++) {
    const t = step * dt;

    // Update discrete & buffer states at sample boundaries
    for (const id of blockIds) {
      const rt = runtime.get(id)!;
      const ds = rt.discreteState;
      const u = (() => {
        const link = rt.inputMap.u ?? rt.inputMap.s ?? rt.inputMap.u1;
        return link ? outputs[link.sourceId] ?? 0 : 0;
      })();

      if (rt.node.type === 'transport_delay') {
        if (step > 0) {
          ds.buffer.shift();
          ds.buffer.push(u);
        }
      } else if (rt.node.type === 'relay') {
        const onTh = Number(rt.node.params.switchOn ?? 0.2);
        const offTh = Number(rt.node.params.switchOff ?? -0.2);
        if (u >= onTh) ds.relayOn = true;
        else if (u <= offTh) ds.relayOn = false;
      } else if (rt.domain === 'discrete') {
        const Ts = Math.max(dt, Number(rt.node.params.Ts ?? model.config.sampleTime ?? 0.02));
        if (t - ds.lastSampleTime >= Ts - dt * 0.25) {
          ds.lastSampleTime = t;
          if (rt.node.type === 'zoh' || rt.node.type === 'rate_transition') {
            ds.heldValue = u;
          } else if (rt.node.type === 'unit_delay') {
            ds.heldValue = ds.prevInput;
            ds.prevInput = u;
          } else if (rt.node.type === 'discrete_integrator') {
            ds.heldValue += Number(rt.node.params.gain ?? 1) * Ts * ds.prevInput;
            ds.prevInput = u;
          } else if (rt.node.type === 'discrete_derivative') {
            ds.heldValue = step === 0 ? 0 : (u - ds.prevInput) / Ts;
            ds.prevInput = u;
          } else if (rt.node.type === 'discrete_tf') {
            const num = parseNumberList(rt.node.params.numerator);
            const den = parseNumberList(rt.node.params.denominator);
            const a0 = Math.abs(den[0] ?? 1) > 1e-12 ? den[0] : 1;
            const normNum = num.map((v) => v / a0);
            const normDen = den.map((v) => v / a0);
            ds.uHist.unshift(u);
            ds.uHist.pop();
            let y = 0;
            const degDiff = normDen.length - normNum.length;
            for (let j = 0; j < normNum.length; j++) {
              y += normNum[j] * (ds.uHist[j + Math.max(0, degDiff)] ?? 0);
            }
            for (let i = 1; i < normDen.length; i++) {
              y -= normDen[i] * (ds.yHist[i - 1] ?? 0);
            }
            ds.yHist.unshift(y);
            ds.yHist.pop();
            ds.heldValue = y;
          } else if (rt.node.type === 'moving_average') {
            ds.buffer.shift();
            ds.buffer.push(u);
            ds.heldValue = ds.buffer.reduce((a, b) => a + b, 0) / ds.buffer.length;
          } else if (rt.node.type === 'fft_spectrum') {
            ds.buffer.shift();
            ds.buffer.push(u * u);
            ds.heldValue = Math.sqrt(ds.buffer.reduce((a, b) => a + b, 0) / ds.buffer.length);
          } else if (rt.node.type === 'edge_detect') {
            const prev = ds.prevInput > 0.5;
            const curr = u > 0.5;
            const mode = rt.node.params.mode;
            if (mode === 'rising') ds.heldValue = !prev && curr ? 1 : 0;
            else if (mode === 'falling') ds.heldValue = prev && !curr ? 1 : 0;
            else ds.heldValue = prev !== curr ? 1 : 0;
            ds.prevInput = u;
          } else if (rt.node.type === 's_r_flipflop') {
            const sIn = u > 0.5;
            const rLink = rt.inputMap.r;
            const rIn = (rLink ? outputs[rLink.sourceId] ?? 0 : 0) > 0.5;
            ds.q = rIn ? 0 : sIn ? 1 : ds.q;
            ds.heldValue = ds.q;
          }
        }
      }
    }

    outputs = computeAllOutputs(t, state, outputs);

    // Check numerical overflow
    for (const id of blockIds) {
      const val = outputs[id];
      if (!Number.isFinite(val) || Math.abs(val) > 1e8) {
        numericalInstability = true;
        issues.push({
          id: 'NUMERICAL_INSTABILITY',
          severity: 'error',
          blockId: id,
          code: 'NUMERICAL_INSTABILITY',
          message: `Numerical overflow / instability detected at t = ${t.toFixed(3)} s in "${runtime.get(id)?.node.label}".`,
          suggestion: 'Reduce step size dt, check closed-loop poles for RHP instability, or lower controller gains.',
        });
        break;
      }
    }

    // Record sample
    if (step % recordStride === 0 || step === numSteps || numericalInstability) {
      time.push(Number(t.toFixed(5)));
      for (const id of blockIds) {
        traces[id].values.push(outputs[id] ?? 0);
      }
    }

    if (numericalInstability || step === numSteps) break;

    // Advance continuous states using selected solver
    if (totalStates > 0) {
      if (solver === 'euler') {
        const { dx } = computeDerivatives(t, state, outputs);
        state = state.map((s, i) => s + dt * dx[i]);
      } else if (solver === 'heun') {
        const k1 = computeDerivatives(t, state, outputs).dx;
        const pred = state.map((s, i) => s + dt * k1[i]);
        const k2 = computeDerivatives(t + dt, pred, outputs).dx;
        state = state.map((s, i) => s + 0.5 * dt * (k1[i] + k2[i]));
      } else {
        // Classical RK4
        const k1 = computeDerivatives(t, state, outputs).dx;
        const s2 = state.map((s, i) => s + 0.5 * dt * k1[i]);
        const k2 = computeDerivatives(t + 0.5 * dt, s2, outputs).dx;
        const s3 = state.map((s, i) => s + 0.5 * dt * k2[i]);
        const k3 = computeDerivatives(t + 0.5 * dt, s3, outputs).dx;
        const s4 = state.map((s, i) => s + dt * k3[i]);
        const k4 = computeDerivatives(t + dt, s4, outputs).dx;
        state = state.map((s, i) => s + (dt / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
      }
    }
  }

  // Identify primary reference, output, error, and control traces
  const sourceTypes = new Set(['step', 'ramp', 'sine', 'square', 'pulse', 'impulse', 'custom_signal', 'constant', 'inport']);
  const plantTypes = new Set(['transfer_fcn', 'zero_pole', 'state_space', 'first_order_lag', 'integrator', 'discrete_tf']);
  const ctrlTypes = new Set(['pid', 'pi', 'pd', 'lead_lag']);

  const refBlock = model.blocks.find((b) => sourceTypes.has(b.type));
  const scopeBlock = model.blocks.find((b) => b.type === 'scope');
  const scopeCh1 = scopeBlock ? model.connections.find((c) => c.targetId === scopeBlock.id && c.targetPort === 'u1') : undefined;
  const plantBlock = model.blocks.find((b) => plantTypes.has(b.type));
  const errBlock = model.blocks.find((b) => b.type === 'sum');
  const ctrlBlock = model.blocks.find((b) => ctrlTypes.has(b.type));

  const primaryRefId = refBlock?.id;
  const primaryOutId = scopeCh1?.sourceId ?? plantBlock?.id ?? model.blocks[model.blocks.length - 1]?.id;
  const primaryErrId = errBlock?.id;
  const primaryCtrlId = ctrlBlock?.id;

  const metrics =
    primaryRefId && primaryOutId && traces[primaryOutId] && traces[primaryRefId]
      ? computeStepMetrics(
          time,
          traces[primaryOutId].values,
          traces[primaryRefId].values,
          primaryCtrlId ? traces[primaryCtrlId]?.values : undefined
        )
      : null;

  const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const outVals = primaryOutId ? traces[primaryOutId]?.values ?? [] : [];

  return {
    success: !numericalInstability,
    time,
    traces,
    primaryRefId,
    primaryOutId,
    primaryErrId,
    primaryCtrlId,
    metrics,
    issues,
    algebraicLoops,
    executionTimeMs: Number((endTime - startTime).toFixed(2)),
    solverUsed: solver,
    dtUsed: dt,
    stepsComputed: numSteps,
    numericalInstability,
    determinismHash: hashNumbers(outVals),
  };
}
