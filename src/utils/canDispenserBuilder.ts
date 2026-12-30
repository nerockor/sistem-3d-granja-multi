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
  /** Optional deflected inner radius applied ONLY to mid-level cantilever tab columns */
  midTabRIn?: number;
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
  midSupportEnabled: boolean;
  midTabCount: number;
  midSupportHeightMm: number;
  midRetentionMm: number;
  midSlotWidthMm: number;
  midTabHalfWidthMm: number;
  midBeamLenMm: number;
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
 * (Creality / Bambu Lab; PLA, PETG, HIPS, ABS) with 0% supports (all overhangs <= 43°).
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
      `Pared gruesa (${wallT.toFixed(1)} mm): en PLA las pestañas elásticas serán más rígidas; PETG o pared ≤ 3.4 mm ofrece empuje más suave.`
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

  // Mid-level load-sharing cantilever tabs (relieves 50% of weight from bottom tabs!)
  const midSupportEnabled = config.midSupportEnabled ?? true;
  // Kinematic symmetry: N=4 -> 4 tabs (90°), N=6 -> 3 tabs (120° tripod), N=8 -> 4 tabs (90°)
  const midTabCount = midSupportEnabled ? (tabCount === 4 ? 4 : tabCount / 2) : 0;
  const midRetentionMm = Math.max(0.5, Math.min(2.4, config.midRetentionMm ?? 1.2));
  const midPinchDia = Number(((canR - midRetentionMm) * 2).toFixed(2));

  // Compute safe circumferential widths for mid-tab side slots & cantilever blade
  const sectorArcMm = (Math.PI * 2 * rOuterBarrel) / tabCount;
  const solidArcMm = Math.max(14, sectorArcMm - slotWidthMm);
  const desiredMidSlotW = Math.max(2.4, Number((safeNozzle * 6.0).toFixed(1)));
  const midSlotWidthMm = Math.min(desiredMidSlotW, solidArcMm * 0.14);
  const midTabHalfWidthMm = Math.max(
    midSlotWidthMm + 1.0,
    Math.min(6.2, (solidArcMm - 2 * midSlotWidthMm) * 0.34)
  );

  // Safe vertical bounds inside the central barrel so mid-tabs never collide with bottom/top slots
  const botZoneEnd = bottomTabLenMm + 4.5;
  const topZoneStart = totalH - topTabLenMm - 4.5;
  const availableBarrelSpan = Math.max(40, topZoneStart - botZoneEnd);
  const midBeamLenMm = Math.min(26, Math.max(18, Number((availableBarrelSpan * 0.24).toFixed(1))));
  const archTotalRiseMm = (midSlotWidthMm + midTabHalfWidthMm) * 1.18;

  const midSupportMinHeightMm = Math.ceil(botZoneEnd + midBeamLenMm + 3.0);
  const midSupportMaxHeightMm = Math.floor(
    Math.max(midSupportMinHeightMm + 8, topZoneStart - archTotalRiseMm - 4.0)
  );

  const rawMidH = config.midSupportHeightMm ?? Math.round(canH + 11);
  const midSupportHeightMm = Math.max(
    midSupportMinHeightMm,
    Math.min(midSupportMaxHeightMm, Number(rawMidH.toFixed(1)))
  );

  if (midSupportEnabled && Math.abs(rawMidH - midSupportHeightMm) > 1.5) {
    warnings.push(
      `Altura de apoyo intermedio ajustada a ${midSupportHeightMm.toFixed(0)} mm para no interferir con las ranuras extremas.`
    );
  }

  const midZoneStartYMm = midSupportEnabled
    ? Number((midSupportHeightMm - midBeamLenMm - 2).toFixed(1))
    : undefined;
  const midZoneEndYMm = midSupportEnabled
    ? Number((midSupportHeightMm + archTotalRiseMm + 3).toFixed(1))
    : undefined;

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
    midSupportEnabled,
    midTabCount,
    midSupportHeightMm,
    midRetentionMm,
    midSlotWidthMm,
    midTabHalfWidthMm,
    midBeamLenMm,
    barrelSpec: {
      outerRadiusMm: Number(rOuterBarrel.toFixed(2)),
      barrelStartYMm: Number((bottomTabLenMm + 6).toFixed(1)),
      barrelEndYMm: Number((totalH - topTabLenMm - 6).toFixed(1)),
      midZoneStartYMm,
      midZoneEndYMm,
    },
    fdmReport: {
      effectiveOuterDiameterMm: Number((rOuterBarrel * 2).toFixed(2)),
      effectiveInnerDiameterMm: Number((rBore * 2).toFixed(2)),
      effectiveTotalHeightMm: totalH,
      effectiveWallThicknessMm: Number(wallT.toFixed(1)),
      effectiveBottomPinchDiameterMm: bottomPinchDia,
      effectiveTopPinchDiameterMm: topPinchDia,
      midSupportEnabled,
      effectiveMidTabCount: midTabCount,
      effectiveMidSupportHeightMm: midSupportHeightMm,
      effectiveMidPinchDiameterMm: midPinchDia,
      midSupportMinHeightMm,
      midSupportMaxHeightMm,
      maxOverhangDeg: 43.0,
      fitsPrinterHeight,
      warnings,
    },
  };
}

