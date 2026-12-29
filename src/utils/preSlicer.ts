import * as THREE from 'three';
import {
  ClonePlacement,
  MaterialProfile,
  PrinterProfile,
  SlicerConfig,
  SlicerMetrics,
  Vec3Mm,
} from '../types/studio';

const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _cross = new THREE.Vector3();

/**
 * Computes exact volume (mm³) and surface area (mm²) using the signed triangle volume
 * formula over a Three.js BufferGeometry with an applied scale factor.
 */
export function computeScaledVolumeAndArea(
  geometry: THREE.BufferGeometry,
  scale: Vec3Mm
): { volumeMm3: number; surfaceAreaMm2: number } {
  const pos = geometry.attributes.position;
  if (!pos) return { volumeMm3: 0, surfaceAreaMm2: 0 };

  const index = geometry.index;
  const sx = scale.x;
  const sy = scale.y;
  const sz = scale.z;

  let signedVolume = 0;
  let surfaceArea = 0;

  if (index) {
    const arr = index.array;
    for (let i = 0; i < arr.length; i += 3) {
      const i0 = arr[i];
      const i1 = arr[i + 1];
      const i2 = arr[i + 2];

      _v0.set(pos.getX(i0) * sx, pos.getY(i0) * sy, pos.getZ(i0) * sz);
      _v1.set(pos.getX(i1) * sx, pos.getY(i1) * sy, pos.getZ(i1) * sz);
      _v2.set(pos.getX(i2) * sx, pos.getY(i2) * sy, pos.getZ(i2) * sz);

      _cross.crossVectors(_v1, _v2);
      signedVolume += _v0.dot(_cross) / 6;

      _e1.subVectors(_v1, _v0);
      _e2.subVectors(_v2, _v0);
      _cross.crossVectors(_e1, _e2);
      surfaceArea += _cross.length() * 0.5;
    }
  } else {
    const count = pos.count;
    for (let i = 0; i < count; i += 3) {
      _v0.set(pos.getX(i) * sx, pos.getY(i) * sy, pos.getZ(i) * sz);
      _v1.set(pos.getX(i + 1) * sx, pos.getY(i + 1) * sy, pos.getZ(i + 1) * sz);
      _v2.set(pos.getX(i + 2) * sx, pos.getY(i + 2) * sy, pos.getZ(i + 2) * sz);

      _cross.crossVectors(_v1, _v2);
      signedVolume += _v0.dot(_cross) / 6;

      _e1.subVectors(_v1, _v0);
      _e2.subVectors(_v2, _v0);
      _cross.crossVectors(_e1, _e2);
      surfaceArea += _cross.length() * 0.5;
    }
  }

  return {
    volumeMm3: Math.abs(signedVolume),
    surfaceAreaMm2: surfaceArea,
  };
}

/**
 * Packs N identical parts on the build plate with an exact 5 mm clearance margin.
 */
export function computeCloneGridLayout(
  partWidthMm: number,
  partDepthMm: number,
  cloneCount: number,
  marginMm = 5
): { placements: ClonePlacement[]; totalWidthMm: number; totalDepthMm: number } {
  const count = Math.max(1, Math.round(cloneCount));
  if (count === 1) {
    return {
      placements: [{ x: 0, z: 0 }],
      totalWidthMm: partWidthMm,
      totalDepthMm: partDepthMm,
    };
  }

  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);

  const stepX = partWidthMm + marginMm;
  const stepZ = partDepthMm + marginMm;

  const totalWidthMm = cols * partWidthMm + (cols - 1) * marginMm;
  const totalDepthMm = rows * partDepthMm + (rows - 1) * marginMm;

  const placements: ClonePlacement[] = [];
  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);

    // Center the last row if partially filled for neat bed balance
    const itemsInThisRow = row === rows - 1 ? count - row * cols : cols;
    const rowWidth = itemsInThisRow * partWidthMm + (itemsInThisRow - 1) * marginMm;

    const x = -rowWidth / 2 + partWidthMm / 2 + col * stepX;
    const z = -totalDepthMm / 2 + partDepthMm / 2 + row * stepZ;
    placements.push({ x, z });
  }

  return { placements, totalWidthMm, totalDepthMm };
}

