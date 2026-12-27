import type {
  Complex,
  FrequencyPoint,
  RootLocusBranch,
  StepMetrics,
  SystemAnalysis,
  TransferFunction,
  TuningRecommendation,
} from '../types/control';
import {
  c,
  cAbs,
  cArg,
  formatPoly,
  normalizeTF,
  polyAdd,
  polyRoots,
  polyScale,
  tfDcGain,
  tfEval,
  tfToStateSpace,
  tfToZpk,
} from './math';

export function computeStepMetrics(
  time: number[],
  output: number[],
  reference: number[],
  control?: number[],
  dcGain: number | null = null
): StepMetrics {
  const n = time.length;
  if (n === 0) {
    return {
      finalValue: 0,
      steadyStateTarget: 0,
      steadyStateError: 0,
      dcGain,
      riseTime: null,
      peakTime: null,
      peakValue: 0,
      overshootPct: 0,
      settlingTime2Pct: null,
      settlingTime5Pct: null,
      iae: 0,
      ise: 0,
      itae: 0,
      controlEffort: 0,
      maxControl: 0,
    };
  }

  const target = reference[n - 1] ?? 1;
  const finalValue = output[n - 1] ?? 0;
  const initialValue = output[0] ?? 0;
  const stepAmp = target - initialValue;
  const steadyStateError = target - finalValue;

  let peakValue = output[0] ?? 0;
  let peakIdx = 0;
  for (let i = 1; i < n; i++) {
    if (stepAmp >= 0 ? output[i] > peakValue : output[i] < peakValue) {
      peakValue = output[i];
      peakIdx = i;
    }
  }
  const peakTime = time[peakIdx] ?? null;

  let overshootPct = 0;
  if (Math.abs(stepAmp) > 1e-9) {
    const rawOvershoot =
      stepAmp > 0 ? (peakValue - target) / stepAmp : (target - peakValue) / Math.abs(stepAmp);
    overshootPct = Math.max(0, rawOvershoot * 100);
  }

  // Rise time (10% to 90% of step relative to target)
  let riseTime: number | null = null;
  if (Math.abs(stepAmp) > 1e-9) {
    const y10 = initialValue + 0.1 * stepAmp;
    const y90 = initialValue + 0.9 * stepAmp;
    let t10: number | null = null;
    let t90: number | null = null;
    for (let i = 1; i < n; i++) {
      const prev = output[i - 1];
      const curr = output[i];
      if (t10 === null && (stepAmp > 0 ? curr >= y10 : curr <= y10)) {
        const frac = curr !== prev ? (y10 - prev) / (curr - prev) : 0;
        t10 = time[i - 1] + frac * (time[i] - time[i - 1]);
      }
      if (t90 === null && (stepAmp > 0 ? curr >= y90 : curr <= y90)) {
        const frac = curr !== prev ? (y90 - prev) / (curr - prev) : 0;
        t90 = time[i - 1] + frac * (time[i] - time[i - 1]);
        break;
      }
    }
    if (t10 !== null && t90 !== null) {
      riseTime = Math.max(0, t90 - t10);
    }
  }

  // Settling time (last time response leaves ±2% or ±5% band around target)
  const calcSettling = (bandPct: number): number | null => {
    const refMag = Math.max(Math.abs(stepAmp), Math.abs(target), 1e-6);
    const tol = bandPct * refMag;
    if (Math.abs(finalValue - target) > tol * 1.05) {
      // Response has not settled within band at simulation end
      return null;
    }
    let lastOutsideIdx = -1;
    for (let i = n - 1; i >= 0; i--) {
      if (Math.abs(output[i] - target) > tol) {
        lastOutsideIdx = i;
        break;
      }
    }
    if (lastOutsideIdx === -1) return time[0];
    if (lastOutsideIdx === n - 1) return null;
    return time[lastOutsideIdx + 1];
  };

  let iae = 0;
  let ise = 0;
  let itae = 0;
  let controlEffort = 0;
  let maxControl = 0;

  for (let i = 1; i < n; i++) {
    const dt = time[i] - time[i - 1];
    const ePrev = reference[i - 1] - output[i - 1];
    const eCurr = reference[i] - output[i];
    iae += 0.5 * (Math.abs(ePrev) + Math.abs(eCurr)) * dt;
    ise += 0.5 * (ePrev * ePrev + eCurr * eCurr) * dt;
    itae += 0.5 * (time[i - 1] * Math.abs(ePrev) + time[i] * Math.abs(eCurr)) * dt;
    if (control) {
      const uPrev = control[i - 1] ?? 0;
      const uCurr = control[i] ?? 0;
      controlEffort += 0.5 * (uPrev * uPrev + uCurr * uCurr) * dt;
      maxControl = Math.max(maxControl, Math.abs(uCurr));
    }
  }

  return {
    finalValue,
    steadyStateTarget: target,
    steadyStateError,
    dcGain,
    riseTime,
    peakTime,
    peakValue,
    overshootPct,
    settlingTime2Pct: calcSettling(0.02),
    settlingTime5Pct: calcSettling(0.05),
    iae,
    ise,
    itae,
    controlEffort,
    maxControl,
  };
}

