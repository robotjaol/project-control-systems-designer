import type { ModelDocument, StateSpace } from '../types/control';
import { parseNumberList, tfToStateSpace } from './math';

export interface RealtimeSample {
  t: number;
  ref: number;
  output: number;
  control: number;
  disturbance: number;
  error: number;
}

export interface RealtimeControls {
  setpoint: number;
  kp: number;
  ki: number;
  kd: number;
  filterN: number;
  uMin: number;
  uMax: number;
  disturbanceBias: number;
  noiseAmp: number;
}

export interface DisturbancePulse {
  magnitude: number;
  endsAt: number;
  label: string;
}

export interface DocumentedFrame {
  id: string;
  index: number;
  simTime: number;
  wallTime: string;
  label: string;
  note: string;
  setpoint: number;
  output: number;
  error: number;
  control: number;
  disturbance: number;
  gains: { kp: number; ki: number; kd: number };
  sparkline: { ref: number; output: number }[];
  modelName: string;
}

export interface RealtimePlantSpec {
  label: string;
  ss: StateSpace;
  defaultSetpoint: number;
  defaultGains: { kp: number; ki: number; kd: number; filterN: number; uMin: number; uMax: number };
  outputUnit: string;
  isFallback: boolean;
}

export interface RealtimeState {
  t: number;
  x: number[];
  integral: number;
  derivState: number;
  lastOutput: number;
  lastControl: number;
  lastDisturbance: number;
  lastError: number;
  pulses: DisturbancePulse[];
  samples: RealtimeSample[];
}

export const REALTIME_MAX_SAMPLES = 360;
const SUB_DT = 0.005;

/**
 * Extracts a linear state-space plant and controller defaults from the active model
 * so the real-time runner executes authentic continuous-time RK4 dynamics.
 */
export function extractRealtimeSpec(model: ModelDocument): RealtimePlantSpec {
  const ctrl = model.blocks.find((b) => b.type === 'pid' || b.type === 'pi' || b.type === 'pd');
  const src = model.blocks.find((b) => b.type === 'step' || b.type === 'constant');
  const plant = model.blocks.find(
    (b) => b.type === 'transfer_fcn' || b.type === 'first_order_lag' || b.type === 'integrator'
  );

  const defaultSetpoint = src
    ? Number(src.type === 'step' ? src.params.finalValue : src.params.value) || 1
    : 1;

  const defaultGains = {
    kp: ctrl ? Number(ctrl.params.kp ?? 1.5) : 1.5,
    ki: ctrl && (ctrl.type === 'pid' || ctrl.type === 'pi') ? Number(ctrl.params.ki ?? 2.0) : 0,
    kd: ctrl && (ctrl.type === 'pid' || ctrl.type === 'pd') ? Number(ctrl.params.kd ?? 0.08) : 0,
    filterN: ctrl ? Math.max(1, Number(ctrl.params.filterN ?? 20)) : 20,
    uMin: ctrl && ctrl.params.enableLimits !== false ? Number(ctrl.params.uMin ?? -24) : -50,
    uMax: ctrl && ctrl.params.enableLimits !== false ? Number(ctrl.params.uMax ?? 24) : 50,
  };

  let ss: StateSpace | null = null;
  let label = 'DC Motor Fallback: 1.5 / (0.04s² + 0.32s + 1)';
  let isFallback = true;

  if (plant) {
    if (plant.type === 'transfer_fcn') {
      const num = parseNumberList(plant.params.numerator);
      const den = parseNumberList(plant.params.denominator);
      const converted = num.length > 0 && den.length > 0 ? tfToStateSpace({ num, den, domain: 's' }) : null;
      if (converted && converted.A.length > 0) {
        ss = converted;
        label = `${plant.label}: [${num.join(', ')}] / [${den.join(', ')}]`;
        isFallback = false;
      }
    } else if (plant.type === 'first_order_lag') {
      const K = Number(plant.params.gain ?? 1);
      const tau = Math.max(0.05, Number(plant.params.tau ?? 0.5));
      const converted = tfToStateSpace({ num: [K], den: [tau, 1], domain: 's' });
      if (converted) {
        ss = converted;
        label = `${plant.label}: ${K} / (${tau}s + 1)`;
        isFallback = false;
      }
    } else if (plant.type === 'integrator') {
      const converted = tfToStateSpace({ num: [1], den: [1, 0], domain: 's' });
      if (converted) {
        ss = converted;
        label = `${plant.label}: 1 / s`;
        isFallback = false;
      }
    }
  }

  if (!ss) {
    ss = tfToStateSpace({ num: [1.5], den: [0.04, 0.32, 1], domain: 's' })!;
  }

  return {
    label,
    ss,
    defaultSetpoint: Number.isFinite(defaultSetpoint) ? defaultSetpoint : 1,
    defaultGains,
    outputUnit: model.outputUnit || 'units',
    isFallback,
  };
}

export function createRealtimeState(spec: RealtimePlantSpec): RealtimeState {
  const n = spec.ss.A.length;
  return {
    t: 0,
    x: new Array(n).fill(0),
    integral: 0,
    derivState: 0,
    lastOutput: 0,
    lastControl: 0,
    lastDisturbance: 0,
    lastError: spec.defaultSetpoint,
    pulses: [],
    samples: [
      {
        t: 0,
        ref: spec.defaultSetpoint,
        output: 0,
        control: 0,
        disturbance: 0,
        error: spec.defaultSetpoint,
      },
    ],
  };
}

