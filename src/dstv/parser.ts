import {
  DstvBend,
  DstvContour,
  DstvContourPoint,
  DstvCut,
  DstvFace,
  DstvFile,
  DstvHeader,
  DstvHole,
  DstvHoleType,
  DstvNumeration,
  DstvProfileSectionContour,
} from './types';

const KNOWN_BLOCKS = new Set([
  'ST',
  'EN',
  'BO',
  'SI',
  'AK',
  'IK',
  'PU',
  'KO',
  'SC',
  'TO',
  'UE',
  'PR',
  'KA',
  'IN',
]);

function isBlockCode(line: string): string | null {
  if (line.length < 2) return null;
  const c0 = line[0];
  const c1 = line[1];
  if (c0 === ' ' || c0 === '\t') return null;
  const code = (c0 + c1).toUpperCase();
  if (code === '**') return '**';
  // Rest of line after block code should be empty or whitespace
  const rest = line.slice(2).trim();
  if (rest.length > 0) return null;
  if (KNOWN_BLOCKS.has(code)) return code;
  // Additional plane blocks: E0-E9, B0-B9, S0-S9, A0-A9, I0-I9, P0-P9, K0-K9
  if ('ESBAIPK'.includes(c0.toUpperCase()) && c1 >= '0' && c1 <= '9') {
    return code;
  }
  return null;
}

/**
 * Tokenize a DSTV data line into numbers and single-letter/word flags.
 * Per DSTV p.5: "the passage of a numerical value to a letter or vice-versa is also interpreted as a separator."
 */
function tokenizeDstvLine(line: string): string[] {
  const tokens: string[] = [];
  const regex = /[+-]?\d+(?:\.\d+)?|[a-zA-Z]+/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(line)) !== null) {
    tokens.push(match[0]);
  }
  return tokens;
}

function isFaceToken(t: string): t is DstvFace {
  const lower = t.toLowerCase();
  return lower === 'v' || lower === 'o' || lower === 'u' || lower === 'h';
}

function isRefToken(t: string): t is 'o' | 'u' | 's' {
  const lower = t.toLowerCase();
  return lower === 'o' || lower === 'u' || lower === 's';
}

function isNum(t: string | undefined): boolean {
  if (t === undefined) return false;
  return /^[+-]?\d+(?:\.\d+)?$/.test(t);
}