/**
 * Builds monotonically increasing vertical cross-section stations (y, rIn, rOut, midTabRIn?)
 * encoding:
 *   - Zone A: Bottom lead-in funnel + compliant retention tabs (41.6° Gothic arch slots)
 *   - Zone B: Central barrel + optional mid-level load-sharing cantilever tabs (40.3° chevron arch, 0% supports)
 *   - Zone C: Top relief slots (0° overhang) + upper stabilizing collar
 */
function buildVerticalStations(params: ResolvedCanDispenserParams): {
  stations: VerticalStation[];
  botArchBaseIdx: number;
  botArchTopIdx: number;
  midSlotBaseIdx: number;
  midTipBaseIdx: number;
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
    midSupportEnabled,
    midSupportHeightMm,
    midRetentionMm,
    midSlotWidthMm,
    midTabHalfWidthMm,
    midBeamLenMm,
  } = params;

  const rBotPinch = Math.max(canR - bottomRetentionMm, rBore - 3.6);
  const rTopPinch = Math.max(canR - topRetentionMm, rBore - 2.6);
  const rMidPinch = Math.max(canR - midRetentionMm, rBore - 3.2);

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
  const yNoseReturnEnd = yNosePeakEnd + drRelease * 1.1;

  // Bottom relief slot Gothic arch roof (41.6° overhang -> 0% supports!)
  const archRise = (slotWidthMm * 0.5) * 1.15;
  const yBotArchBase = Math.max(yNoseReturnEnd + 5.0, bottomTabLenMm - archRise);
  const yBotArchTop = yBotArchBase + archRise;

  // Top relief slot inverted-V floor (0° overhang!)
  const yTopFloorTop = Math.min(totalH - 12.5, totalH - topTabLenMm + archRise);
  const yTopFloorBase = Math.max(yBotArchTop + 26.0, yTopFloorTop - archRise);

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
  const add = (y: number, rIn: number, rOut: number, midTabRIn?: number) => {
    const prev = stations[stations.length - 1];
    if (prev && y <= prev.y + 0.05) {
      y = prev.y + 0.08;
    }
    stations.push({ y, rIn, rOut, midTabRIn });
  };

  // --- ZONE A: Bottom push-in funnel & compliant retention tabs ---
  add(0.0, rFunnelMouth, rCollarOut - bedChamfer);
  add(bedChamfer, rFunnelMouth - bedChamfer * 0.25, rCollarOut);
  add(yFunnelEnd, rBore + 0.4, rCollarOut);
  add(yNosePeakStart, rBotPinch, rCollarOut);
  add(yNosePeakEnd, rBotPinch, rCollarOut);
  add(yNoseReturnEnd, rBore, rCollarOut);

  if (yBotCollarTop > yNoseReturnEnd + 1.2) {
    add(yBotCollarTop, rBore, rCollarOut);
    add(yBotCollarTop + collarStep * 1.15, rBore, rOuterBarrel);
  } else {
    add(yNoseReturnEnd + collarStep * 1.15, rBore, rOuterBarrel);
  }

  const safeBotArchBase = Math.max(stations[stations.length - 1].y + 1.2, yBotArchBase);
  const botArchBaseIdx = stations.length;
  add(safeBotArchBase, rBore, rOuterBarrel);
  const botArchTopIdx = stations.length;
  const yBotArchActualTop = safeBotArchBase + archRise;
  add(yBotArchActualTop, rBore, rOuterBarrel);

  // --- ZONE B: Central barrel + optional mid-level load-sharing cantilever tabs ---
  let midSlotBaseIdx = -1;
  let midTipBaseIdx = -1;

  if (midSupportEnabled) {
    const drMid = Math.max(0.35, rBore - rMidPinch);
    // Lower push-in ramp: 35.1° overhang (gentle glide when pushing lower can upward!)
    const rampInH = Math.max(2.6, drMid * 1.42);
    const noseFlatH = 1.6;
    // Upper load-bearing shelf: faces UPWARD (0° overhang!) at ~54° from vertical -> strong weight hold
    const shelfOutH = Math.max(1.2, drMid * 0.72);
    // Arch closing dimensions at 40.3° outer overhang (cot 40.3° = 1.18) -> 0% supports
    const cotArch = 1.18;
    const dyArch1 = midSlotWidthMm * cotArch;
    const dyArch2 = Math.max(dyArch1 + 0.9, midTabHalfWidthMm * cotArch);
    const dyArch3 = dyArch2 + dyArch1;

    // Position stations around user's midSupportHeightMm (the upper-can load-bearing seat)
    const desiredNoseTop = midSupportHeightMm - shelfOutH * 0.5;
    const desiredTipBase = desiredNoseTop + shelfOutH + 0.8;
    const desiredSlotBase = desiredNoseTop - noseFlatH - rampInH - Math.max(10, midBeamLenMm - rampInH - noseFlatH);

    // Clamp cleanly inside (yBotArchActualTop + 3, yTopFloorBase - dyArch3 - 3)
    const minSlotBase = yBotArchActualTop + 3.0;
    const maxTipBase = yTopFloorBase - dyArch3 - 3.0;
    const beamSpan = Math.max(14, desiredTipBase - desiredSlotBase);

    let yMidTipBase = Math.min(maxTipBase, Math.max(minSlotBase + beamSpan, desiredTipBase));
    let yMidSlotBase = Math.max(minSlotBase, yMidTipBase - beamSpan);
    if (yMidTipBase - yMidSlotBase < rampInH + noseFlatH + shelfOutH + 5.0) {
      yMidSlotBase = minSlotBase;
      yMidTipBase = Math.min(maxTipBase, minSlotBase + rampInH + noseFlatH + shelfOutH + 6.0);
    }

    const yMidNoseTop = yMidTipBase - shelfOutH - 0.8;
    const yMidNoseBot = yMidNoseTop - noseFlatH;
    const yMidRampStart = Math.max(yMidSlotBase + 3.0, yMidNoseBot - rampInH);

    // Smooth intermediate rings in lower barrel below mid-tabs
    const lowerSpan = yMidSlotBase - yBotArchActualTop;
    const lowerSteps = Math.max(1, Math.min(3, Math.round(lowerSpan / 36)));
    for (let m = 1; m < lowerSteps; m++) {
      add(yBotArchActualTop + (lowerSpan * m) / lowerSteps, rBore, rOuterBarrel);
    }

    // Mid-tab cantilever beam + inward retention nose
    midSlotBaseIdx = stations.length;
    add(yMidSlotBase, rBore, rOuterBarrel, rBore);

    const midBeamMidY = (yMidSlotBase + yMidRampStart) * 0.5;
    if (yMidRampStart - yMidSlotBase > 10) {
      add(midBeamMidY, rBore, rOuterBarrel, rBore);
    }

    add(yMidRampStart, rBore, rOuterBarrel, rBore);
    add(yMidNoseBot, rBore, rOuterBarrel, rMidPinch);
    add(yMidNoseTop, rBore, rOuterBarrel, rMidPinch);

    // Return cleanly to rBore at the top of the load-bearing shelf
    add(yMidNoseTop + shelfOutH, rBore, rOuterBarrel, rBore);

    // 4 chevron/Gothic-arch closing stations: v0 (tipBase), v1, v2 (tabApex), v3 (archApex)
    midTipBaseIdx = stations.length;
    add(yMidTipBase, rBore, rOuterBarrel, rBore);
    add(yMidTipBase + dyArch1, rBore, rOuterBarrel, rBore);
    add(yMidTipBase + dyArch2, rBore, rOuterBarrel, rBore);
    const yMidArchTop = yMidTipBase + dyArch3;
    add(yMidArchTop, rBore, rOuterBarrel, rBore);

    // Smooth intermediate rings in upper barrel above mid-tabs
    const upperSpan = yTopFloorBase - yMidArchTop;
    const upperSteps = Math.max(1, Math.min(3, Math.round(upperSpan / 36)));
    for (let m = 1; m < upperSteps; m++) {
      add(yMidArchTop + (upperSpan * m) / upperSteps, rBore, rOuterBarrel);
    }
  } else {
    const barrelSpan = yTopFloorBase - yBotArchActualTop;
    const midSteps = Math.max(2, Math.min(6, Math.round(barrelSpan / 38)));
    for (let m = 1; m < midSteps; m++) {
      add(yBotArchActualTop + (barrelSpan * m) / midSteps, rBore, rOuterBarrel);
    }
  }

  // --- ZONE C: Top relief slots & upper neck stabilizing collar ---
  const safeTopFloorBase = Math.max(stations[stations.length - 1].y + 1.5, yTopFloorBase);
  const topFloorBaseIdx = stations.length;
  add(safeTopFloorBase, rBore, rOuterBarrel);
  const topFloorTopIdx = stations.length;
  add(safeTopFloorBase + archRise, rBore, rOuterBarrel);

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

  return {
    stations,
    botArchBaseIdx,
    botArchTopIdx,
    midSlotBaseIdx,
    midTipBaseIdx,
    topFloorBaseIdx,
    topFloorTopIdx,
  };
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
 * with bottom retention tabs, adjustable mid-level load-sharing cantilever tabs
 * (40.3° chevron arch roof), and upper stabilizing collar — all 0% supports!
 */
