import * as THREE from 'three';
import { TrayConfig } from '../types/studio';

export interface QuiltAnchorPerimeterPt {
  x: number;
  z: number;
  nx: number;
  nz: number;
  s: number;
  sAligned: number;
}

export interface QuiltBowBuildInput {
  config: TrayConfig;
  perimeter: QuiltAnchorPerimeterPt[];
  sampleAtS: (sNorm: number) => QuiltAnchorPerimeterPt;
  totalPerimeterMm: number;
  cols: number;
  vReps: number;
  effPatternDepth: number;
  baseOuterWallH: number;
  rimHeights: Float64Array;
  rimDropOut: number;
}

export interface QuiltBowBuildOutput {
  geometry: THREE.BufferGeometry | null;
  bowCount: number;
  warnings: string[];
}

interface Pt2 {
  x: number;
  y: number;
}

function pushTri(
  target: number[],
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number
) {
  target.push(ax, ay, az, bx, by, bz, cx, cy, cz);
}

function pushQuad(
  target: number[],
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
  dx: number, dy: number, dz: number
) {
  pushTri(target, ax, ay, az, bx, by, bz, cx, cy, cz);
  pushTri(target, ax, ay, az, cx, cy, cz, dx, dy, dz);
}

/**
 * Appends one closed, watertight, FDM 0%-support beveled relief lobe/ribbon
 * transformed into world space at anchor (px, py, pz) with right-handed frame:
 *   +X_local = (nz, 0, -nx), +Y_local = (0, 1, 0), +Z_local = (nx, 0, nz)
 * Contour `loopCCW` must be CCW in local (x, y) and star-shaped around (cx, cy).
 */
function appendWatertightReliefPart(
  target: number[],
  loopCCW: Pt2[],
  cx: number,
  cy: number,
  zBack: number,
  zFront: number,
  bevelZ: number,
  frontInsetFrac: number,
  px: number,
  py: number,
  pz: number,
  nx: number,
  nz: number
) {
  const N = loopCCW.length;
  if (N < 3) return;

  // Orthonormal right-handed basis (det = +1)
  const tx = nz;
  const tz = -nx;

  const toWorld = (lx: number, ly: number, lz: number): [number, number, number] => [
    px + tx * lx + nx * lz,
    py + ly,
    pz + tz * lx + nz * lz,
  ];

  // Compute per-vertex 2D outward normal for 45° FDM underside lift
  const ny2d = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const prev = loopCCW[(i - 1 + N) % N];
    const next = loopCCW[(i + 1) % N];
    const ex = next.x - prev.x;
    const ey = next.y - prev.y;
    const len = Math.hypot(ex, ey) || 1;
    // CCW in XY -> outward normal is (ey/len, -ex/len)
    ny2d[i] = -ex / len;
  }

  const zMid = Math.max(0.25, zFront - bevelZ);
  const ringsSpec: Array<{ z: number; scale: number; liftFrac: number }> = [
    { z: zBack, scale: 1.0, liftFrac: 0.0 },
    { z: 0.0, scale: 1.0, liftFrac: 0.0 },
    { z: zMid, scale: 0.96, liftFrac: 0.42 },
    { z: zFront, scale: 1.0 - frontInsetFrac, liftFrac: 0.62 },
  ];

  const rings: Array<Array<[number, number, number]>> = [];
  for (const rs of ringsSpec) {
    const ring: Array<[number, number, number]> = new Array(N);
    for (let i = 0; i < N; i++) {
      const p = loopCCW[i];
      const lx = cx + (p.x - cx) * rs.scale;
      let ly = cy + (p.y - cy) * rs.scale;
      // Lift downward-facing underside vertices gently as z advances so overhang stays <= 45°
      if (rs.z > 0 && ny2d[i] < -0.15) {
        const maxLift = Math.max(0, (cy - ly) * 0.42);
        const lift = Math.min(maxLift, -ny2d[i] * rs.z * rs.liftFrac);
        ly += lift;
      }
      ring[i] = toWorld(lx, ly, rs.z);
    }
    rings.push(ring);
  }

  // Side walls (outward normal: CCW loop in XY extruded toward +Z)
  for (let r = 0; r < rings.length - 1; r++) {
    const r0 = rings[r];
    const r1 = rings[r + 1];
    for (let i = 0; i < N; i++) {
      const iNext = (i + 1) % N;
      pushQuad(
        target,
        r0[i][0], r0[i][1], r0[i][2],
        r0[iNext][0], r0[iNext][1], r0[iNext][2],
        r1[iNext][0], r1[iNext][1], r1[iNext][2],
        r1[i][0], r1[i][1], r1[i][2]
      );
    }
  }

  // Back cap at zBack (normal -Z_local: clockwise in XY)
  const cBack = toWorld(cx, cy, zBack);
  const rBack = rings[0];
  for (let i = 0; i < N; i++) {
    const iNext = (i + 1) % N;
    pushTri(
      target,
      cBack[0], cBack[1], cBack[2],
      rBack[iNext][0], rBack[iNext][1], rBack[iNext][2],
      rBack[i][0], rBack[i][1], rBack[i][2]
    );
  }

  // Front cap at zFront (slightly domed center for soft cushion bow look, normal +Z_local: CCW in XY)
  const cFront = toWorld(cx, cy, zFront + bevelZ * 0.28);
  const rFront = rings[rings.length - 1];
  for (let i = 0; i < N; i++) {
    const iNext = (i + 1) % N;
    pushTri(
      target,
      cFront[0], cFront[1], cFront[2],
      rFront[i][0], rFront[i][1], rFront[i][2],
      rFront[iNext][0], rFront[iNext][1], rFront[iNext][2]
    );
  }
}

