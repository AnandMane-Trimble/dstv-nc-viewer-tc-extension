import * as THREE from 'three';
import {
  extractEdgeBevel,
  getActiveContourPoints,
  getFaceExternalContours,
  getPlateThickness,
  hasAnyBevel,
  sampleContourToPolyline,
  sampleSlotHolePolyline,
  Vec2,
} from './geometry';
import { DstvContour, DstvFace, DstvFile, DstvHole } from './types';

function signedArea(pts: Vec2[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

function cleanPolyline(pts: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-3) {
      out.push(p);
    }
  }
  if (out.length > 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-3) {
      out.pop();
    }
  }
  return out;
}

function pointInPolygon(pt: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x,
      yi = poly[i].y;
    const xj = poly[j].x,
      yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function buildHolePath(
  hole: DstvHole,
  mapPoint: (x: number, y: number) => Vec2
): THREE.Path | null {
  if (hole.holeType === 'mark') return null;
  if (hole.diameter <= 0.1) return null;

  const path = new THREE.Path();
  if (hole.isSlot && (hole.slotWidth > 0.1 || hole.slotHeight > 0.1)) {
    const rawPts = sampleSlotHolePolyline(hole, 16).map((p) => mapPoint(p.x, p.y));
    const pts = cleanPolyline(rawPts);
    if (pts.length < 3) return null;
    if (signedArea(pts) > 0) pts.reverse();
    path.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) path.lineTo(pts[i].x, pts[i].y);
    path.closePath();
    return path;
  }

  const r = hole.diameter / 2;
  const segs = 20;
  const rawPts: Vec2[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    rawPts.push(mapPoint(hole.x + r * Math.cos(a), hole.y + r * Math.sin(a)));
  }
  if (signedArea(rawPts) > 0) rawPts.reverse();
  path.moveTo(rawPts[0].x, rawPts[0].y);
  for (let i = 1; i < rawPts.length; i++) path.lineTo(rawPts[i].x, rawPts[i].y);
  path.closePath();
  return path;
}

/**
 * Exact 3D half-space planar clip of a closed triangle mesh with watertight cap triangulation.
 * Keeps the half-space where `plane.distanceToPoint(p) >= 0`.
 */
