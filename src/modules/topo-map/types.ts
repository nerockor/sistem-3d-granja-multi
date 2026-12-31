import type * as THREE from 'three';
import type { Vec3Mm } from '../../types/studio';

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
