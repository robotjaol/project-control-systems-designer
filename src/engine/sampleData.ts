import type { SavedExperiment } from '../types/control';
import { PRESET_MODELS } from './presets';
import { advanceRealtime, createRealtimeState, extractRealtimeSpec, type DocumentedFrame } from './realtime';
import { runSimulation } from './simulation';

export interface SyntheticDatasetSpec {
  id: string;
  title: string;
  filename: string;
  domain: string;
  summary: string;
  sampleCount: number;
  sensorNoise: string;
  buildCsv: () => string;
}

/** Deterministic Mulberry32 PRNG so synthetic bench logs are reproducible across loads. */
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Generates a deterministic Gaussian noise sample via Box-Muller transform. */
function gaussianNoise(rand: () => number, sigma: number): number {
  const u1 = Math.max(1e-7, rand());
  const u2 = rand();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2) * sigma;
}

/**
 * Generates 3 authentic baseline comparison experiments by executing the real RK4 solver
 * on the DC Motor Speed Control model across three controller tuning profiles.
 */
export function buildSeedExperiments(): SavedExperiment[] {
  const base = PRESET_MODELS[0];
  const variants = [
    {
      id: 'seed_exp_crit',
      name: 'Baseline PID (Balanced)',
      kp: 1.85,
      ki: 4.2,
      kd: 0.09,
      color: '#0066cc',
    },
    {
      id: 'seed_exp_agg',
      name: 'Aggressive PID (High Gain)',
      kp: 3.4,
      ki: 8.6,
      kd: 0.02,
      color: '#d97706',
    },
    {
      id: 'seed_exp_cons',
      name: 'Conservative PI (Zero Deriv)',
      kp: 0.95,
      ki: 1.9,
      kd: 0.0,
      color: '#0d9488',
    },
  ];

  const out: SavedExperiment[] = [];
  for (const v of variants) {
    const clone = structuredClone(base);
    const pid = clone.blocks.find((b) => b.id === 'pid');
    if (pid) {
      pid.params.kp = v.kp;
      pid.params.ki = v.ki;
      pid.params.kd = v.kd;
    }
    const res = runSimulation(clone);
    if (!res.success || !res.primaryOutId) continue;
    out.push({
      id: v.id,
      name: v.name,
      timestamp: 'Reference',
      modelName: base.name,
      configSummary: `Kp=${v.kp}, Ki=${v.ki}, Kd=${v.kd} · RK4`,
      solver: clone.config.solver,
      duration: clone.config.duration,
      dt: clone.config.dt,
      paramSnapshot: { pid: { kp: v.kp, ki: v.ki, kd: v.kd } },
      time: res.time,
      refValues: res.primaryRefId ? res.traces[res.primaryRefId]?.values ?? [] : [],
      outValues: res.traces[res.primaryOutId]?.values ?? [],
      ctrlValues: res.primaryCtrlId ? res.traces[res.primaryCtrlId]?.values ?? [] : [],
      metrics: res.metrics,
      color: v.color,
    });
  }
  return out;
}

/**
 * Generates 3 realistic pre-documented real-time frames by running the continuous RK4
 * closed-loop simulator through step settle, a +6V load disturbance spike, and recovery.
 */
export function buildSeedFrames(): DocumentedFrame[] {
  const model = PRESET_MODELS[0];
  const spec = extractRealtimeSpec(model);
  let state = createRealtimeState(spec);
  const controls = {
    setpoint: spec.defaultSetpoint,
    kp: spec.defaultGains.kp,
    ki: spec.defaultGains.ki,
    kd: spec.defaultGains.kd,
    filterN: spec.defaultGains.filterN,
    uMin: spec.defaultGains.uMin,
    uMax: spec.defaultGains.uMax,
    disturbanceBias: 0,
    noiseAmp: 0,
  };

  const snap = (index: number, label: string, note: string, wallTime: string): DocumentedFrame => {
    const tail = state.samples.slice(-60).map((s) => ({ ref: s.ref, output: s.output }));
    return {
      id: `seed_frame_${index}`,
      index,
      simTime: Number(state.t.toFixed(3)),
      wallTime,
      label,
      note,
      setpoint: controls.setpoint,
      output: state.lastOutput,
      error: state.lastError,
      control: state.lastControl,
      disturbance: state.lastDisturbance,
      gains: { kp: controls.kp, ki: controls.ki, kd: controls.kd },
      sparkline: tail,
      modelName: model.name,
    };
  };

  // Phase 1: settle at 10 rad/s
  for (let i = 0; i < 45; i++) state = advanceRealtime(state, spec, controls, 0.04);
  const f1 = snap(1, 'Frame #1', 'Nominal steady state at 10 rad/s reference', '09:14:02');

  // Phase 2: inject +6 load spike and snapshot peak excursion
  state = { ...state, pulses: [{ magnitude: 6, endsAt: state.t + 0.35, label: '+6 Spike' }] };
  for (let i = 0; i < 7; i++) state = advanceRealtime(state, spec, controls, 0.04);
  const f2 = snap(2, 'Frame #2', 'Peak excursion during +6V load disturbance pulse', '09:14:08');

  // Phase 3: wait for PID integral recovery
  for (let i = 0; i < 42; i++) state = advanceRealtime(state, spec, controls, 0.04);
  const f3 = snap(3, 'Frame #3', 'Integral recovery back within ±0.5% of setpoint', '09:14:15');

  return [f3, f2, f1];
}

/**
 * Real-case synthetic bench CSV datasets modeled directly from physical dynamics with
 * calibrated Gaussian sensor noise and realistic external disturbances.
 */
