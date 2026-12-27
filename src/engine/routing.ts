export type WireKind = 'normal' | 'feedback' | 'bypass';

export interface WireGeometry {
  d: string;
  lx: number;
  ly: number;
}

/**
 * Builds an SVG path string connecting an orthogonal polyline with smooth
 * quadratic Bezier corner fillets of radius `r`.
 */
export function buildRoundedOrthoPath(points: { x: number; y: number }[], radius = 10): string {
  if (points.length < 2) return '';
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;

    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);

    if (len1 < 1e-3 || len2 < 1e-3) {
      d += ` L ${curr.x} ${curr.y}`;
      continue;
    }

    const r = Math.min(radius, len1 / 2, len2 / 2);
    const pStartX = curr.x - (v1x / len1) * r;
    const pStartY = curr.y - (v1y / len1) * r;
    const pEndX = curr.x + (v2x / len2) * r;
    const pEndY = curr.y + (v2y / len2) * r;

    d += ` L ${pStartX.toFixed(2)} ${pStartY.toFixed(2)} Q ${curr.x.toFixed(2)} ${curr.y.toFixed(2)} ${pEndX.toFixed(2)} ${pEndY.toFixed(2)}`;
  }

  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

/**
 * Computes smooth cubic Bezier paths for forward links and rounded orthogonal
 * rails for feedback and bypass connections.
 */
export function computeWirePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  kind: WireKind
): WireGeometry {
  if (kind === 'bypass') {
    const topY = Math.min(y1, y2) - 96;
    const xOut = x1 + 22;
    const xIn = x2 - 22;
    const pts = [
      { x: x1, y: y1 },
      { x: xOut, y: y1 },
      { x: xOut, y: topY },
      { x: xIn, y: topY },
      { x: xIn, y: y2 },
      { x: x2, y: y2 },
    ];
    return {
      d: buildRoundedOrthoPath(pts, 12),
      lx: (xOut + xIn) / 2,
      ly: topY - 7,
    };
  }

  if (kind === 'feedback') {
    const xOut = x1 + 26;
    const railY = Math.max(y1, y2) + 28;
    if (y2 > y1 + 40 && x2 < x1) {
      const midY = y2 + 44;
      const xIn = x2 - 24;
      const pts = [
        { x: x1, y: y1 },
        { x: xOut, y: y1 },
        { x: xOut, y: midY },
        { x: xIn, y: midY },
        { x: xIn, y: y2 },
        { x: x2, y: y2 },
      ];
      return {
        d: buildRoundedOrthoPath(pts, 12),
        lx: (xOut + xIn) / 2,
        ly: midY - 7,
      };
    }
    if (y2 < y1 - 40 && x2 < x1) {
      const xTurn = x1 + 26;
      const botY = y1 + 44;
      const pts = [
        { x: x1, y: y1 },
        { x: xTurn, y: y1 },
        { x: xTurn, y: botY },
        { x: x2, y: botY },
        { x: x2, y: y2 },
      ];
      return {
        d: buildRoundedOrthoPath(pts, 12),
        lx: (xTurn + x2) / 2,
        ly: botY - 7,
      };
    }
    const pts = [
      { x: x1, y: y1 },
      { x: xOut, y: y1 },
      { x: xOut, y: railY },
      { x: x2, y: railY },
      { x: x2, y: y2 },
    ];
    return {
      d: buildRoundedOrthoPath(pts, 12),
      lx: (xOut + x2) / 2,
      ly: railY - 7,
    };
  }

  const dx = Math.max(38, Math.abs(x2 - x1) * 0.45);
  return {
    d: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
    lx: (x1 + x2) / 2,
    ly: (y1 + y2) / 2 - 8,
  };
}