export function computeBode(
  tf: TransferFunction,
  wMin = 0.05,
  wMax = 200,
  numPoints = 180
): FrequencyPoint[] {
  const points: FrequencyPoint[] = [];
  const logMin = Math.log10(wMin);
  const logMax = Math.log10(wMax);
  const Ts = tf.Ts ?? 0.01;
  let prevPhase = 0;

  for (let i = 0; i < numPoints; i++) {
    const frac = i / (numPoints - 1);
    const omega = Math.pow(10, logMin + frac * (logMax - logMin));
    let val: Complex;
    if (tf.domain === 's') {
      val = tfEval(tf, c(0, omega));
    } else {
      const angle = omega * Ts;
      val = tfEval(tf, c(Math.cos(angle), Math.sin(angle)));
    }
    const magLinear = Number.isFinite(cAbs(val)) ? cAbs(val) : 1e-12;
    const magDb = 20 * Math.log10(Math.max(magLinear, 1e-12));
    let phaseDeg = (cArg(val) * 180) / Math.PI;

    // Continuous phase unwrapping
    if (i > 0) {
      let diff = phaseDeg - prevPhase;
      while (diff > 180) {
        phaseDeg -= 360;
        diff -= 360;
      }
      while (diff < -180) {
        phaseDeg += 360;
        diff += 360;
      }
    }
    prevPhase = phaseDeg;

    points.push({
      omega,
      magDb,
      magLinear,
      phaseDeg,
      real: val.re,
      imag: val.im,
    });
  }

  return points;
}

export function computeStabilityMargins(bode: FrequencyPoint[]): {
  gainMarginDb: number | null;
  phaseMarginDeg: number | null;
  gainCrossover: number | null;
  phaseCrossover: number | null;
} {
  let gainCrossover: number | null = null;
  let phaseMarginDeg: number | null = null;
  let phaseCrossover: number | null = null;
  let gainMarginDb: number | null = null;

  for (let i = 1; i < bode.length; i++) {
    const a = bode[i - 1];
    const b = bode[i];

    // Gain crossover: 0 dB crossing
    if (
      gainCrossover === null &&
      ((a.magDb >= 0 && b.magDb <= 0) || (a.magDb <= 0 && b.magDb >= 0))
    ) {
      const frac = Math.abs(b.magDb - a.magDb) > 1e-9 ? (0 - a.magDb) / (b.magDb - a.magDb) : 0;
      gainCrossover = a.omega * Math.pow(b.omega / a.omega, frac);
      const phaseAtGc = a.phaseDeg + frac * (b.phaseDeg - a.phaseDeg);
      phaseMarginDeg = 180 + phaseAtGc;
    }

    // Phase crossover: -180 deg crossing
    if (
      phaseCrossover === null &&
      ((a.phaseDeg >= -180 && b.phaseDeg <= -180) || (a.phaseDeg <= -180 && b.phaseDeg >= -180))
    ) {
      const frac =
        Math.abs(b.phaseDeg - a.phaseDeg) > 1e-9 ? (-180 - a.phaseDeg) / (b.phaseDeg - a.phaseDeg) : 0;
      phaseCrossover = a.omega * Math.pow(b.omega / a.omega, frac);
      const magAtPc = a.magDb + frac * (b.magDb - a.magDb);
      gainMarginDb = -magAtPc;
    }
  }

  return { gainMarginDb, phaseMarginDeg, gainCrossover, phaseCrossover };
}

