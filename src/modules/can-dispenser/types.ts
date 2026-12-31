import type * as THREE from 'three';
import type { Vec3Mm } from '../../types/studio';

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