function clipGeometryByPlane(
  sourceGeom: THREE.BufferGeometry,
  plane: THREE.Plane
): THREE.BufferGeometry {
  const nonIndexed = sourceGeom.index ? sourceGeom.toNonIndexed() : sourceGeom;
  const posAttr = nonIndexed.attributes.position;
  const outPositions: number[] = [];
  const cutSegments: [THREE.Vector3, THREE.Vector3][] = [];

  const EPS = 1e-5;
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    const e1 = new THREE.Vector3().subVectors(b, a);
    const e2 = new THREE.Vector3().subVectors(c, a);
    if (e1.cross(e2).lengthSq() < 1e-10) return;
    outPositions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };

  const lerpPt = (a: THREE.Vector3, b: THREE.Vector3, da: number, db: number) => {
    const t = da / (da - db);
    return new THREE.Vector3().lerpVectors(a, b, Math.min(Math.max(t, 0), 1));
  };

  for (let i = 0; i < posAttr.count; i += 3) {
    const v0 = new THREE.Vector3(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
    const v1 = new THREE.Vector3(posAttr.getX(i + 1), posAttr.getY(i + 1), posAttr.getZ(i + 1));
    const v2 = new THREE.Vector3(posAttr.getX(i + 2), posAttr.getY(i + 2), posAttr.getZ(i + 2));

    const d0 = plane.distanceToPoint(v0);
    const d1 = plane.distanceToPoint(v1);
    const d2 = plane.distanceToPoint(v2);

    const in0 = d0 >= -EPS;
    const in1 = d1 >= -EPS;
    const in2 = d2 >= -EPS;
    const count = (in0 ? 1 : 0) + (in1 ? 1 : 0) + (in2 ? 1 : 0);

    if (count === 3) {
      pushTri(v0, v1, v2);
    } else if (count === 1) {
      // Rotate so a is inside, b and c are outside
      let a = v0,
        b = v1,
        c = v2,
        da = d0,
        db = d1,
        dc = d2;
      if (in1) {
        a = v1;
        b = v2;
        c = v0;
        da = d1;
        db = d2;
        dc = d0;
      } else if (in2) {
        a = v2;
        b = v0;
        c = v1;
        da = d2;
        db = d0;
        dc = d1;
      }
      const pab = lerpPt(a, b, da, db);
      const pac = lerpPt(a, c, da, dc);
      pushTri(a, pab, pac);
      if (pab.distanceToSquared(pac) > 1e-8) {
        cutSegments.push([pab, pac]);
      }
    } else if (count === 2) {
      // Rotate so a and b are inside, c is outside
      let a = v0,
        b = v1,
        c = v2,
        da = d0,
        db = d1,
        dc = d2;
      if (!in0) {
        a = v1;
        b = v2;
        c = v0;
        da = d1;
        db = d2;
        dc = d0;
      } else if (!in1) {
        a = v2;
        b = v0;
        c = v1;
        da = d2;
        db = d0;
        dc = d1;
      }
      const pbc = lerpPt(b, c, db, dc);
      const pac = lerpPt(a, c, da, dc);
      pushTri(a, b, pbc);
      pushTri(a, pbc, pac);
      if (pbc.distanceToSquared(pac) > 1e-8) {
        cutSegments.push([pbc, pac]);
      }
    }
  }

  if (nonIndexed !== sourceGeom) nonIndexed.dispose();

  // Triangulate the cut cap on the plane
  if (cutSegments.length >= 3) {
    // Outward normal of the newly cut bevel face is -plane.normal
    const capNormal = plane.normal.clone().negate().normalize();
    const refAxis =
      Math.abs(capNormal.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    const uAxis = new THREE.Vector3().crossVectors(refAxis, capNormal).normalize();
    const vAxis = new THREE.Vector3().crossVectors(capNormal, uAxis).normalize();
    const origin = cutSegments[0][0].clone();

    // Chain segments into closed loops
    const used = new Array<boolean>(cutSegments.length).fill(false);
    const loops3D: THREE.Vector3[][] = [];
    const SNAP_SQ = 1e-2 * 1e-2; // 0.01 mm snap tolerance

    for (let startIdx = 0; startIdx < cutSegments.length; startIdx++) {
      if (used[startIdx]) continue;
      used[startIdx] = true;
      const loop: THREE.Vector3[] = [cutSegments[startIdx][0], cutSegments[startIdx][1]];

      let extended = true;
      while (extended) {
        extended = false;
        const tail = loop[loop.length - 1];
        if (loop.length >= 3 && tail.distanceToSquared(loop[0]) < SNAP_SQ) {
          break;
        }
        let bestIdx = -1;
        let bestDistSq = SNAP_SQ;
        let flip = false;

        for (let j = 0; j < cutSegments.length; j++) {
          if (used[j]) continue;
          const dStart = tail.distanceToSquared(cutSegments[j][0]);
          if (dStart < bestDistSq) {
            bestDistSq = dStart;
            bestIdx = j;
            flip = false;
          }
          const dEnd = tail.distanceToSquared(cutSegments[j][1]);
          if (dEnd < bestDistSq) {
            bestDistSq = dEnd;
            bestIdx = j;
            flip = true;
          }
        }

        if (bestIdx !== -1) {
          used[bestIdx] = true;
          loop.push(flip ? cutSegments[bestIdx][0] : cutSegments[bestIdx][1]);
          extended = true;
        }
      }

      // Remove duplicate closing point
      if (loop.length >= 3 && loop[loop.length - 1].distanceToSquared(loop[0]) < SNAP_SQ) {
        loop.pop();
      }
      if (loop.length >= 3) {
        loops3D.push(loop);
      }
    }

    // Project loops to 2D on the cut plane
    const loops2D = loops3D.map((loop) =>
      loop.map((p) => {
        const rel = new THREE.Vector3().subVectors(p, origin);
        return new THREE.Vector2(rel.dot(uAxis), rel.dot(vAxis));
      })
    );

    const loopAreas = loops2D.map((l) => Math.abs(signedArea(l)));
    // Sort largest area first so outer loops come before any inner hole loops
    const order = loops2D.map((_, idx) => idx).sort((a, b) => loopAreas[b] - loopAreas[a]);
    const assigned = new Array<boolean>(loops2D.length).fill(false);

    for (const outerIdx of order) {
      if (assigned[outerIdx]) continue;
      assigned[outerIdx] = true;

      const outer2D = loops2D[outerIdx].slice();
      const outer3D = loops3D[outerIdx].slice();
      if (signedArea(outer2D) < 0) {
        outer2D.reverse();
        outer3D.reverse();
      }

      const holes2D: THREE.Vector2[][] = [];
      const holes3D: THREE.Vector3[][] = [];

      for (const candIdx of order) {
        if (assigned[candIdx]) continue;
        if (pointInPolygon(loops2D[candIdx][0], outer2D)) {
          assigned[candIdx] = true;
          const h2 = loops2D[candIdx].slice();
          const h3 = loops3D[candIdx].slice();
          if (signedArea(h2) > 0) {
            h2.reverse();
            h3.reverse();
          }
          holes2D.push(h2);
          holes3D.push(h3);
        }
      }

      const allPts3D = [...outer3D, ...holes3D.flat()];
      const faces = THREE.ShapeUtils.triangulateShape(outer2D, holes2D);
      for (const [i0, i1, i2] of faces) {
        const p0 = allPts3D[i0];
        const p1 = allPts3D[i1];
        const p2 = allPts3D[i2];
        if (p0 && p1 && p2) {
          pushTri(p0, p1, p2);
        }
      }
    }
  }

  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(outPositions, 3));
  result.computeVertexNormals();
  return result;
}

