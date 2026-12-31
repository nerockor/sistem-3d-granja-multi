import {
  TrayConfig,
  TrayInterior,
  TrayPattern,
  TrayQuiltAccent,
  TrayQuiltStyle,
  TrayRimProfile,
  TrayShape,
  TrayTextBevelStyle,
  TrayTextSideConfig,
  TrayTextSideId,
} from './types';

export type TrayKitPieceId =
  | 'jewelry-tray'
  | 'key-tray'
  | 'brush-holder'
  | 'sponge-pot'
  | 'lidded-jar'
  | 'tissue-box';

export type TrayKitSilhouette = 'rounded' | 'prism';

/**
 * Snapshot of all exterior aesthetic parameters shared across every piece of a Kit/Collection.
 * Kept strictly separated from functional geometry (shape, dimensions, divisions, lid).
 */
export interface TrayKitAestheticDNA {
  pattern: TrayPattern;
  patternDepthMm: number;
  patternDensity: number;
  /** Physical circumferential motif spacing (mm per repetition) from source piece */
  pitchMm: number;
  pillarTiltDeg: number;
  meltSpreadMm: number;
  meltHeightRatio: number;
  meltSeedDeg: number;
  puffyCloudDepthMm: number;
  quiltStyle: TrayQuiltStyle;
  quiltAccent: TrayQuiltAccent;
  textSides: Record<TrayTextSideId, TrayTextSideConfig>;
  textDepthMm: number;
  textBevelStyle: TrayTextBevelStyle;
  textBevelMm: number;
  textLetterSpacingMm: number;
  textScaleX: number;
  textAutoResizeEnabled: boolean;
  rimProfile: TrayRimProfile;
  rimRoundness: number;
  wallThicknessMm: number;
  bottomThicknessMm: number;
  interior: TrayInterior;
}

export interface TrayKitPieceSpec {
  id: TrayKitPieceId;
  label: string;
  subtitle: string;
  roundedShape: TrayShape;
  prismShape: TrayShape;
  widthMm: number;
  lengthMm: number;
  heightMm: number;
  lidEnabled: boolean;
  lidStyle: 'knob' | 'slot' | 'plain';
  lidSlotLengthMm?: number;
  lidSlotWidthMm?: number;
  lidKnobDiameterMm?: number;
  lidKnobHeightMm?: number;
}

export const TRAY_KIT_PIECES: TrayKitPieceSpec[] = [
  {
    id: 'jewelry-tray',
    label: 'Joyero / Anillos',
    subtitle: '190×85×26 mm',
    roundedShape: 'capsule',
    prismShape: 'rectangular',
    widthMm: 190,
    lengthMm: 85,
    heightMm: 26,
    lidEnabled: false,
    lidStyle: 'knob',
  },
  {
    id: 'key-tray',
    label: 'Bandeja Llaves',
    subtitle: '180×115×30 mm',
    roundedShape: 'oval',
    prismShape: 'rectangular',
    widthMm: 180,
    lengthMm: 115,
    heightMm: 30,
    lidEnabled: false,
    lidStyle: 'knob',
  },
  {
    id: 'brush-holder',
    label: 'Porta Brochas',
    subtitle: '88×88×108 mm',
    roundedShape: 'circular',
    prismShape: 'rectangular',
    widthMm: 88,
    lengthMm: 88,
    heightMm: 108,
    lidEnabled: false,
    lidStyle: 'knob',
  },
  {
    id: 'sponge-pot',
    label: 'Pote Esponjas',
    subtitle: '100×100×52 mm',
    roundedShape: 'circular',
    prismShape: 'rectangular',
    widthMm: 100,
    lengthMm: 100,
    heightMm: 52,
    lidEnabled: false,
    lidStyle: 'knob',
  },
  {
    id: 'lidded-jar',
    label: 'Alhajero c/ Tapa',
    subtitle: '105×105×58 mm',
    roundedShape: 'circular',
    prismShape: 'rectangular',
    widthMm: 105,
    lengthMm: 105,
    heightMm: 58,
    lidEnabled: true,
    lidStyle: 'knob',
    lidKnobDiameterMm: 22,
    lidKnobHeightMm: 16,
  },
  {
    id: 'tissue-box',
    label: 'Pañuelero',
    subtitle: '215×125×88 mm',
    roundedShape: 'rectangular',
    prismShape: 'rectangular',
    widthMm: 215,
    lengthMm: 125,
    heightMm: 88,
    lidEnabled: true,
    lidStyle: 'slot',
    lidSlotLengthMm: 118,
    lidSlotWidthMm: 22,
  },
];

