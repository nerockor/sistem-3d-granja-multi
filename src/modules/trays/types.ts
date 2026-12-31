import type * as THREE from 'three';
import type { Vec3Mm } from '../../types/studio';

export type TrayShape =
  | 'circular'
  | 'oval'
  | 'capsule'
  | 'rectangular'
  | 'heart'
  | 'paw'
  | 'cloud'
  | 'arch'
  | 'crescent';

export type TrayDivisionStyle = 'grid' | 'radial';

export type TrayGrid2x2Layout = 'cross' | 'left-full' | 'right-full' | 'top-full' | 'bottom-full';

export type TrayPattern =
  | 'pleated'
  | 'pillars'
  | 'melt'
  | 'puffy-cloud'
  | 'quilted'
  | 'text'
  | 'knit'
  | 'waves'
  | 'bubbles'
  | 'pearls'
  | 'cloud';

export type TrayQuiltStyle = 'diamond' | 'tufted';

export type TrayQuiltAccent = 'none' | 'buttons' | 'front-bow' | 'grid-bows';

export type TrayTextBevelStyle = 'rounded' | 'chamfer' | 'flat';

export type TrayTextSideId = 'front' | 'back' | 'left' | 'right';

export interface TrayTextSideConfig {
  enabled: boolean;
  text: string;
}

export type TrayInterior = 'straight' | 'concave';

export type TrayRimCurveStyle = 'ergonomic' | 'symmetric' | 'continuous';

export type TrayRimProfile = 'rounded' | 'inner-roll' | 'beveled' | 'flat';

export type TrayLidStyle = 'knob' | 'slot' | 'plain';

export type TrayLidKnobStyle = 'round' | 'cylinder' | 'bar';

export type TrayLidPlacement = 'bed' | 'fitted';

export interface TrayFdmReport {
  effectiveWidthMm: number;
  effectiveLengthMm: number;
  effectiveHeightMm: number;
  effectiveBaseThicknessMm: number;
  effectiveWallThicknessMm: number;
  effectiveCavityDepthMm: number;
  effectiveRimRadiusMm: number;
  effectivePatternDepthMm: number;
  effectiveDividerThicknessMm: number;
  effectiveDivisionsX: number;
  effectiveDivisionsZ: number;
  maxSafeDivisionsX: number;
  maxSafeDivisionsZ: number;
  effectiveCenterCircleDiameterMm: number;
  maxSafeCenterCircleDiameterMm: number;
  maxSafeHeightMm: number;
  warnings: string[];
}

export interface TrayConfig {
  shape: TrayShape;
  widthMm: number;
  lengthMm: number;
  heightMm: number;
  wallThicknessMm: number;
  bottomThicknessMm: number;
  rimProfile: TrayRimProfile;
  rimRoundness: number; // 0.15 .. 1.0 (percentage of max printable radius)
  pattern: TrayPattern;
  patternDepthMm: number;
  patternDensity: number;
  pillarTiltDeg: number; // -34 .. +34 deg gentle S-curve lean for 'pillars' (true 3D FDM overhang <= 45 deg)
  meltSpreadMm: number; // 4 .. 20 mm organic puddle flare at print bed for 'melt'
  meltHeightRatio: number; // 0.35 .. 0.95 height fraction reached by liquid wall folds
  meltSeedDeg: number; // 0 .. 360 deg phase shift for irregular melted lobes
  puffyCloudDepthMm: number; // 3 .. 14 mm 2-tier volumetric cloud puff swell (strictly <= 44° FDM)
  quiltStyle: TrayQuiltStyle; // 'diamond' (45° romboidal) | 'tufted' (almohadón ortogonal)
  quiltAccent: TrayQuiltAccent; // 'none' | 'buttons' | 'front-bow' | 'grid-bows'
  textSides: Record<TrayTextSideId, TrayTextSideConfig>;
  textDepthMm: number;
  textBevelStyle: TrayTextBevelStyle;
  textBevelMm: number;
  textLetterSpacingMm: number;
  textScaleX: number; // 0.65 .. 1.15 condense/stretch letter width
  textAutoResizeEnabled: boolean;
  interior: TrayInterior;
  divisionStyle: TrayDivisionStyle;
  divisionsX: number;
  divisionsZ: number;
  gridSplitX: number; // 0.22 .. 0.78 off-center X wall position (active only when divX === 2 && divZ <= 2)
  gridSplitZ: number; // 0.22 .. 0.78 off-center Z wall position (active only when divZ === 2 && divX <= 2)
  grid2x2Layout: TrayGrid2x2Layout; // 'cross' (4 cells) or T-layouts (3 asymmetric cells) for 2x2 only
  centerCircleDiameterMm: number;
  radialSpokeCount: number; // 2..6 radial compartments around center circle
  radialRotationDeg: number; // 0..360 deg (0° puts first spoke at -Z heart cleft)
  dividerThicknessMm: number;
  variableHeightEnabled: boolean;
  rimCurveStyle: TrayRimCurveStyle;
  rimAmplitudeMm: number;
  rimWaveCount: number;
  rimPhaseDeg: number;
  modularStandEnabled: boolean;
  dovetailToleranceMm: number;
  phoneTowerHeightMm: number;
  phoneTiltDeg: number;
  watchTowerHeightMm: number;
  // Independent Lid / Tapa system
  lidEnabled: boolean;
  lidStyle: TrayLidStyle;
  lidPlacement: TrayLidPlacement;
  lidThicknessMm: number; // 2.4 .. 5.5 mm top cap thickness
  lidToleranceMm: number; // 0.15 .. 0.60 mm clearance inside tray inner wall
  lidLipHeightMm: number; // 2.0 .. 6.5 mm inner locating step depth
  lidKnobStyle: TrayLidKnobStyle;
  lidKnobDiameterMm: number; // 14 .. 34 mm
  lidKnobHeightMm: number; // 12 .. 28 mm
  lidSlotLengthMm: number; // 35 .. 160 mm linear tissue/paper opening
  lidSlotWidthMm: number; // 12 .. 34 mm linear tissue/paper opening width
}

export interface TrayBuildResult {
  geometry: THREE.BufferGeometry;
  trayGeometry: THREE.BufferGeometry;
  standGeometry: THREE.BufferGeometry | null;
  lidGeometry: THREE.BufferGeometry | null;
  naturalSizeMm: Vec3Mm;
  triangleCount: number;
  compartmentCount: number;
  fdmReport: TrayFdmReport;
}