/**
 * Compute DSTV weld-prep / chamfer 3D clipping planes for a contour (DSTV 7th Ed. p.14).
 * Each plane keeps `plane.distanceToPoint(p) >= 0`.
 */
function buildBevelClipPlanes(
  contour: DstvContour,
  thickness: number,
  mapPoint: (x: number, y: number) => Vec2
): THREE.Plane[] {
  const active = getActiveContourPoints(contour.points);
  if (active.length < 3) return [];

  // Determine winding sign of the mapped contour so inward normal is always correct
  const mappedAll = sampleContourToPolyline(contour.points, 8).map((p) => mapPoint(p.x, p.y));
  const windingSign = signedArea(mappedAll) >= 0 ? 1 : -1;

  const planes: THREE.Plane[] = [];

  for (let i = 0; i < active.length - 1; i++) {
    const p1Raw = active[i];
    const p2Raw = active[i + 1];
    const b = extractEdgeBevel(p1Raw);
    if (b.topAngle <= 0.05 && b.botAngle <= 0.05) continue;

    const a = mapPoint(p1Raw.x, p1Raw.y);
    const c = mapPoint(p2Raw.x, p2Raw.y);
    const dx = c.x - a.x;
    const dy = c.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) continue;

    // Inward 2D unit normal pointing into the material
    const nx = (-dy / len) * windingSign;
    const ny = (dx / len) * windingSign;

    // +Phi: top (+Z) bevel from z = t down to z = Y (root face from z=0 to Y)
    // Keep: (x - a.x)*nx + (y - a.y)*ny - (z - zRoot)*tan(Phi) >= 0
    if (b.topAngle > 0.05) {
      const zRoot = Math.min(Math.max(b.topRootY, 0), thickness);
      const tanPhi = Math.tan((b.topAngle * Math.PI) / 180);
      const normal = new THREE.Vector3(nx, ny, -tanPhi).normalize();
      const ptOnPlane = new THREE.Vector3(a.x, a.y, zRoot);
      planes.push(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, ptOnPlane));
    }

    // -Phi: bottom (-Z) bevel from z = 0 up to z = Y
    // Keep: (x - a.x)*nx + (y - a.y)*ny - (zEnd - z)*tan(|Phi|) >= 0
    //     = (x - a.x)*nx + (y - a.y)*ny + (z - zEnd)*tan(|Phi|) >= 0
    if (b.botAngle > 0.05) {
      const zEnd = Math.min(Math.max(b.botHeightY > 0 ? b.botHeightY : thickness, 0), thickness);
      const tanPhi = Math.tan((b.botAngle * Math.PI) / 180);
      const normal = new THREE.Vector3(nx, ny, tanPhi).normalize();
      const ptOnPlane = new THREE.Vector3(a.x, a.y, zEnd);
      planes.push(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, ptOnPlane));
    }
  }

  return planes;
}