/**
 * Analytical outer perimeter estimate (mm) for all 9 tray shapes.
 * Used to preserve identical physical motif width (mm/motif) across pieces of different sizes.
 */
export function estimateTrayPerimeterMm(
  shape: TrayShape,
  widthMm: number,
  lengthMm: number
): number {
  const w = Math.max(40, widthMm);
  const l = shape === 'circular' ? w : Math.max(40, lengthMm);
  switch (shape) {
    case 'circular':
      return Math.PI * w;
    case 'oval': {
      // Ramanujan ellipse perimeter approximation
      const a = w * 0.5;
      const b = l * 0.5;
      const h = Math.pow(a - b, 2) / Math.pow(a + b, 2);
      return Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
    }
    case 'capsule': {
      const r = Math.min(w, l) * 0.5;
      const straight = Math.max(0, Math.max(w, l) - 2 * r);
      return 2 * Math.PI * r + 2 * straight;
    }
    case 'arch': {
      const r = l * 0.5;
      const straight = Math.max(0, w - r);
      return Math.PI * r + 2 * straight + l;
    }
    case 'rectangular': {
      const cornerR = Math.min(w, l) * 0.12;
      return 2 * (w + l) - (8 - 2 * Math.PI) * cornerR;
    }
    case 'heart':
      return Math.PI * Math.sqrt((w * w + l * l) * 0.5) * 1.12;
    case 'paw':
      return Math.PI * Math.sqrt((w * w + l * l) * 0.5) * 1.24;
    case 'cloud':
      return Math.PI * ((w + l) * 0.5) * 1.16;
    case 'crescent':
      return Math.PI * ((w + l) * 0.5) * 1.22;
    default:
      return 2 * (w + l);
  }
}

export function getPatternDensityBounds(pattern: TrayPattern): { min: number; max: number } {
  if (pattern === 'melt') return { min: 6, max: 18 };
  if (pattern === 'puffy-cloud') return { min: 6, max: 14 };
  if (pattern === 'quilted') return { min: 10, max: 34 };
  return { min: 10, max: 56 };
}

/**
 * Captures the current exterior aesthetic settings + exact motif pitch (mm) as a locked Kit DNA.
 */
export function captureKitAestheticDNA(config: TrayConfig): TrayKitAestheticDNA {
  const perimeterMm = estimateTrayPerimeterMm(config.shape, config.widthMm, config.lengthMm);
  const bounds = getPatternDensityBounds(config.pattern);
  const effDensity = Math.max(bounds.min, Math.min(bounds.max, config.patternDensity));
  const pitchMm = Number(Math.max(4, perimeterMm / effDensity).toFixed(2));

  return {
    pattern: config.pattern,
    patternDepthMm: config.patternDepthMm,
    patternDensity: effDensity,
    pitchMm,
    pillarTiltDeg: config.pillarTiltDeg,
    meltSpreadMm: config.meltSpreadMm,
    meltHeightRatio: config.meltHeightRatio,
    meltSeedDeg: config.meltSeedDeg,
    puffyCloudDepthMm: config.puffyCloudDepthMm,
    quiltStyle: config.quiltStyle,
    quiltAccent: config.quiltAccent,
    textSides: {
      front: { ...config.textSides.front },
      back: { ...config.textSides.back },
      left: { ...config.textSides.left },
      right: { ...config.textSides.right },
    },
    textDepthMm: config.textDepthMm,
    textBevelStyle: config.textBevelStyle,
    textBevelMm: config.textBevelMm,
    textLetterSpacingMm: config.textLetterSpacingMm,
    textScaleX: config.textScaleX,
    textAutoResizeEnabled: config.textAutoResizeEnabled,
    rimProfile: config.rimProfile,
    rimRoundness: config.rimRoundness,
    wallThicknessMm: config.wallThicknessMm,
    bottomThicknessMm: config.bottomThicknessMm,
    interior: config.interior,
  };
}

/**
 * Computes the patternDensity for a target shape/dimensions so every piece in the Kit
 * maintains identical physical motif scale (mm/motif), avoiding squished or stretched textures.
 */
