// ============================================================================
// Shared Studio Core Types (Printers, Filaments, Slicer, Viewport, Modes)
// Piece-specific types live isolated in src/modules/<piece>/types.ts and are
// re-exported below for convenience.
// ============================================================================

export type PrinterId = 'creality-k2-pro' | 'creality-sparkx-i7';

export type MaterialId = 'pla_plus' | 'petg' | 'tpu_95a' | 'asa';

export type NozzleDiameter = 0.4 | 0.6;

export type ViewMode = 'solid' | 'wireframe' | 'xray';

export type StudioMode = 'cad' | 'topo' | 'tray' | 'can-dispenser';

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

// Re-export isolated piece module types (single source of truth per module)
export * from '../modules/cad-piece/types';
export * from '../modules/topo-map/types';
export * from '../modules/trays/types';
export * from '../modules/can-dispenser/types';