function extrudeFaceContours(
  contours: DstvContour[],
  internalContours: DstvContour[],
  holes: DstvHole[],
  thickness: number,
  mapPoint: (x: number, y: number) => Vec2
): THREE.BufferGeometry[] {
  const geometries: THREE.BufferGeometry[] = [];
  const t = Math.max(thickness, 0.5);

  for (const contour of contours) {
    const sampled = cleanPolyline(
      sampleContourToPolyline(contour.points, 16).map((p) => mapPoint(p.x, p.y))
    );
    if (sampled.length < 3) continue;

    if (signedArea(sampled) < 0) sampled.reverse();

    const shape = new THREE.Shape();
    shape.moveTo(sampled[0].x, sampled[0].y);
    for (let i = 1; i < sampled.length; i++) {
      shape.lineTo(sampled[i].x, sampled[i].y);
    }
    shape.closePath();

    for (const ik of internalContours) {
      const ikPts = cleanPolyline(
        sampleContourToPolyline(ik.points, 12).map((p) => mapPoint(p.x, p.y))
      );
      if (ikPts.length < 3) continue;
      if (!pointInPolygon(ikPts[0], sampled)) continue;
      if (signedArea(ikPts) > 0) ikPts.reverse();
      const holePath = new THREE.Path();
      holePath.moveTo(ikPts[0].x, ikPts[0].y);
      for (let i = 1; i < ikPts.length; i++) holePath.lineTo(ikPts[i].x, ikPts[i].y);
      holePath.closePath();
      shape.holes.push(holePath);
    }

    for (const hole of holes) {
      const center = mapPoint(hole.x, hole.y);
      if (!pointInPolygon(center, sampled)) continue;
      const holePath = buildHolePath(hole, mapPoint);
      if (holePath) shape.holes.push(holePath);
    }

    let geom: THREE.BufferGeometry = new THREE.ExtrudeGeometry(shape, {
      depth: t,
      bevelEnabled: false,
      curveSegments: 16,
    });

    // Apply exact 3D planar bevel/chamfer cuts if any AK edge specifies Phi/Y weld preparation
    if (hasAnyBevel(contour.points)) {
      const planes = buildBevelClipPlanes(contour, t, mapPoint);
      for (const plane of planes) {
        const clipped = clipGeometryByPlane(geom, plane);
        geom.dispose();
        geom = clipped;
      }
    }

    geometries.push(geom);
  }

  return geometries;
}

interface FaceFrame {
  origin: THREE.Vector3;
  uAxis: THREE.Vector3;
  vAxis: THREE.Vector3;
  normal: THREE.Vector3;
}

