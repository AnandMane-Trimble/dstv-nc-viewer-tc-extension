import { DstvContour, DstvContourPoint, DstvFace, DstvFile, DstvHole } from './types';

export interface Vec2 {
  x: number;
  y: number;
}

export interface EdgeBevelInfo {
  /** Positive Phi bevel (top/+Z face): angle in degrees (>0) and root face Y from bottom */
  topAngle: number;
  topRootY: number;
  /** Negative Phi bevel (bottom/-Z face): angle magnitude in degrees (>0) and bevel height Y from bottom */
  botAngle: number;
  botHeightY: number;
}

export interface SampledVertex {
  x: number;
  y: number;
  /** Bevel on the outgoing edge from this vertex to the next vertex */
  bevel: EdgeBevelInfo;
}

export function extractEdgeBevel(pt: DstvContourPoint): EdgeBevelInfo {
  let topAngle = 0;
  let topRootY = 0;
  let botAngle = 0;
  let botHeightY = 0;

  const pairs: [number | undefined, number | undefined][] = [
    [pt.bevelAngle1, pt.bevelDist1],
    [pt.bevelAngle2, pt.bevelDist2],
  ];

  for (const [ang, dist] of pairs) {
    if (ang === undefined || Math.abs(ang) < 1e-3) continue;
    const d = Math.max(dist ?? 0, 0);
    if (ang > 0) {
      topAngle = Math.min(ang, 85);
      topRootY = d;
    } else {
      botAngle = Math.min(Math.abs(ang), 85);
      botHeightY = d;
    }
  }

  return { topAngle, topRootY, botAngle, botHeightY };
}

export function hasAnyBevel(points: DstvContourPoint[]): boolean {
  return points.some(
    (p) =>
      (p.bevelAngle1 !== undefined && Math.abs(p.bevelAngle1) > 1e-3) ||
      (p.bevelAngle2 !== undefined && Math.abs(p.bevelAngle2) > 1e-3)
  );
}

/**
 * Sample a DSTV contour into a dense 2D polyline while preserving per-segment bevel data.
 */
export function sampleContourWithBevels(
  points: DstvContourPoint[],
  segmentsPerQuarter = 12
): SampledVertex[] {
  const active = getActiveContourPoints(points);
  if (active.length === 0) return [];

  const result: SampledVertex[] = [];
  const emptyBevel: EdgeBevelInfo = { topAngle: 0, topRootY: 0, botAngle: 0, botHeightY: 0 };

  for (let i = 0; i < active.length - 1; i++) {
    const p1 = active[i];
    const p2 = active[i + 1];
    const bevel = extractEdgeBevel(p1);
    const arc = computeDstvArc(p1, p2, p1.radius);

    if (!arc) {
      result.push({ x: p1.x, y: p1.y, bevel });
    } else {
      const steps = Math.max(
        4,
        Math.ceil((Math.abs(arc.deltaAngle) / (Math.PI / 2)) * segmentsPerQuarter)
      );
      for (let s = 0; s < steps; s++) {
        const a = arc.startAngle + (arc.deltaAngle * s) / steps;
        result.push({
          x: arc.cx + arc.r * Math.cos(a),
          y: arc.cy + arc.r * Math.sin(a),
          bevel,
        });
      }
    }
  }

  // Push final closing point if not duplicate of first
  const last = active[active.length - 1];
  if (
    result.length === 0 ||
    Math.hypot(last.x - result[0].x, last.y - result[0].y) > 1e-3
  ) {
    result.push({ x: last.x, y: last.y, bevel: emptyBevel });
  }

  return result;
}

export interface BBox2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

/**
 * Filter out DSTV notch info lines ('t' or 'w') which per DSTV p.14
 * are NOT part of the actual contour polygon.
 */
export function getActiveContourPoints(points: DstvContourPoint[]): DstvContourPoint[] {
  return points.filter((p) => !p.notchTool);
}

/**
 * Compute arc parameters between p1 and p2 given signed DSTV radius r
 * in standard mathematical coordinates (X right, Y up).
 * r > 0 => CCW (center to left of p1->p2), angle <= 180 deg.
 * r < 0 => CW (center to right of p1->p2), angle <= 180 deg.
 */