export function computeRootLocus(
  openLoop: TransferFunction,
  numGains = 65
): RootLocusBranch[] {
  const ntf = normalizeTF(openLoop);
  const gains: number[] = [0];
  for (let i = 0; i < numGains; i++) {
    const g = Math.pow(10, -2 + (i / (numGains - 1)) * 4);
    gains.push(g);
  }

  return gains.map((K) => {
    const charPoly = polyAdd(ntf.den, polyScale(ntf.num, K));
    const poles = polyRoots(charPoly);
    return { gain: K, poles };
  });
}

export function classifyStability(
  poles: Complex[],
  domain: 's' | 'z'
): {
  status: 'asymptotically_stable' | 'marginally_stable' | 'unstable' | 'indeterminate';
  reason: string;
} {
  if (poles.length === 0) {
    return {
      status: 'asymptotically_stable',
      reason: 'Static gain system has no dynamic poles (bounded-input, bounded-output stable).',
    };
  }
  const tol = 1e-6;
  if (domain === 's') {
    const hasRHP = poles.some((p) => p.re > tol);
    if (hasRHP) {
      const worst = poles.reduce((a, b) => (b.re > a.re ? b : a));
      return {
        status: 'unstable',
        reason: `Unstable pole in open right-half plane at Re(s) = ${worst.re.toFixed(3)}.`,
      };
    }
    const imagAxis = poles.filter((p) => Math.abs(p.re) <= tol);
    if (imagAxis.length > 0) {
      // Check for repeated poles on imaginary axis
      const repeated = imagAxis.some((p, i) =>
        imagAxis.some((q, j) => i !== j && Math.abs(p.im - q.im) < 1e-4)
      );
      if (repeated) {
        return {
          status: 'unstable',
          reason: 'Repeated poles on the imaginary axis cause unbounded growth.',
        };
      }
      return {
        status: 'marginally_stable',
        reason: 'Simple pole(s) lie on the imaginary axis Re(s) = 0; response is oscillatory or integrating.',
      };
    }
    return {
      status: 'asymptotically_stable',
      reason: 'All closed-loop poles lie strictly in the left-half s-plane (Re(s) < 0).',
    };
  } else {
    const outside = poles.some((p) => cAbs(p) > 1 + tol);
    if (outside) {
      const worst = poles.reduce((a, b) => (cAbs(b) > cAbs(a) ? b : a));
      return {
        status: 'unstable',
        reason: `Discrete pole lies outside the unit circle (|z| = ${cAbs(worst).toFixed(3)} > 1).`,
      };
    }
    const onCircle = poles.some((p) => Math.abs(cAbs(p) - 1) <= tol);
    if (onCircle) {
      return {
        status: 'marginally_stable',
        reason: 'Discrete pole(s) lie on the unit circle |z| = 1.',
      };
    }
    return {
      status: 'asymptotically_stable',
      reason: 'All discrete poles lie strictly inside the unit circle (|z| < 1).',
    };
  }
}

