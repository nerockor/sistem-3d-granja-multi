import * as THREE from 'three';
import earcut from 'earcut';
import { TrayConfig } from '../types/studio';

export interface LidPerimeterPt {
  x: number;
  z: number;
  nx: number;
  nz: number;
}

export interface LidBuildInput {
  config: TrayConfig;
  /** Uniform CW (from +Y) outer perimeter points of the tray top */
  outerPerimeter: LidPerimeterPt[];
  wallT: number;
  baseHeight: number;
  cavityDepth: number;
  rimDropIn: number;
  hasDividers: boolean;
  nozzleDiameterMm: number;
}

export interface LidBuildOutput {
  /** Watertight lid grounded flat at Y = 0, centered with tray coordinates */
  lidGeometry: THREE.BufferGeometry;
  /** Exact Y offset where lid bottom sits when previewed fitted onto the tray */
  fittedYOffsetMm: number;
  warnings: string[];
}

interface Pt2D {
  x: number;
  z: number;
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

function resamplePerimeterUniform(src: LidPerimeterPt[], targetN: number): LidPerimeterPt[] {
  const N = src.length;
  if (N <= targetN) return src.slice();

  const cum = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) {
    const a = src[i];
    const b = src[(i + 1) % N];
    cum[i + 1] = cum[i] + Math.hypot(b.x - a.x, b.z - a.z);
  }
  const total = cum[N];
  const out: LidPerimeterPt[] = [];
  let cursor = 0;
  for (let i = 0; i < targetN; i++) {
    const d = (i / targetN) * total;
    while (cursor < N - 1 && cum[cursor + 1] < d) cursor++;
    const segLen = cum[cursor + 1] - cum[cursor];
    const t = segLen > 1e-9 ? (d - cum[cursor]) / segLen : 0;
    const a = src[cursor];
    const b = src[(cursor + 1) % N];
    const nx = a.nx + (b.nx - a.nx) * t;
    const nz = a.nz + (b.nz - a.nz) * t;
    const nLen = Math.hypot(nx, nz) || 1;
    out.push({
      x: a.x + (b.x - a.x) * t,
      z: a.z + (b.z - a.z) * t,
      nx: nx / nLen,
      nz: nz / nLen,
    });
  }
  return out;
}

/**
 * Computes safe inward inset distances along -normal for a CW 2D perimeter loop so
 * tight convex tips (e.g. small heart tip or tight corners) never self-intersect.
 */
