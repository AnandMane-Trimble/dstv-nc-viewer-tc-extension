import { DstvFace, DstvFile } from './types';
import {
  computeDstvArc,
  getActiveContourPoints,
  getFaceExternalContours,
  Vec2,
} from './geometry';

export type MeasureTool =
  | 'select'
  | 'horizontal'
  | 'vertical'
  | 'aligned'
  | 'angle'
  | 'radius';

export type SnapKind = 'endpoint' | 'midpoint' | 'center' | 'quadrant';

export interface SnapPoint {
  x: number;
  y: number;
  kind: SnapKind;
}

export interface ArcTarget {
  cx: number;
  cy: number;
  r: number;
  startAngle: number;
  deltaAngle: number;
  isFullCircle: boolean;
}

export interface LinearDimension {
  id: string;
  face: DstvFace;
  kind: 'horizontal' | 'vertical' | 'aligned';
  p1: Vec2;
  p2: Vec2;
  /** Point determining the offset position of the dimension line */
  offsetPt: Vec2;
}

export interface AngleDimension {
  id: string;
  face: DstvFace;
  kind: 'angle';
  vertex: Vec2;
  p1: Vec2;
  p2: Vec2;
  /** Radius of the angle arc from vertex */
  arcRadius: number;
}

export interface RadiusDimension {
  id: string;
  face: DstvFace;
  kind: 'radius';
  center: Vec2;
  radius: number;
  /** Point on the arc/circle where the radial arrow touches */
  arcPoint: Vec2;
  /** Label/leader end position */
  labelPoint: Vec2;
}

export type UserDimension = LinearDimension | AngleDimension | RadiusDimension;

/**
 * Extract all 2D CAD snap points (endpoints, midpoints, arc centers, hole centers & quadrants)
 * and arc/circle targets for a given DSTV face.
 */
export function extractFaceSnapsAndArcs(
  file: DstvFile,
  face: DstvFace
): { snaps: SnapPoint[]; arcs: ArcTarget[] } {
  const snaps: SnapPoint[] = [];
  const arcs: ArcTarget[] = [];

  const extContours = getFaceExternalContours(file, face);
  const intContours = file.internalContours.filter((c) => c.face === face);
  const markings = file.markings.filter((m) => m.face === face);
  const holes = file.holes.filter((h) => h.face === face);

  const addSnap = (x: number, y: number, kind: SnapKind) => {
    // Avoid near-duplicates of the same point
    for (const s of snaps) {
      if (Math.hypot(s.x - x, s.y - y) < 0.05) {
        // Prefer endpoint/center over midpoint
        if ((kind === 'endpoint' || kind === 'center') && s.kind === 'midpoint') {
          s.kind = kind;
        }
        return;
      }
    }
    snaps.push({ x, y, kind });
  };

  // Origin Np
  addSnap(0, 0, 'endpoint');

  const processContours = (list: typeof extContours) => {
    for (const c of list) {
      const pts = getActiveContourPoints(c.points);
      for (let i = 0; i < pts.length; i++) {
        addSnap(pts[i].x, pts[i].y, 'endpoint');
        if (i < pts.length - 1) {
          const p1 = pts[i];
          const p2 = pts[i + 1];
          const arc = computeDstvArc(p1, p2, p1.radius);
          if (arc) {
            addSnap(arc.cx, arc.cy, 'center');
            // Arc midpoint
            const midA = arc.startAngle + arc.deltaAngle / 2;
            addSnap(
              arc.cx + arc.r * Math.cos(midA),
              arc.cy + arc.r * Math.sin(midA),
              'midpoint'
            );
            arcs.push({
              cx: arc.cx,
              cy: arc.cy,
              r: arc.r,
              startAngle: arc.startAngle,
              deltaAngle: arc.deltaAngle,
              isFullCircle: false,
            });
          } else if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 1e-2) {
            addSnap((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, 'midpoint');
          }
        }
      }
    }
  };

  processContours(extContours);
  processContours(intContours);
  processContours(markings);

  for (const h of holes) {
    addSnap(h.x, h.y, 'center');
    if (h.diameter > 0.1 && h.holeType !== 'mark') {
      const r = h.diameter / 2;
      addSnap(h.x + r, h.y, 'quadrant');
      addSnap(h.x - r, h.y, 'quadrant');
      addSnap(h.x, h.y + r, 'quadrant');
      addSnap(h.x, h.y - r, 'quadrant');
      arcs.push({
        cx: h.x,
        cy: h.y,
        r,
        startAngle: 0,
        deltaAngle: Math.PI * 2,
        isFullCircle: true,
      });
    }
  }

  return { snaps, arcs };
}