/**
 * Generates a smooth, star-shaped CCW bow wing contour on the right (+X) or left (-X) side.
 */
function buildBowWingLoop(side: 1 | -1, bowW: number, bowH: number): { pts: Pt2[]; cx: number; cy: number } {
  const segs = 16;
  const cx = side * bowW * 0.27;
  const cy = bowH * 0.08;
  const rx = bowW * 0.24;
  const ry = bowH * 0.25;

  const pts: Pt2[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Taper inner side toward the central knot (x near 0) and flare outer lobe softly
    const towardCenter = side * ca < 0 ? -side * ca : 0;
    const yScale = 1.0 - 0.56 * towardCenter + 0.14 * (1 - towardCenter);
    const lx = cx + rx * ca;
    const ly = cy + ry * sa * yScale + bowH * 0.03 * Math.cos(2 * a);
    pts.push({ x: lx, y: ly });
  }
  return { pts, cx, cy };
}

/**
 * Generates a star-shaped CCW angled ribbon tail descending from the bow knot.
 */
function buildRibbonTailLoop(side: 1 | -1, bowW: number, bowH: number): { pts: Pt2[]; cx: number; cy: number } {
  const xTopIn = side * bowW * 0.02;
  const yTopIn = -bowH * 0.04;
  const xTopOut = side * bowW * 0.14;
  const yTopOut = -bowH * 0.06;
  const xBotOut = side * bowW * 0.36;
  const yBotOut = -bowH * 0.44;
  const xBotMid = side * bowW * 0.25;
  const yBotMid = -bowH * 0.43;
  const xBotIn = side * bowW * 0.19;
  const yBotIn = -bowH * 0.49;

  // Ordered CCW in XY depending on side sign
  const raw: Pt2[] =
    side === 1
      ? [
          { x: xTopIn, y: yTopIn },
          { x: xBotIn, y: yBotIn },
          { x: xBotMid, y: yBotMid },
          { x: xBotOut, y: yBotOut },
          { x: xTopOut, y: yTopOut },
        ]
      : [
          { x: xTopOut, y: yTopOut },
          { x: xBotOut, y: yBotOut },
          { x: xBotMid, y: yBotMid },
          { x: xBotIn, y: yBotIn },
          { x: xTopIn, y: yTopIn },
        ];

  let cx = 0;
  let cy = 0;
  for (const p of raw) {
    cx += p.x;
    cy += p.y;
  }
  cx /= raw.length;
  cy /= raw.length;
  return { pts: raw, cx, cy };
}