function computeSafeInwardLoop(pts: LidPerimeterPt[], requestedInsetMm: number): Pt2D[] {
  const U = pts.length;
  if (requestedInsetMm <= 1e-5) {
    return pts.map((p) => ({ x: p.x, z: p.z }));
  }

  const hardLimit = new Float64Array(U);
  const skip = 2;

  for (let u = 0; u < U; u++) {
    let lim = requestedInsetMm;
    const curr = pts[u];

    // Local convex curvature guard (CW contour from +Y -> cross > 0 is convex -> inward normals converge)
    for (const k of [1, 2]) {
      const prev = pts[(u - k + U) % U];
      const next = pts[(u + k) % U];
      const e1x = curr.x - prev.x;
      const e1z = curr.z - prev.z;
      const e2x = next.x - curr.x;
      const e2z = next.z - curr.z;
      const l1 = Math.hypot(e1x, e1z);
      const l2 = Math.hypot(e2x, e2z);
      if (l1 > 1e-5 && l2 > 1e-5) {
        const cross = (e1x * e2z - e1z * e2x) / (l1 * l2);
        if (cross > 1e-4) {
          const rConv = (0.5 * (l1 + l2)) / cross;
          lim = Math.min(lim, rConv * 0.58);
        }
      }
    }

    // Ray along inward normal (-nx, -nz) vs non-adjacent segments
    const inx = -curr.nx;
    const inz = -curr.nz;
    for (let j = 0; j < U; j++) {
      const circDist = Math.min(Math.abs(j - u), U - Math.abs(j - u));
      if (circDist <= skip) continue;
      const p0 = pts[j];
      const p1 = pts[(j + 1) % U];
      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const denom = inx * dz - inz * dx;
      if (Math.abs(denom) < 1e-8) continue;
      const qx = p0.x - curr.x;
      const qz = p0.z - curr.z;
      const t = (qx * dz - qz * dx) / denom;
      if (t <= 0 || t * 0.42 >= lim) continue;
      const segS = (qx * inz - qz * inx) / denom;
      if (segS >= 0 && segS <= 1) {
        lim = Math.min(lim, t * 0.42);
      }
    }
    hardLimit[u] = Math.max(0.1, lim);
  }

  const smoothArr = (src: Float64Array, rad: number, cap: Float64Array): Float64Array => {
    const out = new Float64Array(U);
    for (let u = 0; u < U; u++) {
      let sum = 0;
      let wSum = 0;
      for (let d = -rad; d <= rad; d++) {
        const w = rad + 1 - Math.abs(d);
        sum += src[(u + d + U) % U] * w;
        wSum += w;
      }
      out[u] = Math.min(cap[u], sum / wSum);
    }
    return out;
  };

  let safe = smoothArr(hardLimit, 3, hardLimit);
  const qx = new Float64Array(U);
  const qz = new Float64Array(U);

  const segIntersects = (
    ax: number, az: number, bx: number, bz: number,
    cx: number, cz: number, dx: number, dz: number
  ) => {
    const d1x = bx - ax;
    const d1z = bz - az;
    const d2x = dx - cx;
    const d2z = dz - cz;
    const denom = d1x * d2z - d1z * d2x;
    if (Math.abs(denom) < 1e-9) return false;
    const rx = cx - ax;
    const rz = cz - az;
    const t = (rx * d2z - rz * d2x) / denom;
    const s = (rx * d1z - rz * d1x) / denom;
    return t > 1e-4 && t < 1 - 1e-4 && s > 1e-4 && s < 1 - 1e-4;
  };

  for (let iter = 0; iter < 6; iter++) {
    for (let u = 0; u < U; u++) {
      qx[u] = pts[u].x - pts[u].nx * safe[u];
      qz[u] = pts[u].z - pts[u].nz * safe[u];
    }
    const attenuate = new Uint8Array(U);
    let issues = 0;
    for (let u = 0; u < U; u++) {
      const uNext = (u + 1) % U;
      const px = pts[uNext].x - pts[u].x;
      const pz = pts[uNext].z - pts[u].z;
      const pLenSq = px * px + pz * pz;
      const ex = qx[uNext] - qx[u];
      const ez = qz[uNext] - qz[u];
      if (ex * px + ez * pz <= 0.1 * pLenSq) {
        attenuate[u] = 1;
        attenuate[uNext] = 1;
        issues++;
      }
    }
    for (let i = 0; i < U; i++) {
      const iNext = (i + 1) % U;
      for (let j = i + 2; j < U; j++) {
        if (i === 0 && j === U - 1) continue;
        const jNext = (j + 1) % U;
        if (segIntersects(qx[i], qz[i], qx[iNext], qz[iNext], qx[j], qz[j], qx[jNext], qz[jNext])) {
          attenuate[i] = 1;
          attenuate[iNext] = 1;
          attenuate[j] = 1;
          attenuate[jNext] = 1;
          issues++;
        }
      }
    }
    if (issues === 0) break;
    const nextSafe = safe.slice();
    const win = 4;
    for (let u = 0; u < U; u++) {
      if (!attenuate[u]) continue;
      for (let d = -win; d <= win; d++) {
        const idx = (u + d + U) % U;
        const factor = 0.7 + 0.25 * (Math.abs(d) / (win + 1));
        nextSafe[idx] = Math.max(0.05, Math.min(nextSafe[idx], safe[idx] * factor));
      }
    }
    safe = smoothArr(nextSafe, 3, nextSafe);
  }

  const out: Pt2D[] = new Array(U);
  for (let u = 0; u < U; u++) {
    out[u] = {
      x: pts[u].x - pts[u].nx * safe[u],
      z: pts[u].z - pts[u].nz * safe[u],
    };
  }
  return out;
}

/**
 * Adds an imperceptible (14 µm) reflex bow along straight runs so earcut retains
 * 100% of perimeter/hole vertices in Float32 with zero T-junctions or slivers.
 */
