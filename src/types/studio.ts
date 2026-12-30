import type * as THREE from 'three';

export type PrinterId = 'creality-k2-pro' | 'creality-sparkx-i7';

export type MaterialId = 'pla_plus' | 'petg' | 'tpu_95a' | 'asa';

export type NozzleDiameter = 0.4 | 0.6;

export type ViewMode = 'solid' | 'wireframe' | 'xray';

export type AIModelId = 'gemini-4-argon' | 'gemini-3.1-pro-preview' | 'gemini-4-hydrogen';

export interface Vec3Mm {
  x: number;
  y: number;
  z: number;
}

export interface ClonePlacement {
  x: number;
  z: number;
}

export interface PrinterProfile {
  id: PrinterId;
  name: string;
  shortName: string;
  volumeMm: Vec3Mm;
  architecture: string;
  warmupMinutes: number;
}

export interface MaterialProfile {
  id: MaterialId;
  name: string;
  densityGcm3: number;
  nozzleTempC: number;
  bedTempC: number;
  previewColor: string;
  notes: string;
}

export interface SlicerConfig {
  nozzleDiameter: NozzleDiameter;
  materialId: MaterialId;
  infillPercent: number;
  wallCount: number;
}

export interface OutOfBoundsFlags {
  x: boolean;
  y: boolean;
  z: boolean;
  any: boolean;
}

export interface SlicerMetrics {
  singleVolumeCm3: number;
  totalVolumeCm3: number;
  surfaceAreaCm2: number;
  finalDimensionsMm: Vec3Mm;
  bedFootprintMm: { width: number; depth: number; height: number };
  weightGrams: number;
  filamentMeters: number;
  estimatedMinutes: number;
  volumetricFlowMm3s: number;
  outOfBounds: OutOfBoundsFlags;
}

export interface PartVersion {
  id: string;
  title: string;
  summary: string;
  prompt: string;
  hasSketch: boolean;
  modelUsed: string;
  code: string;
  createdAt: string;
}

export interface PromptPreset {
  id: string;
  title: string;
  category: string;
  prompt: string;
  summary: string;
  code: string;
}

export type StudioMode = 'cad' | 'topo' | 'tray' | 'can-dispenser';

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

export interface CountrySummary {
  id: string;
  name: string;
  bbox: [number, number, number, number];
}

export interface GeoFeature {
  type: 'Feature';
  id?: string | number;
  properties?: Record<string, unknown>;
  geometry: {
    type: 'Polygon' | 'MultiPolygon';
    coordinates: number[][][] | number[][][][];
  };
}

export interface CountryGeoPayload {
  id: string;
  name: string;
  bbox: [number, number, number, number];
  feature: GeoFeature;
  lakes: GeoFeature[];
}

export interface TopoConfig {
  countryId: string;
  countryName: string;
  maxSizeMm: number;
  verticalExaggeration: number;
  baseThicknessMm: number;
  gridResolution: number;
  ledChannelEnabled: boolean;
}

export interface TopoBuildResult {
  geometry: THREE.BufferGeometry;
  naturalSizeMm: Vec3Mm;
  triangleCount: number;
  topVertexCount: number;
  maxAltitudeM: number;
  maxReliefMm: number;
  gridResolution: number;
}

// ============================================================================
// 2-Can Push-Through Dispenser Module (Phase 1: Core Mechanics + Phase 2 Hooks)
// ============================================================================

export type CanPresetId = 'std-355' | 'slim-250' | 'sleek-355' | 'tall-473' | 'custom';

export interface CanDispenserConfig {
  presetId: CanPresetId;
  /** External body diameter of one beverage can (mm), e.g. 66.0 mm for 355/473 ml */
  canDiameterMm: number;
  /** Total height of one beverage can (mm), e.g. 122.0 mm for 355 ml */
  canHeightMm: number;
  /** Diametral sliding clearance inside barrel (mm), e.g. 1.0 mm = 0.5 mm/side */
  clearanceMm: number;
  /** Structural outer wall thickness (mm), min 4 FDM perimeters */
  wallThicknessMm: number;
  /** Exposed drinking top of the upper can protruding above the collar (mm) */
  topExposeMm: number;
  /** Number of flexible compliant retention tabs around circumference (4, 6, or 8) */
  tabCount: number;
  /** Radial inward interference of bottom retention lips (mm) — calibrates push-in force & hold */
  bottomRetentionMm: number;
  /** Radial inward interference of upper stabilizing collar bead (mm) */
  topRetentionMm: number;
  /** Length of flexible compliant spring beam for bottom tabs (mm) */
  bottomTabLengthMm: number;
  /** Mid-level compliant load-sharing tabs to support the upper can independently */
  midSupportEnabled: boolean;
  /** Height from dispenser base (Y = 0) to the mid-level upper-can support seat (mm) */
  midSupportHeightMm: number;
  /** Radial inward interference of mid-level load-bearing tabs (mm) */
  midRetentionMm: number;
  /** Phase 2 extension hook: external surface customization (kept modular for future tabs) */
  decorMode: 'smooth';
}

export interface CanDispenserFdmReport {
  effectiveOuterDiameterMm: number;
  effectiveInnerDiameterMm: number;
  effectiveTotalHeightMm: number;
  effectiveWallThicknessMm: number;
  effectiveBottomPinchDiameterMm: number;
  effectiveTopPinchDiameterMm: number;
  midSupportEnabled: boolean;
  effectiveMidTabCount: number;
  effectiveMidSupportHeightMm: number;
  effectiveMidPinchDiameterMm: number;
  midSupportMinHeightMm: number;
  midSupportMaxHeightMm: number;
  maxOverhangDeg: number;
  fitsPrinterHeight: boolean;
  warnings: string[];
}

export interface CanDispenserBarrelSpec {
  outerRadiusMm: number;
  barrelStartYMm: number;
  barrelEndYMm: number;
  midZoneStartYMm?: number;
  midZoneEndYMm?: number;
}

export interface CanDispenserBuildResult {
  geometry: THREE.BufferGeometry;
  naturalSizeMm: Vec3Mm;
  triangleCount: number;
  fdmReport: CanDispenserFdmReport;
  /** Clean cylindrical surface bounds exposed for Phase 2 text/logo/grip wrapping */
  barrelSpec: CanDispenserBarrelSpec;
}