/**
 * Generates a rounded central knot oval (CCW in XY).
 */
function buildKnotLoop(bowW: number, bowH: number): { pts: Pt2[]; cx: number; cy: number } {
  const segs = 12;
  const rx = bowW * 0.105;
  const ry = bowH * 0.16;
  const cy = bowH * 0.04;
  const pts: Pt2[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    // Superellipse (squircle) knot looks like wrapped satin ribbon
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.78);
    const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 0.78);
    pts.push({ x: rx * sx, y: cy + ry * sy });
  }
  return { pts, cx: 0, cy };
}

/**
 * Appends a complete 5-part watertight sculpted 3D bow (~448 triangles) at one anchor.
 */
function appendSingle3DBow(
  target: number[],
  bowW: number,
  bowH: number,
  protrusionMm: number,
  embedMm: number,
  px: number,
  py: number,
  pz: number,
  nx: number,
  nz: number
) {
  const zBack = -Math.max(0.8, embedMm);
  const bevel = Math.min(0.75, protrusionMm * 0.34);

  const leftTail = buildRibbonTailLoop(-1, bowW, bowH);
  const rightTail = buildRibbonTailLoop(1, bowW, bowH);
  const leftWing = buildBowWingLoop(-1, bowW, bowH);
  const rightWing = buildBowWingLoop(1, bowW, bowH);
  const knot = buildKnotLoop(bowW, bowH);

  appendWatertightReliefPart(
    target, leftTail.pts, leftTail.cx, leftTail.cy,
    zBack, protrusionMm * 0.76, bevel * 0.75, 0.24,
    px, py, pz, nx, nz
  );
  appendWatertightReliefPart(
    target, rightTail.pts, rightTail.cx, rightTail.cy,
    zBack, protrusionMm * 0.76, bevel * 0.75, 0.24,
    px, py, pz, nx, nz
  );
  appendWatertightReliefPart(
    target, leftWing.pts, leftWing.cx, leftWing.cy,
    zBack, protrusionMm * 0.94, bevel, 0.34,
    px, py, pz, nx, nz
  );
  appendWatertightReliefPart(
    target, rightWing.pts, rightWing.cx, rightWing.cy,
    zBack, protrusionMm * 0.94, bevel, 0.34,
    px, py, pz, nx, nz
  );
  appendWatertightReliefPart(
    target, knot.pts, knot.cx, knot.cy,
    zBack, protrusionMm * 1.12, bevel * 0.95, 0.32,
    px, py, pz, nx, nz
  );
}

/**
 * Builds watertight, Zero-CSG, 0%-support embedded 3D bows for the 'quilted' pattern:
 * - 'front-bow': 1 hero bow centered on the front (+Z) wall (~448 tris)
 * - 'grid-bows': checkerboard bows tucked cleanly into tufted vertices (strictly capped <= 28 bows -> <= 12.5k tris)
 */