export function computeDstvArc(
  p1: Vec2,
  p2: Vec2,
  signedRadius: number
): {
  cx: number;
  cy: number;
  r: number;
  startAngle: number;
  deltaAngle: number;
  ccw: boolean;
} | null {
  if (Math.abs(signedRadius) < 1e-6) return null;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return null;

  const r = Math.max(Math.abs(signedRadius), d / 2);
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const h = Math.sqrt(Math.max(0, r * r - (d * d) / 4));

  // Left unit normal of chord p1 -> p2
  const nx = -dy / d;
  const ny = dx / d;

  const ccw = signedRadius > 0;
  const sign = ccw ? 1 : -1;
  const cx = mx + sign * h * nx;
  const cy = my + sign * h * ny;

  const startAngle = Math.atan2(p1.y - cy, p1.x - cx);
  const endAngle = Math.atan2(p2.y - cy, p2.x - cx);
  let deltaAngle = endAngle - startAngle;

  if (ccw) {
    while (deltaAngle <= 0) deltaAngle += Math.PI * 2;
    if (deltaAngle > Math.PI * 2 - 1e-6) deltaAngle = Math.PI * 2;
  } else {
    while (deltaAngle >= 0) deltaAngle -= Math.PI * 2;
    if (deltaAngle < -Math.PI * 2 + 1e-6) deltaAngle = -Math.PI * 2;
  }

  return { cx, cy, r, startAngle, deltaAngle, ccw };
}

/**
 * Sample a DSTV contour into a dense 2D polyline (expanding arcs into segments).
 */
export function sampleContourToPolyline(
  points: DstvContourPoint[],
  segmentsPerQuarter = 12
): Vec2[] {
  const active = getActiveContourPoints(points);
  if (active.length === 0) return [];
  const result: Vec2[] = [{ x: active[0].x, y: active[0].y }];

  for (let i = 0; i < active.length - 1; i++) {
    const p1 = active[i];
    const p2 = active[i + 1];
    const arc = computeDstvArc(p1, p2, p1.radius);
    if (!arc) {
      result.push({ x: p2.x, y: p2.y });
    } else {
      const steps = Math.max(
        4,
        Math.ceil((Math.abs(arc.deltaAngle) / (Math.PI / 2)) * segmentsPerQuarter)
      );
      for (let s = 1; s <= steps; s++) {
        const a = arc.startAngle + (arc.deltaAngle * s) / steps;
        result.push({
          x: arc.cx + arc.r * Math.cos(a),
          y: arc.cy + arc.r * Math.sin(a),
        });
      }
    }
  }

  return result;
}

/**
 * Convert a DSTV contour to an SVG path string in mathematical coordinates
 * (note: Viewport2D flips Y via SVG transform `scale(1, -1)` so math coords work directly!).
 */
export function contourToSvgPath(points: DstvContourPoint[], close = true): string {
  const active = getActiveContourPoints(points);
  if (active.length === 0) return '';

  const cmds: string[] = [`M ${active[0].x.toFixed(3)} ${active[0].y.toFixed(3)}`];

  for (let i = 0; i < active.length - 1; i++) {
    const p1 = active[i];
    const p2 = active[i + 1];
    const arc = computeDstvArc(p1, p2, p1.radius);
    if (!arc) {
      cmds.push(`L ${p2.x.toFixed(3)} ${p2.y.toFixed(3)}`);
    } else {
      const largeArcFlag = Math.abs(arc.deltaAngle) > Math.PI ? 1 : 0;
      // In Y-up math coords (rendered inside scale(1, -1)), sweepFlag=1 is CCW (positive angle)
      const sweepFlag = arc.ccw ? 1 : 0;
      cmds.push(
        `A ${arc.r.toFixed(3)} ${arc.r.toFixed(3)} 0 ${largeArcFlag} ${sweepFlag} ${p2.x.toFixed(3)} ${p2.y.toFixed(3)}`
      );
    }
  }

  if (close) cmds.push('Z');
  return cmds.join(' ');
}

/**
 * Generate default rectangular (or skew-cut) contour for a face when no AK block is given.
 */
export function buildDefaultFaceContour(file: DstvFile, face: DstvFace): DstvContourPoint[] {
  const h = file.header;
  const L = h.length || 1000;
  const isPlate = h.codeProfile === 'B';

  let faceH = h.profileHeight || 100;
  let startCut = 0;
  let endCut = 0;

  if (face === 'v' || face === 'h') {
    faceH = h.profileHeight || 100;
    startCut = h.webStartCut;
    endCut = h.webEndCut;
  } else {
    // 'o' or 'u'
    if (isPlate) {
      faceH = getPlateThickness(file);
    } else {
      faceH = h.flangeWidth || h.profileHeight || 100;
      startCut = h.flangeStartCut;
      endCut = h.flangeEndCut;
    }
  }

  const startTan = Math.tan((startCut * Math.PI) / 180);
  const endTan = Math.tan((endCut * Math.PI) / 180);

  // Per DSTV p.9: +15 deg start cut slopes top edge inward or bottom edge outward
  const x0Bottom = startCut < 0 ? -startTan * faceH : 0;
  const x0Top = startCut > 0 ? startTan * faceH : 0;
  const x1Bottom = endCut > 0 ? L - endTan * faceH : L;
  const x1Top = endCut < 0 ? L + endTan * faceH : L;

  return [
    { x: x0Bottom, y: 0, radius: 0 },
    { x: x1Bottom, y: 0, radius: 0 },
    { x: x1Top, y: faceH, radius: 0 },
    { x: x0Top, y: faceH, radius: 0 },
    { x: x0Bottom, y: 0, radius: 0 },
  ];
}

