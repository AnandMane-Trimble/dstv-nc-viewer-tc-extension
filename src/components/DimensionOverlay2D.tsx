import React from 'react';
import {
  AngleDimension,
  computeInteriorAngle,
  LinearDimension,
  RadiusDimension,
  UserDimension,
} from '../dstv/measurements';
import { Vec2 } from '../dstv/geometry';

interface DimensionOverlay2DProps {
  dimensions: UserDimension[];
  previewDim: UserDimension | null;
  selectedDimId: string | null;
  px: number;
  canSelect: boolean;
  onSelectDim: (id: string) => void;
}

function renderArrowHead(tip: Vec2, dirX: number, dirY: number, px: number, color: string) {
  const len = 7 * px;
  const halfW = 2.4 * px;
  const bx = tip.x - dirX * len;
  const by = tip.y - dirY * len;
  const nx = -dirY;
  const ny = dirX;
  const p1x = bx + nx * halfW;
  const p1y = by + ny * halfW;
  const p2x = bx - nx * halfW;
  const p2y = by - ny * halfW;
  return (
    <polygon
      points={`${tip.x.toFixed(3)},${tip.y.toFixed(3)} ${p1x.toFixed(3)},${p1y.toFixed(3)} ${p2x.toFixed(3)},${p2y.toFixed(3)}`}
      fill={color}
    />
  );
}

