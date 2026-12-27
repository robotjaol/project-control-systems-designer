export type BlockCategory =
  | 'Sources'
  | 'Sinks'
  | 'Continuous'
  | 'Discrete'
  | 'Math Operations'
  | 'Logic & Comparison'
  | 'Signal Processing'
  | 'Controllers'
  | 'Nonlinear'
  | 'Utilities';

export type SignalType = 'scalar' | 'vector' | 'boolean' | 'any';

export interface PortDef {
  id: string;
  label: string;
  signalType: SignalType;
  dimension: number; // 1 = scalar, >1 = vector width, 0 = dynamic
  unit?: string;
}

export type ParamInputType = 'number' | 'string' | 'select' | 'boolean' | 'vector' | 'matrix' | 'expression';

export interface ParamDef {
  key: string;
  label: string;
  type: ParamInputType;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: { value: string; label: string }[];
  description?: string;
  advanced?: boolean;
}

export interface ValidationIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  blockId?: string;
  connectionId?: string;
  code: string;
  message: string;
  suggestion?: string;
}

export type ParamValue = number | string | boolean | number[] | number[][];

export interface BlockDefinition {
  type: string;
  name: string;
  shortLabel: string;
  category: BlockCategory;
  description: string;
  equation: string;
  domain: 'continuous' | 'discrete' | 'hybrid' | 'static';
  directFeedthrough: boolean;
  inputs: PortDef[];
  outputs: PortDef[];
  defaultParams: Record<string, ParamValue>;
  paramDefs: ParamDef[];
  validate?: (params: Record<string, ParamValue>) => ValidationIssue[];
  dynamicInputs?: (params: Record<string, ParamValue>) => PortDef[];
  dynamicOutputs?: (params: Record<string, ParamValue>) => PortDef[];
}

export interface BlockNode {
  id: string;
  type: string;
  label: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  params: Record<string, ParamValue>;
  groupId?: string;
  unit?: string;
  locked?: boolean;
}

export interface ConnectionEdge {
  id: string;
  sourceId: string;
  sourcePort: string;
  targetId: string;
  targetPort: string;
  label?: string;
  signalName?: string;
  dimension?: number;
  waypoints?: { x: number; y: number }[];
}

export interface CanvasAnnotation {
  id: string;
  x: number;
  y: number;
  text: string;
  fontSize?: number;
}