function matVecPlusBu(ss: StateSpace, x: number[], u: number): number[] {
  const n = ss.A.length;
  const dx = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    let sum = ss.B[i][0] * u;
    for (let j = 0; j < n; j++) {
      sum += ss.A[i][j] * x[j];
    }
    dx[i] = sum;
  }
  return dx;
}

function computeOutput(ss: StateSpace, x: number[], u: number): number {
  let y = ss.D[0][0] * u;
  for (let j = 0; j < x.length; j++) {
    y += ss.C[0][j] * x[j];
  }
  return Number.isFinite(y) ? y : 0;
}

/**
 * Advances the real-time closed-loop simulation by `deltaSec` using classical RK4
 * sub-stepping, anti-windup clamping, and active disturbance pulses.
 */
export function advanceRealtime(
  state: RealtimeState,
  spec: RealtimePlantSpec,
  controls: RealtimeControls,
  deltaSec: number
): RealtimeState {
  const clampedDelta = Math.min(0.08, Math.max(0.005, deltaSec));
  const steps = Math.max(1, Math.round(clampedDelta / SUB_DT));
  const h = clampedDelta / steps;

  let { t, integral, derivState } = state;
  const x = [...state.x];
  const n = x.length;
  let lastY = state.lastOutput;
  let lastU = state.lastControl;
  let lastD = state.lastDisturbance;
  let lastE = state.lastError;
  const activePulses = state.pulses.filter((p) => p.endsAt > t);

  // Small deterministic pseudo-random sample when noise burst is enabled
  const noiseSample =
    controls.noiseAmp > 0 ? (Math.random() * 2 - 1) * controls.noiseAmp : 0;

  for (let s = 0; s < steps; s++) {
    let pulseSum = 0;
    for (const p of activePulses) {
      if (t <= p.endsAt) pulseSum += p.magnitude;
    }
    const d = controls.disturbanceBias + pulseSum + (s === steps - 1 ? noiseSample : 0);
    const y = computeOutput(spec.ss, x, lastU + d);
    const e = controls.setpoint - y;

    // Filtered derivative state: d/dt(derivState) = N * (e - derivState)
    const dTerm = controls.kd * controls.filterN * (e - derivState);
    const uRaw = controls.kp * e + controls.ki * integral + dTerm;
    const uSat = Math.max(controls.uMin, Math.min(controls.uMax, uRaw));

    // Back-calculation / conditional anti-windup
    const isSaturated = Math.abs(uSat - uRaw) > 1e-6;
    const pushingFurther = isSaturated && Math.sign(e) === Math.sign(uRaw);
    if (!pushingFurther) {
      integral += e * h;
    }
    derivState += controls.filterN * (e - derivState) * h;

    const uEff = uSat + d;

    // Classical RK4 step for state-space plant
    const k1 = matVecPlusBu(spec.ss, x, uEff);
    const x2 = x.map((v, i) => v + 0.5 * h * k1[i]);
    const k2 = matVecPlusBu(spec.ss, x2, uEff);
    const x3 = x.map((v, i) => v + 0.5 * h * k2[i]);
    const k3 = matVecPlusBu(spec.ss, x3, uEff);
    const x4 = x.map((v, i) => v + h * k3[i]);
    const k4 = matVecPlusBu(spec.ss, x4, uEff);

    for (let i = 0; i < n; i++) {
      const next = x[i] + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
      x[i] = Number.isFinite(next) ? Math.max(-1e4, Math.min(1e4, next)) : 0;
    }

    t += h;
    lastY = computeOutput(spec.ss, x, uEff);
    lastU = uSat;
    lastD = d;
    lastE = controls.setpoint - lastY;
  }

  const nextSample: RealtimeSample = {
    t: Number(t.toFixed(3)),
    ref: controls.setpoint,
    output: lastY,
    control: lastU,
    disturbance: lastD,
    error: lastE,
  };

  const samples =
    state.samples.length >= REALTIME_MAX_SAMPLES
      ? [...state.samples.slice(state.samples.length - REALTIME_MAX_SAMPLES + 1), nextSample]
      : [...state.samples, nextSample];

  return {
    t,
    x,
    integral,
    derivState,
    lastOutput: lastY,
    lastControl: lastU,
    lastDisturbance: lastD,
    lastError: lastE,
    pulses: activePulses.filter((p) => p.endsAt > t),
    samples,
  };
}

export function framesToCsv(frames: DocumentedFrame[]): string {
  const header = [
    'Frame',
    'Label',
    'SimTime_s',
    'WallTime',
    'Setpoint',
    'Output',
    'Error',
    'Control_u',
    'Disturbance_d',
    'Kp',
    'Ki',
    'Kd',
    'Model',
    'Note',
  ].join(',');
  const esc = (s: string) => `"${String(s).replace(/"/g, '""')}"`;
  const rows = frames.map((f) =>
    [
      f.index,
      esc(f.label),
      f.simTime.toFixed(3),
      esc(f.wallTime),
      f.setpoint.toFixed(4),
      f.output.toFixed(4),
      f.error.toFixed(4),
      f.control.toFixed(4),
      f.disturbance.toFixed(4),
      f.gains.kp.toFixed(3),
      f.gains.ki.toFixed(3),
      f.gains.kd.toFixed(3),
      esc(f.modelName),
      esc(f.note),
    ].join(',')
  );
  return [header, ...rows].join('\n');
}
