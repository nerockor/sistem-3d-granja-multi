import * as THREE from 'three';
import {
  ADDITION,
  Brush,
  DIFFERENCE,
  Evaluator,
  INTERSECTION,
  SUBTRACTION,
} from 'three-bvh-csg';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Vec3Mm } from '../../types/studio';

export interface EvaluatedPartResult {
  geometry: THREE.BufferGeometry;
  naturalSizeMm: Vec3Mm;
  triangleCount: number;
}

function toCleanBrush(input: THREE.BufferGeometry | THREE.Mesh | Brush): Brush {
  let geo: THREE.BufferGeometry;
  let matrix: THREE.Matrix4 | null = null;

  if (input instanceof THREE.BufferGeometry) {
    geo = input.clone();
  } else {
    input.updateMatrixWorld(true);
    geo = input.geometry.clone();
    matrix = input.matrixWorld.clone();
  }

  if (matrix) {
    geo.applyMatrix4(matrix);
  }

  // Normalize attributes so CSG Evaluator never hits UV/tangent mismatches
  for (const attrName of Object.keys(geo.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal') {
      geo.deleteAttribute(attrName);
    }
  }
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }

  const brush = new Brush(geo);
  brush.updateMatrixWorld(true);
  return brush;
}

function createCSGToolkit() {
  const evaluator = new Evaluator();
  evaluator.attributes = ['position', 'normal'];
  evaluator.useGroups = false;
  evaluator.consolidateMaterials = true;

  const runOp = (
    a: THREE.BufferGeometry | THREE.Mesh | Brush,
    b: THREE.BufferGeometry | THREE.Mesh | Brush,
    op: typeof ADDITION | typeof SUBTRACTION | typeof INTERSECTION | typeof DIFFERENCE
  ): THREE.Mesh => {
    const brushA = toCleanBrush(a);
    const brushB = toCleanBrush(b);
    const resultBrush = evaluator.evaluate(brushA, brushB, op);
    const resultGeo = resultBrush.geometry;
    resultGeo.computeVertexNormals();
    brushA.geometry.dispose();
    brushB.geometry.dispose();
    return new THREE.Mesh(resultGeo);
  };

  return {
    Brush,
    Evaluator,
    ADDITION,
    SUBTRACTION,
    INTERSECTION,
    DIFFERENCE,
    union: (a: THREE.BufferGeometry | THREE.Mesh | Brush, b: THREE.BufferGeometry | THREE.Mesh | Brush) =>
      runOp(a, b, ADDITION),
    subtract: (a: THREE.BufferGeometry | THREE.Mesh | Brush, b: THREE.BufferGeometry | THREE.Mesh | Brush) =>
      runOp(a, b, SUBTRACTION),
    intersect: (a: THREE.BufferGeometry | THREE.Mesh | Brush, b: THREE.BufferGeometry | THREE.Mesh | Brush) =>
      runOp(a, b, INTERSECTION),
  };
}

function normalizeForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const attrName of Object.keys(nonIndexed.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal') {
      nonIndexed.deleteAttribute(attrName);
    }
  }
  if (!nonIndexed.attributes.normal) {
    nonIndexed.computeVertexNormals();
  }
  return nonIndexed;
}

export function evaluatePartCode(code: string): EvaluatedPartResult {
  const csg = createCSGToolkit();

  const sanitized = code
    .replace(/^\s*```(?:javascript|js)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  if (!sanitized) {
    throw new Error('El código geométrico está vacío.');
  }

  let factory: (
    threeMod: typeof THREE,
    csgMod: ReturnType<typeof createCSGToolkit>,
    utilsMod: typeof BufferGeometryUtils
  ) => unknown;

  try {
    factory = new Function(
      'THREE',
      'CSG',
      'BufferGeometryUtils',
      `"use strict";\n${sanitized}`
    ) as typeof factory;
  } catch (syntaxErr) {
    const msg = syntaxErr instanceof Error ? syntaxErr.message : String(syntaxErr);
    throw new Error(`Error de sintaxis en el código Three.js: ${msg}`);
  }

  let rawResult: unknown;
  try {
    rawResult = factory(THREE, csg, BufferGeometryUtils);
  } catch (runtimeErr) {
    const msg = runtimeErr instanceof Error ? runtimeErr.message : String(runtimeErr);
    throw new Error(`Error al ejecutar la geometría 3D: ${msg}`);
  }

  const collected: THREE.BufferGeometry[] = [];

  if (rawResult instanceof THREE.BufferGeometry) {
    collected.push(normalizeForMerge(rawResult));
  } else if (rawResult instanceof THREE.Object3D) {
    rawResult.updateMatrixWorld(true);
    rawResult.traverse((child) => {
      if (child instanceof THREE.Mesh && child.geometry instanceof THREE.BufferGeometry) {
        const cloned = child.geometry.clone();
        cloned.applyMatrix4(child.matrixWorld);
        collected.push(normalizeForMerge(cloned));
        cloned.dispose();
      }
    });
  } else {
    throw new Error(
      'El código debe terminar retornando un THREE.Mesh, THREE.Group o THREE.BufferGeometry.'
    );
  }

  if (collected.length === 0) {
    throw new Error('La función no produjo ninguna malla 3D válida.');
  }

  const merged =
    collected.length === 1
      ? collected[0]
      : BufferGeometryUtils.mergeGeometries(collected, false);

  if (collected.length > 1) {
    collected.forEach((g) => g.dispose());
  }

  if (!merged || !merged.attributes.position || merged.attributes.position.count < 3) {
    throw new Error('La geometría resultante no contiene triángulos suficientes.');
  }

  merged.computeBoundingBox();
  const box = merged.boundingBox!;
  const centerX = (box.min.x + box.max.x) / 2;
  const centerZ = (box.min.z + box.max.z) / 2;
  const offsetY = -box.min.y;

  // Center at origin X=0, Z=0 and ground bottom flush on Y=0
  merged.translate(-centerX, offsetY, -centerZ);
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  merged.computeVertexNormals();

  const finalBox = merged.boundingBox!;
  const size = new THREE.Vector3();
  finalBox.getSize(size);

  const posCount = merged.attributes.position.count;
  const triangleCount = merged.index
    ? Math.floor(merged.index.count / 3)
    : Math.floor(posCount / 3);

  return {
    geometry: merged,
    naturalSizeMm: {
      x: Math.max(1, Number(size.x.toFixed(2))),
      y: Math.max(1, Number(size.y.toFixed(2))),
      z: Math.max(1, Number(size.z.toFixed(2))),
    },
    triangleCount,
  };
}