export interface BlockGroup {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SolverMethod = 'rk4' | 'heun' | 'euler';
export type DiscretizationMethod = 'zoh' | 'tustin';

export interface SimulationConfig {
  duration: number;
  dt: number;
  solver: SolverMethod;
  sampleTime: number;
  relTol: number;
  absTol: number;
  algebraicLoopMode: 'iterate' | 'error';
  maxLoopIterations: number;
  discretizationMethod: DiscretizationMethod;
  initialConditionScale: number;
  disturbanceEnabled: boolean;
}

export interface ModelDocument {
  id: string;
  name: string;
  description: string;
  domainNote?: string;
  referenceUnit?: string;
  outputUnit?: string;
  controlUnit?: string;
  blocks: BlockNode[];
  connections: ConnectionEdge[];
  annotations: CanvasAnnotation[];
  groups: BlockGroup[];
  config: SimulationConfig;
  updatedAt: string;
  isPreset?: boolean;
}

export interface Complex {
  re: number;
  im: number;
}

export interface TransferFunction {
  num: number[]; // descending powers of s or z
  den: number[]; // descending powers of s or z
  domain: 's' | 'z';
  Ts?: number;
}

export interface ZeroPoleGain {
  zeros: Complex[];
  poles: Complex[];
  gain: number;
  domain: 's' | 'z';
  Ts?: number;
}

export interface StateSpace {
  A: number[][];
  B: number[][];
  C: number[][];
  D: number[][];
  domain: 's' | 'z';
  Ts?: number;
}

export interface StepMetrics {
  finalValue: number;
  steadyStateTarget: number;
  steadyStateError: number;
  dcGain: number | null;
  riseTime: number | null;
  peakTime: number | null;
  peakValue: number;
  overshootPct: number;
  settlingTime2Pct: number | null;
  settlingTime5Pct: number | null;
  iae: number;
  ise: number;
  itae: number;
  controlEffort: number;
  maxControl: number;
}

export interface FrequencyPoint {
  omega: number;
  magDb: number;
  magLinear: number;
  phaseDeg: number;
  real: number;
  imag: number;
}

export interface RootLocusBranch {
  gain: number;
  poles: Complex[];
}

export interface SystemAnalysis {
  transferFunction: TransferFunction;
  zpk: ZeroPoleGain;
  stateSpace: StateSpace | null;
  order: number;
  relativeDegree: number;
  isProper: boolean;
  isStrictlyProper: boolean;
  dcGain: number | null;
  poles: Complex[];
  zeros: Complex[];
  characteristicEquation: string;
  stability: 'asymptotically_stable' | 'marginally_stable' | 'unstable' | 'indeterminate';
  stabilityReason: string;
  dominantMode: {
    pole: Complex;
    naturalFreq: number | null;
    dampingRatio: number | null;
    dampedFreq: number | null;
    timeConstant: number | null;
  } | null;
  margins: {
    gainMarginDb: number | null;
    phaseMarginDeg: number | null;
    gainCrossover: number | null;
    phaseCrossover: number | null;
  };
  bode: FrequencyPoint[];
  nyquist: { real: number; imag: number; omega: number }[];
  rootLocus: RootLocusBranch[];
  analyticalVsNumericalNote: string;
  limitations: string[];
}

export interface SimulationTrace {
  blockId: string;
  label: string;
  portId: string;
  unit?: string;
  values: number[];
}

export interface SimulationResult {
  success: boolean;
  time: number[];
  traces: Record<string, SimulationTrace>;
  primaryRefId?: string;
  primaryOutId?: string;
  primaryErrId?: string;
  primaryCtrlId?: string;
  metrics: StepMetrics | null;
  issues: ValidationIssue[];
  algebraicLoops: string[][];
  executionTimeMs: number;
  solverUsed: SolverMethod;
  dtUsed: number;
  stepsComputed: number;
  numericalInstability: boolean;
  determinismHash: string;
}

export interface CompilationResult {
  compilable: boolean;
  structure: 'closed_loop_siso' | 'open_loop_siso' | 'single_block' | 'unsupported';
  openLoopTF: TransferFunction | null;
  closedLoopTF: TransferFunction | null;
  discreteTF: TransferFunction | null;
  discreteMethod: DiscretizationMethod;
  zpk: ZeroPoleGain | null;
  stateSpace: StateSpace | null;
  differenceEquation: string | null;
  blockEquations: { blockId: string; label: string; type: string; equation: string; substituted: string }[];
  systemEquation: string;
  unsupportedBlocks: { blockId: string; label: string; type: string; reason: string }[];
  limitations: string[];
  pythonCode: string;
  matlabCode: string;
  jsonDefinition: string;
}

export interface SavedExperiment {
  id: string;
  name: string;
  timestamp: string;
  modelName: string;
  configSummary: string;
  solver: SolverMethod;
  duration: number;
  dt: number;
  paramSnapshot: Record<string, Record<string, ParamValue>>;
  time: number[];
  refValues: number[];
  outValues: number[];
  ctrlValues: number[];
  metrics: StepMetrics | null;
  color: string;
}

export interface TuningRecommendation {
  method: string;
  kp: number;
  ki: number;
  kd: number;
  filterN: number;
  assumptions: string[];
  limitations: string[];
  estimatedProcess?: { K: number; tau: number; theta: number };
}

export type WorkspaceTab = 'canvas' | 'analysis' | 'equations' | 'experiments';
