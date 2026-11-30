export type DstvFace = 'v' | 'o' | 'u' | 'h';

export type DstvProfileCode =
  | 'I'
  | 'L'
  | 'U'
  | 'B'
  | 'RU'
  | 'RO'
  | 'M'
  | 'C'
  | 'T'
  | 'SO'
  | string;

export interface DstvHeader {
  orderId: string;
  drawingId: string;
  phaseId: string;
  pieceId: string;
  steelQuality: string;
  quantity: number;
  profile: string;
  codeProfile: DstvProfileCode;
  length: number;
  sawLength?: number;
  profileHeight: number;
  flangeWidth: number;
  flangeThickness: number;
  webThickness: number;
  radius: number;
  weightByMeter: number;
  paintingSurfaceByMeter: number;
  webStartCut: number;
  webEndCut: number;
  flangeStartCut: number;
  flangeEndCut: number;
  textInfo: [string, string, string, string];
}

export interface DstvContourPoint {
  x: number;
  y: number;
  ref?: 'o' | 'u' | 's';
  /** Notch tool marker ('t' = tangential, 'w' = hole); marks an info-only corner line per DSTV p.14 */
  notchTool?: 't' | 'w';
  /** Radius of arc from this point to the next point. >0 CCW, <0 CW, 0 = straight line */
  radius: number;
  bevelAngle1?: number;
  bevelDist1?: number;
  bevelAngle2?: number;
  bevelDist2?: number;
}

export interface DstvContour {
  face: DstvFace;
  type: 'AK' | 'IK' | 'PU' | 'KO';
  points: DstvContourPoint[];
}

export type DstvHoleType = 'complete' | 'thread' | 'left_thread' | 'mark' | 'countersink';

export interface DstvHole {
  face: DstvFace;
  x: number;
  y: number;
  ref?: 'o' | 'u' | 's';
  holeType: DstvHoleType;
  diameter: number;
  depth: number;
  /** Present if slotted or rectangular hole (marker 'l') */
  isSlot: boolean;
  slotWidth: number;
  slotHeight: number;
  slotAngle: number;
  /** Countersink angle (if present on 's' holes) */
  countersinkAngle?: number;
}

export interface DstvNumeration {
  face: DstvFace;
  x: number;
  y: number;
  ref?: 'o' | 'u' | 's';
  angle: number;
  height: number;
  flag?: 'r' | 'z';
  text: string;
}

export interface DstvCut {
  point: [number, number, number];
  normal: [number, number, number];
}

export interface DstvBend {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  angle: number;
  radius: number;
}

export interface DstvProfileSectionContour {
  isExternal: boolean; // '+' external, '-' internal
  points: { y: number; z: number; radius: number }[];
}

export interface DstvFile {
  fileName: string;
  rawText: string;
  comments: string[];
  header: DstvHeader;
  externalContours: DstvContour[];
  internalContours: DstvContour[];
  holes: DstvHole[];
  numerations: DstvNumeration[];
  markings: DstvContour[]; // PU and KO
  cuts: DstvCut[];
  bends: DstvBend[];
  profileSections: DstvProfileSectionContour[];
  infos: { key: string; value: string }[];
  warnings: string[];
}
