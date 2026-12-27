import type { BlockCategory, BlockDefinition, ValidationIssue } from '../types/control';
import { parseMatrix, parseNumberList } from './math';

export const BLOCK_CATEGORIES: BlockCategory[] = [
  'Sources',
  'Controllers',
  'Continuous',
  'Discrete',
  'Math Operations',
  'Nonlinear',
  'Signal Processing',
  'Logic & Comparison',
  'Sinks',
  'Utilities',
];

function err(blockId: string, code: string, message: string, suggestion?: string): ValidationIssue {
  return { id: `${code}_${blockId}`, severity: 'error', blockId, code, message, suggestion };
}

function warn(blockId: string, code: string, message: string, suggestion?: string): ValidationIssue {
  return { id: `${code}_${blockId}`, severity: 'warning', blockId, code, message, suggestion };
}

const pIn = (id = 'u', label = 'In', unit?: string) => ({
  id,
  label,
  signalType: 'scalar' as const,
  dimension: 1,
  unit,
});

const pOut = (id = 'y', label = 'Out', unit?: string) => ({
  id,
  label,
  signalType: 'scalar' as const,
  dimension: 1,
  unit,
});

const pBoolIn = (id = 'u', label = 'In') => ({
  id,
  label,
  signalType: 'boolean' as const,
  dimension: 1,
});

const pBoolOut = (id = 'y', label = 'Out') => ({
  id,
  label,
  signalType: 'boolean' as const,
  dimension: 1,
});