export function buildQuiltBowGeometries(input: QuiltBowBuildInput): QuiltBowBuildOutput {
  const {
    config,
    perimeter,
    sampleAtS,
    totalPerimeterMm,
    cols,
    vReps,
    effPatternDepth,
    baseOuterWallH,
    rimHeights,
    rimDropOut,
  } = input;

  const accent = config.quiltAccent || 'none';
  if (config.pattern !== 'quilted' || (accent !== 'front-bow' && accent !== 'grid-bows')) {
    return { geometry: null, bowCount: 0, warnings: [] };
  }

  const warnings: string[] = [];
  const positions: number[] = [];
  let bowCount = 0;

  if (accent === 'front-bow') {
    // Locate exact front center (+Z, x ≈ 0)
    let bestIdx = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < perimeter.length; i++) {
      const p = perimeter[i];
      const score = p.z - Math.abs(p.x) * 1.5;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    const anchor = perimeter[bestIdx];
    const localTopH = Math.max(8, rimHeights[bestIdx] - rimDropOut);
    const bowH = Math.max(10.5, Math.min(25, localTopH * 0.62));
    const bowW = bowH * 1.52;
    const protrusion = Math.max(2.0, Math.min(3.4, effPatternDepth + 1.2));
    const py = Math.max(bowH * 0.56 + 1.5, Math.min(localTopH - bowH * 0.44, localTopH * 0.55));

    // Anchor slightly proud of the recessed diamond seam so the bow nests flush into the wall
    const baseOffset = Math.max(0, effPatternDepth * 0.35);
    appendSingle3DBow(
      positions,
      bowW,
      bowH,
      protrusion,
      1.3 + baseOffset,
      anchor.x + anchor.nx * baseOffset,
      py,
      anchor.z + anchor.nz * baseOffset,
      anchor.nx,
      anchor.nz
    );
    bowCount = 1;
  } else {
    // 'grid-bows': alternating checkerboard bows seated cleanly in the tufted vertex dimples
    const MAX_GRID_BOWS = 28;
    const pitchMm = totalPerimeterMm / Math.max(6, cols);
    const bottomSeat = Math.min(2.0, baseOuterWallH * 0.08);
    const topCollar = Math.min(2.6, Math.max(1.4, baseOuterWallH * 0.1));
    const activeH = Math.max(8, baseOuterWallH - bottomSeat - topCollar);
    const rows = Math.max(2, vReps);
    const rowStepMm = activeH / rows;

    const candidates: Array<{ s: number; y: number }> = [];
    const isDiamond = config.quiltStyle === 'diamond';

    for (let r = 1; r < rows; r++) {
      const yNode = bottomSeat + r * rowStepMm;
      for (let c = 0; c < cols; c++) {
        // Checkerboard spacing just like reference photo 1
        if ((c + r) % 2 !== 0) continue;
        const sNode = ((c + (isDiamond && r % 2 === 1 ? 0.5 : 0)) / cols) % 1;
        candidates.push({ s: sNode, y: yNode });
      }
    }

    // Enforce lightweight vertex budget cap
    const stride = candidates.length > MAX_GRID_BOWS ? Math.ceil(candidates.length / MAX_GRID_BOWS) : 1;
    if (stride > 1) {
      warnings.push(
        `Moños en nodos optimizados a máx. ${Math.ceil(candidates.length / stride)} lazos para mantener la malla liviana en Creality Print.`
      );
    }

    const bowH = Math.max(7.5, Math.min(15.5, Math.min(pitchMm * 0.62, rowStepMm * 0.68)));
    const bowW = bowH * 1.48;
    const protrusion = Math.max(1.8, Math.min(2.8, effPatternDepth + 0.9));

    for (let k = 0; k < candidates.length; k += stride) {
      const cand = candidates[k];
      const p = sampleAtS(cand.s);
      // Avoid placing bows right inside the heart's narrow concave top cleft
      if (config.shape === 'heart' && p.z < -8 && Math.abs(p.x) < bowW * 0.65) {
        continue;
      }
      if (cand.y < bowH * 0.52 + 1.0 || cand.y > baseOuterWallH - bowH * 0.42) {
        continue;
      }
      appendSingle3DBow(
        positions,
        bowW,
        bowH,
        protrusion,
        1.25,
        p.x,
        cand.y,
        p.z,
        p.nx,
        p.nz
      );
      bowCount++;
    }
  }

  if (positions.length === 0) {
    return { geometry: null, bowCount: 0, warnings };
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return { geometry, bowCount, warnings };
}