function renderLinearDimension(
  dim: LinearDimension,
  px: number,
  isSelected: boolean,
  isPreview: boolean,
  canSelect: boolean,
  onSelect: () => void
) {
  const dimColor = isSelected ? '#0063a3' : '#9f1239';
  const extColor = isSelected ? '#38bdf8' : '#94a3b8';
  const extOverhang = 4 * px;
  const strokeW = (isSelected ? 1.8 : 1.2) * px;

  let a: Vec2; // dim line endpoint 1
  let b: Vec2; // dim line endpoint 2
  let ext1End: Vec2;
  let ext2End: Vec2;
  let valueMm: number;
  let textAngleDeg = 0;

  if (dim.kind === 'horizontal') {
    const dimY = dim.offsetPt.y;
    a = { x: dim.p1.x, y: dimY };
    b = { x: dim.p2.x, y: dimY };
    const s1 = dimY >= dim.p1.y ? 1 : -1;
    const s2 = dimY >= dim.p2.y ? 1 : -1;
    ext1End = { x: dim.p1.x, y: dimY + s1 * extOverhang };
    ext2End = { x: dim.p2.x, y: dimY + s2 * extOverhang };
    valueMm = Math.abs(dim.p2.x - dim.p1.x);
    textAngleDeg = 0;
  } else if (dim.kind === 'vertical') {
    const dimX = dim.offsetPt.x;
    a = { x: dimX, y: dim.p1.y };
    b = { x: dimX, y: dim.p2.y };
    const s1 = dimX >= dim.p1.x ? 1 : -1;
    const s2 = dimX >= dim.p2.x ? 1 : -1;
    ext1End = { x: dimX + s1 * extOverhang, y: dim.p1.y };
    ext2End = { x: dimX + s2 * extOverhang, y: dim.p2.y };
    valueMm = Math.abs(dim.p2.y - dim.p1.y);
    textAngleDeg = -90;
  } else {
    // Aligned
    const dx = dim.p2.x - dim.p1.x;
    const dy = dim.p2.y - dim.p1.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return null;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const signedOffset = (dim.offsetPt.x - dim.p1.x) * nx + (dim.offsetPt.y - dim.p1.y) * ny;
    const sign = signedOffset >= 0 ? 1 : -1;
    a = { x: dim.p1.x + nx * signedOffset, y: dim.p1.y + ny * signedOffset };
    b = { x: dim.p2.x + nx * signedOffset, y: dim.p2.y + ny * signedOffset };
    ext1End = {
      x: a.x + nx * sign * extOverhang,
      y: a.y + ny * sign * extOverhang,
    };
    ext2End = {
      x: b.x + nx * sign * extOverhang,
      y: b.y + ny * sign * extOverhang,
    };
    valueMm = len;
    // Keep text upright (readable left-to-right)
    let ang = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (ang > 90) ang -= 180;
    if (ang <= -90) ang += 180;
    textAngleDeg = -ang; // negated because of SVG scale(1, -1)
  }

  const abDx = b.x - a.x;
  const abDy = b.y - a.y;
  const abLen = Math.hypot(abDx, abDy);
  const ux = abLen > 1e-4 ? abDx / abLen : 1;
  const uy = abLen > 1e-4 ? abDy / abLen : 0;

  // Text position slightly offset above the dimension line
  const midX = (a.x + b.x) / 2;
  const midY = (a.y + b.y) / 2;
  // Normal for text lift in world coords
  let tx = midX;
  let ty = midY;
  if (dim.kind === 'horizontal') {
    ty = midY + 7 * px;
  } else if (dim.kind === 'vertical') {
    tx = midX - 7 * px;
  } else {
    // Lift along upward perpendicular
    let lnx = -uy;
    let lny = ux;
    if (lny < 0) {
      lnx = -lnx;
      lny = -lny;
    }
    tx = midX + lnx * 7 * px;
    ty = midY + lny * 7 * px;
  }

  return (
    <g
      key={dim.id}
      opacity={isPreview ? 0.78 : 1}
      style={{ cursor: canSelect && !isPreview ? 'pointer' : 'default' }}
      onClick={(e) => {
        if (!canSelect || isPreview) return;
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Extension lines */}
      <line
        x1={dim.p1.x}
        y1={dim.p1.y}
        x2={ext1End.x}
        y2={ext1End.y}
        stroke={extColor}
        strokeWidth={0.9 * px}
        strokeDasharray={isPreview ? `${4 * px} ${3 * px}` : undefined}
      />
      <line
        x1={dim.p2.x}
        y1={dim.p2.y}
        x2={ext2End.x}
        y2={ext2End.y}
        stroke={extColor}
        strokeWidth={0.9 * px}
        strokeDasharray={isPreview ? `${4 * px} ${3 * px}` : undefined}
      />

      {/* Dimension line */}
      <line
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        stroke={dimColor}
        strokeWidth={strokeW}
        strokeDasharray={isPreview ? `${4 * px} ${3 * px}` : undefined}
      />

      {/* Invisible wide hit target for easy selection */}
      {!isPreview && canSelect && (
        <line
          x1={a.x}
          y1={a.y}
          x2={b.x}
          y2={b.y}
          stroke="transparent"
          strokeWidth={14 * px}
        />
      )}

      {/* Arrowheads */}
      {abLen > 8 * px && (
        <>
          {renderArrowHead(a, -ux, -uy, px, dimColor)}
          {renderArrowHead(b, ux, uy, px, dimColor)}
        </>
      )}

      {/* Selection handles */}
      {isSelected && !isPreview && (
        <>
          <circle cx={a.x} cy={a.y} r={3.2 * px} fill="#ffffff" stroke="#0063a3" strokeWidth={1.5 * px} />
          <circle cx={b.x} cy={b.y} r={3.2 * px} fill="#ffffff" stroke="#0063a3" strokeWidth={1.5 * px} />
        </>
      )}

      {/* Value label */}
      <text
        x={tx}
        y={-ty}
        transform={`scale(1, -1) rotate(${textAngleDeg}, ${tx}, ${-ty})`}
        fill={dimColor}
        stroke="#ffffff"
        strokeWidth={3.2 * px}
        paintOrder="stroke"
        fontSize={11 * px}
        fontFamily="ui-monospace, SFMono-Regular, monospace"
        fontWeight="700"
        textAnchor="middle"
      >
        {valueMm.toFixed(2)} mm
      </text>
    </g>
  );
}

function renderAngleDimension(
  dim: AngleDimension,
  px: number,
  isSelected: boolean,
  isPreview: boolean,
  canSelect: boolean,
  onSelect: () => void
) {
  const dimColor = isSelected ? '#0063a3' : '#9f1239';
  const extColor = isSelected ? '#38bdf8' : '#94a3b8';
  const strokeW = (isSelected ? 1.8 : 1.2) * px;

  const { a1, sweep, degrees } = computeInteriorAngle(dim.vertex, dim.p1, dim.p2);
  const r = Math.max(dim.arcRadius, 12 * px);
  const extR = r + 6 * px;

  const p1Arc = { x: dim.vertex.x + r * Math.cos(a1), y: dim.vertex.y + r * Math.sin(a1) };
  const a2 = a1 + sweep;
  const p2Arc = { x: dim.vertex.x + r * Math.cos(a2), y: dim.vertex.y + r * Math.sin(a2) };

  const ray1End = { x: dim.vertex.x + extR * Math.cos(a1), y: dim.vertex.y + extR * Math.sin(a1) };
  const ray2End = { x: dim.vertex.x + extR * Math.cos(a2), y: dim.vertex.y + extR * Math.sin(a2) };

  const sweepFlag = sweep >= 0 ? 1 : 0;
  const arcPath = `M ${p1Arc.x.toFixed(3)} ${p1Arc.y.toFixed(3)} A ${r.toFixed(3)} ${r.toFixed(3)} 0 0 ${sweepFlag} ${p2Arc.x.toFixed(3)} ${p2Arc.y.toFixed(3)}`;

  const midA = a1 + sweep / 2;
  const labelR = r + 11 * px;
  const lx = dim.vertex.x + labelR * Math.cos(midA);
  const ly = dim.vertex.y + labelR * Math.sin(midA);

  // Tangent directions at arc endpoints for arrowheads
  const tSign = sweep >= 0 ? 1 : -1;
  const dir1x = -Math.sin(a1) * tSign;
  const dir1y = Math.cos(a1) * tSign;
  const dir2x = -Math.sin(a2) * tSign;
  const dir2y = Math.cos(a2) * tSign;

  return (
    <g
      key={dim.id}
      opacity={isPreview ? 0.78 : 1}
      style={{ cursor: canSelect && !isPreview ? 'pointer' : 'default' }}
      onClick={(e) => {
        if (!canSelect || isPreview) return;
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Extension rays */}
      <line
        x1={dim.vertex.x}
        y1={dim.vertex.y}
        x2={ray1End.x}
        y2={ray1End.y}
        stroke={extColor}
        strokeWidth={0.9 * px}
        strokeDasharray={isPreview ? `${4 * px} ${3 * px}` : undefined}
      />
      <line
        x1={dim.vertex.x}
        y1={dim.vertex.y}
        x2={ray2End.x}
        y2={ray2End.y}
        stroke={extColor}
        strokeWidth={0.9 * px}
        strokeDasharray={isPreview ? `${4 * px} ${3 * px}` : undefined}
      />

      {/* Angle arc */}
      <path
        d={arcPath}
        fill="none"
        stroke={dimColor}
        strokeWidth={strokeW}
        strokeDasharray={isPreview ? `${4 * px} ${3 * px}` : undefined}
      />

      {/* Hit target */}
      {!isPreview && canSelect && (
        <path d={arcPath} fill="none" stroke="transparent" strokeWidth={14 * px} />
      )}

      {/* Arrowheads */}
      {Math.abs(sweep) * r > 12 * px && (
        <>
          {renderArrowHead(p1Arc, -dir1x, -dir1y, px, dimColor)}
          {renderArrowHead(p2Arc, dir2x, dir2y, px, dimColor)}
        </>
      )}

      {isSelected && !isPreview && (
        <>
          <circle cx={dim.vertex.x} cy={dim.vertex.y} r={3 * px} fill="#ffffff" stroke="#0063a3" strokeWidth={1.5 * px} />
          <circle cx={p1Arc.x} cy={p1Arc.y} r={3 * px} fill="#ffffff" stroke="#0063a3" strokeWidth={1.5 * px} />
          <circle cx={p2Arc.x} cy={p2Arc.y} r={3 * px} fill="#ffffff" stroke="#0063a3" strokeWidth={1.5 * px} />
        </>
      )}

      <text
        x={lx}
        y={-ly}
        transform="scale(1, -1)"
        fill={dimColor}
        stroke="#ffffff"
        strokeWidth={3.2 * px}
        paintOrder="stroke"
        fontSize={11 * px}
        fontFamily="ui-monospace, SFMono-Regular, monospace"
        fontWeight="700"
        textAnchor="middle"
        dominantBaseline="middle"
      >
        {degrees.toFixed(2)}°
      </text>
    </g>
  );
}

function renderRadiusDimension(
  dim: RadiusDimension,
  px: number,
  isSelected: boolean,
  isPreview: boolean,
  canSelect: boolean,
  onSelect: () => void
) {
  const dimColor = isSelected ? '#0063a3' : '#9f1239';
  const extColor = isSelected ? '#38bdf8' : '#94a3b8';
  const strokeW = (isSelected ? 1.8 : 1.2) * px;

  const dx = dim.arcPoint.x - dim.center.x;
  const dy = dim.arcPoint.y - dim.center.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;

  // Horizontal leader shelf at labelPoint
  const goRight = dim.labelPoint.x >= dim.center.x;
  const shelfLen = 14 * px;
  const shelfEndX = dim.labelPoint.x + (goRight ? shelfLen : -shelfLen);
  const crossSz = 4 * px;

  return (
    <g
      key={dim.id}
      opacity={isPreview ? 0.78 : 1}
      style={{ cursor: canSelect && !isPreview ? 'pointer' : 'default' }}
      onClick={(e) => {
        if (!canSelect || isPreview) return;
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Center cross mark */}
      <line
        x1={dim.center.x - crossSz}
        y1={dim.center.y}
        x2={dim.center.x + crossSz}
        y2={dim.center.y}
        stroke={extColor}
        strokeWidth={0.9 * px}
      />
      <line
        x1={dim.center.x}
        y1={dim.center.y - crossSz}
        x2={dim.center.x}
        y2={dim.center.y + crossSz}
        stroke={extColor}
        strokeWidth={0.9 * px}
      />

      {/* Dashed radius line from center to arc */}
      <line
        x1={dim.center.x}
        y1={dim.center.y}
        x2={dim.arcPoint.x}
        y2={dim.arcPoint.y}
        stroke={extColor}
        strokeWidth={0.9 * px}
        strokeDasharray={`${3 * px} ${2.5 * px}`}
      />

      {/* Leader line from arcPoint to labelPoint + horizontal shelf */}
      <polyline
        points={`${dim.arcPoint.x},${dim.arcPoint.y} ${dim.labelPoint.x},${dim.labelPoint.y} ${shelfEndX},${dim.labelPoint.y}`}
        fill="none"
        stroke={dimColor}
        strokeWidth={strokeW}
        strokeDasharray={isPreview ? `${4 * px} ${3 * px}` : undefined}
      />

      {/* Hit target */}
      {!isPreview && canSelect && (
        <polyline
          points={`${dim.center.x},${dim.center.y} ${dim.arcPoint.x},${dim.arcPoint.y} ${dim.labelPoint.x},${dim.labelPoint.y} ${shelfEndX},${dim.labelPoint.y}`}
          fill="none"
          stroke="transparent"
          strokeWidth={14 * px}
        />
      )}

      {/* Arrowhead pointing to the arc */}
      {renderArrowHead(dim.arcPoint, ux, uy, px, dimColor)}

      {isSelected && !isPreview && (
        <>
          <circle cx={dim.arcPoint.x} cy={dim.arcPoint.y} r={3 * px} fill="#ffffff" stroke="#0063a3" strokeWidth={1.5 * px} />
          <circle cx={dim.labelPoint.x} cy={dim.labelPoint.y} r={3 * px} fill="#ffffff" stroke="#0063a3" strokeWidth={1.5 * px} />
        </>
      )}

      <text
        x={shelfEndX + (goRight ? 4 * px : -4 * px)}
        y={-(dim.labelPoint.y)}
        transform="scale(1, -1)"
        fill={dimColor}
        stroke="#ffffff"
        strokeWidth={3.2 * px}
        paintOrder="stroke"
        fontSize={11 * px}
        fontFamily="ui-monospace, SFMono-Regular, monospace"
        fontWeight="700"
        textAnchor={goRight ? 'start' : 'end'}
        dominantBaseline="middle"
      >
        R{dim.radius.toFixed(2)} mm
      </text>
    </g>
  );
}

export const DimensionOverlay2D: React.FC<DimensionOverlay2DProps> = ({
  dimensions,
  previewDim,
  selectedDimId,
  px,
  canSelect,
  onSelectDim,
}) => {
  const renderOne = (dim: UserDimension, isPreview: boolean) => {
    const isSelected = !isPreview && dim.id === selectedDimId;
    if (dim.kind === 'angle') {
      return renderAngleDimension(dim, px, isSelected, isPreview, canSelect, () =>
        onSelectDim(dim.id)
      );
    }
    if (dim.kind === 'radius') {
      return renderRadiusDimension(dim, px, isSelected, isPreview, canSelect, () =>
        onSelectDim(dim.id)
      );
    }
    return renderLinearDimension(dim, px, isSelected, isPreview, canSelect, () =>
      onSelectDim(dim.id)
    );
  };

  return (
    <g className="user-dims">
      {dimensions.map((d) => renderOne(d, false))}
      {previewDim && renderOne(previewDim, true)}
    </g>
  );
};