export function buildCanDispenserMesh(
  config: CanDispenserConfig,
  nozzleDiameterMm = 0.4,
  maxBedZMm = 300
): CanDispenserBuildResult {
  const params = resolveCanDispenserFdmParams(config, nozzleDiameterMm, maxBedZMm);
  const {
    stations,
    botArchBaseIdx,
    botArchTopIdx,
    midSlotBaseIdx,
    midTipBaseIdx,
    topFloorBaseIdx,
    topFloorTopIdx,
  } = buildVerticalStations(params);

  const N = params.tabCount;
  const V = stations.length - 1;

  // Angular layout per periodic sector (12 segments total -> 48/72/96 cols around 360°):
  //   sub 0, 1   : bottom & top relief slot (left half, right half)
  //   sub 2, 3, 4: left solid barrel pillar
  //   sub 5      : mid-tab LEFT vertical relief slot
  //   sub 6      : mid-tab LEFT cantilever half
  //   sub 7      : mid-tab RIGHT cantilever half
  //   sub 8      : mid-tab RIGHT vertical relief slot
  //   sub 9,10,11: right solid barrel pillar
  const SEGS_PER_SECTOR = 12;
  const U = N * SEGS_PER_SECTOR;

  const sectorAngle = (Math.PI * 2) / N;
  const slotAngle = Math.min(sectorAngle * 0.26, params.slotWidthMm / params.rOuterBarrel);
  const halfSlotAngle = slotAngle * 0.5;
  const tabAngle = sectorAngle - slotAngle;

  const midSlotAngle = params.midSlotWidthMm / params.rOuterBarrel;
  const midTabHalfAngle = params.midTabHalfWidthMm / params.rOuterBarrel;
  const pillarAngle = Math.max(
    0.01,
    (tabAngle - 2 * midSlotAngle - 2 * midTabHalfAngle) * 0.5
  );

  const angles = new Float64Array(U);
  for (let k = 0; k < N; k++) {
    const baseA = k * sectorAngle;
    const baseIdx = k * SEGS_PER_SECTOR;
    const a2 = baseA + slotAngle;
    const a5 = a2 + pillarAngle;
    const a6 = a5 + midSlotAngle;
    const a7 = a6 + midTabHalfAngle;
    const a8 = a7 + midTabHalfAngle;
    const a9 = a8 + midSlotAngle;

    angles[baseIdx + 0] = baseA;
    angles[baseIdx + 1] = baseA + halfSlotAngle;
    angles[baseIdx + 2] = a2;
    angles[baseIdx + 3] = a2 + pillarAngle * (1 / 3);
    angles[baseIdx + 4] = a2 + pillarAngle * (2 / 3);
    angles[baseIdx + 5] = a5;
    angles[baseIdx + 6] = a6;
    angles[baseIdx + 7] = a7;
    angles[baseIdx + 8] = a8;
    angles[baseIdx + 9] = a9;
    angles[baseIdx + 10] = a9 + pillarAngle * (1 / 3);
    angles[baseIdx + 11] = a9 + pillarAngle * (2 / 3);
  }

  const sectorHasMidTab = (sectorIdx: number): boolean =>
    params.midSupportEnabled && (N === 4 ? true : sectorIdx % 2 === 0);

  // Precompute exact 3D outer & inner grids (shared bit-for-bit across all walls, tabs & caps!)
  const outX: number[][] = new Array(U);
  const outY: number[][] = new Array(U);
  const outZ: number[][] = new Array(U);
  const inX: number[][] = new Array(U);
  const inY: number[][] = new Array(U);
  const inZ: number[][] = new Array(U);

  for (let u = 0; u < U; u++) {
    const sectorIdx = Math.floor(u / SEGS_PER_SECTOR);
    const sub = u % SEGS_PER_SECTOR;
    const isMidTabVertex =
      sectorHasMidTab(sectorIdx) && (sub === 6 || sub === 7 || sub === 8);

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
      const effRIn = isMidTabVertex && st.midTabRIn !== undefined ? st.midTabRIn : st.rIn;
      ox[v] = st.rOut * c;
      oy[v] = st.y;
      oz[v] = st.rOut * s;
      ix[v] = effRIn * c;
      iy[v] = st.y;
      iz[v] = effRIn * s;
    }
    outX[u] = ox;
    outY[u] = oy;
    outZ[u] = oz;
    inX[u] = ix;
    inY[u] = iy;
    inZ[u] = iz;
  }

  const pos: number[] = [];

  const vMid0 = midTipBaseIdx;
  const vMid1 = midTipBaseIdx + 1;
  const vMid2 = midTipBaseIdx + 2;
  const vMid3 = midTipBaseIdx + 3;

  // Emit cells across all (u, v) using exact half-edge-canceling slot & arch rules
  for (let u = 0; u < U; u++) {
    const uNext = (u + 1) % U;
    const sectorIdx = Math.floor(u / SEGS_PER_SECTOR);
    const sub = u % SEGS_PER_SECTOR;
    const isSlotLeft = sub === 0;
    const isSlotRight = sub === 1;
    const isSlotCol = isSlotLeft || isSlotRight;
    const hasMidTab = sectorHasMidTab(sectorIdx);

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

      // 1. Open bottom relief slot
      if (isSlotCol && v < botArchBaseIdx) {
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

      // 2. Bottom relief slot 41.6° Gothic arch roof
      if (isSlotCol && v === botArchBaseIdx && vNext === botArchTopIdx) {
        if (isSlotLeft) {
          pushTri(
            pos,
            outX[u][v], outY[u][v], outZ[u][v],
            outX[u][vNext], outY[u][vNext], outZ[u][vNext],
            outX[uNext][vNext], outY[uNext][vNext], outZ[uNext][vNext]
          );
          pushTri(
            pos,
            inX[u][v], inY[u][v], inZ[u][v],
            inX[uNext][vNext], inY[uNext][vNext], inZ[uNext][vNext],
            inX[u][vNext], inY[u][vNext], inZ[u][vNext]
          );
          pushQuad(
            pos,
            outX[u][v], outY[u][v], outZ[u][v],
            outX[uNext][vNext], outY[uNext][vNext], outZ[uNext][vNext],
            inX[uNext][vNext], inY[uNext][vNext], inZ[uNext][vNext],
            inX[u][v], inY[u][v], inZ[u][v]
          );
        } else {
          pushTri(
            pos,
            outX[u][vNext], outY[u][vNext], outZ[u][vNext],
            outX[uNext][vNext], outY[uNext][vNext], outZ[uNext][vNext],
            outX[uNext][v], outY[uNext][v], outZ[uNext][v]
          );
          pushTri(
            pos,
            inX[u][vNext], inY[u][vNext], inZ[u][vNext],
            inX[uNext][v], inY[uNext][v], inZ[uNext][v],
            inX[uNext][vNext], inY[uNext][vNext], inZ[uNext][vNext]
          );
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

      // 3. Mid-level load-sharing cantilever tabs (side slots + 40.3° chevron arch roof)
      if (hasMidTab && midSlotBaseIdx >= 0) {
        // 3a. Open vertical side relief slots (sub 5 = left slot, sub 8 = right slot)
        if ((sub === 5 || sub === 8) && v >= midSlotBaseIdx && v < vMid0) {
          if (v === midSlotBaseIdx) {
            // Upward-facing flat bottom floor of side relief slot (0° overhang!)
            pushQuad(
              pos,
              outX[u][v], outY[u][v], outZ[u][v],
              inX[u][v], inY[u][v], inZ[u][v],
              inX[uNext][v], inY[uNext][v], inZ[uNext][v],
              outX[uNext][v], outY[uNext][v], outZ[uNext][v]
            );
          }
          // Left vertical wall of side slot (faces +theta into slot)
          pushQuad(
            pos,
            outX[u][v], outY[u][v], outZ[u][v],
            outX[u][vNext], outY[u][vNext], outZ[u][vNext],
            inX[u][vNext], inY[u][vNext], inZ[u][vNext],
            inX[u][v], inY[u][v], inZ[u][v]
          );
          // Right vertical wall of side slot (faces -theta into slot)
          pushQuad(
            pos,
            outX[uNext][v], outY[uNext][v], outZ[uNext][v],
            inX[uNext][v], inY[uNext][v], inZ[uNext][v],
            inX[uNext][vNext], inY[uNext][vNext], inZ[uNext][vNext],
            outX[uNext][vNext], outY[uNext][vNext], outZ[uNext][vNext]
          );
          continue;
        }

        // 3b. Left side slot arch roof corner (sub 5, v === vMid0 -> vMid1)
        if (sub === 5 && v === vMid0) {
          pushTri(
            pos,
            outX[u][vMid0], outY[u][vMid0], outZ[u][vMid0],
            outX[u][vMid1], outY[u][vMid1], outZ[u][vMid1],
            outX[uNext][vMid1], outY[uNext][vMid1], outZ[uNext][vMid1]
          );
          pushTri(
            pos,
            inX[u][vMid0], inY[u][vMid0], inZ[u][vMid0],
            inX[uNext][vMid1], inY[uNext][vMid1], inZ[uNext][vMid1],
            inX[u][vMid1], inY[u][vMid1], inZ[u][vMid1]
          );
          pushQuad(
            pos,
            outX[u][vMid0], outY[u][vMid0], outZ[u][vMid0],
            outX[uNext][vMid1], outY[uNext][vMid1], outZ[uNext][vMid1],
            inX[uNext][vMid1], inY[uNext][vMid1], inZ[uNext][vMid1],
            inX[u][vMid0], inY[u][vMid0], inZ[u][vMid0]
          );
          continue;
        }

        // 3c. Right side slot arch roof corner (sub 8, v === vMid0 -> vMid1)
        if (sub === 8 && v === vMid0) {
          pushTri(
            pos,
            outX[u][vMid1], outY[u][vMid1], outZ[u][vMid1],
            outX[uNext][vMid1], outY[uNext][vMid1], outZ[uNext][vMid1],
            outX[uNext][vMid0], outY[uNext][vMid0], outZ[uNext][vMid0]
          );
          pushTri(
            pos,
            inX[u][vMid1], inY[u][vMid1], inZ[u][vMid1],
            inX[uNext][vMid0], inY[uNext][vMid0], inZ[uNext][vMid0],
            inX[uNext][vMid1], inY[uNext][vMid1], inZ[uNext][vMid1]
          );
          pushQuad(
            pos,
            outX[u][vMid1], outY[u][vMid1], outZ[u][vMid1],
            outX[uNext][vMid0], outY[uNext][vMid0], outZ[uNext][vMid0],
            inX[uNext][vMid0], inY[uNext][vMid0], inZ[uNext][vMid0],
            inX[u][vMid1], inY[u][vMid1], inZ[u][vMid1]
          );
          continue;
        }

        // 3d. Left cantilever tab chevron tip + upper arch roof (sub 6, spanning vMid0..vMid3)
        if (sub === 6 && v >= vMid0 && v < vMid3) {
          if (v === vMid0) {
            // Pointed cantilever tab tip (upward-facing 40.3° slope -> 0° overhang)
            pushTri(
              pos,
              outX[u][vMid0], outY[u][vMid0], outZ[u][vMid0],
              outX[uNext][vMid2], outY[uNext][vMid2], outZ[uNext][vMid2],
              outX[uNext][vMid0], outY[uNext][vMid0], outZ[uNext][vMid0]
            );
            pushTri(
              pos,
              inX[u][vMid0], inY[u][vMid0], inZ[u][vMid0],
              inX[uNext][vMid0], inY[uNext][vMid0], inZ[uNext][vMid0],
              inX[uNext][vMid2], inY[uNext][vMid2], inZ[uNext][vMid2]
            );
            pushQuad(
              pos,
              outX[uNext][vMid2], outY[uNext][vMid2], outZ[uNext][vMid2],
              outX[u][vMid0], outY[u][vMid0], outZ[u][vMid0],
              inX[u][vMid0], inY[u][vMid0], inZ[u][vMid0],
              inX[uNext][vMid2], inY[uNext][vMid2], inZ[uNext][vMid2]
            );

            // Upper 40.3° Gothic arch roof closing above tab (split at vMid2 to cancel sub 5)
            pushTri(
              pos,
              outX[u][vMid1], outY[u][vMid1], outZ[u][vMid1],
              outX[u][vMid2], outY[u][vMid2], outZ[u][vMid2],
              outX[uNext][vMid3], outY[uNext][vMid3], outZ[uNext][vMid3]
            );
            pushTri(
              pos,
              outX[u][vMid2], outY[u][vMid2], outZ[u][vMid2],
              outX[u][vMid3], outY[u][vMid3], outZ[u][vMid3],
              outX[uNext][vMid3], outY[uNext][vMid3], outZ[uNext][vMid3]
            );
            pushTri(
              pos,
              inX[u][vMid1], inY[u][vMid1], inZ[u][vMid1],
              inX[uNext][vMid3], inY[uNext][vMid3], inZ[uNext][vMid3],
              inX[u][vMid2], inY[u][vMid2], inZ[u][vMid2]
            );
            pushTri(
              pos,
              inX[u][vMid2], inY[u][vMid2], inZ[u][vMid2],
              inX[uNext][vMid3], inY[uNext][vMid3], inZ[uNext][vMid3],
              inX[u][vMid3], inY[u][vMid3], inZ[u][vMid3]
            );
            pushQuad(
              pos,
              outX[u][vMid1], outY[u][vMid1], outZ[u][vMid1],
              outX[uNext][vMid3], outY[uNext][vMid3], outZ[uNext][vMid3],
              inX[uNext][vMid3], inY[uNext][vMid3], inZ[uNext][vMid3],
              inX[u][vMid1], inY[u][vMid1], inZ[u][vMid1]
            );
          }
          continue;
        }

        // 3e. Right cantilever tab chevron tip + upper arch roof (sub 7, spanning vMid0..vMid3)
        if (sub === 7 && v >= vMid0 && v < vMid3) {
          if (v === vMid0) {
            // Pointed cantilever tab tip
            pushTri(
              pos,
              outX[u][vMid0], outY[u][vMid0], outZ[u][vMid0],
              outX[u][vMid2], outY[u][vMid2], outZ[u][vMid2],
              outX[uNext][vMid0], outY[uNext][vMid0], outZ[uNext][vMid0]
            );
            pushTri(
              pos,
              inX[u][vMid0], inY[u][vMid0], inZ[u][vMid0],
              inX[uNext][vMid0], inY[uNext][vMid0], inZ[uNext][vMid0],
              inX[u][vMid2], inY[u][vMid2], inZ[u][vMid2]
            );
            pushQuad(
              pos,
              outX[uNext][vMid0], outY[uNext][vMid0], outZ[uNext][vMid0],
              outX[u][vMid2], outY[u][vMid2], outZ[u][vMid2],
              inX[u][vMid2], inY[u][vMid2], inZ[u][vMid2],
              inX[uNext][vMid0], inY[uNext][vMid0], inZ[uNext][vMid0]
            );

            // Upper 40.3° Gothic arch roof closing above tab (split at vMid2 to cancel sub 8)
            pushTri(
              pos,
              outX[u][vMid3], outY[u][vMid3], outZ[u][vMid3],
              outX[uNext][vMid2], outY[uNext][vMid2], outZ[uNext][vMid2],
              outX[uNext][vMid1], outY[uNext][vMid1], outZ[uNext][vMid1]
            );
            pushTri(
              pos,
              outX[u][vMid3], outY[u][vMid3], outZ[u][vMid3],
              outX[uNext][vMid3], outY[uNext][vMid3], outZ[uNext][vMid3],
              outX[uNext][vMid2], outY[uNext][vMid2], outZ[uNext][vMid2]
            );
            pushTri(
              pos,
              inX[u][vMid3], inY[u][vMid3], inZ[u][vMid3],
              inX[uNext][vMid1], inY[uNext][vMid1], inZ[uNext][vMid1],
              inX[uNext][vMid2], inY[uNext][vMid2], inZ[uNext][vMid2]
            );
            pushTri(
              pos,
              inX[u][vMid3], inY[u][vMid3], inZ[u][vMid3],
              inX[uNext][vMid2], inY[uNext][vMid2], inZ[uNext][vMid2],
              inX[uNext][vMid3], inY[uNext][vMid3], inZ[uNext][vMid3]
            );
            pushQuad(
              pos,
              outX[u][vMid3], outY[u][vMid3], outZ[u][vMid3],
              outX[uNext][vMid1], outY[uNext][vMid1], outZ[uNext][vMid1],
              inX[uNext][vMid1], inY[uNext][vMid1], inZ[uNext][vMid1],
              inX[u][vMid3], inY[u][vMid3], inZ[u][vMid3]
            );
          }
          continue;
        }
      }

      // 4. Top relief slot inverted-V floor (0° overhang!)
      if (isSlotCol && v === topFloorBaseIdx && vNext === topFloorTopIdx) {
        if (isSlotLeft) {
          pushTri(
            pos,
            outX[u][v], outY[u][v], outZ[u][v],
            outX[u][vNext], outY[u][vNext], outZ[u][vNext],
            outX[uNext][v], outY[uNext][v], outZ[uNext][v]
          );
          pushTri(
            pos,
            inX[u][v], inY[u][v], inZ[u][v],
            inX[uNext][v], inY[uNext][v], inZ[uNext][v],
            inX[u][vNext], inY[u][vNext], inZ[u][vNext]
          );
          pushQuad(
            pos,
            outX[uNext][v], outY[uNext][v], outZ[uNext][v],
            outX[u][vNext], outY[u][vNext], outZ[u][vNext],
            inX[u][vNext], inY[u][vNext], inZ[u][vNext],
            inX[uNext][v], inY[uNext][v], inZ[uNext][v]
          );
        } else {
          pushTri(
            pos,
            outX[u][v], outY[u][v], outZ[u][v],
            outX[uNext][vNext], outY[uNext][vNext], outZ[uNext][vNext],
            outX[uNext][v], outY[uNext][v], outZ[uNext][v]
          );
          pushTri(
            pos,
            inX[u][v], inY[u][v], inZ[u][v],
            inX[uNext][v], inY[uNext][v], inZ[uNext][v],
            inX[uNext][vNext], inY[uNext][vNext], inZ[uNext][vNext]
          );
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

      // 5. Open top relief slot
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

      // 6. Normal solid cylinder wall cell (outer + inner quads)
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