export function analyzeTransferFunction(
  closedLoopTF: TransferFunction,
  openLoopTF?: TransferFunction
): SystemAnalysis {
  const ntf = normalizeTF(closedLoopTF);
  const zpk = tfToZpk(ntf);
  const order = Math.max(0, ntf.den.length - 1);
  const numOrder = Math.max(0, ntf.num.length - 1);
  const relativeDegree = order - numOrder;
  const isProper = relativeDegree >= 0;
  const isStrictlyProper = relativeDegree > 0;
  const ss = isProper ? tfToStateSpace(ntf) : null;
  const dcGain = tfDcGain(ntf);
  const stab = classifyStability(zpk.poles, ntf.domain);

  // Find dominant pole (prefer slowest underdamped complex pair for ζ/ωn, else slowest real pole)
  let dominantMode: SystemAnalysis['dominantMode'] = null;
  if (zpk.poles.length > 0 && ntf.domain === 's') {
    const complexPoles = zpk.poles.filter((p) => Math.abs(p.im) > 1e-4);
    const pool = complexPoles.length > 0 ? complexPoles : zpk.poles;
    const dom = pool.reduce((best, p) => (p.re > best.re ? p : best), pool[0]);
    const wn = cAbs(dom);
    const zeta = wn > 1e-9 ? -dom.re / wn : null;
    const wd = Math.abs(dom.im) > 1e-6 ? Math.abs(dom.im) : null;
    const tau = Math.abs(dom.re) > 1e-9 ? 1 / Math.abs(dom.re) : null;
    dominantMode = { pole: dom, naturalFreq: wn, dampingRatio: zeta, dampedFreq: wd, timeConstant: tau };
  } else if (zpk.poles.length > 0 && ntf.domain === 'z') {
    const dom = zpk.poles.reduce((best, p) => (cAbs(p) > cAbs(best) ? p : best), zpk.poles[0]);
    dominantMode = { pole: dom, naturalFreq: null, dampingRatio: null, dampedFreq: null, timeConstant: null };
  }

  // Frequency range scaled to pole/zero magnitudes
  const mags = [...zpk.poles, ...zpk.zeros].map((p) => cAbs(p)).filter((m) => m > 1e-3 && Number.isFinite(m));
  const wCenter = mags.length ? Math.sqrt(Math.min(...mags) * Math.max(...mags)) : 1;
  const wMin = ntf.domain === 'z' ? 0.05 : Math.max(0.01, wCenter / 40);
  const wMax = ntf.domain === 'z' ? Math.PI / (ntf.Ts ?? 0.01) : Math.min(1000, Math.max(50, wCenter * 40));

  const bodeClosed = computeBode(ntf, wMin, wMax, 180);
  const bodeForMargins = openLoopTF ? computeBode(openLoopTF, wMin, wMax, 240) : bodeClosed;
  const margins = computeStabilityMargins(bodeForMargins);

  const nyquistSource = openLoopTF ?? ntf;
  const nyqPos = computeBode(nyquistSource, wMin, wMax, 140);
  const nyquist = nyqPos.map((pt) => ({ real: pt.real, imag: pt.imag, omega: pt.omega }));

  const rootLocus = openLoopTF ? computeRootLocus(openLoopTF, 55) : computeRootLocus(ntf, 55);

  const charVar = ntf.domain === 's' ? 's' : 'z';
  const characteristicEquation = `${formatPoly(ntf.den, charVar, 3)} = 0`;

  const limitations: string[] = [];
  if (!isProper) {
    limitations.push('Transfer function is improper (numerator degree exceeds denominator); state-space realization does not exist.');
  }
  if (!openLoopTF) {
    limitations.push('Stability margins (GM/PM) and Nyquist contour reflect the compiled transfer function directly because no distinct open-loop path was isolated.');
  }
  limitations.push('Linear frequency-domain analysis assumes zero actuator saturation, no dead zone, and zero transport delay.');

  return {
    transferFunction: ntf,
    zpk,
    stateSpace: ss,
    order,
    relativeDegree,
    isProper,
    isStrictlyProper,
    dcGain,
    poles: zpk.poles,
    zeros: zpk.zeros,
    characteristicEquation,
    stability: stab.status,
    stabilityReason: stab.reason,
    dominantMode,
    margins,
    bode: bodeForMargins,
    nyquist,
    rootLocus,
    analyticalVsNumericalNote:
      'Poles, zeros, DC gain, Bode, Nyquist, and Root Locus are evaluated analytically from polynomial coefficients via Aberth-Ehrlich root finding. Time-domain metrics (rise time, settling time, overshoot, IAE/ISE/ITAE) are computed numerically from the simulated trajectory.',
    limitations,
  };
}

/**
 * Estimate a First-Order Plus Dead Time (FOPDT) model from an open-loop step response
 * and compute classical PID tuning recommendations.
 */
