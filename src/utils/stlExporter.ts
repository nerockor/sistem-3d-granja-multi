import * as THREE from 'three';
import { ClonePlacement, Vec3Mm } from '../types/studio';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _ab = new THREE.Vector3();
const _ac = new THREE.Vector3();
const _normal = new THREE.Vector3();

/**
 * Converts Three.js Y-up (x, y, z) to standard 3D slicer Z-up (x, -z, y)
 * which is a proper +90 deg X rotation preserving triangle winding.
 */
function toSlicerCoords(v: THREE.Vector3, offsetX: number, offsetZ: number): [number, number, number] {
  const wx = v.x + offsetX;
  const wy = v.y;
  const wz = v.z + offsetZ;
  return [wx, -wz, wy];
}

export function exportBinarySTL(params: {
  geometry: THREE.BufferGeometry;
  scale: Vec3Mm;
  placements: ClonePlacement[];
  filename: string;
}): void {
  const { geometry, scale, placements, filename } = params;
  const pos = geometry.attributes.position;
  if (!pos) return;

  const index = geometry.index;
  const rawTrisPerPart = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);

  // Pass 1: filter out any degenerate / zero-area triangles so slicers (Creality Print / Bambu Studio)
  // never receive corrupt faces or NaN normals.
  const validTriIndices: number[] = [];
  const arr = index ? index.array : null;
  for (let t = 0; t < rawTrisPerPart; t++) {
    const base = t * 3;
    const i0 = arr ? arr[base] : base;
    const i1 = arr ? arr[base + 1] : base + 1;
    const i2 = arr ? arr[base + 2] : base + 2;

    _a.set(pos.getX(i0) * scale.x, pos.getY(i0) * scale.y, pos.getZ(i0) * scale.z);
    _b.set(pos.getX(i1) * scale.x, pos.getY(i1) * scale.y, pos.getZ(i1) * scale.z);
    _c.set(pos.getX(i2) * scale.x, pos.getY(i2) * scale.y, pos.getZ(i2) * scale.z);

    _ab.subVectors(_b, _a);
    _ac.subVectors(_c, _a);
    _normal.crossVectors(_ab, _ac);
    if (_normal.lengthSq() > 1e-12 && Number.isFinite(_normal.x + _normal.y + _normal.z)) {
      validTriIndices.push(i0, i1, i2);
    }
  }

  const trisPerPart = validTriIndices.length / 3;
  const totalTriangles = trisPerPart * placements.length;
  if (totalTriangles === 0) return;

  // Binary STL: 80-byte header + 4-byte uint32 count + 50 bytes per triangle
  const bufferLength = 84 + totalTriangles * 50;
  const buffer = new ArrayBuffer(bufferLength);
  const view = new DataView(buffer);

  const headerText = '3D Forge & Pre-Slicer Studio Binary STL (mm, Z-up)';
  for (let i = 0; i < 80; i++) {
    view.setUint8(i, i < headerText.length ? headerText.charCodeAt(i) : 0x20);
  }
  view.setUint32(80, totalTriangles, true);

  let offset = 84;

  const writeTri = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number]
  ) => {
    _a.set(p0[0], p0[1], p0[2]);
    _b.set(p1[0], p1[1], p1[2]);
    _c.set(p2[0], p2[1], p2[2]);

    _ab.subVectors(_b, _a);
    _ac.subVectors(_c, _a);
    _normal.crossVectors(_ab, _ac).normalize();

    view.setFloat32(offset, _normal.x, true);
    view.setFloat32(offset + 4, _normal.y, true);
    view.setFloat32(offset + 8, _normal.z, true);
    offset += 12;

    view.setFloat32(offset, p0[0], true);
    view.setFloat32(offset + 4, p0[1], true);
    view.setFloat32(offset + 8, p0[2], true);
    offset += 12;

    view.setFloat32(offset, p1[0], true);
    view.setFloat32(offset + 4, p1[1], true);
    view.setFloat32(offset + 8, p1[2], true);
    offset += 12;

    view.setFloat32(offset, p2[0], true);
    view.setFloat32(offset + 4, p2[1], true);
    view.setFloat32(offset + 8, p2[2], true);
    offset += 12;

    view.setUint16(offset, 0, true);
    offset += 2;
  };

  for (const placement of placements) {
    for (let i = 0; i < validTriIndices.length; i += 3) {
      const i0 = validTriIndices[i];
      const i1 = validTriIndices[i + 1];
      const i2 = validTriIndices[i + 2];

      _a.set(pos.getX(i0) * scale.x, pos.getY(i0) * scale.y, pos.getZ(i0) * scale.z);
      _b.set(pos.getX(i1) * scale.x, pos.getY(i1) * scale.y, pos.getZ(i1) * scale.z);
      _c.set(pos.getX(i2) * scale.x, pos.getY(i2) * scale.y, pos.getZ(i2) * scale.z);

      writeTri(
        toSlicerCoords(_a, placement.x, placement.z),
        toSlicerCoords(_b, placement.x, placement.z),
        toSlicerCoords(_c, placement.x, placement.z)
      );
    }
  }

  const blob = new Blob([buffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.stl') ? filename : `${filename}.stl`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