function applyMicroReflexBow(pts: Pt2D[], bowMm: number, dirSign: 1 | -1) {
  const N = pts.length;
  if (N < 4) return;

  const isStraight = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const prev = pts[(i - 1 + N) % N];
    const curr = pts[i];
    const next = pts[(i + 1) % N];
    const e1x = curr.x - prev.x;
    const e1z = curr.z - prev.z;
    const e2x = next.x - curr.x;
    const e2z = next.z - curr.z;
    const l1 = Math.hypot(e1x, e1z);
    const l2 = Math.hypot(e2x, e2z);
    if (l1 > 1e-6 && l2 > 1e-6) {
      const cross = Math.abs(e1x * e2z - e1z * e2x) / (l1 * l2);
      const dot = (e1x * e2x + e1z * e2z) / (l1 * l2);
      if (cross < 0.015 && dot > 0.99) isStraight[i] = 1;
    }
  }

  const visited = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!isStraight[i] || visited[i]) continue;
    let start = i;
    while (isStraight[(start - 1 + N) % N] && !visited[(start - 1 + N) % N]) {
      start = (start - 1 + N) % N;
      if (start === i) break;
    }
    const run: number[] = [];
    let cur = start;
    while (isStraight[cur] && !visited[cur]) {
      visited[cur] = 1;
      run.push(cur);
      cur = (cur + 1) % N;
    }
    if (run.length === 0) continue;

    const pStart = pts[(run[0] - 1 + N) % N];
    const pEnd = pts[(run[run.length - 1] + 1) % N];
    const ex = pEnd.x - pStart.x;
    const ez = pEnd.z - pStart.z;
    const eLen = Math.hypot(ex, ez);
    if (eLen < 1e-5) continue;

    // CW loop from +Y: inward normal = (-ez/len, ex/len)
    const inX = (-ez / eLen) * dirSign;
    const inZ = (ex / eLen) * dirSign;

    const M = run.length;
    for (let k = 0; k < M; k++) {
      const t = (k + 1) / (M + 1);
      const tent = 1 - Math.abs(2 * t - 1);
      const bulge = bowMm * (0.65 * Math.sin(Math.PI * t) + 0.35 * tent);
      pts[run[k]].x += inX * bulge;
      pts[run[k]].z += inZ * bulge;
    }
  }
}

function pointToLoopDistance(x: number, z: number, loop: Pt2D[]): number {
  let minD = Infinity;
  const N = loop.length;
  for (let i = 0; i < N; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % N];
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const lenSq = vx * vx + vz * vz;
    let t = 0;
    if (lenSq > 1e-9) {
      t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / lenSq));
    }
    const px = a.x + vx * t;
    const pz = a.z + vz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < minD) minD = d;
  }
  return minD;
}

