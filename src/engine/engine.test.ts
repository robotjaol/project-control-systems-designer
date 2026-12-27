import test from 'node:test';
import assert from 'node:assert/strict';
import {
  c2dTustin,
  c2dZoh,
  polyRoots,
  stateSpaceToTf,
  tfDcGain,
  tfFeedback,
  tfToStateSpace,
  tfToZpk,
  zpkToTf,
} from './math';
import { analyzeTransferFunction, computePidTunings, computeStepMetrics } from './analysis';
import { BLOCK_DEFINITIONS, getBlockCategoryCount } from './blocks';
import { compileModel } from './compiler';
import { DEFAULT_CONFIG, PRESET_MODELS } from './presets';
import { detectAlgebraicLoops, runSimulation, validateModel } from './simulation';
import { advanceRealtime, createRealtimeState, extractRealtimeSpec, framesToCsv } from './realtime';
import { buildSeedExperiments, buildSeedFrames, SYNTHETIC_BENCH_DATASETS } from './sampleData';
import { buildRoundedOrthoPath, computeWirePath } from './routing';
import type { ModelDocument } from '../types/control';

test('all 57 functional blocks are registered across 10 categories', () => {
  assert.equal(BLOCK_DEFINITIONS.length, 57);
  const counts = getBlockCategoryCount();
  assert.equal(Object.keys(counts).length, 10);
  const uniqueTypes = new Set(BLOCK_DEFINITIONS.map((b) => b.type));
  assert.equal(uniqueTypes.size, 57);
});

test('polynomial roots solver handles real, complex, and higher-order polynomials', () => {
  // (s + 2)(s + 5) = s^2 + 7s + 10
  const r2 = polyRoots([1, 7, 10]);
  assert.equal(r2.length, 2);
  assert.ok(Math.abs(r2[0].re - -2) < 1e-6);
  assert.ok(Math.abs(r2[1].re - -5) < 1e-6);

  // (s + 1)(s^2 + 2s + 5) = s^3 + 3s^2 + 7s + 5
  const r3 = polyRoots([1, 3, 7, 5]);
  assert.equal(r3.length, 3);
  const reals = r3.map((r) => r.re).sort((a, b) => a - b);
  assert.ok(Math.abs(reals[0] - -1) < 1e-6);
  assert.ok(Math.abs(reals[1] - -1) < 1e-6);
  assert.ok(Math.abs(reals[2] - -1) < 1e-6);
  const imags = r3.map((r) => Math.abs(r.im)).sort((a, b) => a - b);
  assert.ok(Math.abs(imags[2] - 2) < 1e-6);
});

test('TF <-> ZPK <-> State-Space round-trip conversion preserves system dynamics', () => {
  const tf = { num: [2, 6], den: [1, 5, 6], domain: 's' as const };
  const zpk = tfToZpk(tf);
  const tfBack = zpkToTf(zpk);
  assert.ok(Math.abs(tfBack.num[0] - 2) < 1e-5);
  assert.ok(Math.abs(tfBack.num[1] - 6) < 1e-5);
  assert.ok(Math.abs(tfBack.den[1] - 5) < 1e-5);
  assert.ok(Math.abs(tfBack.den[2] - 6) < 1e-5);

  const ss = tfToStateSpace(tf);
  assert.ok(ss !== null);
  const tfFromSS = stateSpaceToTf(ss);
  assert.ok(tfFromSS !== null);
  assert.ok(Math.abs(tfDcGain(tfFromSS)! - tfDcGain(tf)!) < 1e-5);
});

test('improper transfer function cannot convert to state-space', () => {
  const improper = { num: [1, 2, 3], den: [1, 1], domain: 's' as const };
  assert.equal(tfToStateSpace(improper), null);
});

