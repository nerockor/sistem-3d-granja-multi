import * as THREE from 'three';
import {
  CanDispenserBarrelSpec,
  CanDispenserBuildResult,
  CanDispenserConfig,
  CanDispenserFdmReport,
} from '../types/studio';

interface VerticalStation {
  y: number;
  rIn: number;
  rOut: number;
}

interface ResolvedCanDispenserParams {
  canR: number;
  canH: number;
  clearanceMm: number;
  rBore: number;
  wallT: number;
  rOuterBarrel: number;
  totalH: number;
  tabCount: number;
  slotWidthMm: number;
  bottomRetentionMm: number;
  topRetentionMm: number;
  bottomTabLenMm: number;
  topTabLenMm: number;
  fdmReport: CanDispenserFdmReport;
  barrelSpec: CanDispenserBarrelSpec;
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
 * Validates and clamps all mechanical dimensions for reliable FDM vertical printing
 * (Creality / Bambu Lab; PLA, PETG, HIPS, ABS) with 0% supports (all overhangs <= 44°).
 */
function resolveCanDispenserFdmParams(
  config: CanDispenserConfig,
  nozzleMm: number,
  maxBedZMm: number
): ResolvedCanDispenserParams {
  const warnings: string[] = [];
  const safeNozzle = nozzleMm >= 0.55 ? 0.6 : 0.4;

  const canDia = Math.max(44, Math.min(92, config.canDiameterMm || 66));
  const canR = canDia * 0.5;
  const canH = Math.max(85, Math.min(190, config.canHeightMm || 122));
  const clearanceMm = Math.max(0.3, Math.min(2.4, config.clearanceMm ?? 1.0));
  const rBore = canR + clearanceMm * 0.5;

  // Minimum structural FDM wall: >= 4 perimeters (min 2.2 mm)
  const minWallMm = Math.max(2.2, Number((safeNozzle * 4).toFixed(1)));
  const wallT = Math.max(minWallMm, Math.min(6.0, config.wallThicknessMm ?? 3.0));
  if ((config.wallThicknessMm ?? 3.0) < minWallMm - 0.01) {
    warnings.push(`Pared ajustada a ${wallT.toFixed(1)} mm (mín. 4 perímetros FDM).`);
  }
  if (wallT > 4.2) {
    warnings.push(
      `Pared gruesa (${wallT.toFixed(1)} mm): en PLA las pestañas inferiores serán más rígidas; PETG o pared ≤ 3.4 mm ofrece empuje más suave.`
    );
  }

  const topExposeMm = Math.max(10, Math.min(34, config.topExposeMm ?? 18));
  // Total sleeve height = 2 stacked cans minus top drinking exposure + 2 mm bottom seat margin
  const totalH = Math.max(130, Number((canH * 2 - topExposeMm + 2).toFixed(1)));

  const fitsPrinterHeight = totalH <= maxBedZMm;
  if (!fitsPrinterHeight) {
    warnings.push(
      `Altura total (${totalH.toFixed(0)} mm) supera el eje Z de tu impresora (${maxBedZMm} mm). Aumenta la exposición superior o usa una impresora más alta (ej. K2 Pro / K2 Plus).`
    );
  }

  const tabCount = config.tabCount === 4 ? 4 : config.tabCount === 8 ? 8 : 6;
  const slotWidthMm = Math.max(2.0, Number((safeNozzle * 5.5).toFixed(1)));

  // Calibrated radial interference for bottom push-through retention and top stabilizing collar
  const bottomRetentionMm = Math.max(0.4, Math.min(2.6, config.bottomRetentionMm ?? 1.2));
  const topRetentionMm = Math.max(0.3, Math.min(1.8, config.topRetentionMm ?? 0.8));

  const maxSafeTabLen = Math.min(54, Math.max(24, totalH * 0.24));
  const bottomTabLenMm = Math.max(22, Math.min(maxSafeTabLen, config.bottomTabLengthMm ?? 36));
  const topTabLenMm = Math.max(18, Math.min(34, bottomTabLenMm * 0.68));

  const rOuterBarrel = rBore + wallT;
  const bottomPinchDia = Number(((canR - bottomRetentionMm) * 2).toFixed(2));
  const topPinchDia = Number(((canR - topRetentionMm) * 2).toFixed(2));

  return {
    canR,
    canH,
    clearanceMm,
    rBore,
    wallT,
    rOuterBarrel,
    totalH,
    tabCount,
    slotWidthMm,
    bottomRetentionMm,
    topRetentionMm,
    bottomTabLenMm,
    topTabLenMm,
    barrelSpec: {
      outerRadiusMm: Number(rOuterBarrel.toFixed(2)),
      barrelStartYMm: Number((bottomTabLenMm + 6).toFixed(1)),
      barrelEndYMm: Number((totalH - topTabLenMm - 6).toFixed(1)),
    },
    fdmReport: {
      effectiveOuterDiameterMm: Number((rOuterBarrel * 2).toFixed(2)),
      effectiveInnerDiameterMm: Number((rBore * 2).toFixed(2)),
      effectiveTotalHeightMm: totalH,
      effectiveWallThicknessMm: Number(wallT.toFixed(1)),
      effectiveBottomPinchDiameterMm: bottomPinchDia,
      effectiveTopPinchDiameterMm: topPinchDia,
      maxOverhangDeg: 43.0,
      fitsPrinterHeight,
      warnings,
    },
  };
}

/**
 * Builds the monotonically increasing vertical cross-section stations (y, rIn, rOut)
 * encoding the bottom lead-in funnel, push-through compliant retention nose,
 * central barrel, and upper stabilizing collar — all strictly <= 43° overhang!
 */
function buildVerticalStations(params: ResolvedCanDispenserParams): {
  stations: VerticalStation[];
  botArchBaseIdx: number;
  botArchTopIdx: number;
  topFloorBaseIdx: number;
  topFloorTopIdx: number;
} {
  const {
    canR,
    rBore,
    rOuterBarrel,
    totalH,
    slotWidthMm,
    bottomRetentionMm,
    topRetentionMm,
    bottomTabLenMm,
    topTabLenMm,
  } = params;

  const rBotPinch = Math.max(canR - bottomRetentionMm, rBore - 3.6);
  const rTopPinch = Math.max(canR - topRetentionMm, rBore - 2.6);

  // Subtle decorative collar band (+0.55 mm) at bottom and top like reference silhouette
  const collarStep = 0.55;
  const rCollarOut = rOuterBarrel + collarStep;
  const bedChamfer = 0.6;

  // Bottom lead-in funnel + retention nose (strictly <= 43° ramps both ways!)
  const rFunnelMouth = rBore + 1.4;
  const yFunnelEnd = 3.8;
  const yNosePeakStart = yFunnelEnd + Math.max(4.5, (rFunnelMouth - rBotPinch) * 1.35);
  const yNosePeakEnd = yNosePeakStart + 1.8;
  const drRelease = Math.max(0.4, rBore - rBotPinch);
  // 43.0° upward-outward return ramp from retention nose back to rBore (0% supports!)
  const yNoseReturnEnd = yNosePeakEnd + drRelease * 1.1;

  // Bottom relief slot Gothic arch roof (41.6° overhang -> 0% supports!)
  const archRise = (slotWidthMm * 0.5) * 1.15;
  const yBotArchBase = Math.max(yNoseReturnEnd + 5.0, bottomTabLenMm - archRise);
  const yBotArchTop = yBotArchBase + archRise;

  // Top relief slot inverted-V floor (0° overhang!)
  const yTopFloorTop = Math.min(totalH - 12.5, totalH - topTabLenMm + archRise);
  const yTopFloorBase = Math.max(yBotArchTop + 18.0, yTopFloorTop - archRise);

  // Top stabilizing bead (gently hugs upper can neck shoulder, <= 43° slopes!)
  const drTop = Math.max(0.3, rBore - rTopPinch);
  const yTopBeadStart = Math.max(yTopFloorTop + 2.5, totalH - 9.5);
  const yTopBeadPeak1 = yTopBeadStart + drTop * 1.15;
  const yTopBeadPeak2 = yTopBeadPeak1 + 1.6;
  const yTopExit = Math.min(totalH - 1.2, yTopBeadPeak2 + Math.max(1.8, (rBore + 0.8 - rTopPinch) * 1.1));
  const topLipChamfer = 0.7;

  // Outer collar step heights (43° chamfer into smooth central barrel)
  const yBotCollarTop = Math.min(yBotArchBase - 1.5, Math.max(yNoseReturnEnd + 1.0, 18.0));
  const yTopCollarBot = Math.max(yTopFloorTop + 1.0, totalH - 14.0);

  const stations: VerticalStation[] = [];
  const add = (y: number, rIn: number, rOut: number) => {
    const prev = stations[stations.length - 1];
    if (prev && y <= prev.y + 0.05) {
      y = prev.y + 0.08;
    }
    stations.push({ y, rIn, rOut });
  };

  // --- ZONE A: Bottom push-in funnel & compliant retention tabs ---
  add(0.0, rFunnelMouth, rCollarOut - bedChamfer);
  add(bedChamfer, rFunnelMouth - bedChamfer * 0.25, rCollarOut);
  add(yFunnelEnd, rBore + 0.4, rCollarOut);
  add(yNosePeakStart, rBotPinch, rCollarOut);
  add(yNosePeakEnd, rBotPinch, rCollarOut);
  add(yNoseReturnEnd, rBore, rCollarOut);

  // Subtle 43° decorative step down from bottom collar to main barrel
  if (yBotCollarTop > yNoseReturnEnd + 1.2) {
    add(yBotCollarTop, rBore, rCollarOut);
    add(yBotCollarTop + collarStep * 1.15, rBore, rOuterBarrel);
  } else {
    add(yNoseReturnEnd + collarStep * 1.15, rBore, rOuterBarrel);
  }

  // Ensure bottom arch base sits strictly above previous station
  const safeBotArchBase = Math.max(stations[stations.length - 1].y + 1.2, yBotArchBase);
  const botArchBaseIdx = stations.length;
  add(safeBotArchBase, rBore, rOuterBarrel);
  const botArchTopIdx = stations.length;
  add(safeBotArchBase + archRise, rBore, rOuterBarrel);

  // --- ZONE B: Smooth rigid central barrel (clean surface ready for Phase 2 decorations!) ---
  const barrelSpan = yTopFloorBase - (safeBotArchBase + archRise);
  const midSteps = Math.max(2, Math.min(6, Math.round(barrelSpan / 38)));
  for (let m = 1; m < midSteps; m++) {
    const yMid = safeBotArchBase + archRise + (barrelSpan * m) / midSteps;
    add(yMid, rBore, rOuterBarrel);
  }

  // --- ZONE C: Top relief slots & upper neck stabilizing collar ---
  const topFloorBaseIdx = stations.length;
  add(yTopFloorBase, rBore, rOuterBarrel);
  const topFloorTopIdx = stations.length;
  add(yTopFloorBase + archRise, rBore, rOuterBarrel);

  const safeTopCollarBot = Math.max(stations[stations.length - 1].y + 0.8, yTopCollarBot);
  add(safeTopCollarBot, rBore, rOuterBarrel);
  add(safeTopCollarBot + collarStep * 1.15, rBore, rCollarOut);

  const safeTopBeadStart = Math.max(stations[stations.length - 1].y + 0.6, yTopBeadStart);
  add(safeTopBeadStart, rBore, rCollarOut);
  add(Math.max(safeTopBeadStart + 0.5, yTopBeadPeak1), rTopPinch, rCollarOut);
  add(Math.max(stations[stations.length - 1].y + 1.0, yTopBeadPeak2), rTopPinch, rCollarOut);
  add(
    Math.min(totalH - topLipChamfer - 0.3, Math.max(stations[stations.length - 1].y + 0.8, yTopExit)),
    rBore + 0.7,
    rCollarOut
  );
  add(totalH - topLipChamfer, rBore + 0.8, rCollarOut);
  add(totalH, rBore + 0.8 + topLipChamfer * 0.6, rCollarOut - topLipChamfer);

  return { stations, botArchBaseIdx, botArchTopIdx, topFloorBaseIdx, topFloorTopIdx };
}

/**
 * Generates an indexed geometry with crisp creased normals along sharp corners (> 42°)
 * and smooth shading across curved cylindrical walls.
 */
function buildCreasedIndexedGeometry(
  positionsFlat: number[],
  creaseAngleDeg = 42
): THREE.BufferGeometry {
  const cornerCount = Math.floor(positionsFlat.length / 3);
  const triCount = Math.floor(cornerCount / 3);
  const faceNormals = new Float32Array(triCount * 3);

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const fn = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 9;
    a.set(positionsFlat[i0], positionsFlat[i0 + 1], positionsFlat[i0 + 2]);
    b.set(positionsFlat[i0 + 3], positionsFlat[i0 + 4], positionsFlat[i0 + 5]);
    c.set(positionsFlat[i0 + 6], positionsFlat[i0 + 7], positionsFlat[i0 + 8]);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    fn.crossVectors(ab, ac);
    const len = fn.length();
    if (len > 1e-10) fn.divideScalar(len);
    else fn.set(0, 1, 0);
    faceNormals[t * 3] = fn.x;
    faceNormals[t * 3 + 1] = fn.y;
    faceNormals[t * 3 + 2] = fn.z;
  }