function getFaceSurfaceFrame(file: DstvFile, face: DstvFace, eps = 0.35): FaceFrame {
  const h = file.header;
  const code = h.codeProfile;
  const H = h.profileHeight || 100;
  const B = h.flangeWidth || 100;
  const tw = h.webThickness || 8;
  const tPlate = getPlateThickness(file);

  if (face === 'o') {
    const zStart = code === 'B' ? -tPlate / 2 : -B / 2;
    return {
      origin: new THREE.Vector3(0, H + eps, zStart),
      uAxis: new THREE.Vector3(1, 0, 0),
      vAxis: new THREE.Vector3(0, 0, 1),
      normal: new THREE.Vector3(0, 1, 0),
    };
  }

  if (face === 'u') {
    const zStart = code === 'B' ? -tPlate / 2 : -B / 2;
    return {
      origin: new THREE.Vector3(0, -eps, zStart),
      uAxis: new THREE.Vector3(1, 0, 0),
      vAxis: new THREE.Vector3(0, 0, 1),
      normal: new THREE.Vector3(0, -1, 0),
    };
  }

  let zFront = tw / 2;
  let zBack = -tw / 2;
  if (code === 'B') {
    zFront = tPlate / 2;
    zBack = -tPlate / 2;
  } else if (code === 'M') {
    zFront = B / 2;
    zBack = -B / 2;
  } else if (code === 'U' || code === 'C' || code === 'L') {
    zFront = -B / 2 + tw;
    zBack = -B / 2;
  }

  if (face === 'v') {
    return {
      origin: new THREE.Vector3(0, 0, zFront + eps),
      uAxis: new THREE.Vector3(1, 0, 0),
      vAxis: new THREE.Vector3(0, 1, 0),
      normal: new THREE.Vector3(0, 0, 1),
    };
  }

  return {
    origin: new THREE.Vector3(0, 0, zBack - eps),
    uAxis: new THREE.Vector3(1, 0, 0),
    vAxis: new THREE.Vector3(0, 1, 0),
    normal: new THREE.Vector3(0, 0, -1),
  };
}

function mapFace2DTo3D(frame: FaceFrame, x: number, y: number): THREE.Vector3 {
  return frame.origin
    .clone()
    .addScaledVector(frame.uAxis, x)
    .addScaledVector(frame.vAxis, y);
}