export const BLOCK_DEFINITIONS: BlockDefinition[] = [
  // =========================================================================
  // 1. SOURCES (8)
  // =========================================================================
  {
    type: 'step',
    name: 'Step',
    shortLabel: 'Step',
    category: 'Sources',
    description: 'Generates a step transition from initial value to final value at the specified step time.',
    equation: 'y(t) = y₀ for t < t₀, else y_f',
    domain: 'static',
    directFeedthrough: false,
    inputs: [],
    outputs: [pOut('y', 'Out')],
    defaultParams: { stepTime: 0.2, initialValue: 0, finalValue: 1, unit: 'rad/s' },
    paramDefs: [
      { key: 'stepTime', label: 'Step time', type: 'number', unit: 's', min: 0, step: 0.1 },
      { key: 'initialValue', label: 'Initial value', type: 'number', step: 0.5 },
      { key: 'finalValue', label: 'Final value', type: 'number', step: 0.5 },
      { key: 'unit', label: 'Signal unit', type: 'string', advanced: true },
    ],
  },
  {
    type: 'impulse',
    name: 'Impulse',
    shortLabel: 'Impulse',
    category: 'Sources',
    description: 'Finite-width rectangular impulse approximating a Dirac delta of area A.',
    equation: 'y(t) = A / w for t₀ ≤ t < t₀ + w, else 0',
    domain: 'static',
    directFeedthrough: false,
    inputs: [],
    outputs: [pOut('y', 'Out')],
    defaultParams: { startTime: 0.2, area: 1, width: 0.02 },
    paramDefs: [
      { key: 'startTime', label: 'Impulse time', type: 'number', unit: 's', min: 0, step: 0.05 },
      { key: 'area', label: 'Area (amplitude)', type: 'number', step: 0.5 },
      { key: 'width', label: 'Pulse width', type: 'number', unit: 's', min: 0.001, step: 0.005, advanced: true },
    ],
    validate: (p) =>
      Number(p.width) <= 0 ? [err('impulse', 'INVALID_WIDTH', 'Impulse width must be strictly positive.')] : [],
  },
  {
    type: 'ramp',
    name: 'Ramp',
    shortLabel: 'Ramp',
    category: 'Sources',
    description: 'Linearly increasing or decreasing reference starting at t₀ with slope m.',
    equation: 'y(t) = y₀ + m · max(0, t − t₀)',
    domain: 'static',
    directFeedthrough: false,
    inputs: [],
    outputs: [pOut('y', 'Out')],
    defaultParams: { slope: 1, startTime: 0, initialValue: 0 },
    paramDefs: [
      { key: 'slope', label: 'Slope', type: 'number', unit: 'u/s', step: 0.2 },
      { key: 'startTime', label: 'Start time', type: 'number', unit: 's', min: 0, step: 0.1 },
      { key: 'initialValue', label: 'Initial value', type: 'number', step: 0.5, advanced: true },
    ],
  },
  {
    type: 'sine',
    name: 'Sine Wave',
    shortLabel: 'Sine',
    category: 'Sources',
    description: 'Sinusoidal excitation signal for frequency testing and tracking benchmarks.',
    equation: 'y(t) = A · sin(ω·t + φ) + b',
    domain: 'static',
    directFeedthrough: false,
    inputs: [],
    outputs: [pOut('y', 'Out')],
    defaultParams: { amplitude: 1, frequency: 2, phase: 0, bias: 0 },
    paramDefs: [
      { key: 'amplitude', label: 'Amplitude', type: 'number', step: 0.2 },
      { key: 'frequency', label: 'Angular freq (ω)', type: 'number', unit: 'rad/s', min: 0, step: 0.5 },
      { key: 'phase', label: 'Phase (φ)', type: 'number', unit: 'rad', step: 0.1, advanced: true },
      { key: 'bias', label: 'DC bias', type: 'number', step: 0.2, advanced: true },
    ],
  },
  {
    type: 'square',
    name: 'Square Wave',
    shortLabel: 'Square',
    category: 'Sources',
    description: 'Periodic bipolar square wave oscillating between ±A + bias.',
    equation: 'y(t) = A · sgn(sin(2π·f·t)) + b',
    domain: 'static',
    directFeedthrough: false,
    inputs: [],
    outputs: [pOut('y', 'Out')],
    defaultParams: { amplitude: 1, frequencyHz: 0.5, bias: 0 },
    paramDefs: [
      { key: 'amplitude', label: 'Amplitude', type: 'number', step: 0.2 },
      { key: 'frequencyHz', label: 'Frequency', type: 'number', unit: 'Hz', min: 0.01, step: 0.1 },
      { key: 'bias', label: 'DC offset', type: 'number', step: 0.2, advanced: true },
    ],
  },
  {
    type: 'pulse',
    name: 'Pulse Generator',
    shortLabel: 'Pulse',
    category: 'Sources',
    description: 'Periodic rectangular pulse train with configurable duty cycle and delay.',
    equation: 'y(t) = A if mod(t−d, T) < (D/100)·T else 0',
    domain: 'static',
    directFeedthrough: false,
    inputs: [],
    outputs: [pOut('y', 'Out')],
    defaultParams: { amplitude: 1, period: 2, dutyCycle: 50, delay: 0.2 },
    paramDefs: [
      { key: 'amplitude', label: 'Amplitude', type: 'number', step: 0.2 },
      { key: 'period', label: 'Period (T)', type: 'number', unit: 's', min: 0.05, step: 0.2 },
      { key: 'dutyCycle', label: 'Duty cycle', type: 'number', unit: '%', min: 1, max: 99, step: 5 },
      { key: 'delay', label: 'Phase delay', type: 'number', unit: 's', min: 0, step: 0.1, advanced: true },
    ],
  },
  {
    type: 'constant',
    name: 'Constant',
    shortLabel: 'Const',
    category: 'Sources',
    description: 'Outputs a fixed scalar constant independent of simulation time.',
    equation: 'y(t) = c',
    domain: 'static',
    directFeedthrough: false,
    inputs: [],
    outputs: [pOut('y', 'Out')],
    defaultParams: { value: 1 },
    paramDefs: [{ key: 'value', label: 'Constant value', type: 'number', step: 0.5 }],
  },
  {
    type: 'custom_signal',
    name: 'Custom Signal',
    shortLabel: 'f(t)',
    category: 'Sources',
    description: 'Arbitrary piecewise or mathematical expression of time t (e.g. t < 2 ? 1 : 0.5 + 0.2*sin(3*t)).',
    equation: 'y(t) = f(t)',
    domain: 'static',
    directFeedthrough: false,
    inputs: [],
    outputs: [pOut('y', 'Out')],
    defaultParams: { expression: 't < 0.2 ? 0 : 1 + 0.2*sin(4*t)' },
    paramDefs: [
      {
        key: 'expression',
        label: 'Expression f(t)',
        type: 'expression',
        description: 'Available: t, sin, cos, exp, abs, sqrt, pow, min, max, pi',
      },
    ],
  },

  // =========================================================================
  // 2. SINKS (4)
  // =========================================================================
  {
    type: 'scope',
    name: 'Scope',
    shortLabel: 'Scope',
    category: 'Sinks',
    description: 'Multi-channel time-domain oscilloscope capturing connected signals for plotting and metrics.',
    equation: 'Record { u(t) } for t ∈ [0, T_end]',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u1', 'Ch 1'), pIn('u2', 'Ch 2')],
    outputs: [],
    defaultParams: { title: 'System Response', unit: '' },
    paramDefs: [
      { key: 'title', label: 'Scope title', type: 'string' },
      { key: 'unit', label: 'Display unit', type: 'string', advanced: true },
    ],
  },
  {
    type: 'display',
    name: 'Numeric Display',
    shortLabel: 'Display',
    category: 'Sinks',
    description: 'Shows the final steady-state value of its connected input signal directly on the canvas.',
    equation: 'Display y(T_end)',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [],
    defaultParams: { decimals: 3, unit: '' },
    paramDefs: [
      { key: 'decimals', label: 'Decimal places', type: 'number', min: 0, max: 6, step: 1 },
      { key: 'unit', label: 'Unit', type: 'string', advanced: true },
    ],
  },
  {
    type: 'to_workspace',
    name: 'To Workspace',
    shortLabel: 'Log',
    category: 'Sinks',
    description: 'Exports the connected signal under a named variable for CSV/JSON/MATLAB export.',
    equation: 'log[name] ← u(t)',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [],
    defaultParams: { varName: 'y_out', unit: '' },
    paramDefs: [
      { key: 'varName', label: 'Variable name', type: 'string' },
      { key: 'unit', label: 'Unit', type: 'string', advanced: true },
    ],
  },
  {
    type: 'xy_graph',
    name: 'XY Graph',
    shortLabel: 'XY',
    category: 'Sinks',
    description: 'Records two signals (x(t), y(t)) for phase-plane or input-output trajectory inspection.',
    equation: 'Trace { (x(t), y(t)) }',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('x', 'X'), pIn('y', 'Y')],
    outputs: [],
    defaultParams: { xLabel: 'X', yLabel: 'Y' },
    paramDefs: [
      { key: 'xLabel', label: 'X-axis label', type: 'string' },
      { key: 'yLabel', label: 'Y-axis label', type: 'string' },
    ],
  },

  // =========================================================================
  // 3. CONTINUOUS SYSTEMS (7)
  // =========================================================================
  {
    type: 'transfer_fcn',
    name: 'Transfer Function',
    shortLabel: 'G(s)',
    category: 'Continuous',
    description: 'Continuous-time rational LTI transfer function in descending powers of s.',
    equation: 'G(s) = N(s) / D(s)',
    domain: 'continuous',
    directFeedthrough: false,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { numerator: '[1.0]', denominator: '[0.05, 0.65, 1.0]' },
    paramDefs: [
      { key: 'numerator', label: 'Numerator [b_m ... b₀]', type: 'vector', description: 'Descending powers of s' },
      { key: 'denominator', label: 'Denominator [a_n ... a₀]', type: 'vector', description: 'Descending powers of s' },
    ],
    validate: (p) => {
      const num = parseNumberList(p.numerator);
      const den = parseNumberList(p.denominator);
      const issues: ValidationIssue[] = [];
      if (den.length === 0 || den.every((v) => Math.abs(v) < 1e-12)) {
        issues.push(err('tf', 'ZERO_DENOM', 'Denominator polynomial cannot be zero or empty.'));
      } else if (Math.abs(den[0]) < 1e-12) {
        issues.push(warn('tf', 'LEAD_ZERO_DEN', 'Leading zero in denominator will be trimmed automatically.'));
      }
      if (num.length > den.length && den.length > 0) {
        issues.push(
          err(
            'tf',
            'IMPROPER_TF',
            `Improper transfer function (deg N = ${num.length - 1} > deg D = ${den.length - 1}).`,
            'Add fast denominator poles to make the system proper.'
          )
        );
      }
      return issues;
    },
  },
  {
    type: 'zero_pole',
    name: 'Zero-Pole-Gain',
    shortLabel: 'ZPK',
    category: 'Continuous',
    description: 'Continuous LTI system parameterized by real zeros, poles, and scalar gain k.',
    equation: 'G(s) = k · ∏(s − z_i) / ∏(s − p_j)',
    domain: 'continuous',
    directFeedthrough: false,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { zeros: '[]', poles: '[-1, -5]', gain: 5 },
    paramDefs: [
      { key: 'zeros', label: 'Zeros (real list)', type: 'vector' },
      { key: 'poles', label: 'Poles (real list)', type: 'vector' },
      { key: 'gain', label: 'Gain (k)', type: 'number', step: 0.5 },
    ],
    validate: (p) => {
      const z = parseNumberList(p.zeros);
      const po = parseNumberList(p.poles);
      if (z.length > po.length) {
        return [err('zpk', 'IMPROPER_ZPK', 'Number of zeros cannot exceed number of poles.')];
      }
      return [];
    },
  },
  {
    type: 'state_space',
    name: 'State-Space',
    shortLabel: 'SS',
    category: 'Continuous',
    description: 'Continuous linear state-space realization ẋ = Ax + Bu, y = Cx + Du.',
    equation: 'ẋ = A·x + B·u,  y = C·x + D·u',
    domain: 'continuous',
    directFeedthrough: false,
    inputs: [pIn('u', 'u')],
    outputs: [pOut('y', 'y')],
    defaultParams: {
      A: '[0, 1; -4, -2]',
      B: '[0; 4]',
      C: '[1, 0]',
      D: '[0]',
      x0: '[0, 0]',
    },
    paramDefs: [
      { key: 'A', label: 'Matrix A', type: 'matrix', description: 'Rows separated by semicolons' },
      { key: 'B', label: 'Matrix B', type: 'matrix' },
      { key: 'C', label: 'Matrix C', type: 'matrix' },
      { key: 'D', label: 'Matrix D', type: 'matrix', advanced: true },
      { key: 'x0', label: 'Initial state x₀', type: 'vector', advanced: true },
    ],
    validate: (p) => {
      const A = parseMatrix(p.A);
      const B = parseMatrix(p.B);
      const C = parseMatrix(p.C);
      const n = A.length;
      if (n === 0 || A.some((r) => r.length !== n)) {
        return [err('ss', 'NON_SQUARE_A', 'State matrix A must be square (n × n).')];
      }
      if (B.length !== n) {
        return [err('ss', 'DIM_MISMATCH_B', `Matrix B must have ${n} rows to match A.`)];
      }
      if ((C[0]?.length ?? 0) !== n) {
        return [err('ss', 'DIM_MISMATCH_C', `Matrix C must have ${n} columns to match A.`)];
      }
      return [];
    },
  },
  {
    type: 'integrator',
    name: 'Integrator',
    shortLabel: '1/s',
    category: 'Continuous',
    description: 'Continuous-time integration with configurable initial condition and optional clamping limits.',
    equation: 'y(t) = y₀ + ∫₀ᵗ u(τ) dτ',
    domain: 'continuous',
    directFeedthrough: false,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { x0: 0, limitOutput: false, upperLimit: 100, lowerLimit: -100 },
    paramDefs: [
      { key: 'x0', label: 'Initial condition', type: 'number', step: 0.5 },
      { key: 'limitOutput', label: 'Enable saturation limits', type: 'boolean', advanced: true },
      { key: 'upperLimit', label: 'Upper limit', type: 'number', advanced: true },
      { key: 'lowerLimit', label: 'Lower limit', type: 'number', advanced: true },
    ],
  },
  {
    type: 'derivative',
    name: 'Filtered Derivative',
    shortLabel: 'ds/dt',
    category: 'Continuous',
    description: 'Proper band-limited derivative approximation s / (τs + 1) to prevent noise blow-up.',
    equation: 'D(s) = s / (τ·s + 1)',
    domain: 'continuous',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { filterTau: 0.05 },
    paramDefs: [{ key: 'filterTau', label: 'Filter constant (τ)', type: 'number', unit: 's', min: 0.002, step: 0.01 }],
    validate: (p) =>
      Number(p.filterTau) <= 0 ? [err('deriv', 'INVALID_TAU', 'Filter time constant must be positive.')] : [],
  },
  {
    type: 'transport_delay',
    name: 'Transport Delay',
    shortLabel: 'e⁻τs',
    category: 'Continuous',
    description: 'Delays the input signal by a fixed dead time τ using a ring buffer.',
    equation: 'y(t) = u(t − τ)',
    domain: 'continuous',
    directFeedthrough: false,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { delay: 0.25, initialOutput: 0 },
    paramDefs: [
      { key: 'delay', label: 'Time delay (τ)', type: 'number', unit: 's', min: 0, step: 0.05 },
      { key: 'initialOutput', label: 'Initial output', type: 'number', advanced: true },
    ],
  },
  {
    type: 'first_order_lag',
    name: 'First-Order Lag',
    shortLabel: 'K/(τs+1)',
    category: 'Continuous',
    description: 'First-order thermal, hydraulic, or actuator lag element.',
    equation: 'G(s) = K / (τ·s + 1)',
    domain: 'continuous',
    directFeedthrough: false,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { gain: 1, tau: 0.5, x0: 0 },
    paramDefs: [
      { key: 'gain', label: 'DC gain (K)', type: 'number', step: 0.2 },
      { key: 'tau', label: 'Time constant (τ)', type: 'number', unit: 's', min: 0.001, step: 0.1 },
      { key: 'x0', label: 'Initial output', type: 'number', advanced: true },
    ],
  },

  // =========================================================================
  // 4. DISCRETE SYSTEMS (6)
  // =========================================================================
  {
    type: 'discrete_tf',
    name: 'Discrete Transfer Fcn',
    shortLabel: 'G(z)',
    category: 'Discrete',
    description: 'Discrete-time rational transfer function sampled every Ts seconds.',
    equation: 'G(z) = N(z) / D(z),  Ts',
    domain: 'discrete',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { numerator: '[0.09516]', denominator: '[1, -0.9048]', Ts: 0.05 },
    paramDefs: [
      { key: 'numerator', label: 'Numerator [b₀ ...]', type: 'vector' },
      { key: 'denominator', label: 'Denominator [a₀ ...]', type: 'vector' },
      { key: 'Ts', label: 'Sample time (Ts)', type: 'number', unit: 's', min: 0.001, step: 0.01 },
    ],
    validate: (p) => {
      const den = parseNumberList(p.denominator);
      const issues: ValidationIssue[] = [];
      if (den.length === 0 || Math.abs(den[0]) < 1e-12) {
        issues.push(err('dtf', 'ZERO_DEN_Z', 'Discrete denominator leading coefficient cannot be zero.'));
      }
      if (Number(p.Ts) <= 0) issues.push(err('dtf', 'INVALID_TS', 'Sample time Ts must be > 0.'));
      return issues;
    },
  },
  {
    type: 'unit_delay',
    name: 'Unit Delay',
    shortLabel: 'z⁻¹',
    category: 'Discrete',
    description: 'Delays the input signal by exactly one sample interval Ts.',
    equation: 'y[k] = u[k − 1]',
    domain: 'discrete',
    directFeedthrough: false,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { Ts: 0.05, x0: 0 },
    paramDefs: [
      { key: 'Ts', label: 'Sample time (Ts)', type: 'number', unit: 's', min: 0.001, step: 0.01 },
      { key: 'x0', label: 'Initial condition', type: 'number', advanced: true },
    ],
  },
  {
    type: 'discrete_integrator',
    name: 'Discrete Integrator',
    shortLabel: 'Ts/z−1',
    category: 'Discrete',
    description: 'Discrete-time accumulator using Forward Euler integration.',
    equation: 'y[k] = y[k−1] + K·Ts·u[k−1]',
    domain: 'discrete',
    directFeedthrough: false,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { gain: 1, Ts: 0.05, x0: 0 },
    paramDefs: [
      { key: 'gain', label: 'Gain (K)', type: 'number', step: 0.2 },
      { key: 'Ts', label: 'Sample time (Ts)', type: 'number', unit: 's', min: 0.001, step: 0.01 },
      { key: 'x0', label: 'Initial state', type: 'number', advanced: true },
    ],
  },
  {
    type: 'discrete_derivative',
    name: 'Discrete Derivative',
    shortLabel: 'Δu/Ts',
    category: 'Discrete',
    description: 'First backward finite difference across one sample period.',
    equation: 'y[k] = (u[k] − u[k−1]) / Ts',
    domain: 'discrete',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { Ts: 0.05 },
    paramDefs: [{ key: 'Ts', label: 'Sample time (Ts)', type: 'number', unit: 's', min: 0.001, step: 0.01 }],
  },
  {
    type: 'zoh',
    name: 'Zero-Order Hold',
    shortLabel: 'ZOH',
    category: 'Discrete',
    description: 'Samples a continuous signal every Ts seconds and holds the value constant between samples.',
    equation: 'y(t) = u(k·Ts),  k·Ts ≤ t < (k+1)·Ts',
    domain: 'discrete',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { Ts: 0.05 },
    paramDefs: [{ key: 'Ts', label: 'Sample time (Ts)', type: 'number', unit: 's', min: 0.001, step: 0.01 }],
  },
  {
    type: 'rate_transition',
    name: 'Rate Transition',
    shortLabel: 'Rate',
    category: 'Discrete',
    description: 'Resamples signal between fast and slow discrete clock domains.',
    equation: 'y(k·Ts_out) = u(t)',
    domain: 'discrete',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { Ts: 0.1 },
    paramDefs: [{ key: 'Ts', label: 'Output sample time', type: 'number', unit: 's', min: 0.001, step: 0.02 }],
  },

  // =========================================================================
  // 5. MATH OPERATIONS (9)
  // =========================================================================
  {
    type: 'sum',
    name: 'Sum',
    shortLabel: 'Σ',
    category: 'Math Operations',
    description: 'Adds or subtracts input signals according to the configured sign list (e.g. +−).',
    equation: 'y = s₁·u₁ + s₂·u₂',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u1', '+'), pIn('u2', '−')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { signs: '+-' },
    paramDefs: [
      {
        key: 'signs',
        label: 'List of signs',
        type: 'select',
        options: [
          { value: '+-', label: '+ − (Feedback error)' },
          { value: '++', label: '+ + (Summation)' },
          { value: '-+', label: '− +' },
          { value: '--', label: '− −' },
        ],
      },
    ],
  },
  {
    type: 'gain',
    name: 'Gain',
    shortLabel: 'K',
    category: 'Math Operations',
    description: 'Multiplies the input signal by a constant scalar gain K.',
    equation: 'y = K · u',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { gain: 1 },
    paramDefs: [{ key: 'gain', label: 'Gain (K)', type: 'number', step: 0.2 }],
  },
  {
    type: 'product',
    name: 'Product',
    shortLabel: '×',
    category: 'Math Operations',
    description: 'Computes the element-wise product of two input signals.',
    equation: 'y = u₁ · u₂',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u1', 'u1'), pIn('u2', 'u2')],
    outputs: [pOut('y', 'Out')],
    defaultParams: {},
    paramDefs: [],
  },
  {
    type: 'divide',
    name: 'Divide',
    shortLabel: '÷',
    category: 'Math Operations',
    description: 'Divides u₁ by u₂ with safe zero-division guarding.',
    equation: 'y = u₁ / u₂',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u1', '×'), pIn('u2', '÷')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { epsilon: 1e-6 },
    paramDefs: [{ key: 'epsilon', label: 'Zero guard ε', type: 'number', min: 1e-12, advanced: true }],
  },
  {
    type: 'abs',
    name: 'Absolute Value',
    shortLabel: '|u|',
    category: 'Math Operations',
    description: 'Outputs the magnitude |u| of the input signal.',
    equation: 'y = |u|',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: {},
    paramDefs: [],
  },
  {
    type: 'math_fcn',
    name: 'Math Function',
    shortLabel: 'Math',
    category: 'Math Operations',
    description: 'Applies a scalar elementary mathematical transformation.',
    equation: 'y = f(u)',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { fn: 'square' },
    paramDefs: [
      {
        key: 'fn',
        label: 'Function',
        type: 'select',
        options: [
          { value: 'square', label: 'u² (square)' },
          { value: 'sqrt', label: '√|u|' },
          { value: 'exp', label: 'exp(u)' },
          { value: 'log', label: 'ln(|u| + ε)' },
          { value: 'sin', label: 'sin(u)' },
          { value: 'cos', label: 'cos(u)' },
          { value: 'tanh', label: 'tanh(u)' },
        ],
      },
    ],
  },
  {
    type: 'bias',
    name: 'Bias',
    shortLabel: '+b',
    category: 'Math Operations',
    description: 'Adds a constant DC offset to the input signal.',
    equation: 'y = u + b',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { bias: 0 },
    paramDefs: [{ key: 'bias', label: 'Bias (b)', type: 'number', step: 0.5 }],
  },
  {
    type: 'minmax',
    name: 'Min / Max',
    shortLabel: 'Min/Max',
    category: 'Math Operations',
    description: 'Outputs the minimum or maximum value of two scalar inputs.',
    equation: 'y = min(u₁, u₂) or max(u₁, u₂)',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u1', 'u1'), pIn('u2', 'u2')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { mode: 'max' },
    paramDefs: [
      {
        key: 'mode',
        label: 'Operation',
        type: 'select',
        options: [
          { value: 'min', label: 'Minimum' },
          { value: 'max', label: 'Maximum' },
        ],
      },
    ],
  },
  {
    type: 'weighted_sum',
    name: 'Weighted Sum',
    shortLabel: 'w·u',
    category: 'Math Operations',
    description: 'Computes a linear combination w₁·u₁ + w₂·u₂ of two inputs.',
    equation: 'y = w₁·u₁ + w₂·u₂',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u1', 'u1'), pIn('u2', 'u2')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { w1: 1, w2: 1 },
    paramDefs: [
      { key: 'w1', label: 'Weight w₁', type: 'number', step: 0.2 },
      { key: 'w2', label: 'Weight w₂', type: 'number', step: 0.2 },
    ],
  },

  // =========================================================================
  // 6. LOGIC & COMPARISON (6)
  // =========================================================================
  {
    type: 'relational',
    name: 'Relational Operator',
    shortLabel: 'cmp',
    category: 'Logic & Comparison',
    description: 'Compares two scalar inputs and outputs 1 (true) or 0 (false).',
    equation: 'y = (u₁ ⋈ u₂) ? 1 : 0',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u1', 'u1'), pIn('u2', 'u2')],
    outputs: [pBoolOut('y', 'Out')],
    defaultParams: { operator: '>=' },
    paramDefs: [
      {
        key: 'operator',
        label: 'Operator',
        type: 'select',
        options: [
          { value: '>', label: '>' },
          { value: '>=', label: '≥' },
          { value: '<', label: '<' },
          { value: '<=', label: '≤' },
          { value: '==', label: '==' },
          { value: '!=', label: '≠' },
        ],
      },
    ],
  },
  {
    type: 'logical',
    name: 'Logical Operator',
    shortLabel: 'AND/OR',
    category: 'Logic & Comparison',
    description: 'Boolean logic gate treating nonzero inputs as true.',
    equation: 'y = op(bool(u₁), bool(u₂))',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pBoolIn('u1', 'u1'), pBoolIn('u2', 'u2')],
    outputs: [pBoolOut('y', 'Out')],
    defaultParams: { operator: 'AND' },
    paramDefs: [
      {
        key: 'operator',
        label: 'Gate',
        type: 'select',
        options: [
          { value: 'AND', label: 'AND' },
          { value: 'OR', label: 'OR' },
          { value: 'XOR', label: 'XOR' },
          { value: 'NAND', label: 'NAND' },
          { value: 'NOR', label: 'NOR' },
          { value: 'NOT', label: 'NOT (u1)' },
        ],
      },
    ],
  },
  {
    type: 'switch',
    name: 'Switch',
    shortLabel: 'SW',
    category: 'Logic & Comparison',
    description: 'Passes u₁ when control input c exceeds threshold, otherwise passes u₃.',
    equation: 'y = (c ≥ th) ? u₁ : u₃',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u1', 'True'), pIn('c', 'Ctrl'), pIn('u3', 'False')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { threshold: 0.5 },
    paramDefs: [{ key: 'threshold', label: 'Threshold', type: 'number', step: 0.1 }],
  },
  {
    type: 'multiport_switch',
    name: 'Multiport Switch',
    shortLabel: 'MuxSW',
    category: 'Logic & Comparison',
    description: 'Selects between data inputs u₁ or u₂ based on rounded control index.',
    equation: 'y = (round(c) ≤ 1) ? u₁ : u₂',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('c', 'Idx'), pIn('u1', '1'), pIn('u2', '2')],
    outputs: [pOut('y', 'Out')],
    defaultParams: {},
    paramDefs: [],
  },
  {
    type: 'edge_detect',
    name: 'Edge Detector',
    shortLabel: 'Edge',
    category: 'Logic & Comparison',
    description: 'Outputs 1 for one step upon a rising or falling transition across 0.5.',
    equation: 'y[k] = detect(u[k−1], u[k])',
    domain: 'discrete',
    directFeedthrough: true,
    inputs: [pBoolIn('u', 'In')],
    outputs: [pBoolOut('y', 'Out')],
    defaultParams: { mode: 'rising' },
    paramDefs: [
      {
        key: 'mode',
        label: 'Edge type',
        type: 'select',
        options: [
          { value: 'rising', label: 'Rising edge' },
          { value: 'falling', label: 'Falling edge' },
          { value: 'either', label: 'Either edge' },
        ],
      },
    ],
  },
  {
    type: 's_r_flipflop',
    name: 'S-R Flip-Flop',
    shortLabel: 'SR-FF',
    category: 'Logic & Comparison',
    description: 'Reset-dominant set/reset latch holding binary state between triggers.',
    equation: 'Q⁺ = R ? 0 : (S ? 1 : Q)',
    domain: 'discrete',
    directFeedthrough: false,
    inputs: [pBoolIn('s', 'S'), pBoolIn('r', 'R')],
    outputs: [pBoolOut('q', 'Q')],
    defaultParams: { initialQ: 0 },
    paramDefs: [{ key: 'initialQ', label: 'Initial state Q₀', type: 'number', min: 0, max: 1, step: 1 }],
  },

  // =========================================================================
  // 7. SIGNAL PROCESSING (5)
  // =========================================================================
  {
    type: 'lowpass_filter',
    name: 'Low-Pass Filter',
    shortLabel: 'LPF',
    category: 'Signal Processing',
    description: 'First-order RC low-pass smoothing filter with cutoff frequency ω_c.',
    equation: 'H(s) = ω_c / (s + ω_c)',
    domain: 'continuous',
    directFeedthrough: false,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { cutoffRad: 10 },
    paramDefs: [{ key: 'cutoffRad', label: 'Cutoff ω_c', type: 'number', unit: 'rad/s', min: 0.05, step: 1 }],
  },
  {
    type: 'highpass_filter',
    name: 'High-Pass Filter',
    shortLabel: 'HPF',
    category: 'Signal Processing',
    description: 'First-order DC-blocking high-pass filter with cutoff ω_c.',
    equation: 'H(s) = s / (s + ω_c)',
    domain: 'continuous',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { cutoffRad: 2 },
    paramDefs: [{ key: 'cutoffRad', label: 'Cutoff ω_c', type: 'number', unit: 'rad/s', min: 0.05, step: 0.5 }],
  },
  {
    type: 'moving_average',
    name: 'Moving Average',
    shortLabel: 'MA',
    category: 'Signal Processing',
    description: 'Discrete FIR boxcar smoother averaging the last N samples.',
    equation: 'y[k] = (1/N) · ∑ u[k−i]',
    domain: 'discrete',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { windowSize: 8, Ts: 0.02 },
    paramDefs: [
      { key: 'windowSize', label: 'Window N', type: 'number', min: 2, max: 128, step: 1 },
      { key: 'Ts', label: 'Sample time (Ts)', type: 'number', unit: 's', min: 0.001, step: 0.01 },
    ],
  },
  {
    type: 'fft_spectrum',
    name: 'RMS / Energy Probe',
    shortLabel: 'RMS',
    category: 'Signal Processing',
    description: 'Computes running RMS amplitude envelope over a sliding window.',
    equation: 'y[k] = √( (1/N) ∑ u[k−i]² )',
    domain: 'discrete',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'RMS')],
    defaultParams: { windowSize: 20 },
    paramDefs: [{ key: 'windowSize', label: 'Window samples', type: 'number', min: 2, max: 200, step: 2 }],
  },
  {
    type: 'signal_mux',
    name: 'Signal Combiner',
    shortLabel: 'Mux',
    category: 'Signal Processing',
    description: 'Combines two scalar channels into a weighted vector norm or average readout.',
    equation: 'y = (u₁ + u₂) / 2  (or √(u₁²+u₂²))',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u1', 'Ch 1'), pIn('u2', 'Ch 2')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { mode: 'mean' },
    paramDefs: [
      {
        key: 'mode',
        label: 'Combine mode',
        type: 'select',
        options: [
          { value: 'mean', label: 'Average' },
          { value: 'norm', label: 'Euclidean norm' },
          { value: 'pass1', label: 'Pass Ch 1' },
        ],
      },
    ],
  },

  // =========================================================================
  // 8. CONTROLLERS (4)
  // =========================================================================
  {
    type: 'pid',
    name: 'PID Controller',
    shortLabel: 'PID',
    category: 'Controllers',
    description: 'Parallel PID controller with first-order derivative filter N, clamping anti-windup, output limits, and Auto/Manual mode.',
    equation: 'C(s) = Kp + Ki/s + Kd·N·s/(s + N)',
    domain: 'continuous',
    directFeedthrough: true,
    inputs: [pIn('e', 'e(t)')],
    outputs: [pOut('u', 'u(t)')],
    defaultParams: {
      kp: 2.2,
      ki: 5.5,
      kd: 0.14,
      filterN: 25,
      antiWindup: true,
      limitOutput: true,
      uMin: -24,
      uMax: 24,
      mode: 'auto',
      manualOutput: 0,
    },
    paramDefs: [
      { key: 'kp', label: 'Proportional (Kp)', type: 'number', step: 0.1 },
      { key: 'ki', label: 'Integral (Ki)', type: 'number', step: 0.2 },
      { key: 'kd', label: 'Derivative (Kd)', type: 'number', step: 0.02 },
      { key: 'filterN', label: 'Filter coeff (N)', type: 'number', min: 1, max: 500, step: 1, advanced: true },
      { key: 'antiWindup', label: 'Anti-windup clamping', type: 'boolean', advanced: true },
      { key: 'limitOutput', label: 'Enable output limits', type: 'boolean', advanced: true },
      { key: 'uMin', label: 'Lower limit (u_min)', type: 'number', advanced: true },
      { key: 'uMax', label: 'Upper limit (u_max)', type: 'number', advanced: true },
      {
        key: 'mode',
        label: 'Control mode',
        type: 'select',
        options: [
          { value: 'auto', label: 'Automatic' },
          { value: 'manual', label: 'Manual' },
        ],
        advanced: true,
      },
      { key: 'manualOutput', label: 'Manual output', type: 'number', advanced: true },
    ],
    validate: (p) => {
      const issues: ValidationIssue[] = [];
      if (Number(p.filterN) <= 0) issues.push(err('pid', 'INVALID_N', 'Derivative filter N must be > 0.'));
      if (p.limitOutput && Number(p.uMin) >= Number(p.uMax)) {
        issues.push(err('pid', 'INVALID_LIMITS', 'u_min must be strictly less than u_max.'));
      }
      return issues;
    },
  },
  {
    type: 'pi',
    name: 'PI Controller',
    shortLabel: 'PI',
    category: 'Controllers',
    description: 'Proportional-Integral controller with optional anti-windup and actuator saturation.',
    equation: 'C(s) = Kp + Ki / s',
    domain: 'continuous',
    directFeedthrough: true,
    inputs: [pIn('e', 'e(t)')],
    outputs: [pOut('u', 'u(t)')],
    defaultParams: {
      kp: 1.5,
      ki: 2.0,
      antiWindup: true,
      limitOutput: false,
      uMin: -100,
      uMax: 100,
      mode: 'auto',
      manualOutput: 0,
    },
    paramDefs: [
      { key: 'kp', label: 'Proportional (Kp)', type: 'number', step: 0.1 },
      { key: 'ki', label: 'Integral (Ki)', type: 'number', step: 0.1 },
      { key: 'antiWindup', label: 'Anti-windup clamping', type: 'boolean', advanced: true },
      { key: 'limitOutput', label: 'Enable output limits', type: 'boolean', advanced: true },
      { key: 'uMin', label: 'Lower limit', type: 'number', advanced: true },
      { key: 'uMax', label: 'Upper limit', type: 'number', advanced: true },
      {
        key: 'mode',
        label: 'Control mode',
        type: 'select',
        options: [
          { value: 'auto', label: 'Automatic' },
          { value: 'manual', label: 'Manual' },
        ],
        advanced: true,
      },
      { key: 'manualOutput', label: 'Manual output', type: 'number', advanced: true },
    ],
  },
  {
    type: 'pd',
    name: 'PD Controller',
    shortLabel: 'PD',
    category: 'Controllers',
    description: 'Proportional-Derivative controller with filtered derivative action.',
    equation: 'C(s) = Kp + Kd·N·s / (s + N)',
    domain: 'continuous',
    directFeedthrough: true,
    inputs: [pIn('e', 'e(t)')],
    outputs: [pOut('u', 'u(t)')],
    defaultParams: { kp: 2.0, kd: 0.4, filterN: 20, limitOutput: false, uMin: -50, uMax: 50 },
    paramDefs: [
      { key: 'kp', label: 'Proportional (Kp)', type: 'number', step: 0.1 },
      { key: 'kd', label: 'Derivative (Kd)', type: 'number', step: 0.05 },
      { key: 'filterN', label: 'Filter coeff (N)', type: 'number', min: 1, max: 500, step: 1, advanced: true },
      { key: 'limitOutput', label: 'Enable output limits', type: 'boolean', advanced: true },
      { key: 'uMin', label: 'Lower limit', type: 'number', advanced: true },
      { key: 'uMax', label: 'Upper limit', type: 'number', advanced: true },
    ],
  },
  {
    type: 'lead_lag',
    name: 'Lead-Lag Compensator',
    shortLabel: 'Lead-Lag',
    category: 'Controllers',
    description: 'First-order phase lead or lag compensator shaping loop gain and phase margin.',
    equation: 'C(s) = K · (T_z·s + 1) / (T_p·s + 1)',
    domain: 'continuous',
    directFeedthrough: true,
    inputs: [pIn('e', 'e(t)')],
    outputs: [pOut('u', 'u(t)')],
    defaultParams: { gain: 1, tz: 0.4, tp: 0.1 },
    paramDefs: [
      { key: 'gain', label: 'Gain (K)', type: 'number', step: 0.2 },
      { key: 'tz', label: 'Zero time const (Tz)', type: 'number', unit: 's', min: 0.001, step: 0.05 },
      { key: 'tp', label: 'Pole time const (Tp)', type: 'number', unit: 's', min: 0.001, step: 0.05 },
    ],
  },

  // =========================================================================
  // 9. NONLINEAR (5)
  // =========================================================================
  {
    type: 'saturation',
    name: 'Saturation',
    shortLabel: 'Sat',
    category: 'Nonlinear',
    description: 'Clamps the signal to symmetric or asymmetric actuator bounds [u_min, u_max].',
    equation: 'y = clamp(u, u_min, u_max)',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { lowerLimit: -24, upperLimit: 24 },
    paramDefs: [
      { key: 'lowerLimit', label: 'Lower limit', type: 'number', step: 1 },
      { key: 'upperLimit', label: 'Upper limit', type: 'number', step: 1 },
    ],
    validate: (p) =>
      Number(p.lowerLimit) >= Number(p.upperLimit)
        ? [err('sat', 'INVALID_SAT', 'Lower saturation limit must be less than upper limit.')]
        : [],
  },
  {
    type: 'dead_zone',
    name: 'Dead Zone',
    shortLabel: 'Dead',
    category: 'Nonlinear',
    description: 'Outputs zero within the dead band [start, end]; linear unity slope outside.',
    equation: 'y = 0 for a ≤ u ≤ b; u−b if u > b; u−a if u < a',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { start: -0.2, end: 0.2 },
    paramDefs: [
      { key: 'start', label: 'Start of dead zone', type: 'number', step: 0.05 },
      { key: 'end', label: 'End of dead zone', type: 'number', step: 0.05 },
    ],
    validate: (p) =>
      Number(p.start) > Number(p.end) ? [err('dz', 'INVALID_DZ', 'Start must be ≤ end.')] : [],
  },
  {
    type: 'backlash',
    name: 'Backlash',
    shortLabel: 'Gear',
    category: 'Nonlinear',
    description: 'Models mechanical gear play/hysteresis of total width w.',
    equation: 'y holds until |u − y| > w/2',
    domain: 'continuous',
    directFeedthrough: false,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { width: 0.2, initialOutput: 0 },
    paramDefs: [
      { key: 'width', label: 'Deadband width', type: 'number', min: 0, step: 0.05 },
      { key: 'initialOutput', label: 'Initial output', type: 'number', advanced: true },
    ],
  },
  {
    type: 'relay',
    name: 'Relay (Hysteresis)',
    shortLabel: 'Relay',
    category: 'Nonlinear',
    description: 'On-off hysteresis controller switching between high and low outputs.',
    equation: 'y = onVal if u ≥ swOn; offVal if u ≤ swOff',
    domain: 'discrete',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { switchOn: 0.2, switchOff: -0.2, onValue: 1, offValue: -1 },
    paramDefs: [
      { key: 'switchOn', label: 'Switch-on point', type: 'number', step: 0.1 },
      { key: 'switchOff', label: 'Switch-off point', type: 'number', step: 0.1 },
      { key: 'onValue', label: 'Output when on', type: 'number', step: 0.5 },
      { key: 'offValue', label: 'Output when off', type: 'number', step: 0.5 },
    ],
  },
  {
    type: 'rate_limiter',
    name: 'Rate Limiter',
    shortLabel: 'Slew',
    category: 'Nonlinear',
    description: 'Constrains the rising and falling slew rate du/dt of the actuator command.',
    equation: 'R_fall ≤ dy/dt ≤ R_rise',
    domain: 'continuous',
    directFeedthrough: false,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { risingSlew: 10, fallingSlew: -10 },
    paramDefs: [
      { key: 'risingSlew', label: 'Rising slew rate', type: 'number', unit: 'u/s', min: 0.01, step: 1 },
      { key: 'fallingSlew', label: 'Falling slew rate', type: 'number', unit: 'u/s', max: -0.01, step: 1 },
    ],
  },

  // =========================================================================
  // 10. UTILITIES (3)
  // =========================================================================
  {
    type: 'lookup_1d',
    name: '1-D Lookup Table',
    shortLabel: 'LUT',
    category: 'Utilities',
    description: 'Piecewise-linear interpolation mapping breakpoints X to table values Y.',
    equation: 'y = interp1(X_bp, Y_tbl, u)',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [pOut('y', 'Out')],
    defaultParams: { breakpoints: '[-2, -1, 0, 1, 2]', tableData: '[-1.2, -0.8, 0, 0.8, 1.2]' },
    paramDefs: [
      { key: 'breakpoints', label: 'Breakpoints X', type: 'vector' },
      { key: 'tableData', label: 'Table data Y', type: 'vector' },
    ],
    validate: (p) => {
      const x = parseNumberList(p.breakpoints);
      const y = parseNumberList(p.tableData);
      if (x.length < 2 || x.length !== y.length) {
        return [err('lut', 'LUT_MISMATCH', 'Breakpoints and table data must have equal length (≥ 2).')];
      }
      return [];
    },
  },
  {
    type: 'inport',
    name: 'Inport',
    shortLabel: 'In',
    category: 'Utilities',
    description: 'Named external input port boundary for hierarchical models and compilation.',
    equation: 'y = r_ext(t)',
    domain: 'static',
    directFeedthrough: false,
    inputs: [],
    outputs: [pOut('y', 'Out')],
    defaultParams: { portName: 'r', defaultValue: 1 },
    paramDefs: [
      { key: 'portName', label: 'Port name', type: 'string' },
      { key: 'defaultValue', label: 'Default value', type: 'number', step: 0.5 },
    ],
  },
  {
    type: 'outport',
    name: 'Outport',
    shortLabel: 'Out',
    category: 'Utilities',
    description: 'Named external output port boundary marking the primary controlled variable y(t).',
    equation: 'y_ext(t) = u(t)',
    domain: 'static',
    directFeedthrough: true,
    inputs: [pIn('u', 'In')],
    outputs: [],
    defaultParams: { portName: 'y' },
    paramDefs: [{ key: 'portName', label: 'Port name', type: 'string' }],
  },
];

export const BLOCK_MAP: Record<string, BlockDefinition> = Object.fromEntries(
  BLOCK_DEFINITIONS.map((def) => [def.type, def])
);

export function getBlockDef(type: string): BlockDefinition | undefined {
  return BLOCK_MAP[type];
}

export function getBlockCategoryCount(): Record<BlockCategory, number> {
  const counts = {} as Record<BlockCategory, number>;
  for (const cat of BLOCK_CATEGORIES) counts[cat] = 0;
  for (const def of BLOCK_DEFINITIONS) counts[def.category]++;
  return counts;
}