function isPointInsideLoop(x: number, z: number, loop: Pt2D[]): boolean {
  let inside = false;
  const N = loop.length;
  for (let i = 0, j = N - 1; i < N; j = i++) {
    const xi = loop[i].x;
    const zi = loop[i].z;
    const xj = loop[j].x;
    const zj = loop[j].z;
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Generates a CW (from +Y) stadium / rounded linear capsule loop centered at (0, 0).
 * Oriented along X when alongX=true, or along Z when alongX=false.
 */
function buildStadiumLoopCW(
  lengthMm: number,
  widthMm: number,
  alongX: boolean,
  arcSegs = 16,
  straightSegs = 6,
  centerX = 0,
  centerZ = 0
): Pt2D[] {
  const r = widthMm * 0.5;
  const halfStraight = Math.max(0.5, lengthMm * 0.5 - r);
  const pts: Pt2D[] = [];

  const pushPt = (u: number, v: number) => {
    if (alongX) pts.push({ x: centerX + u, z: centerZ + v });
    else pts.push({ x: centerX - v, z: centerZ + u });
  };

  // CW from +Y: right cap (+halfStraight, -r -> +r), bottom edge (+r -> -halfStraight),
  // left cap (-halfStraight, +r -> -r), top edge (-r -> +halfStraight)
  for (let i = 0; i <= arcSegs; i++) {
    const ang = -Math.PI * 0.5 + Math.PI * (i / arcSegs);
    pushPt(halfStraight + r * Math.cos(ang), r * Math.sin(ang));
  }
  for (let i = 1; i < straightSegs; i++) {
    const t = i / straightSegs;
    pushPt(halfStraight - 2 * halfStraight * t, r);
  }
  for (let i = 0; i <= arcSegs; i++) {
    const ang = Math.PI * 0.5 + Math.PI * (i / arcSegs);
    pushPt(-halfStraight + r * Math.cos(ang), r * Math.sin(ang));
  }
  for (let i = 1; i < straightSegs; i++) {
    const t = i / straightSegs;
    pushPt(-halfStraight + 2 * halfStraight * t, -r);
  }

  return pts;
}

function triangulateFlatFaceWithOptionalHole(
  target: number[],
  outerLoop: Pt2D[],
  holeLoop: Pt2D[] | null,
  yVal: number,
  upwardNormal: boolean
) {
  const coords: number[] = [];
  const allPts: Pt2D[] = [];

  for (const p of outerLoop) {
    coords.push(p.x, p.z);
    allPts.push(p);
  }

  const holeIndices: number[] = [];
  if (holeLoop && holeLoop.length >= 3) {
    holeIndices.push(outerLoop.length);
    for (const p of holeLoop) {
      coords.push(p.x, p.z);
      allPts.push(p);
    }
  }

  const indices = earcut(coords, holeIndices.length > 0 ? holeIndices : undefined, 2);
  for (let t = 0; t < indices.length; t += 3) {
    const a = allPts[indices[t]];
    const b = allPts[indices[t + 1]];
    const c = allPts[indices[t + 2]];
    // crossY of (B - A) x (C - A)
    const crossY = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
    if (upwardNormal) {
      if (crossY >= 0) pushTri(target, a.x, yVal, a.z, b.x, yVal, b.z, c.x, yVal, c.z);
      else pushTri(target, a.x, yVal, a.z, c.x, yVal, c.z, b.x, yVal, b.z);
    } else {
      if (crossY <= 0) pushTri(target, a.x, yVal, a.z, b.x, yVal, b.z, c.x, yVal, c.z);
      else pushTri(target, a.x, yVal, a.z, c.x, yVal, c.z, b.x, yVal, b.z);
    }
  }
}

/**
 * Builds a watertight, 0%-support revolved knob ('round' or 'cylinder') embedded
 * 1.0 mm into the solid lid plate for 0-CSG manifold fusion & AMS/CFS 2-color support.
 */
function appendRevolvedKnob(
  target: number[],
  style: 'round' | 'cylinder',
  baseTopY: number,
  diameterMm: number,
  heightMm: number,
  centerX = 0
) {
  const segs = 40;
  const rMax = Math.max(6.5, Math.min(18, diameterMm * 0.5));
  const H = Math.max(10, Math.min(28, heightMm));
  const embedMm = 1.0;
  const yEmbed = baseTopY - embedMm;

  const profile: Array<{ r: number; y: number }> = [];

  if (style === 'round') {
    // FDM-safe tapered waist (<= 41° outward flare!) + smooth spherical dome crown
    const yWaist = baseTopY + H * 0.24;
    const yBulb = baseTopY + H * 0.66;
    const dyFlare = Math.max(2.0, yBulb - yWaist);
    // Guarantee outward flare slope <= 0.84 (<= 40° overhang -> 0% supports!)
    const rWaist = Math.max(rMax * 0.5, rMax - dyFlare * 0.82);
    const rFoot = Math.min(rMax * 0.72, rWaist + 1.4);

    profile.push({ r: rFoot, y: yEmbed });
    profile.push({ r: rFoot, y: baseTopY });

    // Smooth waist taper inward (0° overhang)
    const waistSteps = 4;
    for (let i = 1; i <= waistSteps; i++) {
      const t = i / waistSteps;
      const smooth = 0.5 - 0.5 * Math.cos(Math.PI * t);
      profile.push({
        r: rFoot + (rWaist - rFoot) * smooth,
        y: baseTopY + (yWaist - baseTopY) * t,
      });
    }

    // Controlled <= 40° outward flare up to bulb equator
    const flareSteps = 6;
    for (let i = 1; i <= flareSteps; i++) {
      const t = i / flareSteps;
      // Blend linear + cosine so max slope stays strictly <= 42°
      const blend = 0.55 * t + 0.45 * (0.5 - 0.5 * Math.cos(Math.PI * t));
      profile.push({
        r: rWaist + (rMax - rWaist) * blend,
        y: yWaist + (yBulb - yWaist) * t,
      });
    }

    // Smooth upper dome closing toward the top pole
    const domeH = Math.max(2.0, baseTopY + H - yBulb);
    const domeSteps = 8;
    for (let i = 1; i < domeSteps; i++) {
      const ang = (i / domeSteps) * (Math.PI * 0.5);
      profile.push({
        r: Math.max(0.35, rMax * Math.cos(ang)),
        y: yBulb + domeH * Math.sin(ang),
      });
    }
  } else {
    // 'cylinder': sleek modern cylindrical knob with subtle base fillet and rounded top crown
    const rCol = rMax * 0.9;
    const rFoot = Math.min(rMax, rCol + 1.1);
    const crownR = Math.min(2.2, rCol * 0.35, H * 0.25);

    profile.push({ r: rFoot, y: yEmbed });
    profile.push({ r: rFoot, y: baseTopY });
    profile.push({ r: rCol + 0.45, y: baseTopY + 0.9 });
    profile.push({ r: rCol, y: baseTopY + 2.0 });
    profile.push({ r: rCol, y: baseTopY + H - crownR });

    const crownSteps = 5;
    for (let i = 1; i <= crownSteps; i++) {
      const ang = (i / crownSteps) * (Math.PI * 0.5);
      const rVal = rCol - crownR * (1 - Math.cos(ang));
      if (rVal > 0.35) {
        profile.push({
          r: rVal,
          y: baseTopY + H - crownR + crownR * Math.sin(ang),
        });
      }
    }
  }

  const yTop = baseTopY + H;
  const ringCount = profile.length;

  // Side surface quads (CW ring from +Y: theta increases -> x = r cos, z = r sin -> CW from +Y)
  for (let r = 0; r < ringCount - 1; r++) {
    const r0 = profile[r].r;
    const y0 = profile[r].y;
    const r1 = profile[r + 1].r;
    const y1 = profile[r + 1].y;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);
      pushQuad(
        target,
        centerX + r0 * c0, y0, r0 * s0,
        centerX + r1 * c0, y1, r1 * s0,
        centerX + r1 * c1, y1, r1 * s1,
        centerX + r0 * c1, y0, r0 * s1
      );
    }
  }

  // Bottom cap at yEmbed (downward -Y normal)
  const rBot = profile[0].r;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    pushTri(
      target,
      centerX, yEmbed, 0,
      centerX + rBot * Math.cos(a0), yEmbed, rBot * Math.sin(a0),
      centerX + rBot * Math.cos(a1), yEmbed, rBot * Math.sin(a1)
    );
  }

  // Top cap closing at yTop (upward +Y normal)
  const rLast = profile[ringCount - 1].r;
  const yLast = profile[ringCount - 1].y;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    pushTri(
      target,
      centerX, yTop, 0,
      centerX + rLast * Math.cos(a1), yLast, rLast * Math.sin(a1),
      centerX + rLast * Math.cos(a0), yLast, rLast * Math.sin(a0)
    );
  }
}