export const SYNTHETIC_BENCH_DATASETS: SyntheticDatasetSpec[] = [
  {
    id: 'bench_dc_motor',
    title: 'DC Motor Tachometer Bench Log',
    filename: 'dc_motor_bench_log.csv',
    domain: 'Electro-Mechanical Servo',
    summary: 'Closed-loop 10 rad/s step test with ±0.12 rad/s optical encoder noise and a 1.8 s torque disturbance pulse.',
    sampleCount: 175,
    sensorNoise: 'σ = 0.12 rad/s',
    buildCsv: () => {
      const rand = mulberry32(4201);
      const spec = extractRealtimeSpec(PRESET_MODELS[0]);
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
      const rows = ['time_s,setpoint_rad_s,measured_speed_rad_s,true_speed_rad_s,armature_voltage_v,load_disturbance_v'];
      for (let i = 0; i < 175; i++) {
        if (i === 90) {
          state = { ...state, pulses: [{ magnitude: -3.2, endsAt: state.t + 0.45, label: 'Load Drop' }] };
        }
        state = advanceRealtime(state, spec, controls, 0.02);
        const meas = state.lastOutput + gaussianNoise(rand, 0.12);
        rows.push(
          [
            state.t.toFixed(3),
            controls.setpoint.toFixed(2),
            meas.toFixed(4),
            state.lastOutput.toFixed(4),
            state.lastControl.toFixed(4),
            state.lastDisturbance.toFixed(4),
          ].join(',')
        );
      }
      return rows.join('\n');
    },
  },
  {
    id: 'bench_thermal_oven',
    title: 'Thermal Chamber Thermocouple Log',
    filename: 'thermal_chamber_log.csv',
    domain: 'Thermal Process Control',
    summary: '60 °C chamber warm-up run with 0–120 W heater saturation, door-open heat loss pulse, and ±0.35 °C Type-K noise.',
    sampleCount: 180,
    sensorNoise: 'σ = 0.35 °C',
    buildCsv: () => {
      const rand = mulberry32(7319);
      const model = PRESET_MODELS.find((m) => m.id === 'preset_temp_control')!;
      const res = runSimulation(model);
      const rows = ['time_s,target_temp_c,thermocouple_temp_c,true_temp_c,heater_power_w,ambient_loss_c'];
      const n = res.time.length;
      const step = Math.max(1, Math.floor(n / 180));
      const yArr = res.primaryOutId ? res.traces[res.primaryOutId]?.values ?? [] : [];
      const uArr = res.primaryCtrlId ? res.traces[res.primaryCtrlId]?.values ?? [] : [];
      const rArr = res.primaryRefId ? res.traces[res.primaryRefId]?.values ?? [] : [];
      for (let idx = 0; idx < n && rows.length <= 180; idx += step) {
        const t = res.time[idx];
        const doorLoss = t >= 11.5 && t <= 13.0 ? -2.8 * Math.sin(((t - 11.5) / 1.5) * Math.PI) : 0;
        const trueY = (yArr[idx] ?? 0) + doorLoss;
        const measY = trueY + gaussianNoise(rand, 0.35);
        rows.push(
          [
            t.toFixed(3),
            (rArr[idx] ?? 60).toFixed(2),
            measY.toFixed(3),
            trueY.toFixed(3),
            (uArr[idx] ?? 0).toFixed(3),
            doorLoss.toFixed(3),
          ].join(',')
        );
      }
      return rows.join('\n');
    },
  },
  {
    id: 'bench_ev_cruise',
    title: 'EV Highway Cruise Telemetry',
    filename: 'ev_cruise_telemetry.csv',
    domain: 'Automotive Powertrain',
    summary: '100 km/h (27.8 m/s) longitudinal cruise trace including 3% highway grade drag disturbance and ±0.18 m/s wheel-speed noise.',
    sampleCount: 160,
    sensorNoise: 'σ = 0.18 m/s',
    buildCsv: () => {
      const rand = mulberry32(9907);
      const model = PRESET_MODELS.find((m) => m.id === 'preset_ev_cruise') ?? PRESET_MODELS[0];
      const res = runSimulation(model);
      const rows = ['time_s,setpoint_m_s,wheel_speed_m_s,true_speed_m_s,traction_force_kn,grade_disturbance_m_s'];
      const n = res.time.length;
      const step = Math.max(1, Math.floor(n / 160));
      const yArr = res.primaryOutId ? res.traces[res.primaryOutId]?.values ?? [] : [];
      const uArr = res.primaryCtrlId ? res.traces[res.primaryCtrlId]?.values ?? [] : [];
      const rArr = res.primaryRefId ? res.traces[res.primaryRefId]?.values ?? [] : [];
      for (let idx = 0; idx < n && rows.length <= 160; idx += step) {
        const t = res.time[idx];
        const gradeDrop = t >= 15 && t <= 20 ? -0.95 * Math.sin(((t - 15) / 5) * Math.PI) : 0;
        const trueY = Math.max(0, (yArr[idx] ?? 0) + gradeDrop);
        const measY = Math.max(0, trueY + gaussianNoise(rand, 0.18));
        rows.push(
          [
            t.toFixed(3),
            (rArr[idx] ?? 27.8).toFixed(2),
            measY.toFixed(3),
            trueY.toFixed(3),
            (uArr[idx] ?? 0).toFixed(3),
            gradeDrop.toFixed(3),
          ].join(',')
        );
      }
      return rows.join('\n');
    },
  },
];