test('ZOH and Tustin discretize 1/(s+1) accurately', () => {
  const G = { num: [1], den: [1, 1], domain: 's' as const };
  const Ts = 0.1;
  const gzZoh = c2dZoh(G, Ts);
  assert.ok(gzZoh !== null);
  // Exact pole: e^(-0.1) = 0.904837418
  const expectedPole = Math.exp(-Ts);
  assert.ok(Math.abs(-gzZoh.den[1] - expectedPole) < 1e-5);
  assert.ok(Math.abs(gzZoh.num[0] - (1 - expectedPole)) < 1e-5);

  const gzTus = c2dTustin(G, Ts);
  assert.ok(gzTus !== null);
  assert.ok(Math.abs(tfDcGain(gzTus)! - 1) < 1e-5);
});

test('RK4 matches exact analytical first-order step response 1 - e^(-t)', () => {
  const model: ModelDocument = {
    id: 'test_fo',
    name: 'First Order Exact',
    description: '',
    updatedAt: '',
    annotations: [],
    groups: [],
    config: { ...DEFAULT_CONFIG, duration: 3, dt: 0.01, solver: 'rk4' },
    blocks: [
      { id: 'u', type: 'step', label: 'Step', x: 0, y: 0, params: { stepTime: 0, initialValue: 0, finalValue: 1 } },
      { id: 'g', type: 'first_order_lag', label: 'Plant', x: 100, y: 0, params: { gain: 1, tau: 1, x0: 0 } },
    ],
    connections: [{ id: 'c1', sourceId: 'u', sourcePort: 'y', targetId: 'g', targetPort: 'u' }],
  };
  const res = runSimulation(model);
  assert.equal(res.success, true);
  const tArr = res.time;
  const yArr = res.traces.g.values;
  for (let i = 0; i < tArr.length; i++) {
    const exact = 1 - Math.exp(-tArr[i]);
    assert.ok(Math.abs(yArr[i] - exact) < 1e-3, `Mismatch at t=${tArr[i]}: ${yArr[i]} vs ${exact}`);
  }
});

test('simulation is deterministic across repeated runs', () => {
  const dcMotor = PRESET_MODELS[0];
  const r1 = runSimulation(dcMotor);
  const r2 = runSimulation(dcMotor);
  assert.equal(r1.success, true);
  assert.equal(r1.determinismHash, r2.determinismHash);
  assert.deepEqual(r1.traces.motor.values, r2.traces.motor.values);
});

test('all 8 real-world engineering templates simulate cleanly and converge', () => {
  assert.equal(PRESET_MODELS.length, 8);
  for (const preset of PRESET_MODELS) {
    const res = runSimulation(preset);
    assert.equal(res.success, true, `Preset ${preset.name} failed simulation`);
    assert.ok(res.time.length > 50);
    assert.ok(res.metrics !== null);
    assert.ok(Math.abs(res.metrics.steadyStateError) < 2.0, `${preset.name} error too large: ${res.metrics.steadyStateError}`);
  }
});

test('DC motor speed-control compiles to closed-loop TF, SS, discrete TF, Python, and MATLAB', () => {
  const compiled = compileModel(PRESET_MODELS[0]);
  assert.equal(compiled.compilable, true);
  assert.equal(compiled.structure, 'closed_loop_siso');
  assert.ok(compiled.closedLoopTF !== null);
  assert.ok(compiled.stateSpace !== null);
  assert.ok(compiled.discreteTF !== null);
  assert.ok(compiled.differenceEquation?.startsWith('y[k] ='));
  assert.ok(compiled.pythonCode.includes('scipy'));
  assert.ok(compiled.matlabCode.includes('tf('));

  const analysis = analyzeTransferFunction(compiled.closedLoopTF, compiled.openLoopTF ?? undefined);
  assert.equal(analysis.stability, 'asymptotically_stable');
  assert.ok(analysis.bode.length > 100);
  assert.ok(analysis.rootLocus.length > 20);
});

test('compiler explicitly refuses nonlinear blocks and names them', () => {
  const base = structuredClone(PRESET_MODELS[0]);
  base.blocks.push({
    id: 'nl_sat',
    type: 'saturation',
    label: 'Voltage Clamp',
    x: 500,
    y: 170,
    params: { lowerLimit: -24, upperLimit: 24 },
  });
  const compiled = compileModel(base);
  assert.equal(compiled.compilable, false);
  assert.equal(compiled.unsupportedBlocks.length, 1);
  assert.equal(compiled.unsupportedBlocks[0].label, 'Voltage Clamp');
});