export function computeKitScaledDensity(
  dna: TrayKitAestheticDNA,
  targetShape: TrayShape,
  targetWidthMm: number,
  targetLengthMm: number,
  proportionalScale: boolean
): number {
  const bounds = getPatternDensityBounds(dna.pattern);
  if (!proportionalScale) {
    return Math.max(bounds.min, Math.min(bounds.max, dna.patternDensity));
  }
  const targetPerim = estimateTrayPerimeterMm(targetShape, targetWidthMm, targetLengthMm);
  let scaled = Math.round(targetPerim / Math.max(4, dna.pitchMm));
  // Keep quilted & symmetric patterns even so seams close cleanly around 360°
  if (dna.pattern === 'quilted' && scaled % 2 !== 0) {
    scaled += 1;
  }
  return Math.max(bounds.min, Math.min(bounds.max, scaled));
}

/**
 * Applies a Kit piece's functional geometry (shape, dimensions, clean 1x1 interior, lid)
 * while strictly injecting the locked exterior aesthetic DNA (never corrupting the set style).
 */
export function applyKitPieceWithDNA(
  current: TrayConfig,
  dna: TrayKitAestheticDNA,
  piece: TrayKitPieceSpec,
  silhouette: TrayKitSilhouette,
  proportionalScale: boolean
): TrayConfig {
  // 3D relief text requires flat faces -> automatically use prism (rectangular with soft corners)
  const effectiveSilhouette: TrayKitSilhouette = dna.pattern === 'text' ? 'prism' : silhouette;
  const targetShape: TrayShape =
    effectiveSilhouette === 'prism' ? piece.prismShape : piece.roundedShape;

  const targetW = piece.widthMm;
  const targetL = targetShape === 'circular' ? piece.widthMm : piece.lengthMm;
  const scaledDensity = computeKitScaledDensity(
    dna,
    targetShape,
    targetW,
    targetL,
    proportionalScale
  );

  return {
    ...current,
    // 1. Functional geometry from the selected Kit piece
    shape: targetShape,
    widthMm: targetW,
    lengthMm: targetL,
    heightMm: piece.heightMm,
    divisionStyle: 'grid',
    divisionsX: 1,
    divisionsZ: 1,
    gridSplitX: 0.5,
    gridSplitZ: 0.5,
    grid2x2Layout: 'cross',
    // Lids need a flat top rim; keep variableHeight disabled when piece has a lid
    variableHeightEnabled: piece.lidEnabled ? false : current.variableHeightEnabled,
    modularStandEnabled: false,
    lidEnabled: piece.lidEnabled,
    lidStyle: piece.lidStyle,
    lidPlacement: piece.lidEnabled ? 'fitted' : current.lidPlacement,
    lidSlotLengthMm: piece.lidSlotLengthMm ?? current.lidSlotLengthMm,
    lidSlotWidthMm: piece.lidSlotWidthMm ?? current.lidSlotWidthMm,
    lidKnobDiameterMm: piece.lidKnobDiameterMm ?? current.lidKnobDiameterMm,
    lidKnobHeightMm: piece.lidKnobHeightMm ?? current.lidKnobHeightMm,

    // 2. Locked exterior aesthetic DNA (100% preserved across the whole Kit!)
    pattern: dna.pattern,
    patternDepthMm: dna.patternDepthMm,
    patternDensity: scaledDensity,
    pillarTiltDeg: dna.pillarTiltDeg,
    meltSpreadMm: dna.meltSpreadMm,
    meltHeightRatio: dna.meltHeightRatio,
    meltSeedDeg: dna.meltSeedDeg,
    puffyCloudDepthMm: dna.puffyCloudDepthMm,
    quiltStyle: dna.quiltStyle,
    quiltAccent: dna.quiltAccent,
    textSides: {
      front: { ...dna.textSides.front },
      back: { ...dna.textSides.back },
      left: { ...dna.textSides.left },
      right: { ...dna.textSides.right },
    },
    textDepthMm: dna.textDepthMm,
    textBevelStyle: dna.textBevelStyle,
    textBevelMm: dna.textBevelMm,
    textLetterSpacingMm: dna.textLetterSpacingMm,
    textScaleX: dna.textScaleX,
    // Keep tall Kit prism pieces (brush holder, jar, tissue box) at their exact functional footprint
    textAutoResizeEnabled:
      dna.pattern === 'text' && piece.heightMm > 40
        ? false
        : dna.textAutoResizeEnabled,
    rimProfile: dna.rimProfile,
    rimRoundness: dna.rimRoundness,
    wallThicknessMm: dna.wallThicknessMm,
    bottomThicknessMm: dna.bottomThicknessMm,
    interior: dna.interior,
  };
}
