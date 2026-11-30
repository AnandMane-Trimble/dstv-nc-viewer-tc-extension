import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { DstvFace, DstvFile, DstvHole } from '../dstv/types';
import {
  computeBBox,
  contourToSvgPath,
  extractEdgeBevel,
  getActiveContourPoints,
  getFaceExternalContours,
  getPlateThickness,
  sampleContourToPolyline,
  sampleSlotHolePolyline,
  Vec2,
} from '../dstv/geometry';
import {
  ArcTarget,
  extractFaceSnapsAndArcs,
  findNearestArc,
  findNearestSnap,
  MeasureTool,
  SnapPoint,
  UserDimension,
} from '../dstv/measurements';
import { DimensionOverlay2D } from './DimensionOverlay2D';

interface Viewport2DProps {
  file: DstvFile;
  face: DstvFace; // 'o' (Top), 'v' (Front), 'u' (Bottom), 'h' (Behind)
  title: string;
  badgeText: string;
  badgeClass: string;
  isMaximized: boolean;
  onToggleMaximize: () => void;
  showDimensions: boolean;
  showHiddenLines: boolean;
  showAnnotations: boolean;
  showScribing: boolean;
  showGrid: boolean;
  measureTool: MeasureTool;
  userDimensions: UserDimension[];
  selectedDimId: string | null;
  onAddDimension: (dim: UserDimension) => void;
  onSelectDimension: (id: string | null) => void;
}

interface ViewState {
  cx: number;
  cy: number;
  zoom: number; // SVG units per world mm (pixels / mm)
}