test('algebraic loop detector catches direct-feedthrough feedback cycle', () => {
  const loopModel: ModelDocument = {
    id: 'alg_loop',
    name: 'Loop',
    description: '',
    updatedAt: '',
    annotations: [],
    groups: [],
    config: { ...DEFAULT_CONFIG, algebraicLoopMode: 'error' },
    blocks: [
      { id: 's', type: 'sum', label: 'Sum', x: 0, y: 0, params: { signs: '+-' } },
      { id: 'k', type: 'gain', label: 'Gain', x: 100, y: 0, params: { gain: 0.5 } },
    ],
    connections: [
      { id: 'c1', sourceId: 's', sourcePort: 'y', targetId: 'k', targetPort: 'u' },
      { id: 'c2', sourceId: 'k', sourcePort: 'y', targetId: 's', targetPort: 'u2' },
    ],
  };
  const loops = detectAlgebraicLoops(loopModel);
  assert.equal(loops.length, 1);
  const v = validateModel(loopModel);
  assert.ok(v.issues.some((i) => i.code === 'ALGEBRAIC_LOOP' && i.severity === 'error'));
});

test('stability classification correctly identifies stable, marginal, and unstable poles', () => {
  const stable = analyzeTransferFunction({ num: [1], den: [1, 2, 1], domain: 's' });
  assert.equal(stable.stability, 'asymptotically_stable');

  const marginal = analyzeTransferFunction({ num: [1], den: [1, 0, 4], domain: 's' });
  assert.equal(marginal.stability, 'marginally_stable');

  const unstable = analyzeTransferFunction({ num: [1], den: [1, -1, 1], domain: 's' });
  assert.equal(unstable.stability, 'unstable');
});

test('feedback helper handles standard negative feedback accurately', () => {
  const G = { num: [2], den: [1, 3], domain: 's' as const };
  const T = tfFeedback(G);
  assert.ok(Math.abs(T.num[0] - 2) < 1e-6);
  assert.ok(Math.abs(T.den[1] - 5) < 1e-6);
});

test('PID tuning recommendations compute valid finite gains from step response', () => {
  const time = Array.from({ length: 200 }, (_, i) => i * 0.05);
  const y = time.map((t) => 1.5 * (1 - Math.exp(-t / 1.2)));
  const recs = computePidTunings(time, y, 1);
  assert.ok(recs.length >= 3);
  for (const r of recs) {
    assert.ok(Number.isFinite(r.kp) && r.kp > 0);
    assert.ok(Number.isFinite(r.ki) && r.ki >= 0);
    assert.ok(Number.isFinite(r.kd) && r.kd >= 0);
  }
});

test('step metrics accurately measure overshoot and settling time on underdamped system', () => {
  const wn = 4;
  const zeta = 0.5;
  const wd = wn * Math.sqrt(1 - zeta * zeta);
  const time = Array.from({ length: 400 }, (_, i) => i * 0.01);
  const ref = time.map(() => 1);
  const y = time.map(
    (t) =>
      1 -
      (Math.exp(-zeta * wn * t) / Math.sqrt(1 - zeta * zeta)) *
        Math.sin(wd * t + Math.acos(zeta))
  );
  const m = computeStepMetrics(time, y, ref);
  // Theoretical %OS = 100 * exp(-pi*zeta/sqrt(1-zeta^2)) = 16.303%
  assert.ok(Math.abs(m.overshootPct - 16.303) < 0.8);
  assert.ok(m.settlingTime2Pct !== null && m.settlingTime2Pct > 1.0 && m.settlingTime2Pct < 2.2);
});

