import type {
  BlockNode,
  CompilationResult,
  ModelDocument,
  TransferFunction,
} from '../types/control';
import { getBlockDef } from './blocks';
import {
  c2dTustin,
  c2dZoh,
  formatDifferenceEquation,
  formatPoly,
  normalizeTF,
  parseMatrix,
  parseNumberList,
  polyFromRoots,
  stateSpaceToTf,
  tfFeedback,
  tfSeries,
  tfToStateSpace,
  tfToZpk,
} from './math';

const LINEAR_TYPES = new Set([
  'transfer_fcn',
  'zero_pole',
  'state_space',
  'integrator',
  'first_order_lag',
  'lowpass_filter',
  'highpass_filter',
  'derivative',
  'lead_lag',
  'gain',
  'pid',
  'pi',
  'pd',
  'discrete_tf',
]);

const STRUCTURAL_TYPES = new Set([
  'step',
  'impulse',
  'ramp',
  'sine',
  'square',
  'pulse',
  'constant',
  'custom_signal',
  'inport',
  'outport',
  'scope',
  'display',
  'to_workspace',
  'xy_graph',
  'sum',
]);

function blockToTF(node: BlockNode): TransferFunction | null {
  const p = node.params;
  switch (node.type) {
    case 'gain':
      return { num: [Number(p.gain ?? 1)], den: [1], domain: 's' };
    case 'integrator':
      return { num: [1], den: [1, 0], domain: 's' };
    case 'first_order_lag':
      return {
        num: [Number(p.gain ?? 1)],
        den: [Math.max(1e-4, Number(p.tau ?? 0.5)), 1],
        domain: 's',
      };
    case 'lowpass_filter': {
      const wc = Math.max(1e-3, Number(p.cutoffRad ?? 10));
      return { num: [wc], den: [1, wc], domain: 's' };
    }
    case 'highpass_filter': {
      const wc = Math.max(1e-3, Number(p.cutoffRad ?? 2));
      return { num: [1, 0], den: [1, wc], domain: 's' };
    }
    case 'derivative': {
      const tau = Math.max(1e-4, Number(p.filterTau ?? 0.05));
      return { num: [1, 0], den: [tau, 1], domain: 's' };
    }
    case 'lead_lag': {
      const K = Number(p.gain ?? 1);
      const tz = Number(p.tz ?? 0.4);
      const tp = Math.max(1e-4, Number(p.tp ?? 0.1));
      return { num: [K * tz, K], den: [tp, 1], domain: 's' };
    }
    case 'transfer_fcn': {
      const num = parseNumberList(p.numerator);
      const den = parseNumberList(p.denominator);
      if (!den.length || den.every((v) => Math.abs(v) < 1e-12)) return null;
      return normalizeTF({ num, den, domain: 's' });
    }
    case 'zero_pole': {
      const z = parseNumberList(p.zeros).map((re) => ({ re, im: 0 }));
      const po = parseNumberList(p.poles).map((re) => ({ re, im: 0 }));
      const k = Number(p.gain ?? 1);
      return normalizeTF({
        num: polyFromRoots(z).map((v) => v * k),
        den: polyFromRoots(po),
        domain: 's',
      });
    }
    case 'state_space': {
      const A = parseMatrix(p.A);
      const B = parseMatrix(p.B);
      const C = parseMatrix(p.C);
      const D = parseMatrix(p.D);
      return stateSpaceToTf({ A, B, C, D, domain: 's' });
    }
    case 'pid': {
      const kp = Number(p.kp ?? 0);
      const ki = Number(p.ki ?? 0);
      const kd = Number(p.kd ?? 0);
      const N = Math.max(1, Number(p.filterN ?? 20));
      // Kp + Ki/s + Kd*N*s/(s+N) = [(kp + kd*N)s^2 + (kp*N + ki)s + ki*N] / [s^2 + N*s]
      return normalizeTF({
        num: [kp + kd * N, kp * N + ki, ki * N],
        den: [1, N, 0],
        domain: 's',
      });
    }
    case 'pi': {
      const kp = Number(p.kp ?? 0);
      const ki = Number(p.ki ?? 0);
      return normalizeTF({
        num: [kp, ki],
        den: [1, 0],
        domain: 's',
      });
    }
    case 'pd': {
      const kp = Number(p.kp ?? 0);
      const kd = Number(p.kd ?? 0);
      const N = Math.max(1, Number(p.filterN ?? 20));
      return normalizeTF({
        num: [kp + kd * N, kp * N],
        den: [1, N],
        domain: 's',
      });
    }
    default:
      return null;
  }
}