/**
 * Find the nearest snap point within `maxWorldDist`.
 */
export function findNearestSnap(
  pt: Vec2,
  snaps: SnapPoint[],
  maxWorldDist: number
): SnapPoint | null {
  let best: SnapPoint | null = null;
  let bestDist = maxWorldDist;
  for (const s of snaps) {
    const d = Math.hypot(s.x - pt.x, s.y - pt.y);
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  return best;
}

/**
 * Check if an angle `a` lies on an arc `(startAngle, deltaAngle)`.
 */
function isAngleOnArc(angle: number, startAngle: number, deltaAngle: number): boolean {
  const twoPi = Math.PI * 2;
  if (Math.abs(deltaAngle) >= twoPi - 1e-4) return true;
  if (deltaAngle > 0) {
    let diff = (angle - startAngle) % twoPi;
    if (diff < 0) diff += twoPi;
    return diff <= deltaAngle + 0.08;
  } else {
    let diff = (startAngle - angle) % twoPi;
    if (diff < 0) diff += twoPi;
    return diff <= -deltaAngle + 0.08;
  }
}

/**
 * Find the nearest arc or hole circle edge within `maxWorldDist` of cursor `pt`.
 */
export function findNearestArc(
  pt: Vec2,
  arcs: ArcTarget[],
  maxWorldDist: number
): { arc: ArcTarget; arcPoint: Vec2 } | null {
  let bestArc: ArcTarget | null = null;
  let bestPt: Vec2 | null = null;
  let bestErr = maxWorldDist;

  for (const arc of arcs) {
    const dx = pt.x - arc.cx;
    const dy = pt.y - arc.cy;
    const distToCenter = Math.hypot(dx, dy);
    const radialErr = Math.abs(distToCenter - arc.r);
    if (radialErr > bestErr) continue;

    const ang = Math.atan2(dy, dx);
    if (!arc.isFullCircle && !isAngleOnArc(ang, arc.startAngle, arc.deltaAngle)) {
      continue;
    }

    bestErr = radialErr;
    bestArc = arc;
    bestPt = {
      x: arc.cx + arc.r * Math.cos(ang),
      y: arc.cy + arc.r * Math.sin(ang),
    };
  }

  return bestArc && bestPt ? { arc: bestArc, arcPoint: bestPt } : null;
}

/**
 * Compute angle sweep (always the smaller interior angle 0..180 deg) between two rays from vertex.
 */
export function computeInteriorAngle(vertex: Vec2, p1: Vec2, p2: Vec2): {
  a1: number;
  a2: number;
  sweep: number; // signed radians in [-PI, PI]
  degrees: number;
} {
  const a1 = Math.atan2(p1.y - vertex.y, p1.x - vertex.x);
  const a2 = Math.atan2(p2.y - vertex.y, p2.x - vertex.x);
  let sweep = a2 - a1;
  while (sweep > Math.PI) sweep -= Math.PI * 2;
  while (sweep < -Math.PI) sweep += Math.PI * 2;
  return {
    a1,
    a2,
    sweep,
    degrees: (Math.abs(sweep) * 180) / Math.PI,
  };
}