test('real-time engine tracks setpoint and responds to injected disturbance pulses', () => {
  const spec = extractRealtimeSpec(PRESET_MODELS[0]);
  assert.equal(spec.isFallback, false);
  let state = createRealtimeState(spec);
  const controls = {
    setpoint: 10,
    kp: spec.defaultGains.kp,
    ki: spec.defaultGains.ki,
    kd: spec.defaultGains.kd,
    filterN: spec.defaultGains.filterN,
    uMin: spec.defaultGains.uMin,
    uMax: spec.defaultGains.uMax,
    disturbanceBias: 0,
    noiseAmp: 0,
  };

  for (let i = 0; i < 60; i++) {
    state = advanceRealtime(state, spec, controls, 0.04);
  }
  const steadyBefore = state.lastOutput;
  assert.ok(Math.abs(steadyBefore - 10) < 0.8, `Expected output near 10, got ${steadyBefore}`);

  // Inject a positive disturbance spike and verify output reacts immediately
  state = { ...state, pulses: [{ magnitude: 6, endsAt: state.t + 0.4, label: '+6 Spike' }] };
  state = advanceRealtime(state, spec, controls, 0.05);
  assert.ok(Math.abs(state.lastDisturbance - 6) < 1e-6);
  assert.ok(state.lastOutput > steadyBefore, `Expected spike above ${steadyBefore}, got ${state.lastOutput}`);
});

test('framesToCsv exports valid header and escaped observation rows', () => {
  const csv = framesToCsv([
    {
      id: 'f1',
      index: 1,
      simTime: 2.345,
      wallTime: '00:12:34',
      label: 'Frame #1',
      note: 'Overshoot, "peak" observed',
      setpoint: 10,
      output: 10.42,
      error: -0.42,
      control: 3.5,
      disturbance: 6,
      gains: { kp: 1.2, ki: 2.1, kd: 0.05 },
      sparkline: [{ ref: 10, output: 0 }, { ref: 10, output: 10.42 }],
      modelName: 'DC Motor Speed',
    },
  ]);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('Frame,Label,SimTime_s'));
  assert.ok(lines[1].includes('"Overshoot, ""peak"" observed"'));
});

test('real-case synthetic datasets, baseline experiments, and seed frames are valid and deterministic', () => {
  const exps = buildSeedExperiments();
  assert.equal(exps.length, 3);
  for (const e of exps) {
    assert.ok(e.time.length > 50 && e.outValues.length === e.time.length);
    assert.ok(e.metrics !== null);
  }

  const frames = buildSeedFrames();
  assert.equal(frames.length, 3);
  assert.ok(frames.every((f) => f.sparkline.length > 10 && f.note.length > 5));

  assert.equal(SYNTHETIC_BENCH_DATASETS.length, 3);
  for (const ds of SYNTHETIC_BENCH_DATASETS) {
    const csv1 = ds.buildCsv();
    const csv2 = ds.buildCsv();
    assert.equal(csv1, csv2, `${ds.filename} should be deterministic`);
    const lines = csv1.split('\n');
    assert.ok(lines.length > 100, `${ds.filename} expected >100 rows, got ${lines.length}`);
  }
});

test('wire routing emits smooth rounded orthogonal rails and cubic forward links', () => {
  const fwd = computeWirePath(100, 100, 320, 140, 'normal');
  assert.ok(fwd.d.startsWith('M 100 100 C '));
  assert.ok(Number.isFinite(fwd.lx) && Number.isFinite(fwd.ly));

  const fb = computeWirePath(620, 210, 440, 360, 'feedback');
  assert.ok(fb.d.includes(' Q '), 'Expected rounded quadratic corners on feedback rail');
  assert.ok(!fb.d.includes('NaN'));

  const bypass = computeWirePath(180, 210, 840, 210, 'bypass');
  assert.ok(bypass.d.includes(' Q '), 'Expected rounded quadratic corners on bypass rail');

  const twoPt = buildRoundedOrthoPath([{ x: 0, y: 0 }, { x: 50, y: 0 }]);
  assert.equal(twoPt, 'M 0 0 L 50 0');
});