function substitutedBlockEquation(node: BlockNode): string {
  const p = node.params;
  const f = (v: unknown) => Number(Number(v ?? 0).toFixed(3)).toString();
  switch (node.type) {
    case 'step':
      return `r(t) = ${f(p.initialValue)} → ${f(p.finalValue)} at t = ${f(p.stepTime)} s`;
    case 'gain':
      return `y(t) = ${f(p.gain)} · u(t)`;
    case 'sum':
      return `e(t) = ${p.signs === '+-' ? 'u₁ − u₂' : p.signs === '++' ? 'u₁ + u₂' : p.signs === '-+' ? '−u₁ + u₂' : '−u₁ − u₂'}`;
    case 'pid':
      return `C(s) = ${f(p.kp)} + ${f(p.ki)}/s + (${f(p.kd)}·${f(p.filterN)}·s)/(s + ${f(p.filterN)})${p.limitOutput ? `, u ∈ [${f(p.uMin)}, ${f(p.uMax)}]` : ''}`;
    case 'pi':
      return `C(s) = ${f(p.kp)} + ${f(p.ki)}/s`;
    case 'pd':
      return `C(s) = ${f(p.kp)} + (${f(p.kd)}·${f(p.filterN)}·s)/(s + ${f(p.filterN)})`;
    case 'first_order_lag':
      return `G(s) = ${f(p.gain)} / (${f(p.tau)}·s + 1)`;
    case 'transfer_fcn': {
      const n = parseNumberList(p.numerator);
      const d = parseNumberList(p.denominator);
      return `G(s) = (${formatPoly(n, 's', 3)}) / (${formatPoly(d, 's', 3)})`;
    }
    case 'zero_pole':
      return `G(s) = ${f(p.gain)} · zeros[${p.zeros}] / poles[${p.poles}]`;
    case 'discrete_tf': {
      const n = parseNumberList(p.numerator);
      const d = parseNumberList(p.denominator);
      return `G(z) = (${formatPoly(n, 'z', 3)}) / (${formatPoly(d, 'z', 3)}), Ts = ${f(p.Ts)} s`;
    }
    case 'saturation':
      return `y = clamp(u, ${f(p.lowerLimit)}, ${f(p.upperLimit)})`;
    case 'dead_zone':
      return `y = 0 on [${f(p.start)}, ${f(p.end)}]`;
    case 'transport_delay':
      return `y(t) = u(t − ${f(p.delay)})`;
    case 'lead_lag':
      return `C(s) = ${f(p.gain)}·(${f(p.tz)}·s + 1) / (${f(p.tp)}·s + 1)`;
    case 'lowpass_filter':
      return `H(s) = ${f(p.cutoffRad)} / (s + ${f(p.cutoffRad)})`;
    case 'highpass_filter':
      return `H(s) = s / (s + ${f(p.cutoffRad)})`;
    default:
      return getBlockDef(node.type)?.equation ?? 'y = f(u)';
  }
}