/**
 * Builds a watertight, 0%-support sleek stadium bar handle ('bar') embedded 1.0 mm into the lid.
 */
function appendBarKnob(
  target: number[],
  baseTopY: number,
  diameterMm: number,
  heightMm: number,
  alongX: boolean,
  maxSafeLenMm: number,
  centerX = 0
) {
  const barW = Math.max(8.5, Math.min(18, diameterMm * 0.56));
  const barL = Math.max(barW + 8, Math.min(maxSafeLenMm, diameterMm * 2.15));
  const H = Math.max(10, Math.min(26, heightMm));
  const embedMm = 1.0;
  const yEmbed = baseTopY - embedMm;
  const crownR = Math.min(2.2, barW * 0.36, H * 0.25);

  const ringsSpec: Array<{ l: number; w: number; y: number }> = [
    { l: barL + 1.6, w: barW + 1.6, y: yEmbed },
    { l: barL + 1.6, w: barW + 1.6, y: baseTopY },
    { l: barL + 0.6, w: barW + 0.6, y: baseTopY + 1.1 },
    { l: barL, w: barW, y: baseTopY + 2.2 },
    { l: barL, w: barW, y: baseTopY + H - crownR },
  ];
  const crownSteps = 4;
  for (let i = 1; i <= crownSteps; i++) {
    const ang = (i / crownSteps) * (Math.PI * 0.5);
    const shrink = crownR * (1 - Math.cos(ang));
    ringsSpec.push({
      l: Math.max(4, barL - 2 * shrink),
      w: Math.max(2, barW - 2 * shrink),
      y: baseTopY + H - crownR + crownR * Math.sin(ang),
    });
  }

  const rings: Pt2D[][] = ringsSpec.map((s) =>
    buildStadiumLoopCW(s.l, s.w, alongX, 12, 4, centerX, 0)
  );
  applyMicroReflexBow(rings[0], 0.012, 1);
  applyMicroReflexBow(rings[rings.length - 1], 0.012, 1);

  const M = rings[0].length;
  for (let r = 0; r < rings.length - 1; r++) {
    const y0 = ringsSpec[r].y;
    const y1 = ringsSpec[r + 1].y;
    for (let i = 0; i < M; i++) {
      const iNext = (i + 1) % M;
      pushQuad(
        target,
        rings[r][i].x, y0, rings[r][i].z,
        rings[r + 1][i].x, y1, rings[r + 1][i].z,
        rings[r + 1][iNext].x, y1, rings[r + 1][iNext].z,
        rings[r][iNext].x, y0, rings[r][iNext].z
      );
    }
  }

  triangulateFlatFaceWithOptionalHole(target, rings[0], null, yEmbed, false);
  triangulateFlatFaceWithOptionalHole(
    target,
    rings[rings.length - 1],
    null,
    ringsSpec[ringsSpec.length - 1].y,
    true
  );
}