export const Viewport2D: React.FC<Viewport2DProps> = ({
  file,
  face,
  title,
  badgeText,
  badgeClass,
  isMaximized,
  onToggleMaximize,
  showDimensions,
  showHiddenLines,
  showAnnotations,
  showScribing,
  showGrid,
  measureTool,
  userDimensions,
  selectedDimId,
  onAddDimension,
  onSelectDimension,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 500, height: 320 });
  const [view, setView] = useState<ViewState>({ cx: 0, cy: 0, zoom: 1 });
  const [cursorWorld, setCursorWorld] = useState<{ x: number; y: number } | null>(null);
  const [activeSnap, setActiveSnap] = useState<SnapPoint | null>(null);
  const [hoveredArc, setHoveredArc] = useState<{ arc: ArcTarget; arcPoint: Vec2 } | null>(null);
  const [draftPoints, setDraftPoints] = useState<Vec2[]>([]);
  const [draftArc, setDraftArc] = useState<{ arc: ArcTarget; arcPoint: Vec2 } | null>(null);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    cx: number;
    cy: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    cx: 0,
    cy: 0,
  });

  // Reset in-progress measurement whenever tool or file changes
  useEffect(() => {
    setDraftPoints([]);
    setDraftArc(null);
    setActiveSnap(null);
    setHoveredArc(null);
  }, [measureTool, file, face]);

  // Cancel draft on Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDraftPoints([]);
        setDraftArc(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Precompute snap points & arc targets for this face
  const { snaps: faceSnaps, arcs: faceArcs } = useMemo(
    () => extractFaceSnapsAndArcs(file, face),
    [file, face]
  );

  // Collect face geometry
  const {
    extContours,
    intContours,
    faceHoles,
    faceMarkings,
    faceNumerations,
    bbox,
  } = useMemo(() => {
    const ext = getFaceExternalContours(file, face);
    const intl = file.internalContours.filter((c) => c.face === face);
    const holes = file.holes.filter((h) => h.face === face);
    const marks = file.markings.filter((m) => m.face === face);
    const nums = file.numerations.filter((n) => n.face === face);

    const polys = ext.map((c) => sampleContourToPolyline(c.points, 12));
    const bb = computeBBox(polys);

    return {
      extContours: ext,
      intContours: intl,
      faceHoles: holes,
      faceMarkings: marks,
      faceNumerations: nums,
      bbox: bb,
    };
  }, [file, face]);

  // Fit view to bounding box
  const fitToView = (w = size.width, h = size.height) => {
    if (w <= 10 || h <= 10) return;
    const padFactor = showDimensions ? 0.72 : 0.84;
    const zoomX = (w * padFactor) / Math.max(bbox.width, 1);
    const zoomY = (h * padFactor) / Math.max(bbox.height, 1);
    const zoom = Math.min(zoomX, zoomY);
    setView({
      cx: bbox.minX + bbox.width / 2,
      cy: bbox.minY + bbox.height / 2,
      zoom,
    });
  };

  // Track container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setSize({ width: w, height: h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Re-fit when file, face, or container dimensions change significantly
  useEffect(() => {
    fitToView(size.width, size.height);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, face, size.width, size.height]);

  // Coordinate conversions
  const screenToWorld = (sx: number, sy: number) => {
    const wx = view.cx + (sx - size.width / 2) / view.zoom;
    const wy = view.cy - (sy - size.height / 2) / view.zoom;
    return { x: wx, y: wy };
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const before = screenToWorld(sx, sy);

    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    const nextZoom = Math.min(Math.max(view.zoom * factor, 0.005), 200);

    const nextCx = before.x - (sx - size.width / 2) / nextZoom;
    const nextCy = before.y + (sy - size.height / 2) / nextZoom;
    setView({ cx: nextCx, cy: nextCy, zoom: nextZoom });
  };

  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    // Middle or right mouse always pans; left mouse pans in 'select' mode
    const shouldPan =
      e.button === 1 || e.button === 2 || (e.button === 0 && measureTool === 'select');
    if (shouldPan) {
      dragRef.current = {
        active: true,
        moved: false,
        startX: e.clientX,
        startY: e.clientY,
        cx: view.cx,
        cy: view.cy,
      };
      return;
    }

    if (e.button !== 0) return;

    // Left-click with an active measure tool
    const rect = e.currentTarget.getBoundingClientRect();
    const rawPt = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    const snapDist = 14 / Math.max(view.zoom, 1e-6);

    if (measureTool === 'radius') {
      if (!draftArc) {
        const hit = findNearestArc(rawPt, faceArcs, Math.max(snapDist * 1.4, 2));
        if (hit) {
          setDraftArc(hit);
        }
      } else {
        const id = `dim-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        onAddDimension({
          id,
          face,
          kind: 'radius',
          center: { x: draftArc.arc.cx, y: draftArc.arc.cy },
          radius: draftArc.arc.r,
          arcPoint: draftArc.arcPoint,
          labelPoint: rawPt,
        });
        setDraftArc(null);
      }
      return;
    }

    const snapped = findNearestSnap(rawPt, faceSnaps, snapDist);
    const pt: Vec2 = snapped ? { x: snapped.x, y: snapped.y } : rawPt;

    if (
      measureTool === 'horizontal' ||
      measureTool === 'vertical' ||
      measureTool === 'aligned'
    ) {
      if (draftPoints.length === 0) {
        setDraftPoints([pt]);
      } else if (draftPoints.length === 1) {
        if (Math.hypot(pt.x - draftPoints[0].x, pt.y - draftPoints[0].y) > 1e-3) {
          setDraftPoints([draftPoints[0], pt]);
        }
      } else if (draftPoints.length === 2) {
        const id = `dim-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        onAddDimension({
          id,
          face,
          kind: measureTool,
          p1: draftPoints[0],
          p2: draftPoints[1],
          offsetPt: rawPt,
        });
        setDraftPoints([]);
      }
      return;
    }

    if (measureTool === 'angle') {
      if (draftPoints.length === 0) {
        setDraftPoints([pt]);
      } else if (draftPoints.length === 1) {
        if (Math.hypot(pt.x - draftPoints[0].x, pt.y - draftPoints[0].y) > 1e-3) {
          setDraftPoints([draftPoints[0], pt]);
        }
      } else if (draftPoints.length === 2) {
        const v = draftPoints[0];
        const p1 = draftPoints[1];
        if (Math.hypot(pt.x - v.x, pt.y - v.y) > 1e-3) {
          const d1 = Math.hypot(p1.x - v.x, p1.y - v.y);
          const d2 = Math.hypot(pt.x - v.x, pt.y - v.y);
          const pxUnit = 1 / Math.max(view.zoom, 1e-6);
          const arcRadius = Math.min(Math.max(Math.min(d1, d2) * 0.55, 22 * pxUnit), 80 * pxUnit);
          const id = `dim-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
          onAddDimension({
            id,
            face,
            kind: 'angle',
            vertex: v,
            p1,
            p2: pt,
            arcRadius,
          });
          setDraftPoints([]);
        }
      }
    }
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const worldPt = screenToWorld(sx, sy);
    setCursorWorld(worldPt);

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 3) dragRef.current.moved = true;
      setView((prev) => ({
        ...prev,
        cx: dragRef.current.cx - dx / prev.zoom,
        cy: dragRef.current.cy + dy / prev.zoom,
      }));
      return;
    }

    // Live OSNAP / Arc hover detection when a measure tool is active
    if (measureTool === 'select') {
      if (activeSnap) setActiveSnap(null);
      if (hoveredArc) setHoveredArc(null);
      return;
    }

    const snapDist = 14 / Math.max(view.zoom, 1e-6);
    if (measureTool === 'radius') {
      setActiveSnap(null);
      if (!draftArc) {
        setHoveredArc(findNearestArc(worldPt, faceArcs, Math.max(snapDist * 1.4, 2)));
      }
    } else {
      if (hoveredArc) setHoveredArc(null);
      // Only snap when picking points (not when positioning the offset line on step 3 of linear dim)
      const isOffsetStep =
        (measureTool === 'horizontal' ||
          measureTool === 'vertical' ||
          measureTool === 'aligned') &&
        draftPoints.length === 2;
      setActiveSnap(isOffsetStep ? null : findNearestSnap(worldPt, faceSnaps, snapDist));
    }
  };

  const handleMouseUp = (e: React.MouseEvent<SVGSVGElement>) => {
    // Clicking empty space in select mode deselects any selected dimension
    if (
      dragRef.current.active &&
      !dragRef.current.moved &&
      e.button === 0 &&
      measureTool === 'select'
    ) {
      onSelectDimension(null);
    }
    dragRef.current.active = false;
  };

  const zoomBy = (factor: number) => {
    setView((prev) => ({
      ...prev,
      zoom: Math.min(Math.max(prev.zoom * factor, 0.005), 200),
    }));
  };

  // World-space stroke scale (keeps lines crisp at any zoom)
  const px = 1 / Math.max(view.zoom, 1e-6);

  // Build live rubber-band preview dimension while user is measuring
  const previewDim: UserDimension | null = useMemo(() => {
    if (!cursorWorld || measureTool === 'select') return null;
    const pt = activeSnap ? { x: activeSnap.x, y: activeSnap.y } : cursorWorld;

    if (
      measureTool === 'horizontal' ||
      measureTool === 'vertical' ||
      measureTool === 'aligned'
    ) {
      if (draftPoints.length === 1) {
        return {
          id: '__preview__',
          face,
          kind: measureTool,
          p1: draftPoints[0],
          p2: pt,
          offsetPt: pt,
        };
      }
      if (draftPoints.length === 2) {
        return {
          id: '__preview__',
          face,
          kind: measureTool,
          p1: draftPoints[0],
          p2: draftPoints[1],
          offsetPt: cursorWorld,
        };
      }
    }

    if (measureTool === 'angle' && draftPoints.length === 2) {
      const v = draftPoints[0];
      const p1 = draftPoints[1];
      if (Math.hypot(pt.x - v.x, pt.y - v.y) > 1e-3) {
        const d1 = Math.hypot(p1.x - v.x, p1.y - v.y);
        const d2 = Math.hypot(pt.x - v.x, pt.y - v.y);
        const arcRadius = Math.min(Math.max(Math.min(d1, d2) * 0.55, 22 * px), 80 * px);
        return {
          id: '__preview__',
          face,
          kind: 'angle',
          vertex: v,
          p1,
          p2: pt,
          arcRadius,
        };
      }
    }

    if (measureTool === 'radius') {
      if (draftArc) {
        return {
          id: '__preview__',
          face,
          kind: 'radius',
          center: { x: draftArc.arc.cx, y: draftArc.arc.cy },
          radius: draftArc.arc.r,
          arcPoint: draftArc.arcPoint,
          labelPoint: cursorWorld,
        };
      }
      if (hoveredArc) {
        const dx = hoveredArc.arcPoint.x - hoveredArc.arc.cx;
        const dy = hoveredArc.arcPoint.y - hoveredArc.arc.cy;
        const len = Math.hypot(dx, dy) || 1;
        return {
          id: '__preview__',
          face,
          kind: 'radius',
          center: { x: hoveredArc.arc.cx, y: hoveredArc.arc.cy },
          radius: hoveredArc.arc.r,
          arcPoint: hoveredArc.arcPoint,
          labelPoint: {
            x: hoveredArc.arcPoint.x + (dx / len) * 20 * px,
            y: hoveredArc.arcPoint.y + (dy / len) * 20 * px,
          },
        };
      }
    }

    return null;
  }, [cursorWorld, activeSnap, measureTool, draftPoints, draftArc, hoveredArc, face, px]);

  // Compute reference/hidden lines for structural profiles
  const hiddenLines = useMemo(() => {
    const lines: { x1: number; y1: number; x2: number; y2: number }[] = [];
    const h = file.header;
    const code = h.codeProfile;
    const x0 = bbox.minX;
    const x1 = bbox.maxX;

    if (face === 'v' || face === 'h') {
      if (code === 'I' || code === 'U' || code === 'C' || code === 'M') {
        const tf = h.flangeThickness;
        if (tf > 0 && tf < h.profileHeight / 2) {
          lines.push({ x1: x0, y1: tf, x2: x1, y2: tf });
          lines.push({ x1: x0, y1: h.profileHeight - tf, x2: x1, y2: h.profileHeight - tf });
        }
      } else if (code === 'L' || code === 'T') {
        const tf = h.flangeThickness || h.webThickness;
        if (tf > 0 && tf < h.profileHeight) {
          lines.push({ x1: x0, y1: tf, x2: x1, y2: tf });
        }
      }
    } else if (face === 'o' || face === 'u') {
      if (code === 'I' || code === 'T') {
        const tw = h.webThickness;
        const mid = (h.flangeWidth || bbox.height) / 2;
        if (tw > 0) {
          lines.push({ x1: x0, y1: mid - tw / 2, x2: x1, y2: mid - tw / 2 });
          lines.push({ x1: x0, y1: mid + tw / 2, x2: x1, y2: mid + tw / 2 });
        }
      } else if (code === 'U' || code === 'C' || code === 'L') {
        const tw = h.webThickness;
        if (tw > 0 && tw < (h.flangeWidth || bbox.height)) {
          lines.push({ x1: x0, y1: tw, x2: x1, y2: tw });
        }
      } else if (code === 'M') {
        const tw = h.webThickness;
        const B = h.flangeWidth || bbox.height;
        if (tw > 0 && tw < B / 2) {
          lines.push({ x1: x0, y1: tw, x2: x1, y2: tw });
          lines.push({ x1: x0, y1: B - tw, x2: x1, y2: B - tw });
        }
      }
    }

    return lines;
  }, [file, face, bbox]);

  // Compute 2D weld-prep / chamfer bevel indicator lines on AK edges
  const bevelIndicators = useMemo(() => {
    const t =
      file.header.codeProfile === 'B'
        ? getPlateThickness(file)
        : face === 'v' || face === 'h'
        ? file.header.webThickness || 10
        : file.header.flangeThickness || 10;

    const lines: {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      mx: number;
      my: number;
      isTop: boolean;
      label: string;
    }[] = [];

    for (const c of extContours) {
      const pts = getActiveContourPoints(c.points);
      if (pts.length < 3) continue;
      // Determine winding sign
      let area = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        area += pts[i].x * pts[i + 1].y - pts[i + 1].x * pts[i].y;
      }
      const windingSign = area >= 0 ? 1 : -1;

      for (let i = 0; i < pts.length - 1; i++) {
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const b = extractEdgeBevel(p1);
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy);
        if (len < 1e-3) continue;
        // Inward unit normal
        const nx = (-dy / len) * windingSign;
        const ny = (dx / len) * windingSign;

        if (b.topAngle > 0.05) {
          const depth = Math.max(0, t - Math.min(Math.max(b.topRootY, 0), t));
          const inset = depth * Math.tan((b.topAngle * Math.PI) / 180);
          if (inset > 0.1) {
            const x1 = p1.x + nx * inset;
            const y1 = p1.y + ny * inset;
            const x2 = p2.x + nx * inset;
            const y2 = p2.y + ny * inset;
            lines.push({
              x1,
              y1,
              x2,
              y2,
              mx: (x1 + x2) / 2,
              my: (y1 + y2) / 2,
              isTop: true,
              label: `${b.topAngle.toFixed(0)}° (Y=${b.topRootY.toFixed(1)})`,
            });
          }
        }
        if (b.botAngle > 0.05) {
          const depth = Math.min(Math.max(b.botHeightY > 0 ? b.botHeightY : t, 0), t);
          const inset = depth * Math.tan((b.botAngle * Math.PI) / 180);
          if (inset > 0.1) {
            const x1 = p1.x + nx * inset;
            const y1 = p1.y + ny * inset;
            const x2 = p2.x + nx * inset;
            const y2 = p2.y + ny * inset;
            lines.push({
              x1,
              y1,
              x2,
              y2,
              mx: (x1 + x2) / 2,
              my: (y1 + y2) / 2,
              isTop: false,
              label: `-${b.botAngle.toFixed(0)}° (Y=${b.botHeightY.toFixed(1)})`,
            });
          }
        }
      }
    }
    return lines;
  }, [extContours, file, face]);

  // Projected holes for Plate edge views (o / u)
  const projectedPlateHoles = useMemo(() => {
    if (file.header.codeProfile !== 'B' || (face !== 'o' && face !== 'u')) return [];
    const t = getPlateThickness(file);
    return file.holes
      .filter((bo) => bo.face === 'v' && bo.diameter > 0)
      .map((bo) => ({
        x1: bo.x - bo.diameter / 2,
        x2: bo.x + bo.diameter / 2,
        t,
      }));
  }, [file, face]);

  // Adaptive grid step in mm
  const gridStep = useMemo(() => {
    const targetWorld = 55 * px;
    const pow10 = Math.pow(10, Math.floor(Math.log10(Math.max(targetWorld, 0.1))));
    const norm = targetWorld / pow10;
    if (norm < 2) return pow10;
    if (norm < 5) return pow10 * 2;
    return pow10 * 5;
  }, [px]);

  const viewMinX = view.cx - size.width / 2 / view.zoom;
  const viewMaxX = view.cx + size.width / 2 / view.zoom;
  const viewMinY = view.cy - size.height / 2 / view.zoom;
  const viewMaxY = view.cy + size.height / 2 / view.zoom;

  const gridLines = useMemo(() => {
    if (!showGrid) return { vx: [] as number[], hy: [] as number[] };
    const vx: number[] = [];
    const hy: number[] = [];
    const startX = Math.floor(viewMinX / gridStep) * gridStep;
    const startY = Math.floor(viewMinY / gridStep) * gridStep;
    for (let x = startX; x <= viewMaxX && vx.length < 80; x += gridStep) vx.push(x);
    for (let y = startY; y <= viewMaxY && hy.length < 80; y += gridStep) hy.push(y);
    return { vx, hy };
  }, [showGrid, viewMinX, viewMaxX, viewMinY, viewMaxY, gridStep]);

  const renderHole = (hole: DstvHole, idx: number) => {
    const r = Math.max(hole.diameter / 2, 1);

    if (hole.holeType === 'mark') {
      if (!showScribing) return null;
      const mSize = 6 * px;
      return (
        <g key={`bo-${idx}`}>
          <line
            x1={hole.x - mSize}
            y1={hole.y - mSize}
            x2={hole.x + mSize}
            y2={hole.y + mSize}
            stroke="#d97706"
            strokeWidth={1.5 * px}
          />
          <line
            x1={hole.x - mSize}
            y1={hole.y + mSize}
            x2={hole.x + mSize}
            y2={hole.y - mSize}
            stroke="#d97706"
            strokeWidth={1.5 * px}
          />
        </g>
      );
    }

    if (hole.isSlot && (hole.slotWidth > 0.1 || hole.slotHeight > 0.1)) {
      const pts = sampleSlotHolePolyline(hole, 20);
      const d =
        pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ') +
        ' Z';
      const label =
        hole.slotHeight > 0.1
          ? `${hole.slotWidth.toFixed(0)}×${hole.slotHeight.toFixed(0)} R${(hole.diameter / 2).toFixed(0)}`
          : `Ø${hole.diameter.toFixed(0)}×${hole.slotWidth.toFixed(0)}`;
      return (
        <g key={`bo-${idx}`}>
          <path d={d} fill="#ffffff" stroke="#dc2626" strokeWidth={1.6 * px} />
          <line
            x1={hole.x - r * 0.7}
            y1={hole.y}
            x2={hole.x + r * 0.7}
            y2={hole.y}
            stroke="#dc2626"
            strokeWidth={0.8 * px}
          />
          <line
            x1={hole.x}
            y1={hole.y - r * 0.7}
            x2={hole.x}
            y2={hole.y + r * 0.7}
            stroke="#dc2626"
            strokeWidth={0.8 * px}
          />
          {showAnnotations && (
            <text
              x={hole.x}
              y={-(hole.y + r + 10 * px)}
              transform="scale(1, -1)"
              fill="#b91c1c"
              fontSize={10 * px}
              fontFamily="ui-monospace, SFMono-Regular, monospace"
              fontWeight="600"
              textAnchor="middle"
            >
              {label}
            </text>
          )}
        </g>
      );
    }

    const crossLen = r + 5 * px;
    const strokeColor =
      hole.holeType === 'thread' || hole.holeType === 'left_thread'
        ? '#7c3aed'
        : hole.holeType === 'countersink'
        ? '#ea580c'
        : '#dc2626';

    return (
      <g key={`bo-${idx}`}>
        <circle
          cx={hole.x}
          cy={hole.y}
          r={r}
          fill="#ffffff"
          stroke={strokeColor}
          strokeWidth={1.5 * px}
        />
        {(hole.holeType === 'thread' || hole.holeType === 'left_thread') && (
          <circle
            cx={hole.x}
            cy={hole.y}
            r={r * 1.18}
            fill="none"
            stroke={strokeColor}
            strokeWidth={1 * px}
            strokeDasharray={`${3 * px} ${2 * px}`}
          />
        )}
        {hole.holeType === 'countersink' && (
          <circle
            cx={hole.x}
            cy={hole.y}
            r={r * 0.65}
            fill="none"
            stroke={strokeColor}
            strokeWidth={1 * px}
          />
        )}
        <line
          x1={hole.x - crossLen}
          y1={hole.y}
          x2={hole.x + crossLen}
          y2={hole.y}
          stroke={strokeColor}
          strokeWidth={0.8 * px}
          opacity={0.75}
        />
        <line
          x1={hole.x}
          y1={hole.y - crossLen}
          x2={hole.x}
          y2={hole.y + crossLen}
          stroke={strokeColor}
          strokeWidth={0.8 * px}
          opacity={0.75}
        />
        {showAnnotations && (
          <text
            x={hole.x}
            y={-(hole.y + r + 8 * px)}
            transform="scale(1, -1)"
            fill="#b91c1c"
            fontSize={10 * px}
            fontFamily="ui-monospace, SFMono-Regular, monospace"
            fontWeight="600"
            textAnchor="middle"
          >
            Ø{hole.diameter.toFixed(hole.diameter % 1 === 0 ? 0 : 1)}
            {hole.depth > 0 ? ` ↓${hole.depth.toFixed(0)}` : ''}
          </text>
        )}
      </g>
    );
  };

  // World-to-SVG transform: center (cx, cy) mapped to (width/2, height/2) with Y flipped up
  const worldTransform = `translate(${size.width / 2}, ${size.height / 2}) scale(${view.zoom}, ${-view.zoom}) translate(${-view.cx}, ${-view.cy})`;

  const dimOffset = 22 * px;
  const dimTick = 4 * px;

  return (
    <div className="viewport-card">
      <div className="viewport-header">
        <div className="viewport-title-group">
          <span className={`viewport-badge ${badgeClass}`}>{badgeText}</span>
          <span className="viewport-title">{title}</span>
          <span className="viewport-subtitle">
            {bbox.width.toFixed(1)} × {bbox.height.toFixed(1)} mm
            {faceHoles.length > 0 ? ` · ${faceHoles.length} hole${faceHoles.length > 1 ? 's' : ''}` : ''}
            {faceMarkings.length > 0
              ? ` · ${faceMarkings.length} scribe${faceMarkings.length > 1 ? 's' : ''}`
              : ''}
            {faceNumerations.length > 0
              ? ` · ${faceNumerations.length} stamp${faceNumerations.length > 1 ? 's' : ''}`
              : ''}
          </span>
        </div>
        <div className="viewport-controls">
          <button className="vp-btn" onClick={() => zoomBy(1.25)} title="Zoom In">
            <ZoomIn size={13} />
          </button>
          <button className="vp-btn" onClick={() => zoomBy(1 / 1.25)} title="Zoom Out">
            <ZoomOut size={13} />
          </button>
          <button className="vp-btn" onClick={() => fitToView()} title="Fit to View">
            <RotateCcw size={13} />
          </button>
          <button
            className="vp-btn"
            onClick={onToggleMaximize}
            title={isMaximized ? 'Restore Quad View' : `Maximize ${title}`}
          >
            {isMaximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
        </div>
      </div>

      <div className="viewport-canvas-wrap" ref={containerRef}>
        <svg
          width={size.width}
          height={size.height}
          className={`cad-svg ${measureTool !== 'select' ? 'measuring' : ''}`}
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onContextMenu={(e) => {
            e.preventDefault();
            if (draftPoints.length > 0 || draftArc) {
              setDraftPoints([]);
              setDraftArc(null);
            }
          }}
          onMouseLeave={() => {
            dragRef.current.active = false;
            setCursorWorld(null);
            setActiveSnap(null);
            setHoveredArc(null);
          }}
        >
          <g transform={worldTransform}>
            {/* Adaptive CAD Grid */}
            {showGrid && (
              <g className="cad-grid">
                {gridLines.vx.map((x) => (
                  <line
                    key={`gx-${x}`}
                    x1={x}
                    y1={viewMinY}
                    x2={x}
                    y2={viewMaxY}
                    stroke={Math.abs(x) < 1e-4 ? '#cbd5e1' : '#eef1f5'}
                    strokeWidth={(Math.abs(x) < 1e-4 ? 1.2 : 0.8) * px}
                  />
                ))}
                {gridLines.hy.map((y) => (
                  <line
                    key={`gy-${y}`}
                    x1={viewMinX}
                    y1={y}
                    x2={viewMaxX}
                    y2={y}
                    stroke={Math.abs(y) < 1e-4 ? '#cbd5e1' : '#eef1f5'}
                    strokeWidth={(Math.abs(y) < 1e-4 ? 1.2 : 0.8) * px}
                  />
                ))}
              </g>
            )}

            {/* External Contours (AK) — Tekla Workshop Drawing Style */}
            {extContours.map((c, i) => (
              <path
                key={`ak-${i}`}
                d={contourToSvgPath(c.points, true)}
                fill="rgba(107, 140, 78, 0.16)"
                stroke="#1e293b"
                strokeWidth={1.8 * px}
                strokeLinejoin="round"
              />
            ))}

            {/* Weld-Prep / Edge Bevel Chamfer Lines */}
            {bevelIndicators.map((bv, i) => (
              <g key={`bv-${i}`}>
                <line
                  x1={bv.x1}
                  y1={bv.y1}
                  x2={bv.x2}
                  y2={bv.y2}
                  stroke="#0063a3"
                  strokeWidth={1.2 * px}
                  strokeDasharray={bv.isTop ? undefined : `${4 * px} ${3 * px}`}
                />
                {showAnnotations && (
                  <text
                    x={bv.mx}
                    y={-(bv.my + 4 * px)}
                    transform="scale(1, -1)"
                    fill="#0063a3"
                    fontSize={9 * px}
                    fontFamily="ui-monospace, SFMono-Regular, monospace"
                    fontWeight="600"
                    textAnchor="middle"
                  >
                    {bv.label}
                  </text>
                )}
              </g>
            ))}

            {/* Hidden / Profile Reference Lines */}
            {showHiddenLines &&
              hiddenLines.map((l, i) => (
                <line
                  key={`hl-${i}`}
                  x1={l.x1}
                  y1={l.y1}
                  x2={l.x2}
                  y2={l.y2}
                  stroke="#64748b"
                  strokeWidth={1.1 * px}
                  strokeDasharray={`${5 * px} ${4 * px}`}
                />
              ))}

            {/* Projected plate holes in Top/Bottom edge views */}
            {showHiddenLines &&
              projectedPlateHoles.map((ph, i) => (
                <g key={`ph-${i}`}>
                  <line
                    x1={ph.x1}
                    y1={0}
                    x2={ph.x1}
                    y2={ph.t}
                    stroke="#dc2626"
                    strokeWidth={1 * px}
                    strokeDasharray={`${3 * px} ${2 * px}`}
                  />
                  <line
                    x1={ph.x2}
                    y1={0}
                    x2={ph.x2}
                    y2={ph.t}
                    stroke="#dc2626"
                    strokeWidth={1 * px}
                    strokeDasharray={`${3 * px} ${2 * px}`}
                  />
                </g>
              ))}

            {/* Internal Contours (IK) */}
            {intContours.map((c, i) => (
              <path
                key={`ik-${i}`}
                d={contourToSvgPath(c.points, true)}
                fill="#ffffff"
                stroke="#d97706"
                strokeWidth={1.6 * px}
                strokeLinejoin="round"
              />
            ))}

            {/* Powder / Punch Scribing Markings (PU / KO) */}
            {showScribing &&
              faceMarkings.map((m, i) => (
                <path
                  key={`mk-${i}`}
                  d={contourToSvgPath(m.points, false)}
                  fill={
                    m.points.length >= 3
                      ? m.type === 'PU'
                        ? 'rgba(245, 158, 11, 0.24)'
                        : 'rgba(192, 38, 211, 0.22)'
                      : 'none'
                  }
                  stroke={m.type === 'PU' ? '#d97706' : '#c026d3'}
                  strokeWidth={1.6 * px}
                  strokeDasharray={`${4 * px} ${2.5 * px}`}
                />
              ))}

            {/* Holes (BO) */}
            {faceHoles.map((h, i) => renderHole(h, i))}

            {/* Stamping / Numerations (SI) */}
            {showAnnotations &&
              faceNumerations.map((si, i) => (
                <g
                  key={`si-${i}`}
                  transform={`translate(${si.x}, ${si.y}) rotate(${si.angle}) scale(1, -1)`}
                >
                  <text
                    x={0}
                    y={0}
                    fill="#15803d"
                    fontSize={Math.max(si.height * 2.2, 11 * px)}
                    fontFamily="ui-monospace, SFMono-Regular, monospace"
                    fontWeight="700"
                  >
                    {si.text}
                  </text>
                </g>
              ))}

            {/* Origin Np (0,0) axes marker */}
            <g>
              <line
                x1={0}
                y1={0}
                x2={24 * px}
                y2={0}
                stroke="#dc2626"
                strokeWidth={1.5 * px}
              />
              <line
                x1={0}
                y1={0}
                x2={0}
                y2={24 * px}
                stroke="#16a34a"
                strokeWidth={1.5 * px}
              />
              <circle cx={0} cy={0} r={2.8 * px} fill="#0063a3" />
            </g>

            {/* Overall Dimensions — Tekla Maroon Dimension Lines */}
            {showDimensions && (
              <g className="cad-dims">
                {/* Horizontal Length Dimension (bottom) */}
                <line
                  x1={bbox.minX}
                  y1={bbox.minY}
                  x2={bbox.minX}
                  y2={bbox.minY - dimOffset - dimTick}
                  stroke="#94a3b8"
                  strokeWidth={0.9 * px}
                />
                <line
                  x1={bbox.maxX}
                  y1={bbox.minY}
                  x2={bbox.maxX}
                  y2={bbox.minY - dimOffset - dimTick}
                  stroke="#94a3b8"
                  strokeWidth={0.9 * px}
                />
                <line
                  x1={bbox.minX}
                  y1={bbox.minY - dimOffset}
                  x2={bbox.maxX}
                  y2={bbox.minY - dimOffset}
                  stroke="#9f1239"
                  strokeWidth={1.2 * px}
                />
                <text
                  x={(bbox.minX + bbox.maxX) / 2}
                  y={-(bbox.minY - dimOffset - 12 * px)}
                  transform="scale(1, -1)"
                  fill="#9f1239"
                  fontSize={11 * px}
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                  fontWeight="700"
                  textAnchor="middle"
                >
                  {bbox.width.toFixed(2)} mm
                </text>

                {/* Vertical Height / Width Dimension (left) */}
                <line
                  x1={bbox.minX}
                  y1={bbox.minY}
                  x2={bbox.minX - dimOffset - dimTick}
                  y2={bbox.minY}
                  stroke="#94a3b8"
                  strokeWidth={0.9 * px}
                />
                <line
                  x1={bbox.minX}
                  y1={bbox.maxY}
                  x2={bbox.minX - dimOffset - dimTick}
                  y2={bbox.maxY}
                  stroke="#94a3b8"
                  strokeWidth={0.9 * px}
                />
                <line
                  x1={bbox.minX - dimOffset}
                  y1={bbox.minY}
                  x2={bbox.minX - dimOffset}
                  y2={bbox.maxY}
                  stroke="#9f1239"
                  strokeWidth={1.2 * px}
                />
                <text
                  x={bbox.minX - dimOffset - 6 * px}
                  y={-(bbox.minY + bbox.height / 2)}
                  transform={`scale(1, -1) rotate(-90, ${bbox.minX - dimOffset - 6 * px}, ${-(
                    bbox.minY +
                    bbox.height / 2
                  )})`}
                  fill="#9f1239"
                  fontSize={11 * px}
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                  fontWeight="700"
                  textAnchor="middle"
                >
                  {bbox.height.toFixed(2)} mm
                </text>
              </g>
            )}
            {/* User-Added Interactive Dimensions */}
            <DimensionOverlay2D
              dimensions={userDimensions}
              previewDim={previewDim}
              selectedDimId={selectedDimId}
              px={px}
              canSelect={measureTool === 'select'}
              onSelectDim={(id) => onSelectDimension(id)}
            />

            {/* Draft Pick Point Markers (during Angle / Linear pick) */}
            {draftPoints.map((dp, idx) => (
              <circle
                key={`dp-${idx}`}
                cx={dp.x}
                cy={dp.y}
                r={3.5 * px}
                fill="#0063a3"
                stroke="#ffffff"
                strokeWidth={1.2 * px}
              />
            ))}

            {/* Angle first ray guide */}
            {measureTool === 'angle' && draftPoints.length === 1 && cursorWorld && (
              <line
                x1={draftPoints[0].x}
                y1={draftPoints[0].y}
                x2={(activeSnap ?? cursorWorld).x}
                y2={(activeSnap ?? cursorWorld).y}
                stroke="#0063a3"
                strokeWidth={1.1 * px}
                strokeDasharray={`${4 * px} ${3 * px}`}
              />
            )}

            {/* Hovered Arc Highlight (for Radius tool) */}
            {measureTool === 'radius' && hoveredArc && !draftArc && (
              <circle
                cx={hoveredArc.arc.cx}
                cy={hoveredArc.arc.cy}
                r={hoveredArc.arc.r}
                fill="none"
                stroke="#0063a3"
                strokeWidth={2 * px}
                strokeDasharray={`${5 * px} ${3 * px}`}
                opacity={0.75}
              />
            )}

            {/* OSNAP Indicator Marker */}
            {activeSnap && (
              <g pointerEvents="none">
                {activeSnap.kind === 'endpoint' && (
                  <rect
                    x={activeSnap.x - 4.5 * px}
                    y={activeSnap.y - 4.5 * px}
                    width={9 * px}
                    height={9 * px}
                    fill="none"
                    stroke="#0063a3"
                    strokeWidth={1.8 * px}
                  />
                )}
                {activeSnap.kind === 'midpoint' && (
                  <polygon
                    points={`${activeSnap.x},${activeSnap.y + 5.5 * px} ${activeSnap.x - 5 * px},${activeSnap.y - 4 * px} ${activeSnap.x + 5 * px},${activeSnap.y - 4 * px}`}
                    fill="none"
                    stroke="#d97706"
                    strokeWidth={1.8 * px}
                  />
                )}
                {(activeSnap.kind === 'center' || activeSnap.kind === 'quadrant') && (
                  <circle
                    cx={activeSnap.x}
                    cy={activeSnap.y}
                    r={4.8 * px}
                    fill="none"
                    stroke="#c026d3"
                    strokeWidth={1.8 * px}
                  />
                )}
              </g>
            )}
          </g>
        </svg>
      </div>

      <div className="viewport-overlay-bottom-left">
        {cursorWorld ? (
          <span className="coord-readout">
            X: {(activeSnap ?? cursorWorld).x.toFixed(2)} mm &nbsp; Y:{' '}
            {(activeSnap ?? cursorWorld).y.toFixed(2)} mm
            {activeSnap ? ` [${activeSnap.kind}]` : ''}
          </span>
        ) : (
          <span className="coord-readout muted">Face: {face} · Grid: {gridStep} mm</span>
        )}
      </div>
      <div className="viewport-overlay-bottom-right">
        {measureTool === 'select'
          ? 'Drag: Pan · Wheel: Zoom · Click dim to select'
          : 'LMB: Pick point · RMB/MMB: Pan · Esc: Cancel'}
      </div>
    </div>
  );
};