export function compileModel(model: ModelDocument): CompilationResult {
  const blockEquations = model.blocks.map((node) => ({
    blockId: node.id,
    label: node.label,
    type: node.type,
    equation: getBlockDef(node.type)?.equation ?? '',
    substituted: substitutedBlockEquation(node),
  }));

  const unsupportedBlocks: CompilationResult['unsupportedBlocks'] = [];
  for (const node of model.blocks) {
    if (!LINEAR_TYPES.has(node.type) && !STRUCTURAL_TYPES.has(node.type)) {
      const def = getBlockDef(node.type);
      unsupportedBlocks.push({
        blockId: node.id,
        label: node.label,
        type: node.type,
        reason: `Block "${def?.name ?? node.type}" (${def?.category ?? 'unknown'}) is nonlinear, logical, discontinuous, or delay-based and cannot be reduced to an exact LTI transfer function.`,
      });
    }
  }

  const limitations: string[] = [];
  const pidWithLimits = model.blocks.find(
    (b) => (b.type === 'pid' || b.type === 'pi' || b.type === 'pd') && b.params.limitOutput
  );
  if (pidWithLimits) {
    limitations.push(
      `Linear compilation omits output saturation limits [${pidWithLimits.params.uMin}, ${pidWithLimits.params.uMax}] and anti-windup clamping inside "${pidWithLimits.label}".`
    );
  }

  if (unsupportedBlocks.length > 0) {
    const jsonDefinition = JSON.stringify(model, null, 2);
    return {
      compilable: false,
      structure: 'unsupported',
      openLoopTF: null,
      closedLoopTF: null,
      discreteTF: null,
      discreteMethod: model.config.discretizationMethod,
      zpk: null,
      stateSpace: null,
      differenceEquation: null,
      blockEquations,
      systemEquation: 'Exact linear transfer-function compilation refused: unsupported blocks present.',
      unsupportedBlocks,
      limitations,
      pythonCode: `# Compilation refused — unsupported non-LTI blocks detected:\n${unsupportedBlocks
        .map((u) => `# - ${u.label} (${u.type}): ${u.reason}`)
        .join('\n')}\n`,
      matlabCode: `% Compilation refused — unsupported non-LTI blocks detected:\n${unsupportedBlocks
        .map((u) => `% - ${u.label} (${u.type}): ${u.reason}`)
        .join('\n')}\n`,
      jsonDefinition,
    };
  }

  // Trace forward path from Sum (if present) or first linear block
  const blockMap = new Map(model.blocks.map((b) => [b.id, b]));
  const outgoing = new Map<string, { targetId: string; targetPort: string }[]>();
  for (const c of model.connections) {
    const arr = outgoing.get(c.sourceId) ?? [];
    arr.push({ targetId: c.targetId, targetPort: c.targetPort });
    outgoing.set(c.sourceId, arr);
  }

  const sumBlock = model.blocks.find((b) => b.type === 'sum');
  let openLoopTF: TransferFunction | null = null;
  let closedLoopTF: TransferFunction | null = null;
  let structure: CompilationResult['structure'] = 'unsupported';

  if (sumBlock) {
    // Trace forward path G(s) from Sum until a block connects to feedback or sink
    let fwdChain: TransferFunction = { num: [1], den: [1], domain: 's' };
    let cursor = sumBlock.id;
    const visited = new Set<string>([cursor]);
    let outputNodeId: string | null = null;

    while (true) {
      const nexts = (outgoing.get(cursor) ?? []).filter(
        (n) => !visited.has(n.targetId) && blockMap.get(n.targetId)?.type !== 'scope' && blockMap.get(n.targetId)?.type !== 'display' && blockMap.get(n.targetId)?.type !== 'to_workspace' && blockMap.get(n.targetId)?.type !== 'outport'
      );
      if (nexts.length === 0) break;
      const nextNode = blockMap.get(nexts[0].targetId);
      if (!nextNode || !LINEAR_TYPES.has(nextNode.type)) break;
      const tf = blockToTF(nextNode);
      if (!tf) break;
      fwdChain = tfSeries(fwdChain, tf);
      visited.add(nextNode.id);
      outputNodeId = nextNode.id;
      cursor = nextNode.id;
      // Check if this node directly feeds back into sum u2
      const directFb = (outgoing.get(cursor) ?? []).some(
        (e) => e.targetId === sumBlock.id && e.targetPort === 'u2'
      );
      if (directFb) break;
    }

    // Trace feedback path H(s) from outputNodeId back to sum.u2
    let fbChain: TransferFunction = { num: [1], den: [1], domain: 's' };
    let foundFeedback = false;
    if (outputNodeId) {
      const directFb = (outgoing.get(outputNodeId) ?? []).some(
        (e) => e.targetId === sumBlock.id && e.targetPort === 'u2'
      );
      if (directFb) {
        foundFeedback = true;
      } else {
        // Walk one hop through a feedback sensor block
        for (const edge of outgoing.get(outputNodeId) ?? []) {
          const cand = blockMap.get(edge.targetId);
          if (!cand || !LINEAR_TYPES.has(cand.type)) continue;
          const backToSum = (outgoing.get(cand.id) ?? []).some(
            (e) => e.targetId === sumBlock.id && e.targetPort === 'u2'
          );
          if (backToSum) {
            const htf = blockToTF(cand);
            if (htf) {
              fbChain = htf;
              foundFeedback = true;
              break;
            }
          }
        }
      }
    }

    if (foundFeedback) {
      const feedbackSign = String(sumBlock.params.signs ?? '+-')[1] === '-' ? -1 : 1;
      openLoopTF = tfSeries(fwdChain, fbChain);
      closedLoopTF = tfFeedback(fwdChain, fbChain, feedbackSign);
      structure = 'closed_loop_siso';
    } else {
      openLoopTF = fwdChain;
      closedLoopTF = fwdChain;
      structure = 'open_loop_siso';
    }
  } else {
    // Open-loop series chain of all linear blocks
    const linearBlocks = model.blocks.filter((b) => LINEAR_TYPES.has(b.type));
    if (linearBlocks.length > 0) {
      let acc: TransferFunction = { num: [1], den: [1], domain: 's' };
      for (const b of linearBlocks) {
        const tf = blockToTF(b);
        if (tf) acc = tfSeries(acc, tf);
      }
      openLoopTF = acc;
      closedLoopTF = acc;
      structure = linearBlocks.length === 1 ? 'single_block' : 'open_loop_siso';
    }
  }

  if (!closedLoopTF) {
    return {
      compilable: false,
      structure: 'unsupported',
      openLoopTF: null,
      closedLoopTF: null,
      discreteTF: null,
      discreteMethod: model.config.discretizationMethod,
      zpk: null,
      stateSpace: null,
      differenceEquation: null,
      blockEquations,
      systemEquation: 'No linear plant or controller path found to compile.',
      unsupportedBlocks,
      limitations,
      pythonCode: '# No compilable linear path found.\n',
      matlabCode: '% No compilable linear path found.\n',
      jsonDefinition: JSON.stringify(model, null, 2),
    };
  }

  const zpk = tfToZpk(closedLoopTF);
  const ss = tfToStateSpace(closedLoopTF);
  const Ts = model.config.sampleTime || 0.02;
  const discreteTF =
    model.config.discretizationMethod === 'tustin'
      ? c2dTustin(closedLoopTF, Ts)
      : c2dZoh(closedLoopTF, Ts);
  const differenceEquation = discreteTF ? formatDifferenceEquation(discreteTF, 4) : null;

  const numStr = formatPoly(closedLoopTF.num, 's', 4);
  const denStr = formatPoly(closedLoopTF.den, 's', 4);
  const systemEquation =
    structure === 'closed_loop_siso'
      ? `T(s) = G(s)/(1 + G(s)H(s)) = (${numStr}) / (${denStr})`
      : `G(s) = (${numStr}) / (${denStr})`;

  const fmtArr = (arr: number[]) => `[${arr.map((v) => Number(v.toFixed(6))).join(', ')}]`;
  const fmtMatPy = (m: number[][]) =>
    `[\n    ${m.map((r) => `[${r.map((v) => Number(v.toFixed(6))).join(', ')}]`).join(',\n    ')}\n]`;
  const fmtMatMl = (m: number[][]) =>
    `[${m.map((r) => r.map((v) => Number(v.toFixed(6))).join(' ')).join('; ')}]`;

  const pythonCode = `"""
Auto-compiled by Control Systems Designer
Model: ${model.name}
Structure: ${structure}
Solver Reference: ${model.config.solver.toUpperCase()} (dt = ${model.config.dt} s, T = ${model.config.duration} s)
Discretization: ${model.config.discretizationMethod.toUpperCase()} (Ts = ${Ts} s)
"""
import numpy as np
from scipy import signal
import matplotlib.pyplot as plt

num = ${fmtArr(closedLoopTF.num)}
den = ${fmtArr(closedLoopTF.den)}
sys_c = signal.TransferFunction(num, den)
${ss ? `
# Controllable Canonical State-Space
A = np.array(${fmtMatPy(ss.A)})
B = np.array(${fmtMatPy(ss.B)})
C = np.array(${fmtMatPy(ss.C)})
D = np.array(${fmtMatPy(ss.D)})
` : '# System is improper; state-space realization unavailable.'}
# Time-domain step response
t = np.linspace(0, ${model.config.duration}, 600)
t_out, y_out = signal.step(sys_c, T=t)

# Continuous-to-discrete conversion (${model.config.discretizationMethod.toUpperCase()})
sys_d = sys_c.to_discrete(${Ts}, method='${model.config.discretizationMethod === 'tustin' ? 'bilinear' : 'zoh'}')
print("Discrete numerator:", sys_d.num)
print("Discrete denominator:", sys_d.den)

plt.figure(figsize=(8, 4.5))
plt.plot(t_out, y_out, label='Closed-Loop Response')
plt.title('${model.name} — Step Response')
plt.xlabel('Time (s)')
plt.ylabel('Output (${model.outputUnit || 'unit'})')
plt.grid(True, alpha=0.3)
plt.legend()
plt.tight_layout()
plt.show()
`;

  const matlabCode = `%% Auto-compiled by Control Systems Designer
% Model: ${model.name}
% Structure: ${structure}
% Discretization: ${upperMethod(model.config.discretizationMethod)} (Ts = ${Ts} s)

num = ${fmtArr(closedLoopTF.num)};
den = ${fmtArr(closedLoopTF.den)};
sys_c = tf(num, den);
${ss ? `
% State-Space Realization
A = ${fmtMatMl(ss.A)};
B = ${fmtMatMl(ss.B)};
C = ${fmtMatMl(ss.C)};
D = ${fmtMatMl(ss.D)};
sys_ss = ss(A, B, C, D);
` : '% Improper transfer function; state-space unavailable.'}
% Discretization
sys_d = c2d(sys_c, ${Ts}, '${model.config.discretizationMethod}');

% Analysis & Plots
figure('Name', '${model.name}');
subplot(2,1,1); step(sys_c, ${model.config.duration}); grid on; title('Step Response');
subplot(2,1,2); bode(sys_c); grid on; title('Bode Diagram');
`;

  return {
    compilable: true,
    structure,
    openLoopTF,
    closedLoopTF,
    discreteTF,
    discreteMethod: model.config.discretizationMethod,
    zpk,
    stateSpace: ss,
    differenceEquation,
    blockEquations,
    systemEquation,
    unsupportedBlocks,
    limitations,
    pythonCode,
    matlabCode,
    jsonDefinition: JSON.stringify(model, null, 2),
  };
}

function upperMethod(m: string): string {
  return m === 'tustin' ? 'Tustin (Bilinear)' : 'Zero-Order Hold (ZOH)';
}