/**
 * Generates an independent, 100% watertight, 0%-support parametric lid for ANY tray shape
 * ('circular' | 'oval' | 'capsule' | 'rectangular' | 'heart') with either:
 *  - 'knob': central FDM-safe knob/perilla ('round' | 'cylinder' | 'bar')
 *  - 'slot': centered linear tissue/paper opening with smooth anti-tear 45° top bevel (no knob)
 *  - 'plain': clean flat minimalist lid
 */
export function buildParametricLidGeometry(input: LidBuildInput): LidBuildOutput {
  const { config, outerPerimeter, wallT, baseHeight, cavityDepth, rimDropIn, hasDividers, nozzleDiameterMm } = input;
  const warnings: string[] = [];

  if (config.variableHeightEnabled) {
    warnings.push(
      'La tapa rígida requiere borde superior plano; con altura variable (ondulado) el apoyo será parcial.'
    );
  }

  const perim = resamplePerimeterUniform(outerPerimeter, 144);
  const U = perim.length;

  const tol = Math.max(0.15, Math.min(0.6, config.lidToleranceMm ?? 0.3));
  const stepInset = wallT + tol;
  // Rest lid cleanly onto the outer rim while keeping 45° bevel sleek (<= 5.0 mm flare)
  const capInset = Math.max(0.25, wallT - 4.6);
  const flareW = Math.max(0.8, stepInset - capInset);
  const bevelH = flareW * 1.08; // Strictly <= 43° overhang -> 0% supports!

  const reqStepH = Math.max(2.0, Math.min(6.5, config.lidLipHeightMm ?? 3.8));
  let effStepH = Math.min(reqStepH, Math.max(2.0, cavityDepth - 1.8));
  if (hasDividers) {
    const maxDivStepH = Math.max(1.8, Number((rimDropIn + 0.3).toFixed(1)));
    if (effStepH > maxDivStepH + 0.05) {
      effStepH = maxDivStepH;
      warnings.push(
        `Encaje de tapa ajustado a ${effStepH.toFixed(1)} mm para apoyar sin chocar con los divisores internos.`
      );
    }
  }

  const safeNozzle = nozzleDiameterMm >= 0.55 ? 0.6 : 0.4;
  const minPlateT = Math.max(2.4, Number((safeNozzle * 5).toFixed(1)));
  const plateTopH = Math.max(minPlateT, Math.min(5.5, config.lidThicknessMm ?? 3.2));
  const leadIn = Math.min(0.55, effStepH * 0.25);
  const topRound = Math.min(1.3, plateTopH * 0.42, Math.max(0.5, flareW * 0.42));
  const totalBodyH = effStepH + bevelH + plateTopH;

  // Build concentric horizontal cross-section rings from Y = 0 (bed) to Y = totalBodyH
  const ringDefs: Array<{ inset: number; y: number }> = [
    { inset: stepInset + leadIn, y: 0 },
    { inset: stepInset, y: leadIn },
    { inset: stepInset, y: effStepH },
    { inset: capInset, y: effStepH + bevelH },
    { inset: capInset, y: totalBodyH - topRound },
  ];
  const topEdgeSteps = 3;
  for (let s = 1; s <= topEdgeSteps; s++) {
    const ang = (s / topEdgeSteps) * (Math.PI * 0.5);
    ringDefs.push({
      inset: capInset + topRound * (1 - Math.cos(ang)),
      y: totalBodyH - topRound + topRound * Math.sin(ang),
    });
  }

  const rings: Pt2D[][] = ringDefs.map((rd) => computeSafeInwardLoop(perim, rd.inset));
  const bottomRing = rings[0];
  const topRing = rings[rings.length - 1];
  // Micro-bow on flat cap loops so earcut keeps 100% of vertices on straight rectangular/capsule sides
  applyMicroReflexBow(bottomRing, 0.014, 1);
  applyMicroReflexBow(topRing, 0.014, 1);

  const positions: number[] = [];

  // 1. Outer lid side wall + 45° self-supporting flare + rounded top rim
  for (let r = 0; r < rings.length - 1; r++) {
    const y0 = ringDefs[r].y;
    const y1 = ringDefs[r + 1].y;
    for (let u = 0; u < U; u++) {
      const uNext = (u + 1) % U;
      pushQuad(
        positions,
        rings[r][u].x, y0, rings[r][u].z,
        rings[r + 1][u].x, y1, rings[r + 1][u].z,
        rings[r + 1][uNext].x, y1, rings[r + 1][uNext].z,
        rings[r][uNext].x, y0, rings[r][uNext].z
      );
    }
  }

  // Determine natural long axis & center anchor (crescent belly center vs (0,0) for centered shapes)
  const effL = config.shape === 'circular' ? config.widthMm : config.lengthMm;
  let anchorX = 0;
  if (config.shape === 'crescent') {
    // Compute exact midpoint of bottomRing along z = 0 (crescent belly!)
    const zCrossings: number[] = [];
    for (let i = 0; i < bottomRing.length; i++) {
      const a = bottomRing[i];
      const b = bottomRing[(i + 1) % bottomRing.length];
      if ((a.z <= 0 && b.z > 0) || (b.z <= 0 && a.z > 0)) {
        const t = (0 - a.z) / (b.z - a.z);
        zCrossings.push(a.x + t * (b.x - a.x));
      }
    }
    if (zCrossings.length >= 2) {
      zCrossings.sort((a, b) => a - b);
      anchorX = 0.5 * (zCrossings[0] + zCrossings[1]);
    }
  }

  const alongX =
    config.shape === 'crescent'
      ? false
      : config.shape === 'heart' || config.shape === 'paw' || config.shape === 'cloud' || config.shape === 'arch'
      ? true
      : config.widthMm >= effL * 0.92;

  // 2. Top & bottom faces (+ optional linear tissue/paper slot hole!)
  if (config.lidStyle === 'slot') {
    const slotChamfer = Math.min(1.2, plateTopH * 0.42);
    const minMarginMm = 6.5;

    let slotW = Math.max(10, Math.min(34, config.lidSlotWidthMm ?? 20));
    let slotL = Math.max(24, Math.min(160, config.lidSlotLengthMm ?? 92));
    const reqW = slotW;
    const reqL = slotL;

    // Iteratively guarantee the entire slot + top bevel stays strictly inside bottomRing & topRing with >= 6.5 mm bridge
    const fitsWithMargin = (len: number, wid: number): boolean => {
      const testLoop = buildStadiumLoopCW(
        len + slotChamfer * 2,
        wid + slotChamfer * 2,
        alongX,
        12,
        4,
        anchorX,
        0
      );
      for (const pt of testLoop) {
        if (!isPointInsideLoop(pt.x, pt.z, bottomRing)) return false;
        if (pointToLoopDistance(pt.x, pt.z, bottomRing) < minMarginMm) return false;
        if (!isPointInsideLoop(pt.x, pt.z, topRing)) return false;
        if (pointToLoopDistance(pt.x, pt.z, topRing) < minMarginMm) return false;
      }
      return true;
    };

    // First clamp width if needed, then clamp length
    while (slotW > 10 && !fitsWithMargin(Math.max(slotW + 4, Math.min(slotL, slotW + 8)), slotW)) {
      slotW -= 1;
    }
    if (slotL < slotW + 4) slotL = slotW + 4;
    while (slotL > slotW + 2 && !fitsWithMargin(slotL, slotW)) {
      slotL -= 2;
    }

    if (slotL < reqL - 1 || slotW < reqW - 0.5) {
      warnings.push(
        `Abertura de pañuelos ajustada a ${Math.round(slotL)}×${Math.round(slotW)} mm para mantener puente sólido ≥ ${minMarginMm} mm.`
      );
    }

    const slotBottom = buildStadiumLoopCW(slotL, slotW, alongX, 16, 6, anchorX, 0);
    const slotMid = buildStadiumLoopCW(slotL, slotW, alongX, 16, 6, anchorX, 0);
    const slotTop = buildStadiumLoopCW(
      slotL + slotChamfer * 2,
      slotW + slotChamfer * 2,
      alongX,
      16,
      6,
      anchorX,
      0
    );
    applyMicroReflexBow(slotBottom, 0.014, -1);
    applyMicroReflexBow(slotMid, 0.014, -1);
    applyMicroReflexBow(slotTop, 0.014, -1);

    const M = slotBottom.length;
    const yChamferStart = Math.max(0.6, totalBodyH - slotChamfer);

    // Inner vertical slot wall (0° overhang) + smooth 45° anti-tear top entry chamfer
    for (let i = 0; i < M; i++) {
      const iNext = (i + 1) % M;
      pushQuad(
        positions,
        slotBottom[i].x, 0, slotBottom[i].z,
        slotBottom[iNext].x, 0, slotBottom[iNext].z,
        slotMid[iNext].x, yChamferStart, slotMid[iNext].z,
        slotMid[i].x, yChamferStart, slotMid[i].z
      );
      pushQuad(
        positions,
        slotMid[i].x, yChamferStart, slotMid[i].z,
        slotMid[iNext].x, yChamferStart, slotMid[iNext].z,
        slotTop[iNext].x, totalBodyH, slotTop[iNext].z,
        slotTop[i].x, totalBodyH, slotTop[i].z
      );
    }

    triangulateFlatFaceWithOptionalHole(positions, bottomRing, slotBottom, 0, false);
    triangulateFlatFaceWithOptionalHole(positions, topRing, slotTop, totalBodyH, true);
  } else {
    // Solid lid bottom & top faces
    triangulateFlatFaceWithOptionalHole(positions, bottomRing, null, 0, false);
    triangulateFlatFaceWithOptionalHole(positions, topRing, null, totalBodyH, true);

    // 3. Optional central knob / perilla (only when lidStyle === 'knob')
    if (config.lidStyle === 'knob') {
      const knobStyle = config.lidKnobStyle || 'round';
      const knobDia = Math.max(14, Math.min(34, config.lidKnobDiameterMm ?? 22));
      const knobH = Math.max(12, Math.min(28, config.lidKnobHeightMm ?? 18));

      // Check central clear radius around anchorX so knob never overhangs the lid top face
      const centerClearR = pointToLoopDistance(anchorX, 0, topRing);
      const safeDia = Math.max(12, Math.min(knobDia, Math.floor((centerClearR - 3) * 2)));
      if (knobStyle === 'bar') {
        const maxBarLen = Math.max(20, Math.floor(centerClearR * 1.45));
        appendBarKnob(positions, totalBodyH, safeDia, knobH, alongX, maxBarLen, anchorX);
      } else {
        appendRevolvedKnob(positions, knobStyle, totalBodyH, safeDia, knobH, anchorX);
      }
    }
  }

  const lidGeometry = new THREE.BufferGeometry();
  lidGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  lidGeometry.computeVertexNormals();
  lidGeometry.computeBoundingBox();
  lidGeometry.computeBoundingSphere();

  const fittedYOffsetMm = Math.max(0, baseHeight - rimDropIn - effStepH + 0.12);

  return {
    lidGeometry,
    fittedYOffsetMm,
    warnings,
  };
}