export function calculatePreSlicerMetrics(params: {
  geometry: THREE.BufferGeometry;
  naturalSizeMm: Vec3Mm;
  targetSizeMm: Vec3Mm;
  cloneCount: number;
  partOffsetXZ: ClonePlacement;
  printer: PrinterProfile;
  material: MaterialProfile;
  slicerConfig: SlicerConfig;
}): SlicerMetrics {
  const {
    geometry,
    naturalSizeMm,
    targetSizeMm,
    cloneCount,
    partOffsetXZ,
    printer,
    material,
    slicerConfig,
  } = params;

  const scale: Vec3Mm = {
    x: targetSizeMm.x / Math.max(0.001, naturalSizeMm.x),
    y: targetSizeMm.y / Math.max(0.001, naturalSizeMm.y),
    z: targetSizeMm.z / Math.max(0.001, naturalSizeMm.z),
  };

  const { volumeMm3, surfaceAreaMm2 } = computeScaledVolumeAndArea(geometry, scale);

  const layout = computeCloneGridLayout(targetSizeMm.x, targetSizeMm.z, cloneCount, 5);

  const singleVolumeCm3 = volumeMm3 / 1000;
  const totalVolumeCm3 = singleVolumeCm3 * cloneCount;
  const surfaceAreaCm2 = surfaceAreaMm2 / 100;

  // Shell volume based on perimeter wall count * nozzle diameter + top/bottom skin
  const wallThicknessMm = slicerConfig.wallCount * slicerConfig.nozzleDiameter;
  const topBottomMm = Math.max(0.8, slicerConfig.nozzleDiameter * 3);
  const effectiveShellDepthMm = wallThicknessMm * 0.72 + topBottomMm * 0.28;

  const shellVolMm3 = Math.min(volumeMm3, surfaceAreaMm2 * effectiveShellDepthMm);
  const interiorVolMm3 = Math.max(0, volumeMm3 - shellVolMm3);
  const infillRatio = Math.min(1, Math.max(0.1, slicerConfig.infillPercent / 100));
  const extrudedSingleMm3 = shellVolMm3 + interiorVolMm3 * infillRatio;
  const totalExtrudedMm3 = extrudedSingleMm3 * cloneCount;

  const weightGrams = (totalExtrudedMm3 / 1000) * material.densityGcm3;

  // 1.75 mm filament cross-section area = pi * (0.875)^2 ≈ 2.40528 mm²
  const filamentAreaMm2 = Math.PI * Math.pow(1.75 / 2, 2);
  const filamentMeters = totalExtrudedMm3 / filamentAreaMm2 / 1000;

  // CoreXY volumetric flow rate: 0.4 mm ≈ 14 mm³/s, 0.6 mm ≈ 22 mm³/s
  const volumetricFlowMm3s = slicerConfig.nozzleDiameter === 0.4 ? 14 : 22;
  const effectiveFlowFactor = 0.78; // Real-world outer-wall & corner accel factor
  const extrusionSeconds = totalExtrudedMm3 / (volumetricFlowMm3s * effectiveFlowFactor);

  // Layer-change & travel overhead
  const layerHeight = slicerConfig.nozzleDiameter === 0.4 ? 0.2 : 0.28;
  const layerCount = Math.max(1, targetSizeMm.y / layerHeight);
  const travelOverheadSeconds = layerCount * (0.28 + cloneCount * 0.14);

  const warmupSeconds = printer.warmupMinutes * 60;
  const estimatedMinutes = Math.max(
    1,
    Math.round((extrusionSeconds + travelOverheadSeconds + warmupSeconds) / 60)
  );

  // Check build volume boundaries including center offset & clone footprint
  const halfBedX = printer.volumeMm.x / 2;
  const halfBedZ = printer.volumeMm.z / 2;

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  if (cloneCount === 1) {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    minX = box.min.x * scale.x + partOffsetXZ.x;
    maxX = box.max.x * scale.x + partOffsetXZ.x;
    minZ = box.min.z * scale.z + partOffsetXZ.z;
    maxZ = box.max.z * scale.z + partOffsetXZ.z;
  } else {
    for (const p of layout.placements) {
      minX = Math.min(minX, p.x - targetSizeMm.x / 2);
      maxX = Math.max(maxX, p.x + targetSizeMm.x / 2);
      minZ = Math.min(minZ, p.z - targetSizeMm.z / 2);
      maxZ = Math.max(maxZ, p.z + targetSizeMm.z / 2);
    }
  }

  const outX = minX < -halfBedX - 0.05 || maxX > halfBedX + 0.05;
  const outZ = minZ < -halfBedZ - 0.05 || maxZ > halfBedZ + 0.05;
  const outY = targetSizeMm.y > printer.volumeMm.y + 0.05;

  return {
    singleVolumeCm3,
    totalVolumeCm3,
    surfaceAreaCm2,
    finalDimensionsMm: {
      x: Number(targetSizeMm.x.toFixed(1)),
      y: Number(targetSizeMm.y.toFixed(1)),
      z: Number(targetSizeMm.z.toFixed(1)),
    },
    bedFootprintMm: {
      width: Number(layout.totalWidthMm.toFixed(1)),
      depth: Number(layout.totalDepthMm.toFixed(1)),
      height: Number(targetSizeMm.y.toFixed(1)),
    },
    weightGrams,
    filamentMeters,
    estimatedMinutes,
    volumetricFlowMm3s,
    outOfBounds: {
      x: outX,
      y: outY,
      z: outZ,
      any: outX || outY || outZ,
    },
  };
}