export function computePidTunings(
  time: number[],
  openLoopOutput: number[],
  stepSize = 1
): TuningRecommendation[] {
  if (time.length < 10 || Math.abs(stepSize) < 1e-9) return [];

  const y0 = openLoopOutput[0];
  const yInf = openLoopOutput[openLoopOutput.length - 1];
  const deltaY = yInf - y0;
  if (Math.abs(deltaY) < 1e-6) return [];

  const K = deltaY / stepSize;

  // Two-point method: 28.3% and 63.2% of final value
  const findTimeAt = (frac: number) => {
    const target = y0 + frac * deltaY;
    for (let i = 1; i < time.length; i++) {
      if ((deltaY > 0 && openLoopOutput[i] >= target) || (deltaY < 0 && openLoopOutput[i] <= target)) {
        const prev = openLoopOutput[i - 1];
        const curr = openLoopOutput[i];
        const r = Math.abs(curr - prev) > 1e-12 ? (target - prev) / (curr - prev) : 0;
        return time[i - 1] + r * (time[i] - time[i - 1]);
      }
    }
    return time[time.length - 1] * frac;
  };

  const t28 = findTimeAt(0.283);
  const t63 = findTimeAt(0.632);
  let tau = Math.max(1e-3, 1.5 * (t63 - t28));
  let theta = Math.max(1e-3, t63 - tau);
  // Clamp unrealistically tiny apparent dead time so ZN gains remain practical for preview
  const effectiveTheta = Math.max(theta, tau * 0.08);
  const proc = { K, tau, theta: effectiveTheta };

  // 1. Ziegler-Nichols Open-Loop Reaction Curve (PID)
  const znKp = (1.2 * tau) / (K * effectiveTheta);
  const znTi = 2.0 * effectiveTheta;
  const znTd = 0.5 * effectiveTheta;

  // 2. Cohen-Coon (PID)
  const r = effectiveTheta / tau;
  const ccKp = (1 / K) * (tau / effectiveTheta) * (4 / 3 + r / 4);
  const ccTi = effectiveTheta * ((32 + 6 * r) / (13 + 8 * r));
  const ccTd = effectiveTheta * (4 / (11 + 2 * r));

  // 3. IMC / Lambda Tuning (gentle, robust)
  const lambda = Math.max(tau * 0.5, effectiveTheta * 1.5);
  const imcKp = tau / (K * (lambda + effectiveTheta));
  const imcTi = tau;
  const imcTd = Math.min(effectiveTheta * 0.35, tau * 0.15);

  // 4. Tyreus-Luyben (moderate damping from estimated Ku, Tu)
  const znPiKp = (0.9 * tau) / (K * effectiveTheta);
  const znPiTi = 3.33 * effectiveTheta;

  return [
    {
      method: 'IMC / Lambda Tuning',
      kp: Number(Math.abs(imcKp).toFixed(3)),
      ki: Number(Math.abs(imcKp / imcTi).toFixed(3)),
      kd: Number(Math.abs(imcKp * imcTd).toFixed(3)),
      filterN: 20,
      estimatedProcess: proc,
      assumptions: [
        `Fitted FOPDT process: K = ${K.toFixed(3)}, τ = ${tau.toFixed(3)} s, θ = ${effectiveTheta.toFixed(3)} s.`,
        `Closed-loop time constant λ = ${lambda.toFixed(3)} s for low overshoot and strong robustness.`,
      ],
      limitations: [
        'Best for monotonic, stable plants; underdamped plants may require manual damping adjustment.',
      ],
    },
    {
      method: 'Ziegler-Nichols (Reaction Curve)',
      kp: Number(Math.abs(znKp).toFixed(3)),
      ki: Number(Math.abs(znKp / znTi).toFixed(3)),
      kd: Number(Math.abs(znKp * znTd).toFixed(3)),
      filterN: 15,
      estimatedProcess: proc,
      assumptions: [
        'Targets quarter-decay ratio (~25%–40% overshoot) for disturbance rejection.',
        'Applies minimum apparent dead-time ratio θ/τ ≥ 0.08 to bound aggressive gains.',
      ],
      limitations: [
        'Produces aggressive control effort and high overshoot; unsuitable for plants requiring zero overshoot.',
        'Invalid for integrating (Type 1+) or open-loop unstable plants.',
      ],
    },
    {
      method: 'Cohen-Coon (PID)',
      kp: Number(Math.abs(ccKp).toFixed(3)),
      ki: Number(Math.abs(ccKp / ccTi).toFixed(3)),
      kd: Number(Math.abs(ccKp * ccTd).toFixed(3)),
      filterN: 15,
      estimatedProcess: proc,
      assumptions: [
        'Accounts for larger dead-time-to-time-constant ratios θ/τ than Ziegler-Nichols.',
      ],
      limitations: [
        'Like Ziegler-Nichols, yields aggressive responses with ~25% overshoot when θ is small.',
      ],
    },
    {
      method: 'Ziegler-Nichols (PI Only)',
      kp: Number(Math.abs(znPiKp).toFixed(3)),
      ki: Number(Math.abs(znPiKp / znPiTi).toFixed(3)),
      kd: 0,
      filterN: 10,
      estimatedProcess: proc,
      assumptions: [
        'Omits derivative action to eliminate high-frequency measurement noise amplification.',
      ],
      limitations: [
        'Slower settling time compared to well-tuned PID on higher-order systems.',
      ],
    },
  ];
}