function parseFloatSafe(s: string | undefined, fallback = 0): number {
  if (!s) return fallback;
  const n = parseFloat(s.trim().replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
}

function parseHeader(headerLines: string[]): DstvHeader {
  const get = (idx: number) => (headerLines[idx] ?? '').trim();

  // Line 9 (index 8): Length [, Saw Length]
  const lengthRaw = get(8);
  const lengthNums = lengthRaw
    .replace(/,/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((s) => parseFloat(s))
    .filter((n) => Number.isFinite(n));

  const length = lengthNums[0] ?? 0;
  const sawLength = lengthNums.length > 1 ? lengthNums[1] : undefined;

  return {
    orderId: get(0),
    drawingId: get(1),
    phaseId: get(2),
    pieceId: get(3),
    steelQuality: get(4),
    quantity: Math.max(1, parseInt(get(5), 10) || 1),
    profile: get(6),
    codeProfile: get(7).toUpperCase() || 'B',
    length,
    sawLength,
    profileHeight: parseFloatSafe(get(9)),
    flangeWidth: parseFloatSafe(get(10)),
    flangeThickness: parseFloatSafe(get(11)),
    webThickness: parseFloatSafe(get(12)),
    radius: parseFloatSafe(get(13)),
    weightByMeter: parseFloatSafe(get(14)),
    paintingSurfaceByMeter: parseFloatSafe(get(15)),
    webStartCut: parseFloatSafe(get(16)),
    webEndCut: parseFloatSafe(get(17)),
    flangeStartCut: parseFloatSafe(get(18)),
    flangeEndCut: parseFloatSafe(get(19)),
    textInfo: [get(20), get(21), get(22), get(23)],
  };
}

function parseContourBlock(
  lines: string[],
  type: 'AK' | 'IK' | 'PU' | 'KO'
): DstvContour[] {
  const contours: DstvContour[] = [];
  let currentFace: DstvFace = 'v';
  let currentPoints: DstvContourPoint[] = [];

  const flushContour = () => {
    if (currentPoints.length > 0) {
      contours.push({
        face: currentFace,
        type,
        points: currentPoints,
      });
      currentPoints = [];
    }
  };

  for (const rawLine of lines) {
    if (!rawLine.trim()) continue;
    const tokens = tokenizeDstvLine(rawLine);
    if (tokens.length === 0) continue;

    let idx = 0;
    let explicitFace: DstvFace | null = null;
    if (tokens[idx] && isFaceToken(tokens[idx])) {
      explicitFace = tokens[idx].toLowerCase() as DstvFace;
      idx++;
    }

    if (explicitFace && currentPoints.length > 0 && explicitFace !== currentFace) {
      flushContour();
    }
    if (explicitFace) {
      currentFace = explicitFace;
    }

    // X coordinate
    if (!isNum(tokens[idx])) continue;
    const x = parseFloat(tokens[idx++]);

    // Optional reference ('o', 'u', 's')
    let ref: 'o' | 'u' | 's' | undefined;
    if (tokens[idx] && isRefToken(tokens[idx])) {
      ref = tokens[idx++].toLowerCase() as 'o' | 'u' | 's';
    }

    // Y coordinate
    if (!isNum(tokens[idx])) continue;
    const y = parseFloat(tokens[idx++]);

    // Optional notch tool ('t' or 'w')
    let notchTool: 't' | 'w' | undefined;
    if (tokens[idx] && (tokens[idx].toLowerCase() === 't' || tokens[idx].toLowerCase() === 'w')) {
      notchTool = tokens[idx++].toLowerCase() as 't' | 'w';
    }

    // Optional radius and welding prep bevels
    const radius = isNum(tokens[idx]) ? parseFloat(tokens[idx++]) : 0;
    const bevelAngle1 = isNum(tokens[idx]) ? parseFloat(tokens[idx++]) : undefined;
    const bevelDist1 = isNum(tokens[idx]) ? parseFloat(tokens[idx++]) : undefined;
    const bevelAngle2 = isNum(tokens[idx]) ? parseFloat(tokens[idx++]) : undefined;
    const bevelDist2 = isNum(tokens[idx]) ? parseFloat(tokens[idx++]) : undefined;

    const pt: DstvContourPoint = {
      x,
      y,
      ref,
      notchTool,
      radius,
      bevelAngle1,
      bevelDist1,
      bevelAngle2,
      bevelDist2,
    };

    currentPoints.push(pt);

    // If contour closed back on its first point (and has at least 3 points), flush it
    if (currentPoints.length >= 3 && !notchTool) {
      const first = currentPoints[0];
      if (Math.abs(first.x - x) < 1e-4 && Math.abs(first.y - y) < 1e-4) {
        flushContour();
      }
    }
  }

  flushContour();
  return contours;
}

function parseHoleBlock(lines: string[]): DstvHole[] {
  const holes: DstvHole[] = [];
  let currentFace: DstvFace = 'v';

  for (const rawLine of lines) {
    if (!rawLine.trim()) continue;
    const tokens = tokenizeDstvLine(rawLine);
    if (tokens.length === 0) continue;

    let idx = 0;
    if (tokens[idx] && isFaceToken(tokens[idx])) {
      currentFace = tokens[idx++].toLowerCase() as DstvFace;
    }

    if (!isNum(tokens[idx])) continue;
    const x = parseFloat(tokens[idx++]);

    let ref: 'o' | 'u' | 's' | undefined;
    if (tokens[idx] && isRefToken(tokens[idx])) {
      ref = tokens[idx++].toLowerCase() as 'o' | 'u' | 's';
    }

    if (!isNum(tokens[idx])) continue;
    const y = parseFloat(tokens[idx++]);

    let holeType: DstvHoleType = 'complete';
    if (tokens[idx] && !isNum(tokens[idx])) {
      const flag = tokens[idx++].toLowerCase();
      if (flag === 'g') holeType = 'thread';
      else if (flag === 'l') holeType = 'left_thread';
      else if (flag === 'm') holeType = 'mark';
      else if (flag === 's') holeType = 'countersink';
    }

    const diameter = isNum(tokens[idx]) ? parseFloat(tokens[idx++]) : 0;
    const depth = isNum(tokens[idx]) ? parseFloat(tokens[idx++]) : 0;

    let isSlot = false;
    let slotWidth = 0;
    let slotHeight = 0;
    let slotAngle = 0;
    let countersinkAngle: number | undefined;

    if (tokens[idx] && tokens[idx].toLowerCase() === 'l') {
      isSlot = true;
      idx++;
      slotWidth = isNum(tokens[idx]) ? parseFloat(tokens[idx++]) : 0;
      slotHeight = isNum(tokens[idx]) ? parseFloat(tokens[idx++]) : 0;
      slotAngle = isNum(tokens[idx]) ? parseFloat(tokens[idx++]) : 0;
    } else if (holeType === 'countersink' && isNum(tokens[idx])) {
      // Countersink can have 0.0 0.0 90.0 (see DSTV p.11)
      const n1 = parseFloat(tokens[idx++]);
      const n2 = isNum(tokens[idx]) ? parseFloat(tokens[idx++]) : 0;
      const n3 = isNum(tokens[idx]) ? parseFloat(tokens[idx++]) : 0;
      countersinkAngle = n3 || n2 || n1 || undefined;
    }

    holes.push({
      face: currentFace,
      x,
      y,
      ref,
      holeType,
      diameter,
      depth,
      isSlot,
      slotWidth,
      slotHeight,
      slotAngle,
      countersinkAngle,
    });
  }

  return holes;
}

function parseNumerationBlock(lines: string[]): DstvNumeration[] {
  const items: DstvNumeration[] = [];
  let currentFace: DstvFace = 'v';

  for (const rawLine of lines) {
    if (!rawLine.trim()) continue;
    // Match: optional face, x, optional ref, y, angle, height, optional r/z flag, text
    const m = rawLine.match(
      /^\s*([vouhVOUH])?\s*([+-]?\d+(?:\.\d+)?)\s*([ousOUS])?\s*([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s*([rzRZ])?\s+(.*)$/
    );
    if (!m) continue;

    if (m[1]) currentFace = m[1].toLowerCase() as DstvFace;
    const x = parseFloat(m[2]);
    const ref = m[3] ? (m[3].toLowerCase() as 'o' | 'u' | 's') : undefined;
    const y = parseFloat(m[4]);
    const angle = parseFloat(m[5]);
    const height = parseFloat(m[6]);
    const flag = m[7] ? (m[7].toLowerCase() as 'r' | 'z') : undefined;
    const text = (m[8] ?? '').trim();

    items.push({
      face: currentFace,
      x,
      y,
      ref,
      angle,
      height,
      flag,
      text,
    });
  }

  return items;
}

function parseCutBlock(lines: string[]): DstvCut[] {
  const cuts: DstvCut[] = [];
  for (const rawLine of lines) {
    if (!rawLine.trim()) continue;
    const nums = tokenizeDstvLine(rawLine)
      .filter(isNum)
      .map(parseFloat);
    if (nums.length >= 6) {
      cuts.push({
        point: [nums[0], nums[1], nums[2]],
        normal: [nums[3], nums[4], nums[5]],
      });
    }
  }
  return cuts;
}

function parseBendBlock(lines: string[]): DstvBend[] {
  const bends: DstvBend[] = [];
  for (const rawLine of lines) {
    if (!rawLine.trim()) continue;
    const nums = tokenizeDstvLine(rawLine)
      .filter(isNum)
      .map(parseFloat);
    if (nums.length >= 5) {
      bends.push({
        x1: nums[0],
        y1: nums[1],
        x2: nums[2],
        y2: nums[3],
        angle: nums[4],
        radius: nums[5] ?? 0,
      });
    }
  }
  return bends;
}

function parseProfileSectionBlock(lines: string[]): DstvProfileSectionContour[] {
  const sections: DstvProfileSectionContour[] = [];
  let current: DstvProfileSectionContour | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const isExt = trimmed.startsWith('+');
    const isInt = trimmed.startsWith('-');
    const rest = isExt || isInt ? trimmed.slice(1) : trimmed;
    const nums = tokenizeDstvLine(rest).filter(isNum).map(parseFloat);
    if (nums.length < 2) continue;

    const extFlag = isInt ? false : true;
    if (!current || current.isExternal !== extFlag) {
      if (current && current.points.length > 0) sections.push(current);
      current = { isExternal: extFlag, points: [] };
    }
    current.points.push({ y: nums[0], z: nums[1], radius: nums[2] ?? 0 });
  }
  if (current && current.points.length > 0) sections.push(current);
  return sections;
}

function parseInfoBlock(lines: string[]): { key: string; value: string }[] {
  const infos: { key: string; value: string }[] = [];
  for (const rawLine of lines) {
    const colonIdx = rawLine.indexOf(':');
    if (colonIdx !== -1) {
      infos.push({
        key: rawLine.slice(0, colonIdx).trim(),
        value: rawLine.slice(colonIdx + 1).trim(),
      });
    }
  }
  return infos;
}

export function parseDstv(rawText: string, fileName = 'part.nc1'): DstvFile {
  const allLines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const comments: string[] = [];
  const warnings: string[] = [];

  // Find ST start
  let lineIdx = 0;
  while (lineIdx < allLines.length) {
    const line = allLines[lineIdx];
    if (line.startsWith('**')) {
      comments.push(line.slice(2).trim());
      lineIdx++;
      continue;
    }
    if (isBlockCode(line) === 'ST') {
      lineIdx++;
      break;
    }
    lineIdx++;
  }

  // Read 24 header lines (skipping ** comments, keeping blank lines!)
  const headerLines: string[] = [];
  while (lineIdx < allLines.length && headerLines.length < 24) {
    const line = allLines[lineIdx];
    if (line.startsWith('**')) {
      comments.push(line.slice(2).trim());
      lineIdx++;
      continue;
    }
    // Safety: if a block code appears early before 24 header lines
    const maybeCode = isBlockCode(line);
    if (maybeCode && maybeCode !== '**') {
      warnings.push(`Header ended early at line ${lineIdx + 1} before block ${maybeCode}`);
      break;
    }
    headerLines.push(line);
    lineIdx++;
  }

  const header = parseHeader(headerLines);

  // Collect blocks until EN
  const externalContours: DstvContour[] = [];
  const internalContours: DstvContour[] = [];
  const holes: DstvHole[] = [];
  const numerations: DstvNumeration[] = [];
  const markings: DstvContour[] = [];
  const cuts: DstvCut[] = [];
  const bends: DstvBend[] = [];
  const profileSections: DstvProfileSectionContour[] = [];
  const infos: { key: string; value: string }[] = [];

  let currentBlock: string | null = null;
  let blockLines: string[] = [];

  const flushBlock = () => {
    if (!currentBlock) return;
    switch (currentBlock) {
      case 'AK':
        externalContours.push(...parseContourBlock(blockLines, 'AK'));
        break;
      case 'IK':
        internalContours.push(...parseContourBlock(blockLines, 'IK'));
        break;
      case 'PU':
        markings.push(...parseContourBlock(blockLines, 'PU'));
        break;
      case 'KO':
        markings.push(...parseContourBlock(blockLines, 'KO'));
        break;
      case 'BO':
        holes.push(...parseHoleBlock(blockLines));
        break;
      case 'SI':
        numerations.push(...parseNumerationBlock(blockLines));
        break;
      case 'SC':
        cuts.push(...parseCutBlock(blockLines));
        break;
      case 'KA':
        bends.push(...parseBendBlock(blockLines));
        break;
      case 'PR':
        profileSections.push(...parseProfileSectionBlock(blockLines));
        break;
      case 'IN':
        infos.push(...parseInfoBlock(blockLines));
        break;
      default:
        break;
    }
    blockLines = [];
  };

  while (lineIdx < allLines.length) {
    const line = allLines[lineIdx++];
    if (line.startsWith('**')) {
      comments.push(line.slice(2).trim());
      continue;
    }
    const code = isBlockCode(line);
    if (code) {
      flushBlock();
      if (code === 'EN') {
        currentBlock = null;
        break;
      }
      currentBlock = code;
    } else if (currentBlock) {
      blockLines.push(line);
    }
  }
  flushBlock();

  return {
    fileName,
    rawText,
    comments,
    header,
    externalContours,
    internalContours,
    holes,
    numerations,
    markings,
    cuts,
    bends,
    profileSections,
    infos,
    warnings,
  };
}