function build3DScribingGroup(file: DstvFile): THREE.Group {
  const group = new THREE.Group();
  group.name = 'scribing';

  const puLineMat = new THREE.LineBasicMaterial({ color: '#d97706' });
  const koLineMat = new THREE.LineBasicMaterial({ color: '#c026d3' });
  const puFillMat = new THREE.MeshBasicMaterial({
    color: '#f59e0b',
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const koFillMat = new THREE.MeshBasicMaterial({
    color: '#d946ef',
    transparent: true,
    opacity: 0.34,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  for (const mark of file.markings) {
    const pts2D = sampleContourToPolyline(mark.points, 12);
    if (pts2D.length < 2) continue;

    const frame = getFaceSurfaceFrame(file, mark.face, 0.45);
    const pts3D = pts2D.map((p) => mapFace2DTo3D(frame, p.x, p.y));

    const lineGeom = new THREE.BufferGeometry().setFromPoints(pts3D);
    const line = new THREE.Line(lineGeom, mark.type === 'PU' ? puLineMat : koLineMat);
    group.add(line);

    const cleaned = cleanPolyline(pts2D);
    if (cleaned.length >= 3) {
      const shape = new THREE.Shape();
      shape.moveTo(cleaned[0].x, cleaned[0].y);
      for (let i = 1; i < cleaned.length; i++) shape.lineTo(cleaned[i].x, cleaned[i].y);
      shape.closePath();

      const shapeGeom = new THREE.ShapeGeometry(shape);
      const posAttr = shapeGeom.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const sx = posAttr.getX(i);
        const sy = posAttr.getY(i);
        const p3 = mapFace2DTo3D(frame, sx, sy);
        posAttr.setXYZ(i, p3.x, p3.y, p3.z);
      }
      posAttr.needsUpdate = true;
      shapeGeom.computeVertexNormals();
      const mesh = new THREE.Mesh(shapeGeom, mark.type === 'PU' ? puFillMat : koFillMat);
      group.add(mesh);
    }
  }

  const markSize = Math.max(Math.min((file.header.profileHeight || 100) * 0.04, 14), 5);
  for (const hole of file.holes) {
    if (hole.holeType !== 'mark') continue;
    const frame = getFaceSurfaceFrame(file, hole.face, 0.5);
    const p1 = mapFace2DTo3D(frame, hole.x - markSize, hole.y - markSize);
    const p2 = mapFace2DTo3D(frame, hole.x + markSize, hole.y + markSize);
    const p3 = mapFace2DTo3D(frame, hole.x - markSize, hole.y + markSize);
    const p4 = mapFace2DTo3D(frame, hole.x + markSize, hole.y - markSize);

    const crossGeom = new THREE.BufferGeometry().setFromPoints([p1, p2, p3, p4]);
    const cross = new THREE.LineSegments(crossGeom, puLineMat);
    group.add(cross);
  }

  return group;
}

function build3DHardstampGroup(file: DstvFile): THREE.Group {
  const group = new THREE.Group();
  group.name = 'hardstamps';

  if (typeof document === 'undefined') return group;

  for (const si of file.numerations) {
    const text = si.text.trim();
    if (!text) continue;

    const canvas = document.createElement('canvas');
    const fontSizePx = 64;
    const padX = 18;
    const padY = 12;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.font = `700 ${fontSizePx}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    const metrics = ctx.measureText(text);
    const textW = Math.max(Math.ceil(metrics.width), 32);
    canvas.width = textW + padX * 2;
    canvas.height = fontSizePx + padY * 2;

    ctx.font = `700 ${fontSizePx}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);
    ctx.fillStyle = '#15803d';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, padX, canvas.height / 2);

    const texture = new THREE.CanvasTexture(canvas);
    texture.anisotropy = 4;
    texture.needsUpdate = true;

    const worldH = Math.max(si.height * 1.4, 12);
    const worldW = worldH * (canvas.width / canvas.height);

    const planeGeom = new THREE.PlaneGeometry(worldW, worldH);
    planeGeom.translate(worldW / 2, worldH / 2, 0);

    const mat = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const mesh = new THREE.Mesh(planeGeom, mat);
    const frame = getFaceSurfaceFrame(file, si.face, 0.6);
    const anchor = mapFace2DTo3D(frame, si.x, si.y);

    const u = frame.uAxis.clone().normalize();
    const n = frame.normal.clone().normalize();
    const v = new THREE.Vector3().crossVectors(n, u).normalize();

    const basis = new THREE.Matrix4().makeBasis(u, v, n);
    mesh.quaternion.setFromRotationMatrix(basis);

    if (Math.abs(si.angle) > 1e-4) {
      const rotQ = new THREE.Quaternion().setFromAxisAngle(n, (si.angle * Math.PI) / 180);
      mesh.quaternion.premultiply(rotQ);
    }

    mesh.position.copy(anchor);
    group.add(mesh);
  }

  return group;
}

export interface Built3DModel {
  group: THREE.Group;
  scribingGroup: THREE.Group;
  hardstampGroup: THREE.Group;
  size: THREE.Vector3;
  center: THREE.Vector3;
}

export function buildDstv3DModel(
  file: DstvFile,
  material: THREE.Material,
  edgeMaterial: THREE.LineBasicMaterial
): Built3DModel {
  const group = new THREE.Group();
  const h = file.header;
  const code = h.codeProfile;

  const H = h.profileHeight || 100;
  const B = h.flangeWidth || 100;
  const tf = h.flangeThickness || 10;
  const tw = h.webThickness || 8;
  const L = h.length || 1000;

  const addGeoms = (
    geoms: THREE.BufferGeometry[],
    transform?: (g: THREE.BufferGeometry) => void
  ) => {
    for (const g of geoms) {
      if (transform) transform(g);
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);

      const edges = new THREE.EdgesGeometry(g, 15);
      const line = new THREE.LineSegments(edges, edgeMaterial);
      group.add(line);
    }
  };

  const holesFor = (...faces: DstvFace[]) =>
    file.holes.filter((bo) => faces.includes(bo.face));
  const ikFor = (...faces: DstvFace[]) =>
    file.internalContours.filter((ik) => faces.includes(ik.face));

  const identityMap = (x: number, y: number): Vec2 => ({ x, y });
  const flangeMap = (x: number, q: number): Vec2 => ({ x, y: B / 2 - q });

  if (code === 'B') {
    const t = getPlateThickness(file);
    const vContours = getFaceExternalContours(file, 'v');
    const geoms = extrudeFaceContours(
      vContours,
      ikFor('v', 'h'),
      holesFor('v', 'h'),
      t,
      identityMap
    );
    addGeoms(geoms, (g) => g.translate(0, 0, -t / 2));
  } else if (code === 'I') {
    const vGeoms = extrudeFaceContours(
      getFaceExternalContours(file, 'v'),
      ikFor('v', 'h'),
      holesFor('v', 'h'),
      tw,
      identityMap
    );
    addGeoms(vGeoms, (g) => g.translate(0, 0, -tw / 2));

    const oGeoms = extrudeFaceContours(
      getFaceExternalContours(file, 'o'),
      ikFor('o'),
      holesFor('o'),
      tf,
      flangeMap
    );
    addGeoms(oGeoms, (g) => {
      g.rotateX(-Math.PI / 2);
      g.translate(0, H - tf, 0);
    });

    const uGeoms = extrudeFaceContours(
      getFaceExternalContours(file, 'u'),
      ikFor('u'),
      holesFor('u'),
      tf,
      flangeMap
    );
    addGeoms(uGeoms, (g) => {
      g.rotateX(-Math.PI / 2);
    });
  } else if (code === 'U' || code === 'C') {
    const vGeoms = extrudeFaceContours(
      getFaceExternalContours(file, 'v'),
      ikFor('v', 'h'),
      holesFor('v', 'h'),
      tw,
      identityMap
    );
    addGeoms(vGeoms, (g) => g.translate(0, 0, -B / 2));

    const oGeoms = extrudeFaceContours(
      getFaceExternalContours(file, 'o'),
      ikFor('o'),
      holesFor('o'),
      tf,
      flangeMap
    );
    addGeoms(oGeoms, (g) => {
      g.rotateX(-Math.PI / 2);
      g.translate(0, H - tf, 0);
    });

    const uGeoms = extrudeFaceContours(
      getFaceExternalContours(file, 'u'),
      ikFor('u'),
      holesFor('u'),
      tf,
      flangeMap
    );
    addGeoms(uGeoms, (g) => {
      g.rotateX(-Math.PI / 2);
    });
  } else if (code === 'L') {
    const vGeoms = extrudeFaceContours(
      getFaceExternalContours(file, 'v'),
      ikFor('v', 'h'),
      holesFor('v', 'h'),
      tw,
      identityMap
    );
    addGeoms(vGeoms, (g) => g.translate(0, 0, -B / 2));

    const uGeoms = extrudeFaceContours(
      getFaceExternalContours(file, 'u'),
      ikFor('u'),
      holesFor('u'),
      tf || tw,
      flangeMap
    );
    addGeoms(uGeoms, (g) => {
      g.rotateX(-Math.PI / 2);
    });
  } else if (code === 'T') {
    const vGeoms = extrudeFaceContours(
      getFaceExternalContours(file, 'v'),
      ikFor('v', 'h'),
      holesFor('v', 'h'),
      tw,
      identityMap
    );
    addGeoms(vGeoms, (g) => g.translate(0, 0, -tw / 2));

    const uGeoms = extrudeFaceContours(
      getFaceExternalContours(file, 'u'),
      ikFor('u'),
      holesFor('u'),
      tf,
      flangeMap
    );
    addGeoms(uGeoms, (g) => {
      g.rotateX(-Math.PI / 2);
    });
  } else if (code === 'M') {
    const vContours = getFaceExternalContours(file, 'v');
    const hContours =
      file.externalContours.filter((c) => c.face === 'h').length > 0
        ? getFaceExternalContours(file, 'h')
        : vContours;

    const vGeoms = extrudeFaceContours(vContours, ikFor('v'), holesFor('v'), tw, identityMap);
    addGeoms(vGeoms, (g) => g.translate(0, 0, B / 2 - tw));

    const hGeoms = extrudeFaceContours(hContours, ikFor('h'), holesFor('h'), tw, identityMap);
    addGeoms(hGeoms, (g) => g.translate(0, 0, -B / 2));

    const oGeoms = extrudeFaceContours(
      getFaceExternalContours(file, 'o'),
      ikFor('o'),
      holesFor('o'),
      tf || tw,
      flangeMap
    );
    addGeoms(oGeoms, (g) => {
      g.rotateX(-Math.PI / 2);
      g.translate(0, H - (tf || tw), 0);
    });

    const uGeoms = extrudeFaceContours(
      getFaceExternalContours(file, 'u'),
      ikFor('u'),
      holesFor('u'),
      tf || tw,
      flangeMap
    );
    addGeoms(uGeoms, (g) => {
      g.rotateX(-Math.PI / 2);
    });
  } else if (code === 'RO' || code === 'RU') {
    const outerR = H / 2;
    const shape = new THREE.Shape();
    shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
    if (code === 'RO' && tw > 0 && tw < outerR) {
      const inner = new THREE.Path();
      inner.absarc(0, 0, outerR - tw, 0, Math.PI * 2, true);
      shape.holes.push(inner);
    }
    const geom = new THREE.ExtrudeGeometry(shape, {
      depth: L,
      bevelEnabled: false,
      curveSegments: 32,
    });
    addGeoms([geom], (g) => {
      g.rotateY(Math.PI / 2);
      g.translate(0, outerR, 0);
    });
  } else if (code === 'SO' && file.profileSections.length > 0) {
    const ext = file.profileSections.find((s) => s.isExternal);
    if (ext && ext.points.length >= 3) {
      const shape = new THREE.Shape();
      shape.moveTo(ext.points[0].y, ext.points[0].z);
      for (let i = 1; i < ext.points.length; i++) {
        shape.lineTo(ext.points[i].y, ext.points[i].z);
      }
      shape.closePath();
      for (const sec of file.profileSections) {
        if (sec.isExternal || sec.points.length < 3) continue;
        const hole = new THREE.Path();
        hole.moveTo(sec.points[0].y, sec.points[0].z);
        for (let i = 1; i < sec.points.length; i++) {
          hole.lineTo(sec.points[i].y, sec.points[i].z);
        }
        hole.closePath();
        shape.holes.push(hole);
      }
      const geom = new THREE.ExtrudeGeometry(shape, {
        depth: L,
        bevelEnabled: false,
      });
      addGeoms([geom], (g) => {
        g.rotateY(Math.PI / 2);
      });
    }
  } else {
    const t = getPlateThickness(file);
    const vGeoms = extrudeFaceContours(
      getFaceExternalContours(file, 'v'),
      ikFor('v'),
      holesFor('v'),
      t,
      identityMap
    );
    addGeoms(vGeoms, (g) => g.translate(0, 0, -t / 2));
  }

  const box = new THREE.Box3().setFromObject(group);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  if (!box.isEmpty()) {
    box.getSize(size);
    box.getCenter(center);
  } else {
    size.set(L, H, B);
    center.set(L / 2, H / 2, 0);
  }

  const scribingGroup = build3DScribingGroup(file);
  const hardstampGroup = build3DHardstampGroup(file);
  group.add(scribingGroup);
  group.add(hardstampGroup);

  return { group, scribingGroup, hardstampGroup, size, center };
}