export function getPlateThickness(file: DstvFile): number {
  const h = file.header;
  return h.webThickness || h.flangeThickness || h.flangeWidth || 10;
}

/**
 * Get the external contours for a given face, falling back to a default header-derived contour
 * when appropriate (for profiles that physically have that face).
 */
export function getFaceExternalContours(file: DstvFile, face: DstvFace): DstvContour[] {
  const explicit = file.externalContours.filter((c) => c.face === face);
  if (explicit.length > 0) return explicit;

  const code = file.header.codeProfile;
  // Determine whether this profile has this face
  if (code === 'B') {
    // Plate: primary face is 'v'; 'o' and 'u' are edge thickness projections
    return [
      {
        face,
        type: 'AK',
        points: buildDefaultFaceContour(file, face),
      },
    ];
  }

  if (face === 'v') {
    return [{ face: 'v', type: 'AK', points: buildDefaultFaceContour(file, 'v') }];
  }
  if (face === 'o') {
    if (code === 'L' || code === 'T') {
      // L and T have flange on bottom 'u' per DSTV p.7, top view shows edge of web
      return [
        {
          face: 'o',
          type: 'AK',
          points: buildDefaultFaceContour(file, 'o'),
        },
      ];
    }
    return [{ face: 'o', type: 'AK', points: buildDefaultFaceContour(file, 'o') }];
  }
  if (face === 'u') {
    return [{ face: 'u', type: 'AK', points: buildDefaultFaceContour(file, 'u') }];
  }
  if (face === 'h') {
    if (code === 'M') {
      return [{ face: 'h', type: 'AK', points: buildDefaultFaceContour(file, 'h') }];
    }
  }
  return [];
}

/**
 * Generate a 2D polyline for a slotted or rectangular hole (DSTV p.10).
 * For standard oval slot (slotHeight == 0): capsule from (0,0) to (slotWidth, 0) with radius d/2, rotated by slotAngle around (x,y).
 * For rectangular hole with rounded corners (slotHeight > 0): rectangle of (slotWidth x slotHeight) with corner radius d/2, starting at (x,y).
 */
export function sampleSlotHolePolyline(hole: DstvHole, segments = 16): Vec2[] {
  const r = Math.max(hole.diameter / 2, 0.5);
  const w = Math.max(hole.slotWidth, 0);
  const h = Math.max(hole.slotHeight, 0);
  const rad = (hole.slotAngle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const transform = (lx: number, ly: number): Vec2 => ({
    x: hole.x + lx * cos - ly * sin,
    y: hole.y + lx * sin + ly * cos,
  });

  const pts: Vec2[] = [];

  if (h <= 1e-4) {
    // Oval slot: center 1 at (0, 0), center 2 at (w, 0)
    const halfSegs = Math.max(8, Math.floor(segments / 2));
    // Left semicircle (90° to 270°)
    for (let i = 0; i <= halfSegs; i++) {
      const a = Math.PI / 2 + (Math.PI * i) / halfSegs;
      pts.push(transform(r * Math.cos(a), r * Math.sin(a)));
    }
    // Right semicircle (-90° to 90°)
    for (let i = 0; i <= halfSegs; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / halfSegs;
      pts.push(transform(w + r * Math.cos(a), r * Math.sin(a)));
    }
  } else {
    // Rectangular slot with rounded corners of radius r (clamped to min(w,h)/2)
    const cr = Math.min(r, w / 2, h / 2);
    const qSegs = Math.max(4, Math.floor(segments / 4));
    // Centers of 4 corners relative to hole origin (0,0) -> (w, h)
    const corners = [
      { cx: w - cr, cy: cr, a0: -Math.PI / 2, a1: 0 },
      { cx: w - cr, cy: h - cr, a0: 0, a1: Math.PI / 2 },
      { cx: cr, cy: h - cr, a0: Math.PI / 2, a1: Math.PI },
      { cx: cr, cy: cr, a0: Math.PI, a1: (3 * Math.PI) / 2 },
    ];
    for (const c of corners) {
      for (let i = 0; i <= qSegs; i++) {
        const a = c.a0 + ((c.a1 - c.a0) * i) / qSegs;
        pts.push(transform(c.cx + cr * Math.cos(a), c.cy + cr * Math.sin(a)));
      }
    }
  }

  return pts;
}

export function computeBBox(polylines: Vec2[][]): BBox2D {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const poly of polylines) {
    for (const p of poly) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }

  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 100, maxY: 100, width: 100, height: 100 };
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}