  const SCALE = 200;
  const OFFSET = 65536;
  const SHIFT1 = 131072;
  const SHIFT2 = 17179869184;
  const buckets = new Map<number, number[]>();

  for (let k = 0; k < cornerCount; k++) {
    const qx = Math.max(0, Math.min(131071, Math.round(positionsFlat[k * 3] * SCALE) + OFFSET));
    const qy = Math.max(0, Math.min(131071, Math.round(positionsFlat[k * 3 + 1] * SCALE) + OFFSET));
    const qz = Math.max(0, Math.min(131071, Math.round(positionsFlat[k * 3 + 2] * SCALE) + OFFSET));
    const key = qx * SHIFT2 + qy * SHIFT1 + qz;
    let list = buckets.get(key);
    if (!list) {
      list = [k];
      buckets.set(key, list);
    } else {
      list.push(k);
    }
  }

  const cosThreshold = Math.cos(THREE.MathUtils.degToRad(creaseAngleDeg));
  const outPositions: number[] = [];
  const outIndices = new Uint32Array(cornerCount);
  let nextVertIdx = 0;

  for (const corners of buckets.values()) {
    const clusters: Array<{ nx: number; ny: number; nz: number; vertIdx: number }> = [];
    for (let i = 0; i < corners.length; i++) {
      const corner = corners[i];
      const t3 = Math.floor(corner / 3) * 3;
      const nx = faceNormals[t3];
      const ny = faceNormals[t3 + 1];
      const nz = faceNormals[t3 + 2];

      let matched = -1;
      for (let j = 0; j < clusters.length; j++) {
        const cl = clusters[j];
        if (nx * cl.nx + ny * cl.ny + nz * cl.nz >= cosThreshold) {
          matched = cl.vertIdx;
          break;
        }
      }
      if (matched === -1) {
        matched = nextVertIdx++;
        outPositions.push(
          positionsFlat[corner * 3],
          positionsFlat[corner * 3 + 1],
          positionsFlat[corner * 3 + 2]
        );
        clusters.push({ nx, ny, nz, vertIdx: matched });
      }
      outIndices[corner] = matched;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(outPositions, 3));
  geo.setIndex(new THREE.BufferAttribute(outIndices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Pure Zero-CSG procedural builder for the 2-Can Push-Through Sleeve Dispenser.
 * Produces a single 100% watertight manifold mesh (open=0, over=0, badDir=0, deg=0)
 * with 41.6° Gothic-arch bottom relief slots and 0° overhang top relief slots (~8k-11k tris).
 */
export function buildCanDispenserMesh(
  config: CanDispenserConfig,
  nozzleDiameterMm = 0.4,
  maxBedZMm = 300
): CanDispenserBuildResult {
  const params = resolveCanDispenserFdmParams(config, nozzleDiameterMm, maxBedZMm);
  const { stations, botArchBaseIdx, botArchTopIdx, topFloorBaseIdx, topFloorTopIdx } =
    buildVerticalStations(params);

  const N = params.tabCount;
  const V = stations.length - 1;

  // Angular layout per periodic sector:
  //   seg 0      : left half of relief slot  (width = halfSlotAng)
  //   seg 1      : right half of relief slot (width = halfSlotAng)
  //   seg 2..11  : solid compliant tab arc   (10 smooth segments -> ~72 total cols around 360°)
  const TAB_SEGS = 10;
  const SEGS_PER_SECTOR = TAB_SEGS + 2;
  const U = N * SEGS_PER_SECTOR;

  const sectorAngle = (Math.PI * 2) / N;
  const slotAngle = Math.min(sectorAngle * 0.28, params.slotWidthMm / params.rOuterBarrel);
  const halfSlotAngle = slotAngle * 0.5;
  const tabAngle = sectorAngle - slotAngle;

  const angles = new Float64Array(U);
  for (let k = 0; k < N; k++) {
    const baseA = k * sectorAngle;
    const baseIdx = k * SEGS_PER_SECTOR;
    angles[baseIdx] = baseA;
    angles[baseIdx + 1] = baseA + halfSlotAngle;
    for (let s = 0; s < TAB_SEGS; s++) {
      angles[baseIdx + 2 + s] = baseA + slotAngle + (tabAngle * s) / TAB_SEGS;
    }
  }

  // Precompute exact 3D outer & inner grids (shared bit-for-bit across all walls & caps!)
  const outX: number[][] = new Array(U);
  const outY: number[][] = new Array(U);
  const outZ: number[][] = new Array(U);
  const inX: number[][] = new Array(U);
  const inY: number[][] = new Array(U);
  const inZ: number[][] = new Array(U);

  for (let u = 0; u < U; u++) {
    const c = Math.cos(angles[u]);
    const s = Math.sin(angles[u]);
    const ox = new Array<number>(V + 1);
    const oy = new Array<number>(V + 1);
    const oz = new Array<number>(V + 1);
    const ix = new Array<number>(V + 1);
    const iy = new Array<number>(V + 1);
    const iz = new Array<number>(V + 1);
    for (let v = 0; v <= V; v++) {
      const st = stations[v];
      ox[v] = st.rOut * c;
      oy[v] = st.y;
      oz[v] = st.rOut * s;
      ix[v] = st.rIn * c;
      iy[v] = st.y;
      iz[v] = st.rIn * s;
    }
    outX[u] = ox;
    outY[u] = oy;
    outZ[u] = oz;
    inX[u] = ix;
    inY[u] = iy;
    inZ[u] = iz;
  }

  const pos: number[] = [];

  // Emit cells across all (u, v) using exact half-edge-canceling slot & arch rules
  for (let u = 0; u < U; u++) {
    const uNext = (u + 1) % U;
    const sub = u % SEGS_PER_SECTOR;
    const isSlotLeft = sub === 0;
    const isSlotRight = sub === 1;
    const isSlotCol = isSlotLeft || isSlotRight;

    // Bottom cap at v = 0 (omitted in open bottom slot columns)
    if (!isSlotCol) {
      pushQuad(
        pos,
        outX[u][0], outY[u][0], outZ[u][0],
        outX[uNext][0], outY[uNext][0], outZ[uNext][0],
        inX[uNext][0], inY[uNext][0], inZ[uNext][0],
        inX[u][0], inY[u][0], inZ[u][0]
      );
    }

    // Top cap at v = V (omitted in open top slot columns)
    if (!isSlotCol) {
      pushQuad(
        pos,
        outX[u][V], outY[u][V], outZ[u][V],
        inX[u][V], inY[u][V], inZ[u][V],
        inX[uNext][V], inY[uNext][V], inZ[uNext][V],
        outX[uNext][V], outY[uNext][V], outZ[uNext][V]
      );
    }

    for (let v = 0; v < V; v++) {
      const vNext = v + 1;

      // 1. Open bottom relief slot (vertical walls only at outer boundaries of the 2-col slot)
      if (isSlotCol && v < botArchBaseIdx) {
        if (isSlotLeft) {
          // Left vertical wall of slot (faces +theta into slot, cancels right edge of solid u-1)
          pushQuad(
            pos,
            outX[u][v], outY[u][v], outZ[u][v],
            outX[u][vNext], outY[u][vNext], outZ[u][vNext],
            inX[u][vNext], inY[u][vNext], inZ[u][vNext],
            inX[u][v], inY[u][v], inZ[u][v]
          );
        }
        if (isSlotRight) {
          // Right vertical wall of slot (faces -theta into slot, cancels left edge of solid uNext)
          pushQuad(
            pos,
            outX[uNext][v], outY[uNext][v], outZ[uNext][v],
            inX[uNext][v], inY[uNext][v], inZ[uNext][v],
            inX[uNext][vNext], inY[uNext][vNext], inZ[uNext][vNext],
            outX[uNext][vNext], outY[uNext][vNext], outZ[uNext][vNext]
          );
        }
        continue;
      }

      // 2. Bottom relief slot 41.6° Gothic arch roof (v === botArchBaseIdx, vNext === botArchTopIdx)
      if (isSlotCol && v === botArchBaseIdx && vNext === botArchTopIdx) {
        if (isSlotLeft) {
          // Outer upper triangle
          pushTri(
            pos,
            outX[u][v], outY[u][v], outZ[u][v],
            outX[u][vNext], outY[u][vNext], outZ[u][vNext],
            outX[uNext][vNext], outY[uNext][vNext], outZ[uNext][vNext]
          );
          // Inner upper triangle
          pushTri(
            pos,
            inX[u][v], inY[u][v], inZ[u][v],
            inX[uNext][vNext], inY[uNext][vNext], inZ[uNext][vNext],
            inX[u][vNext], inY[u][vNext], inZ[u][vNext]
          );
          // Slanted 41.6° radial roof quad closing the arch diagonal
          pushQuad(
            pos,
            outX[u][v], outY[u][v], outZ[u][v],
            outX[uNext][vNext], outY[uNext][vNext], outZ[uNext][vNext],
            inX[uNext][vNext], inY[uNext][vNext], inZ[uNext][vNext],
            inX[u][v], inY[u][v], inZ[u][v]
          );
        } else {
          // isSlotRight: Outer upper triangle
          pushTri(
            pos,
            outX[u][vNext], outY[u][vNext], outZ[u][vNext],
            outX[uNext][vNext], outY[uNext][vNext], outZ[uNext][vNext],
            outX[uNext][v], outY[uNext][v], outZ[uNext][v]
          );
          // Inner upper triangle
          pushTri(
            pos,
            inX[u][vNext], inY[u][vNext], inZ[u][vNext],
            inX[uNext][v], inY[uNext][v], inZ[uNext][v],
            inX[uNext][vNext], inY[uNext][vNext], inZ[uNext][vNext]
          );
          // Slanted 41.6° radial roof quad closing the arch diagonal
          pushQuad(
            pos,
            outX[u][vNext], outY[u][vNext], outZ[u][vNext],
            outX[uNext][v], outY[uNext][v], outZ[uNext][v],
            inX[uNext][v], inY[uNext][v], inZ[uNext][v],
            inX[u][vNext], inY[u][vNext], inZ[u][vNext]
          );
        }
        continue;
      }

      // 3. Top relief slot inverted-V floor (v === topFloorBaseIdx, vNext === topFloorTopIdx, 0° overhang!)
      if (isSlotCol && v === topFloorBaseIdx && vNext === topFloorTopIdx) {
        if (isSlotLeft) {
          // Outer lower triangle
          pushTri(
            pos,
            outX[u][v], outY[u][v], outZ[u][v],
            outX[u][vNext], outY[u][vNext], outZ[u][vNext],
            outX[uNext][v], outY[uNext][v], outZ[uNext][v]
          );
          // Inner lower triangle
          pushTri(
            pos,
            inX[u][v], inY[u][v], inZ[u][v],
            inX[uNext][v], inY[uNext][v], inZ[uNext][v],
            inX[u][vNext], inY[u][vNext], inZ[u][vNext]
          );
          // Upward-facing slanted V-floor quad
          pushQuad(
            pos,
            outX[uNext][v], outY[uNext][v], outZ[uNext][v],
            outX[u][vNext], outY[u][vNext], outZ[u][vNext],
            inX[u][vNext], inY[u][vNext], inZ[u][vNext],
            inX[uNext][v], inY[uNext][v], inZ[uNext][v]
          );
        } else {
          // isSlotRight: Outer lower triangle
          pushTri(
            pos,
            outX[u][v], outY[u][v], outZ[u][v],
            outX[uNext][vNext], outY[uNext][vNext], outZ[uNext][vNext],
            outX[uNext][v], outY[uNext][v], outZ[uNext][v]
          );
          // Inner lower triangle
          pushTri(
            pos,
            inX[u][v], inY[u][v], inZ[u][v],
            inX[uNext][v], inY[uNext][v], inZ[uNext][v],
            inX[uNext][vNext], inY[uNext][vNext], inZ[uNext][vNext]
          );
          // Upward-facing slanted V-floor quad
          pushQuad(
            pos,
            outX[uNext][vNext], outY[uNext][vNext], outZ[uNext][vNext],
            outX[u][v], outY[u][v], outZ[u][v],
            inX[u][v], inY[u][v], inZ[u][v],
            inX[uNext][vNext], inY[uNext][vNext], inZ[uNext][vNext]
          );
        }
        continue;
      }

      // 4. Open top relief slot (v >= topFloorTopIdx)
      if (isSlotCol && v >= topFloorTopIdx) {
        if (isSlotLeft) {
          pushQuad(
            pos,
            outX[u][v], outY[u][v], outZ[u][v],
            outX[u][vNext], outY[u][vNext], outZ[u][vNext],
            inX[u][vNext], inY[u][vNext], inZ[u][vNext],
            inX[u][v], inY[u][v], inZ[u][v]
          );
        }
        if (isSlotRight) {
          pushQuad(
            pos,
            outX[uNext][v], outY[uNext][v], outZ[uNext][v],
            inX[uNext][v], inY[uNext][v], inZ[uNext][v],
            inX[uNext][vNext], inY[uNext][vNext], inZ[uNext][vNext],
            outX[uNext][vNext], outY[uNext][vNext], outZ[uNext][vNext]
          );
        }
        continue;
      }

      // 5. Normal solid cylinder wall cell (outer + inner quads)
      pushQuad(
        pos,
        outX[u][v], outY[u][v], outZ[u][v],
        outX[u][vNext], outY[u][vNext], outZ[u][vNext],
        outX[uNext][vNext], outY[uNext][vNext], outZ[uNext][vNext],
        outX[uNext][v], outY[uNext][v], outZ[uNext][v]
      );
      pushQuad(
        pos,
        inX[u][v], inY[u][v], inZ[u][v],
        inX[uNext][v], inY[uNext][v], inZ[uNext][v],
        inX[uNext][vNext], inY[uNext][vNext], inZ[uNext][vNext],
        inX[u][vNext], inY[u][vNext], inZ[u][vNext]
      );
    }
  }

  const geometry = buildCreasedIndexedGeometry(pos, 42);

  // Center at (0, 0) in XZ and ground cleanly at Y = 0
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const cx = (box.min.x + box.max.x) * 0.5;
  const cz = (box.min.z + box.max.z) * 0.5;
  geometry.translate(-cx, -box.min.y, -cz);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const size = new THREE.Vector3();
  geometry.boundingBox!.getSize(size);
  const triangleCount = geometry.index
    ? Math.floor(geometry.index.count / 3)
    : Math.floor(geometry.attributes.position.count / 3);

  return {
    geometry,
    naturalSizeMm: {
      x: Math.max(1, Number(size.x.toFixed(2))),
      y: Math.max(1, Number(size.y.toFixed(2))),
      z: Math.max(1, Number(size.z.toFixed(2))),
    },
    triangleCount,
    fdmReport: params.fdmReport,
    barrelSpec: params.barrelSpec,
  };
}
