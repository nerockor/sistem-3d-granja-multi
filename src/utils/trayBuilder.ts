import * as THREE from 'three';
import earcut from 'earcut';
import { ADDITION, Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import {
  TrayBuildResult,
  TrayConfig,
  TrayFdmReport,
  TrayPattern,
  TrayRimProfile,
  TrayShape,
} from '../types/studio';
import {
  buildEmbeddedReliefTextGeometries,
  computeAutoSizedDimensionsForText,
} from './trayTextBuilder';
import { buildParametricLidGeometry } from './trayLidBuilder';
import { buildQuiltBowGeometries } from './trayQuiltBowBuilder';

interface PerimeterPoint {
  x: number;
  z: number;
  nx: number;
  nz: number;
  s: number;
  sAligned: number;
  phiFromFront: number;
}

interface PerimeterSampleResult {
  points: PerimeterPoint[];
  totalPerimeterMm: number;
  angleToSAligned: Float64Array;
  sampleAtS: (sNorm: number) => PerimeterPoint;
}

interface PatternResolution {
  U: number;
  V: number;
  cols: number;
  vReps: number;
}

function buildRoundedRectPath(
  halfW: number,
  halfL: number,
  radius: number
): THREE.Path {
  const r = Math.max(1, Math.min(radius, halfW - 0.5, halfL - 0.5));
  const path = new THREE.Path();
  path.moveTo(-halfW + r, -halfL);
  path.lineTo(halfW - r, -halfL);
  path.absarc(halfW - r, -halfL + r, r, -Math.PI / 2, 0, false);
  path.lineTo(halfW, halfL - r);
  path.absarc(halfW - r, halfL - r, r, 0, Math.PI / 2, false);
  path.lineTo(-halfW + r, halfL);
  path.absarc(-halfW + r, halfL - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(-halfW, -halfL + r);
  path.absarc(-halfW + r, -halfL + r, r, Math.PI, Math.PI * 1.5, false);
  return path;
}

function buildHeartPath(): THREE.Path {
  // Smooth symmetric C1/C2 cubic Bezier heart (lobes at -Z, rounded tip at +Z, smooth U-cleft at -Z)
  // Guaranteed strictly star-shaped around (0, 0) with generous radii so wall offsets up to 12 mm never self-intersect
  const p = new THREE.Path();
  p.moveTo(0, -0.56);
  // Smooth horizontal-tangent exit from top cleft into plump right upper lobe
  p.bezierCurveTo(0.11, -0.56, 0.24, -0.96, 0.56, -0.98);
  // Right lobe crest -> widest outer cheek
  p.bezierCurveTo(0.86, -1.00, 1.06, -0.68, 0.99, -0.28);
  // Right cheek -> smooth lower flank -> rounded bottom tip
  p.bezierCurveTo(0.92, 0.14, 0.52, 0.66, 0.15, 0.93);
  // Smooth rounded bottom tip across X = 0
  p.bezierCurveTo(0.05, 0.99, -0.05, 0.99, -0.15, 0.93);
  // Mirror left lower flank -> left cheek
  p.bezierCurveTo(-0.52, 0.66, -0.92, 0.14, -0.99, -0.28);
  // Left cheek -> left lobe crest
  p.bezierCurveTo(-1.06, -0.68, -0.86, -1.00, -0.56, -0.98);
  // Left lobe crest -> smooth horizontal-tangent return into top cleft
  p.bezierCurveTo(-0.24, -0.96, -0.11, -0.56, 0, -0.56);
  return p;
}

function computeCornerRadius(
  shape: TrayShape,
  rx: number,
  rz: number,
  minCornerRadiusMm: number,
  tightCorner = false
): number {
  if (shape === 'capsule') return Math.min(rx, rz) - 0.01;
  if (shape === 'rectangular') {
    const maxCorner = Math.max(3, Math.min(rx, rz) - 2);
    if (tightCorner) {
      return Math.min(maxCorner, Math.max(3.8, minCornerRadiusMm));
    }
    return Math.min(maxCorner, Math.max(minCornerRadiusMm + 2, Math.min(rx, rz) * 0.22));
  }
  return rx;
}

function sminPoly(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function sdEllipsePad(
  x: number,
  z: number,
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  rotRad: number
): number {
  const dx = x - cx;
  const dz = z - cz;
  const c = Math.cos(rotRad);
  const s = Math.sin(rotRad);
  const lx = dx * c + dz * s;
  const lz = -dx * s + dz * c;
  const k0 = Math.hypot(lx / rx, lz / rz);
  if (k0 < 1e-6) return -Math.min(rx, rz);
  const k1 = Math.hypot(lx / (rx * rx), lz / (rz * rz));
  return (k0 * (k0 - 1)) / Math.max(1e-6, k1);
}

function evaluatePawSdf(x: number, z: number): number {
  // 4 rounded top toes (-Z) + 2 wide lower palm lobes (+Z) + central palm core
  const toeInnerL = sdEllipsePad(x, z, -0.27, -0.62, 0.27, 0.36, -0.14);
  const toeInnerR = sdEllipsePad(x, z, 0.27, -0.62, 0.27, 0.36, 0.14);
  const toeOuterL = sdEllipsePad(x, z, -0.71, -0.26, 0.26, 0.33, -0.42);
  const toeOuterR = sdEllipsePad(x, z, 0.71, -0.26, 0.26, 0.33, 0.42);

  const palmL = sdEllipsePad(x, z, -0.35, 0.38, 0.44, 0.43, 0.22);
  const palmR = sdEllipsePad(x, z, 0.35, 0.38, 0.44, 0.43, -0.22);
  const palmCore = sdEllipsePad(x, z, 0.0, 0.08, 0.46, 0.38, 0);

  let d = sminPoly(sminPoly(palmL, palmR, 0.14), palmCore, 0.22);
  d = sminPoly(d, toeInnerL, 0.13);
  d = sminPoly(d, toeInnerR, 0.13);
  d = sminPoly(d, toeOuterL, 0.13);
  d = sminPoly(d, toeOuterR, 0.13);
  return d;
}

let cachedNormalizedPawPts: Array<{ x: number; z: number }> | null = null;

/**
 * Returns a cached 2048-point normalized [-1, 1] strictly star-shaped Cat Paw contour
 * (CW from +Y, -Z = top toes, +Z = bottom palm) for instantaneous 60fps parametric updates.
 */
function getNormalizedPawPoints(denseN: number): Array<{ x: number; z: number }> {
  if (cachedNormalizedPawPts && cachedNormalizedPawPts.length === denseN) {
    return cachedNormalizedPawPts;
  }
  const raw: Array<{ x: number; z: number }> = new Array(denseN);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < denseN; i++) {
    const theta = (i / denseN) * Math.PI * 2;
    const dx = Math.sin(theta);
    const dz = -Math.cos(theta);
    let lo = 0.05;
    let hi = 1.6;
    for (let it = 0; it < 22; it++) {
      const mid = 0.5 * (lo + hi);
      if (evaluatePawSdf(dx * mid, dz * mid) < 0) lo = mid;
      else hi = mid;
    }
    const r = 0.5 * (lo + hi);
    const x = dx * r;
    const z = dz * r;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    raw[i] = { x, z };
  }

  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const invHalfW = 2 / Math.max(1e-5, maxX - minX);
  const invHalfZ = 2 / Math.max(1e-5, maxZ - minZ);
  const normalized = raw.map((p) => ({
    x: (p.x - cx) * invHalfW,
    z: (p.z - cz) * invHalfZ,
  }));
  cachedNormalizedPawPts = normalized;
  return normalized;
}

function evaluateCloudSdf(x: number, z: number): number {
  const core = Math.hypot(x / 0.78, z / 0.44) - 0.76;
  const puffs = [
    Math.hypot(x - 0.0, z + 0.36) - 0.39,
    Math.hypot(x - 0.0, z - 0.36) - 0.39,
    Math.hypot(x + 0.54, z + 0.3) - 0.35,
    Math.hypot(x - 0.54, z + 0.3) - 0.35,
    Math.hypot(x + 0.54, z - 0.3) - 0.35,
    Math.hypot(x - 0.54, z - 0.3) - 0.35,
    Math.hypot(x + 0.88, z - 0.0) - 0.33,
    Math.hypot(x - 0.88, z - 0.0) - 0.33,
  ];
  let d = core;
  for (const p of puffs) d = sminPoly(d, p, 0.075);
  return d;
}

let cachedNormalizedCloudPts: Array<{ x: number; z: number }> | null = null;

/**
 * Returns a cached 2048-point normalized [-1, 1] strictly star-shaped 8-lobe Cumulus Cloud
 * contour (CW from +Y) for instant 60fps parametric updates.
 */
function getNormalizedCloudPoints(denseN: number): Array<{ x: number; z: number }> {
  if (cachedNormalizedCloudPts && cachedNormalizedCloudPts.length === denseN) {
    return cachedNormalizedCloudPts;
  }
  const raw: Array<{ x: number; z: number }> = new Array(denseN);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < denseN; i++) {
    const theta = (i / denseN) * Math.PI * 2;
    const dx = Math.sin(theta);
    const dz = -Math.cos(theta);
    let lo = 0.05;
    let hi = 1.8;
    for (let it = 0; it < 22; it++) {
      const mid = 0.5 * (lo + hi);
      if (evaluateCloudSdf(dx * mid, dz * mid) < 0) lo = mid;
      else hi = mid;
    }
    const r = 0.5 * (lo + hi);
    const x = dx * r;
    const z = dz * r;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    raw[i] = { x, z };
  }

  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const invHalfW = 2 / Math.max(1e-5, maxX - minX);
  const invHalfZ = 2 / Math.max(1e-5, maxZ - minZ);
  const normalized = raw.map((p) => ({
    x: (p.x - cx) * invHalfW,
    z: (p.z - cz) * invHalfZ,
  }));
  cachedNormalizedCloudPts = normalized;
  return normalized;
}

function buildArchPath(rx: number, rz: number, rLeftInput: number): THREE.Path {
  // Rectangle with flat left edge (-X, lightly rounded FDM corners) and full semicircular right end (+X)
  const rRight = Math.min(rz - 0.01, rx * 0.92);
  const rLeft = Math.max(2.4, Math.min(rLeftInput, rz * 0.28, Math.max(2.4, rx * 2 - rRight - 4)));
  const xRightArcCenter = rx - rRight;
  const xLeft = -rx;
  const path = new THREE.Path();

  // CW from +Y in (x, z) -> Three.js Path (x, y) where y = z:
  // Start top-left straight end -> top straight -> right semicircle -> bottom straight -> bottom-left corner -> left straight -> top-left corner
  path.moveTo(xLeft + rLeft, -rz);
  path.lineTo(xRightArcCenter, -rz);
  path.absarc(xRightArcCenter, 0, rRight, -Math.PI * 0.5, Math.PI * 0.5, false);
  path.lineTo(xLeft + rLeft, rz);
  path.absarc(xLeft + rLeft, rz - rLeft, rLeft, Math.PI * 0.5, Math.PI, false);
  path.lineTo(xLeft, -rz + rLeft);
  path.absarc(xLeft + rLeft, -rz + rLeft, rLeft, Math.PI, Math.PI * 1.5, false);
  path.closePath();
  return path;
}

interface NormalizedCrescentData {
  pts: Array<{ x: number; z: number }>;
  spineNorm: Array<{ x: number; z: number }>;
  bellyCenterXNorm: number;
  innerBiteXNorm: number;
}

let cachedNormalizedCrescent: NormalizedCrescentData | null = null;

/**
 * Exact C1 tangent-continuous Crescent Moon built from 4 analytic circular arcs
 * (outer moon arc + rounded top horn + concave inner bite + rounded bottom horn),
 * plus its 64-point curved medial spine for self-intersection-free cavities.
 */
function getNormalizedCrescentData(): NormalizedCrescentData {
  if (cachedNormalizedCrescent) return cachedNormalizedCrescent;

  const R = 1.0;
  const cx = 0.54;
  const rIn = 0.74;
  const rTip = 0.145;

  const Ra = R - rTip;
  const Rb = rIn + rTip;
  const tx = (Ra * Ra - Rb * Rb + cx * cx) / (2 * cx);
  const tz = Math.sqrt(Math.max(1e-6, Ra * Ra - tx * tx));

  const aOutTop = Math.atan2(-tz, tx);
  const aOutBot = Math.atan2(tz, tx);
  const aOutStart = aOutBot;
  const aOutEnd = Math.PI * 2 + aOutTop;

  const aInTop = Math.atan2(-tz, tx - cx);
  const aInBot = Math.atan2(tz, tx - cx);
  const aInStart = aInTop + Math.PI * 2;
  const aInEnd = aInBot;

  let aTopStart = aOutTop;
  let aTopEnd = Math.atan2(-tz, tx - cx) + Math.PI;
  while (aTopEnd < aTopStart) aTopEnd += Math.PI * 2;

  let aBotStart = Math.atan2(tz, tx - cx) - Math.PI;
  let aBotEnd = aOutBot;
  while (aBotEnd < aBotStart) aBotEnd += Math.PI * 2;

  const raw: Array<{ x: number; z: number }> = [];
  const pushArc = (ox: number, oz: number, rad: number, a0: number, a1: number, steps: number) => {
    for (let i = 0; i < steps; i++) {
      const a = a0 + (a1 - a0) * (i / steps);
      raw.push({ x: ox + rad * Math.cos(a), z: oz + rad * Math.sin(a) });
    }
  };

  pushArc(0, 0, R, aOutStart, aOutEnd, 820);
  pushArc(tx, -tz, rTip, aTopStart, aTopEnd, 204);
  pushArc(cx, 0, rIn, aInStart, aInEnd, 820);
  pushArc(tx, tz, rTip, aBotStart, aBotEnd, 204);

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of raw) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const bCx = (minX + maxX) * 0.5;
  const bCz = (minZ + maxZ) * 0.5;
  const invHalfW = 2 / Math.max(1e-5, maxX - minX);
  const invHalfZ = 2 / Math.max(1e-5, maxZ - minZ);

  const pts = raw.map((p) => ({
    x: (p.x - bCx) * invHalfW,
    z: (p.z - bCz) * invHalfZ,
  }));

  // Curved circular medial spine passing cleanly through bottom horn (tx, +tz), belly mid (-0.60, 0), and top horn (tx, -tz)
  const bellyMidRawX = 0.5 * (-R + (cx - rIn));
  const spineCenterX = (tx * tx + tz * tz - bellyMidRawX * bellyMidRawX) / (2 * (tx - bellyMidRawX));
  const spineRad = Math.abs(spineCenterX - bellyMidRawX);
  const aSpineBot = Math.atan2(tz, tx - spineCenterX);
  const aSpineTop = Math.atan2(-tz, tx - spineCenterX) + Math.PI * 2;
  const SPINE_N = 64;
  const spineNorm: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < SPINE_N; i++) {
    // Inset slightly from extreme tips (t in [0.06, 0.94]) so horn tips stay softly rounded
    const t = 0.06 + 0.88 * (i / (SPINE_N - 1));
    const a = aSpineBot + (aSpineTop - aSpineBot) * t;
    const sxRaw = spineCenterX + spineRad * Math.cos(a);
    const szRaw = spineRad * Math.sin(a);
    spineNorm.push({
      x: (sxRaw - bCx) * invHalfW,
      z: (szRaw - bCz) * invHalfZ,
    });
  }

  const bellyCenterXNorm = (bellyMidRawX - bCx) * invHalfW;
  const innerBiteXNorm = (cx - rIn - bCx) * invHalfW;

  cachedNormalizedCrescent = { pts, spineNorm, bellyCenterXNorm, innerBiteXNorm };
  return cachedNormalizedCrescent;
}

function closestPointOnPolyline(
  x: number,
  z: number,
  poly: Array<{ x: number; z: number }>
): { x: number; z: number } {
  let bestX = poly[0].x;
  let bestZ = poly[0].z;
  let bestD2 = Infinity;
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i];
    const b = poly[i + 1];
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const l2 = vx * vx + vz * vz;
    const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / l2)) : 0;
    const px = a.x + t * vx;
    const pz = a.z + t * vz;
    const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d2 < bestD2) {
      bestD2 = d2;
      bestX = px;
      bestZ = pz;
    }
  }
  return { x: bestX, z: bestZ };
}

function wrapAngle2Pi(angle: number): number {
  const twoPi = Math.PI * 2;
  return ((angle % twoPi) + twoPi) % twoPi;
}

/**
 * Samples any tray shape perimeter by EXACT uniform Euclidean arc length
 * (not just parameter angle θ) and aligns sAligned = 0 at exact front center (+Z).
 */
function sampleShapePerimeter(
  shape: TrayShape,
  widthMm: number,
  lengthMm: number,
  segments: number,
  minCornerRadiusMm = 4,
  tightCorner = false
): PerimeterSampleResult {
  const rx = Math.max(12, widthMm / 2);
  const rz = shape === 'circular' ? rx : Math.max(12, lengthMm / 2);

  const DENSE_N = 2048;
  const densePts: Array<{ x: number; z: number }> = [];

  if (shape === 'circular') {
    for (let i = 0; i < DENSE_N; i++) {
      const theta = (i / DENSE_N) * Math.PI * 2;
      densePts.push({ x: rx * Math.cos(theta), z: rx * Math.sin(theta) });
    }
  } else if (shape === 'oval') {
    for (let i = 0; i < DENSE_N; i++) {
      const theta = (i / DENSE_N) * Math.PI * 2;
      densePts.push({ x: rx * Math.cos(theta), z: rz * Math.sin(theta) });
    }
  } else if (shape === 'heart') {
    const path = buildHeartPath();
    const rawPts = path.getSpacedPoints(DENSE_N);
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < DENSE_N; i++) {
      const pt = rawPts[i % rawPts.length];
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minZ) minZ = pt.y;
      if (pt.y > maxZ) maxZ = pt.y;
    }
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const sx = (rx * 2) / Math.max(1e-5, maxX - minX);
    const sz = (rz * 2) / Math.max(1e-5, maxZ - minZ);
    for (let i = 0; i < DENSE_N; i++) {
      const pt = rawPts[i % rawPts.length];
      densePts.push({ x: (pt.x - cx) * sx, z: (pt.y - cz) * sz });
    }
  } else if (shape === 'paw') {
    const unitPaw = getNormalizedPawPoints(DENSE_N);
    for (let i = 0; i < DENSE_N; i++) {
      densePts.push({ x: unitPaw[i].x * rx, z: unitPaw[i].z * rz });
    }
  } else if (shape === 'cloud') {
    const unitCloud = getNormalizedCloudPoints(DENSE_N);
    for (let i = 0; i < DENSE_N; i++) {
      densePts.push({ x: unitCloud[i].x * rx, z: unitCloud[i].z * rz });
    }
  } else if (shape === 'arch') {
    const path = buildArchPath(rx, rz, minCornerRadiusMm);
    const pts = path.getSpacedPoints(DENSE_N);
    for (let i = 0; i < DENSE_N; i++) {
      const pt = pts[i % pts.length];
      densePts.push({ x: pt.x, z: pt.y });
    }
  } else if (shape === 'crescent') {
    const crescent = getNormalizedCrescentData();
    const rawPts = crescent.pts;
    for (let i = 0; i < DENSE_N; i++) {
      const pt = rawPts[Math.floor((i / DENSE_N) * rawPts.length) % rawPts.length];
      densePts.push({ x: pt.x * rx, z: pt.z * rz });
    }
  } else {
    const r = computeCornerRadius(shape, rx, rz, minCornerRadiusMm, tightCorner);
    const path = buildRoundedRectPath(rx, rz, r);
    const pts = path.getSpacedPoints(DENSE_N);
    for (let i = 0; i < DENSE_N; i++) {
      const pt = pts[i % pts.length];
      densePts.push({ x: pt.x, z: pt.y });
    }
  }

  const cumLen = new Float64Array(DENSE_N + 1);
  cumLen[0] = 0;
  for (let i = 0; i < DENSE_N; i++) {
    const a = densePts[i];
    const b = densePts[(i + 1) % DENSE_N];
    cumLen[i + 1] = cumLen[i] + Math.hypot(b.x - a.x, b.z - a.z);
  }
  const totalPerimeterMm = cumLen[DENSE_N];

  const uniformCoords: Array<{ x: number; z: number }> = [];
  let cursor = 0;
  for (let i = 0; i < segments; i++) {
    const targetDist = (i / segments) * totalPerimeterMm;
    while (cursor < DENSE_N - 1 && cumLen[cursor + 1] < targetDist) {
      cursor++;
    }
    const segStart = cumLen[cursor];
    const segEnd = cumLen[cursor + 1];
    const segLen = segEnd - segStart;
    const alpha = segLen > 1e-9 ? (targetDist - segStart) / segLen : 0;

    const p0 = densePts[cursor];
    const p1 = densePts[(cursor + 1) % DENSE_N];
    uniformCoords.push({
      x: p0.x + (p1.x - p0.x) * alpha,
      z: p0.z + (p1.z - p0.z) * alpha,
    });
  }

  // Locate front center (+Z, x ≈ 0) so symmetric/continuous rim waves align with bed axes
  let frontIdx = 0;
  let bestFrontScore = -Infinity;
  for (let i = 0; i < segments; i++) {
    const c = uniformCoords[i];
    const score = c.z - Math.abs(c.x) * 0.4;
    if (score > bestFrontScore) {
      bestFrontScore = score;
      frontIdx = i;
    }
  }
  const sFront = frontIdx / segments;

  // Compute global signed area ONCE so outward normals work identically on convex AND non-convex (heart) contours
  let signedArea2 = 0;
  for (let i = 0; i < segments; i++) {
    const a = uniformCoords[i];
    const b = uniformCoords[(i + 1) % segments];
    signedArea2 += a.x * b.z - b.x * a.z;
  }
  const areaSign = signedArea2 >= 0 ? 1 : -1;

  const points: PerimeterPoint[] = [];
  for (let i = 0; i < segments; i++) {
    const prev = uniformCoords[(i - 1 + segments) % segments];
    const curr = uniformCoords[i];
    const next = uniformCoords[(i + 1) % segments];

    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;

    const nx = (tz / len) * areaSign;
    const nz = (-tx / len) * areaSign;

    const s = i / segments;
    const sAligned = (s - sFront + 1) % 1;
    const phiFromFront = wrapAngle2Pi(Math.atan2(-curr.x / rx, curr.z / rz));

    points.push({
      x: curr.x,
      z: curr.z,
      nx,
      nz,
      s,
      sAligned,
      phiFromFront,
    });
  }

  // Build 360-entry lookup table mapping angle from front -> sAligned for interior ceiling calculation
  const BIN_COUNT = 360;
  const angleToSAligned = new Float64Array(BIN_COUNT);
  const binFilled = new Uint8Array(BIN_COUNT);

  for (let i = 0; i < segments; i++) {
    const p = points[i];
    const bin = Math.floor((p.phiFromFront / (Math.PI * 2)) * BIN_COUNT) % BIN_COUNT;
    angleToSAligned[bin] = p.sAligned;
    binFilled[bin] = 1;
  }

  // Fill any sparse angle bins with nearest valid entry
  for (let b = 0; b < BIN_COUNT; b++) {
    if (binFilled[b]) continue;
    for (let offset = 1; offset < BIN_COUNT; offset++) {
      const nextB = (b + offset) % BIN_COUNT;
      if (binFilled[nextB]) {
        angleToSAligned[b] = angleToSAligned[nextB];
        break;
      }
    }
  }

  // Build continuous arc-length sampler over the uniform perimeter for mesh-aligned S-curves
  const sampleAtS = (sNorm: number): PerimeterPoint => {
    const sWrapped = ((sNorm % 1) + 1) % 1;
    const fIdx = sWrapped * segments;
    const i0 = Math.floor(fIdx) % segments;
    const i1 = (i0 + 1) % segments;
    const alpha = fIdx - Math.floor(fIdx);
    const a = points[i0];
    const b = points[i1];
    const x = a.x + (b.x - a.x) * alpha;
    const z = a.z + (b.z - a.z) * alpha;
    const rnx = a.nx + (b.nx - a.nx) * alpha;
    const rnz = a.nz + (b.nz - a.nz) * alpha;
    const nLen = Math.hypot(rnx, rnz) || 1;
    return {
      x,
      z,
      nx: rnx / nLen,
      nz: rnz / nLen,
      s: sWrapped,
      sAligned: (sWrapped - sFront + 1) % 1,
      phiFromFront: wrapAngle2Pi(Math.atan2(-x / rx, z / rz)),
    };
  };

  return { points, totalPerimeterMm, angleToSAligned, sampleAtS };
}

function lookupSAlignedFromAngle(
  angleToSAligned: Float64Array,
  phiFromFront: number
): number {
  const binFloat = (wrapAngle2Pi(phiFromFront) / (Math.PI * 2)) * angleToSAligned.length;
  const b0 = Math.floor(binFloat) % angleToSAligned.length;
  return angleToSAligned[b0];
}

function evaluateRimHeight(
  sAligned: number,
  phiFromFront: number,
  baseHeight: number,
  config: TrayConfig
): number {
  if (!config.variableHeightEnabled) {
    return baseHeight;
  }

  const amp = Math.max(2, Math.min(35, config.rimAmplitudeMm));
  const waves = Math.max(1, Math.min(8, Math.round(config.rimWaveCount)));
  const phaseRad = ((config.rimPhaseDeg % 360) * Math.PI) / 180;

  let wave = 0;
  if (config.rimCurveStyle === 'ergonomic') {
    // Frente Bajo (+Z, phi=0) -> Atrás Alto (-Z, phi=PI) rotated by phaseRad
    wave = 0.5 + 0.5 * Math.cos(phiFromFront - Math.PI - phaseRad);
  } else if (config.rimCurveStyle === 'symmetric') {
    // Olas simétricas por lado (2 * waves ensures left/right & front/back symmetry)
    wave = 0.5 + 0.5 * Math.cos(2 * Math.PI * (2 * waves) * sAligned + phaseRad);
  } else {
    // Onda continua perimetral
    wave = 0.5 + 0.5 * Math.cos(2 * Math.PI * waves * sAligned + phaseRad);
  }

  return baseHeight + amp * wave;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function resolvePatternMeshResolution(
  pattern: TrayPattern,
  density: number,
  maxRimHeightMm: number,
  estimatedPerimeterMm: number,
  pillarTiltDeg = 0
): PatternResolution {
  const baseCols = Math.max(12, Math.round(density));

  if (pattern === 'pleated') {
    const cols = Math.max(18, Math.round(baseCols * 1.15));
    const U = Math.max(192, Math.min(400, cols * 8));
    const V = 14;
    return { U, V, cols, vReps: 1 };
  }

  if (pattern === 'pillars') {
    const cols = Math.max(12, Math.min(48, baseCols));
    // Exact 10 segments per cylinder (sub=0 cleft, sub=5 peak) -> crisp & ultra-clean
    const U = cols * 10;
    const V = Math.abs(pillarTiltDeg) > 0.25 ? 18 : 4;
    return { U, V, cols, vReps: 1 };
  }

  if (pattern === 'text') {
    // Crisp smooth flat walls with lightly rounded corners -> ultra-lightweight tray body
    return { U: 128, V: 2, cols: 16, vReps: 1 };
  }

  if (pattern === 'melt') {
    const lobeCount = Math.max(6, Math.min(18, Math.round(density)));
    const U = Math.max(200, Math.min(288, lobeCount * 20));
    const V = 34;
    return { U, V, cols: lobeCount, vReps: 1 };
  }

  if (pattern === 'puffy-cloud') {
    const puffCols = Math.max(6, Math.min(14, Math.round(density)));
    const U = Math.max(200, Math.min(288, puffCols * 24));
    const V = 36;
    return { U, V, cols: puffCols, vReps: 2 };
  }

  if (pattern === 'quilted') {
    const cols = Math.max(10, Math.min(34, Math.round(density)));
    const pitchMm = estimatedPerimeterMm / cols;
    const bottomSeat = Math.min(2.0, maxRimHeightMm * 0.08);
    const topCollar = Math.min(2.6, Math.max(1.4, maxRimHeightMm * 0.1));
    const activeH = Math.max(8, maxRimHeightMm - bottomSeat - topCollar);
    const rows = Math.max(1, Math.min(6, Math.round(activeH / Math.max(8, pitchMm * 0.92))));
    const U = Math.max(180, Math.min(360, cols * 12));
    const V = Math.max(32, Math.min(64, rows * 12 + 6));
    return { U, V, cols, vReps: rows };
  }

  if (pattern === 'knit') {
    const cols = Math.max(14, baseCols);
    const pitchMm = estimatedPerimeterMm / cols;
    const rows = Math.max(3, Math.min(8, Math.round(maxRimHeightMm / Math.max(6, pitchMm * 0.95))));
    const U = Math.max(200, Math.min(384, cols * 10));
    const V = Math.max(36, Math.min(72, rows * 10));
    return { U, V, cols, vReps: rows };
  }

  if (pattern === 'waves') {
    const waveCols = Math.max(5, Math.round(baseCols * 0.35));
    const vReps = Math.max(2, Math.min(6, Math.round(maxRimHeightMm / 11)));
    const U = Math.max(192, Math.min(320, waveCols * 14));
    const V = Math.max(36, Math.min(64, vReps * 10));
    return { U, V, cols: waveCols, vReps };
  }

  if (pattern === 'bubbles') {
    const cols = Math.max(14, baseCols);
    const pitchMm = estimatedPerimeterMm / cols;
    const bottomCollar = Math.min(2.0, maxRimHeightMm * 0.08);
    const topRim = Math.min(4.0, Math.max(2.0, maxRimHeightMm * 0.2));
    const activeH = Math.max(6, maxRimHeightMm - bottomCollar - topRim);
    const rows = Math.max(1, Math.min(7, Math.round(activeH / Math.max(5, pitchMm * 0.866))));
    const U = Math.max(200, Math.min(384, cols * 10));
    const V = Math.max(40, Math.min(76, rows * 10 + 8));
    return { U, V, cols, vReps: rows };
  }

  if (pattern === 'pearls') {
    const cols = Math.max(16, baseCols);
    const pitchMm = estimatedPerimeterMm / cols;
    const pearlDia = Math.min(pitchMm * 0.92, maxRimHeightMm * 0.46);
    const U = Math.max(200, Math.min(384, cols * 10));
    const V = Math.max(40, Math.min(68, Math.round((maxRimHeightMm / Math.max(5, pearlDia)) * 10)));
    return { U, V, cols, vReps: 1 };
  }

  const lobeCount = Math.max(6, Math.round(baseCols * 0.36));
  const U = Math.max(192, Math.min(320, lobeCount * 14));
  const V = 28;
  return { U, V, cols: lobeCount, vReps: 2 };
}

/**
 * Evaluates plump ceramic semi-cylinder arch from normalized local cylinder coord uLocal in [-1, 1].
 * uLocal = 0 -> 1.0 (smooth rounded peak), uLocal = ±1 -> 0.0 (crisp defined valley).
 */
function evaluatePillarArchFromLocal(uLocal: number): number {
  const k = 0.965;
  const rootEdge = Math.sqrt(1 - k);
  const clamped = Math.max(-1, Math.min(1, uLocal));
  const raw = (Math.sqrt(Math.max(1 - k, 1 - k * clamped * clamped)) - rootEdge) / (1 - rootEdge);
  return Math.max(0, Math.min(1, raw));
}

/**
 * Computes per-vertex maximum safe outward normal displacement so deeply flared
 * exterior patterns (such as 'melt' on a concave heart cleft) NEVER self-intersect.
 */
function computeSafeOutwardLimits(
  pts: PerimeterPoint[],
  maxRequestedMm: number
): Float64Array {
  const U = pts.length;
  const hardLimit = new Float64Array(U);
  const skip = 2;

  for (let u = 0; u < U; u++) {
    let lim = maxRequestedMm;
    const curr = pts[u];

    // 1. Local concave curvature check at scales k=1 and k=2 (CW contour -> cross < 0 is concave)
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
        if (cross < -1e-4) {
          const rConc = (0.5 * (l1 + l2)) / -cross;
          lim = Math.min(lim, rConc * 0.45);
        }
      }
    }

    // 2. Global ray-vs-perimeter clearance along outward normal (prevents cleft crossover)
    for (let j = 0; j < U; j++) {
      const circDist = Math.min(Math.abs(j - u), U - Math.abs(j - u));
      if (circDist <= skip) continue;
      const p0 = pts[j];
      const p1 = pts[(j + 1) % U];
      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const denom = curr.nx * dz - curr.nz * dx;
      if (Math.abs(denom) < 1e-8) continue;
      const qx = p0.x - curr.x;
      const qz = p0.z - curr.z;
      const t = (qx * dz - qz * dx) / denom;
      if (t <= 0 || t * 0.38 >= lim) continue;
      const segS = (qx * curr.nz - qz * curr.nx) / denom;
      if (segS >= 0 && segS <= 1) {
        lim = Math.min(lim, t * 0.38);
      }
    }

    hardLimit[u] = Math.max(0.4, lim);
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

  let safe = smoothArr(smoothArr(hardLimit, 5, hardLimit), 5, hardLimit);

  // 3. Exact post-offset non-crossing & anti-caustic verification on Q = p + n * safe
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

  for (let iter = 0; iter < 8; iter++) {
    for (let u = 0; u < U; u++) {
      qx[u] = pts[u].x + pts[u].nx * safe[u];
      qz[u] = pts[u].z + pts[u].nz * safe[u];
    }

    const attenuate = new Uint8Array(U);
    let issues = 0;

    // (a) Check for local caustic segment inversion
    for (let u = 0; u < U; u++) {
      const uNext = (u + 1) % U;
      const px = pts[uNext].x - pts[u].x;
      const pz = pts[uNext].z - pts[u].z;
      const pLenSq = px * px + pz * pz;
      const ex = qx[uNext] - qx[u];
      const ez = qz[uNext] - qz[u];
      if (ex * px + ez * pz <= 0.12 * pLenSq) {
        attenuate[u] = 1;
        attenuate[uNext] = 1;
        issues++;
      }
    }

    // (b) Check for any non-adjacent segment self-intersection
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
    const win = 5;
    for (let u = 0; u < U; u++) {
      if (!attenuate[u]) continue;
      for (let d = -win; d <= win; d++) {
        const idx = (u + d + U) % U;
        const factor = 0.68 + 0.28 * (Math.abs(d) / (win + 1));
        nextSafe[idx] = Math.max(0.35, Math.min(nextSafe[idx], safe[idx] * factor));
      }
    }
    safe = smoothArr(nextSafe, 4, nextSafe);
  }

  return safe;
}

/**
 * Evaluates the FDM-optimized organic melted-wax / puddle displacement at perimeter
 * coord s in [0, 1) and height yMm in [0, outerWallTopH].
 * - Strictly <= safeOutwardCapMm (zero concave self-intersection)
 * - Strictly non-increasing above the 1.1 mm bottom lip (0° overhang -> 0% supports)
 * - Bottom lip lead-in strictly <= 41° with 100% flat bed contact at y = 0
 * - Fades smoothly to 0.0 at y = outerWallTopH for a clean top rim
 */
function evaluateMeltOffsetMm(
  s: number,
  yMm: number,
  outerWallTopH: number,
  lobeCount: number,
  maxSpreadMm: number,
  meltHeightRatio: number,
  seedRad: number,
  safeOutwardCapMm: number
): number {
  const localSpread = Math.max(0.5, Math.min(maxSpreadMm, safeOutwardCapMm));
  const n1 = Math.max(6, Math.min(18, Math.round(lobeCount)));
  let n2 = Math.max(3, Math.round(n1 * 0.65));
  if (n2 === n1) n2 = Math.max(3, n1 - 2);
  let n3 = Math.max(2, Math.round(n1 * 0.35));
  if (n3 === n2) n3 = Math.max(2, n2 - 1);

  const raw =
    0.54 * Math.cos(2 * Math.PI * n1 * s + seedRad) +
    0.28 * Math.cos(2 * Math.PI * n2 * s + 1.65 * seedRad + 1.18) +
    0.18 * Math.cos(2 * Math.PI * n3 * s - 0.85 * seedRad + 2.37);
  const w = Math.max(0, Math.min(1, 0.5 + 0.5 * raw));
  const wPuddle = Math.pow(w, 0.84);
  const wFold = Math.pow(w, 1.32);
  const wCrease = 0.5 + 0.5 * Math.cos(2 * Math.PI * (n1 + 2) * s + 0.7 * seedRad + 0.6);

  // 1. Wide melted puddle flaring outward across the print bed
  const basePuddle = localSpread * 0.76 * (0.24 + 0.76 * wPuddle);
  const hPool = Math.min(outerWallTopH * 0.48, Math.max(9.0, localSpread * 1.25));
  const tPool = Math.min(1, yMm / Math.max(1e-4, hPool));
  const meniscus = Math.pow(1 - smoothstep(0, 1, tPool), 1.75);

  // 2. Sculpted vertical liquid folds climbing the wall smoothly to meltHeightRatio
  const wallFold = localSpread * 0.24 * (0.82 * wFold + 0.18 * wCrease);
  const hFold = Math.max(8, outerWallTopH * Math.max(0.35, Math.min(0.95, meltHeightRatio)));
  const tFold = Math.min(1, yMm / hFold);
  const foldDecay = Math.pow(1 - smoothstep(0, 1, tFold), 1.3);
  const topCleanFade = smoothstep(outerWallTopH, Math.max(0, outerWallTopH - 2.5), yMm);

  const rawOffset = basePuddle * meniscus + wallFold * foldDecay * topCleanFade;

  // 3. Plump bottom wax bead with strict <= 41° FDM overhang and crisp flat bed contact
  const footReach = basePuddle + wallFold;
  const leadInMm = Math.min(0.8, footReach * 0.08);
  const beadH = Math.max(0.9, leadInMm * 1.65);
  const lipSubtract = yMm < beadH ? leadInMm * Math.pow(1 - yMm / beadH, 1.4) : 0;

  return Math.max(0, rawOffset - lipSubtract);
}

/**
 * Evaluates the FDM-optimized Quilted / Capitoné exterior relief:
 * - 'diamond': two 45° crossing diagonal seam families with plump convex diamond pillows
 *              and optional pearl buttons at the diagonal intersections
 * - 'tufted':  orthogonal grid of plump upholstered cushion pillows with deep pinched vertices
 *              and optional recessed tuft buttons
 */
function evaluateQuiltedOffsetMm(
  s: number,
  yMm: number,
  baseOuterWallH: number,
  localRimHeightMm: number,
  cols: number,
  rows: number,
  depthMm: number,
  quiltStyle: 'diamond' | 'tufted',
  quiltAccent: 'none' | 'buttons' | 'front-bow' | 'grid-bows'
): number {
  const bottomSeat = Math.min(2.0, baseOuterWallH * 0.08);
  const topCollar = Math.min(2.6, Math.max(1.4, baseOuterWallH * 0.1));
  const activeH = Math.max(8, baseOuterWallH - bottomSeat - topCollar);

  const env =
    smoothstep(0.0, Math.max(0.8, bottomSeat), yMm) *
    smoothstep(localRimHeightMm, Math.max(bottomSeat + 1, localRimHeightMm - topCollar), yMm);
  if (env <= 1e-4) return 0;

  const vNorm = Math.max(0, Math.min(1, (yMm - bottomSeat) / activeH));
  const uPhase = s * cols;
  const vPhase = vNorm * Math.max(1, rows);

  if (quiltStyle === 'diamond') {
    const d1 = uPhase + vPhase;
    const d2 = uPhase - vPhase;
    const s1 = Math.abs(Math.sin(Math.PI * d1));
    const s2 = Math.abs(Math.sin(Math.PI * d2));
    // Broad plush diamond dome with crisp 45° V-grooves at borders
    let val = Math.pow(s1 * s2, 0.36);

    // Subtle pearl buttons at diagonal seam crossings (matching classic diamond capitoné)
    if (quiltAccent === 'buttons' || quiltAccent === 'front-bow') {
      const f1 = ((d1 % 1) + 1) % 1;
      const e1 = Math.min(f1, 1 - f1);
      const f2 = ((d2 % 1) + 1) % 1;
      const e2 = Math.min(f2, 1 - f2);
      const nodeDist = Math.hypot(e1, e2);
      const btnR = 0.16;
      if (nodeDist < btnR) {
        const btn = Math.pow(0.5 + 0.5 * Math.cos((Math.PI * nodeDist) / btnR), 0.65) * 0.78;
        if (btn > val) val = btn;
      }
    }
    return val * depthMm * env;
  }

  // 'tufted': orthogonal upholstered cushion pillows with deep vertex depressions
  const su = Math.abs(Math.sin(Math.PI * uPhase));
  const sv = Math.abs(Math.sin(Math.PI * vPhase));
  const cushion = Math.pow(su, 0.42) * Math.pow(sv, 0.42);

  const fu = ((uPhase % 1) + 1) % 1;
  const eu = Math.min(fu, 1 - fu);
  const fv = ((vPhase % 1) + 1) % 1;
  const ev = Math.min(fv, 1 - fv);
  const vDist = Math.hypot(eu, ev);
  const pinch = smoothstep(0.0, 0.24, vDist);
  let val = cushion * (0.68 + 0.32 * pinch);

  if (quiltAccent === 'buttons') {
    const btnR = 0.15;
    if (vDist < btnR) {
      const btn = Math.pow(0.5 + 0.5 * Math.cos((Math.PI * vDist) / btnR), 0.6) * 0.72;
      if (btn > val) val = btn;
    }
  }
  return val * depthMm * env;
}

/**
 * Evaluates a full vertical column of 2-tier staggered plush volumetric cloud puffs
 * ('puffy-cloud') with a strict upward Lipschitz FDM slope limiter (<= 42° overhang -> 0% supports!)
 * and concave valley self-intersection cap.
 */
function buildPuffyCloudColumnOffsets(
  sAligned: number,
  outerWallTopH: number,
  V: number,
  puffCols: number,
  maxPuffDepthMm: number,
  safeOutwardCapMm: number
): Float64Array {
  const offsets = new Float64Array(V + 1);
  const localDepth = Math.max(0.8, Math.min(maxPuffDepthMm, safeOutwardCapMm));
  const cols = Math.max(6, Math.min(14, Math.round(puffCols)));

  // Horizontal pillow lobes: Tier 1 and Tier 2 staggered by half a puff (+PI) like real cumulus clouds
  const u1 = Math.pow(0.5 + 0.5 * Math.cos(2 * Math.PI * cols * sAligned), 0.72);
  const u2 = Math.pow(0.5 + 0.5 * Math.cos(2 * Math.PI * cols * sAligned + Math.PI), 0.72);
  const kBlend = localDepth * 0.24;

  for (let vIdx = 0; vIdx <= V; vIdx++) {
    const v = vIdx / V;
    if (vIdx === 0 || vIdx === V) {
      offsets[vIdx] = 0;
      continue;
    }

    // Tier 1: Plump lower cumulus belly (v in [0, 0.66])
    const t1 = v / 0.66;
    const bell1 = t1 < 1 ? Math.pow(Math.sin(Math.PI * t1), 0.65) : 0;
    const puff1 = localDepth * (0.42 + 0.58 * u1) * bell1;

    // Tier 2: Upper staggered cloud domes crowning into the top rim (v in [0.34, 1.0])
    const t2 = (v - 0.34) / 0.66;
    const bell2 = t2 > 0 && t2 < 1 ? Math.pow(Math.sin(Math.PI * t2), 0.7) : 0;
    const puff2 = localDepth * 0.74 * (0.36 + 0.64 * u2) * bell2;

    // Smooth-max union for plush overlapping sphere valleys
    const h = Math.max(kBlend - Math.abs(puff1 - puff2), 0) / Math.max(1e-5, kBlend);
    const raw = Math.min(safeOutwardCapMm, Math.max(puff1, puff2) + h * h * kBlend * 0.25);
    offsets[vIdx] = raw;
  }

  // Upward Lipschitz FDM overhang limiter: dr/dy <= 0.88 (<= 41.3° overhang EVERYWHERE -> 0% supports!)
  const dy = outerWallTopH / V;
  const maxStep = dy * 0.88;
  for (let vIdx = 1; vIdx <= V; vIdx++) {
    const cap = offsets[vIdx - 1] + maxStep;
    if (offsets[vIdx] > cap) {
      offsets[vIdx] = cap;
    }
  }
  offsets[V] = 0;

  return offsets;
}

function evaluateOuterPatternOffset(
  pattern: TrayPattern,
  s: number,
  v: number,
  cols: number,
  vReps: number,
  depthMm: number,
  baseHeightMm: number,
  localRimHeightMm: number,
  totalPerimeterMm: number
): number {
  const yMm = v * localRimHeightMm;
  const bottomSeatFade = smoothstep(0.0, Math.min(2.0, baseHeightMm * 0.1), yMm);

  if (pattern === 'text') {
    return 0;
  }

  if (pattern === 'pillars') {
    const phase = cols * s;
    const uLocal = 2 * (phase - Math.floor(phase)) - 1;
    return evaluatePillarArchFromLocal(uLocal) * depthMm;
  }

  if (pattern === 'pleated') {
    const topLipFade = smoothstep(localRimHeightMm, Math.max(2, localRimHeightMm - 2.0), yMm);
    const wave = 0.5 + 0.5 * Math.cos(2 * Math.PI * cols * s);
    const softFlute = Math.pow(wave, 1.12);
    return softFlute * depthMm * bottomSeatFade * topLipFade;
  }

  if (pattern === 'knit') {
    const topLipFade = smoothstep(localRimHeightMm, Math.max(2, localRimHeightMm - 2.6), yMm);
    const uPhase = cols * s;
    const chevron = 0.5 + 0.5 * Math.cos(2 * Math.PI * uPhase);
    const vScaled = yMm / Math.max(12, baseHeightMm);
    const stitchWave =
      0.5 + 0.5 * Math.cos(2 * Math.PI * (vReps * vScaled - 0.8 * chevron));
    const waleEnvelope = 0.22 + 0.78 * (0.5 - 0.5 * Math.cos(4 * Math.PI * uPhase));
    const knit = Math.pow(stitchWave, 0.92) * waleEnvelope;
    return knit * depthMm * 1.15 * bottomSeatFade * topLipFade;
  }

  if (pattern === 'waves') {
    const topLipFade = smoothstep(localRimHeightMm, Math.max(2, localRimHeightMm - 2.6), yMm);
    const vScaled = yMm / Math.max(12, baseHeightMm);
    const phaseShift = vScaled * vReps * Math.PI * 1.35;
    const primary = 0.5 + 0.5 * Math.cos(2 * Math.PI * cols * s - phaseShift);
    const secondary =
      0.5 + 0.5 * Math.cos(2 * Math.PI * (cols * 2) * s + phaseShift * 0.55 + 0.7);
    const swell = 0.5 + 0.5 * Math.cos(2 * Math.PI * vReps * vScaled - 0.5);
    const ocean = primary * 0.72 + secondary * 0.14 + swell * 0.14;
    return ocean * depthMm * bottomSeatFade * topLipFade;
  }

  if (pattern === 'bubbles') {
    const bottomCollarMm = Math.min(2.0, baseHeightMm * 0.08);
    const topRimMm = Math.min(4.0, Math.max(2.0, baseHeightMm * 0.2));
    if (yMm <= bottomCollarMm || yMm >= localRimHeightMm - topRimMm) {
      return 0;
    }

    const pitchMm = totalPerimeterMm / cols;
    const rowHeightMm = pitchMm * 0.866;

    const vGrid = (yMm - bottomCollarMm) / Math.max(3, rowHeightMm);
    const rowIdx = Math.floor(vGrid);

    const uStaggered = s * cols + (rowIdx % 2 === 1 ? 0.5 : 0);
    const uCenter = Math.floor(uStaggered) + 0.5;
    const dxMm = (uStaggered - uCenter) * pitchMm;
    const dyMm = (vGrid - (rowIdx + 0.5)) * rowHeightMm;

    const radiusMm = 0.47 * Math.min(pitchMm, rowHeightMm);
    const distNorm = Math.hypot(dxMm, dyMm) / Math.max(0.5, radiusMm);

    if (distNorm >= 1.0) {
      return 0;
    }

    const topBubbleFade = smoothstep(
      localRimHeightMm - topRimMm,
      localRimHeightMm - topRimMm - 1.6,
      yMm
    );
    const dome = Math.pow(0.5 + 0.5 * Math.cos(Math.PI * distNorm), 0.72);
    return dome * depthMm * 1.15 * topBubbleFade;
  }

  if (pattern === 'pearls') {
    const pitchMm = totalPerimeterMm / cols;
    const pearlDiaMm = Math.min(pitchMm * 0.92, baseHeightMm * 0.46);
    const pearlRadiusMm = pearlDiaMm * 0.5;
    const yCenter = localRimHeightMm - pearlRadiusMm - 1.3;

    const dyMm = yMm - yCenter;
    if (Math.abs(dyMm) >= pearlRadiusMm) {
      return 0;
    }

    const uCenter = Math.floor(s * cols) + 0.5;
    const dxMm = (s * cols - uCenter) * pitchMm;
    const distNorm = Math.hypot(dxMm, dyMm) / Math.max(0.5, pearlRadiusMm * 0.96);

    if (distNorm >= 1.0) {
      return 0;
    }

    const pearl = Math.pow(0.5 + 0.5 * Math.cos(Math.PI * distNorm), 0.56);
    return pearl * depthMm * 1.2;
  }

  // 'cloud': broad smooth organic puffs on the outer wall (top rim stays controlled by variableHeightEnabled)
  const topLipFade = smoothstep(localRimHeightMm, Math.max(2, localRimHeightMm - 2.2), yMm);
  const primary = 0.5 + 0.5 * Math.cos(2 * Math.PI * cols * s);
  const secondary = 0.5 + 0.5 * Math.cos(2 * Math.PI * cols * s + v * Math.PI * 0.6);
  const puff = Math.pow(primary * 0.75 + secondary * 0.25, 1.05);
  return puff * depthMm * bottomSeatFade * topLipFade;
}

function innerHalfSpanXAtZ(
  shape: TrayShape,
  innerHalfW: number,
  innerHalfL: number,
  innerCornerR: number,
  z: number
): number {
  const az = Math.abs(z);
  if (az >= innerHalfL) return 0;

  if (shape === 'circular') {
    return Math.sqrt(Math.max(0, innerHalfW * innerHalfW - az * az));
  }
  if (shape === 'oval' || shape === 'heart' || shape === 'paw' || shape === 'cloud' || shape === 'crescent') {
    const ratio = az / innerHalfL;
    return innerHalfW * Math.sqrt(Math.max(0, 1 - ratio * ratio));
  }
  const r = Math.max(1, Math.min(innerCornerR, innerHalfW - 0.5, innerHalfL - 0.5));
  const dz = az - (innerHalfL - r);
  if (dz <= 0) return innerHalfW;
  return innerHalfW - r + Math.sqrt(Math.max(0, r * r - dz * dz));
}

function innerHalfSpanZAtX(
  shape: TrayShape,
  innerHalfW: number,
  innerHalfL: number,
  innerCornerR: number,
  x: number
): number {
  const ax = Math.abs(x);
  if (ax >= innerHalfW) return 0;

  if (shape === 'circular') {
    return Math.sqrt(Math.max(0, innerHalfL * innerHalfL - ax * ax));
  }
  if (shape === 'oval') {
    const ratio = ax / innerHalfW;
    return innerHalfL * Math.sqrt(Math.max(0, 1 - ratio * ratio));
  }
  const r = Math.max(1, Math.min(innerCornerR, innerHalfW - 0.5, innerHalfL - 0.5));
  const dx = ax - (innerHalfW - r);
  if (dx <= 0) return innerHalfL;
  return innerHalfL - r + Math.sqrt(Math.max(0, r * r - dx * dx));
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

interface RimProfileSample {
  /** Radial fraction from outer wall (0) to inner wall (1) */
  tRadial: number;
  /** Vertical offset relative to local rim height H_u (<= 0; 0 at peak) */
  yOffsetMm: number;
}

interface ResolvedFdmTrayParams {
  wallT: number;
  baseT: number;
  baseHeight: number;
  cavityDepth: number;
  rimProfile: TrayRimProfile;
  rimRoundness: number;
  rimDropOut: number;
  rimDropIn: number;
  rimRadiusMm: number;
  rimSamples: RimProfileSample[];
  effPatternDepth: number;
  effMeltSpreadMm: number;
  effPuffyCloudDepthMm: number;
  effDivX: number;
  effDivZ: number;
  effDivT: number;
  effCenterCircleDia: number;
  maxSafeCenterCircleDia: number;
  effRadialSpokes: number;
  fdmReport: TrayFdmReport;
}

/**
 * Generates a smooth, watertight, FDM-printable cross-section profile across the
 * top rim from outer wall (tRadial = 0, yOffset = -rimDropOut) over the crown (0)
 * to the inner cavity start (tRadial = 1, yOffset = -rimDropIn).
 */
function buildRimProfileSpec(
  profile: TrayRimProfile,
  wallT: number,
  cavityDepth: number,
  rimRoundness: number
): { rimDropOut: number; rimDropIn: number; rimRadiusMm: number; rimSamples: RimProfileSample[] } {
  const roundness = Math.max(0.15, Math.min(1.0, rimRoundness));
  const maxSymR = Math.min(wallT * 0.5, cavityDepth * 0.42);

  if (profile === 'rounded') {
    const r = Math.max(0.6, maxSymR * roundness);
    const halfW = wallT * 0.5;
    const samples: RimProfileSample[] = [];

    if (r >= halfW - 0.05) {
      // Pure semicircular / semi-elliptical continuous arch (10 steps = 18°/step, silky smooth & lightweight)
      const steps = 10;
      for (let i = 0; i <= steps; i++) {
        const alpha = Math.PI * (1 - i / steps);
        const tRadial = 0.5 * (1 + Math.cos(alpha));
        const yOffsetMm = -r + r * Math.sin(alpha);
        samples.push({ tRadial, yOffsetMm });
      }
    } else {
      // Smooth quarter-circle outer fillet -> gently crowned top -> quarter-circle inner fillet
      const arcSteps = 5;
      const flatFrac = r / wallT;
      const midSteps = 2;
      const microCrown = Math.min(0.25, (halfW - r) * 0.12);

      // Outer quarter-circle (PI -> PI/2)
      for (let i = 0; i <= arcSteps; i++) {
        const a = Math.PI - (Math.PI * 0.5 * i) / arcSteps;
        samples.push({
          tRadial: flatFrac * (1 + Math.cos(a)),
          yOffsetMm: -r + r * Math.sin(a),
        });
      }
      // Gentle bridge across center
      for (let i = 1; i < midSteps; i++) {
        const f = i / midSteps;
        samples.push({
          tRadial: flatFrac + (1 - 2 * flatFrac) * f,
          yOffsetMm: Math.sin(f * Math.PI) * microCrown,
        });
      }
      // Inner quarter-circle (PI/2 -> 0)
      for (let i = 0; i <= arcSteps; i++) {
        const a = Math.PI * 0.5 * (1 - i / arcSteps);
        samples.push({
          tRadial: 1 - flatFrac + flatFrac * Math.cos(a),
          yOffsetMm: -r + r * Math.sin(a),
        });
      }
    }

    return { rimDropOut: r, rimDropIn: r, rimRadiusMm: r, rimSamples: samples };
  }

  if (profile === 'inner-roll') {
    // Crisp soft outer corner + wide continuous curved roll into the interior bowl
    const rOut = Math.max(0.45, Math.min(0.85, wallT * 0.16, cavityDepth * 0.15));
    const maxRIn = Math.min(wallT - rOut - 0.35, cavityDepth * 0.48);
    const rIn = Math.max(0.8, maxRIn * roundness);
    const outFrac = rOut / wallT;
    const inFrac = Math.min(1 - outFrac - 0.05, rIn / wallT);
    const samples: RimProfileSample[] = [];

    // Outer micro-fillet (3 steps)
    for (let i = 0; i <= 3; i++) {
      const a = Math.PI - (Math.PI * 0.5 * i) / 3;
      samples.push({
        tRadial: outFrac * (1 + Math.cos(a)),
        yOffsetMm: -rOut + rOut * Math.sin(a),
      });
    }
    // Sweeping inner quarter-ellipse roll (8 steps, C1 tangent into interior)
    const innerSteps = 8;
    const startT = 1 - inFrac;
    if (startT - outFrac > 0.03) {
      samples.push({ tRadial: (outFrac + startT) * 0.5, yOffsetMm: 0 });
    }
    for (let i = 0; i <= innerSteps; i++) {
      const a = Math.PI * 0.5 * (1 - i / innerSteps);
      samples.push({
        tRadial: startT + inFrac * Math.cos(a),
        yOffsetMm: -rIn + rIn * Math.sin(a),
      });
    }

    return { rimDropOut: rOut, rimDropIn: rIn, rimRadiusMm: rIn, rimSamples: samples };
  }

  if (profile === 'beveled') {
    // True 45° FDM-friendly chamfer (zero stair-stepping, crisp edges)
    const c = Math.max(0.5, Math.min(wallT * 0.42, cavityDepth * 0.35) * roundness);
    const cFrac = c / wallT;
    const samples: RimProfileSample[] = [
      { tRadial: 0, yOffsetMm: -c },
      { tRadial: cFrac, yOffsetMm: 0 },
    ];
    if (1 - 2 * cFrac > 0.04) {
      samples.push({ tRadial: 1 - cFrac, yOffsetMm: 0 });
    }
    samples.push({ tRadial: 1, yOffsetMm: -c });
    return { rimDropOut: c, rimDropIn: c, rimRadiusMm: c, rimSamples: samples };
  }

  // 'flat': clean flat rim with subtle 0.4 mm FDM micro-chamfer to avoid sharp top burrs
  const micro = Math.min(0.45, wallT * 0.12, cavityDepth * 0.12);
  const mFrac = micro / wallT;
  const samples: RimProfileSample[] = [
    { tRadial: 0, yOffsetMm: -micro },
    { tRadial: mFrac, yOffsetMm: 0 },
    { tRadial: 1 - mFrac, yOffsetMm: 0 },
    { tRadial: 1, yOffsetMm: -micro },
  ];
  return { rimDropOut: micro, rimDropIn: micro, rimRadiusMm: micro, rimSamples: samples };
}

/**
 * Enforces physical FDM 3D-printing constraints (Creality / Bambu, 0.4 or 0.6 mm nozzle)
 * so no combination of depth, wall thickness, rim curvature, relief, or divisions can
 * produce unprintable razor edges, collapsing cavities, extreme overhang, or flimsy walls.
 */
function resolveFdmSafeTrayParams(
  config: TrayConfig,
  nozzleMm: number,
  estimatedPerimeterMm: number,
  patternCols: number,
  probePoints?: PerimeterPoint[],
  maxBedSizeMm = 340
): ResolvedFdmTrayParams {
  const warnings: string[] = [];
  const safeNozzle = nozzleMm >= 0.55 ? 0.6 : 0.4;

  // 1. Minimum outer wall thickness: >= 4 perimeters (min 2.4 mm)
  const minWallMm = Math.max(2.4, Number((safeNozzle * 4).toFixed(1)));
  const wallT = Math.max(minWallMm, Math.min(12, config.wallThicknessMm));
  if (config.wallThicknessMm < minWallMm - 0.01) {
    warnings.push(`Pared ajustada a ${wallT.toFixed(1)} mm (mín. 4 perímetros FDM).`);
  }

  // 2. Functional height stability limit relative to footprint (avoids slender warping / unusable wells)
  const effLengthMm = config.shape === 'circular' ? config.widthMm : config.lengthMm;
  const minFootprintMm = Math.min(config.widthMm, effLengthMm);
  const maxSafeHeightMm = Math.min(120, Math.max(48, Math.round(minFootprintMm * 1.15)));
  let baseHeight = Math.max(14, Math.min(120, config.heightMm));
  if (baseHeight > maxSafeHeightMm) {
    baseHeight = maxSafeHeightMm;
    warnings.push(
      `Altura limitada a ${maxSafeHeightMm} mm para estabilidad FDM frente a la base (${minFootprintMm.toFixed(0)} mm).`
    );
  }

  // 3. Minimum usable cavity depth >= 6.0 mm (ensures base never swallows the cavity or rim arch)
  const minCavityDepthMm = 6.0;
  const maxSafeBaseT = Math.max(2.4, Math.min(14, Number((baseHeight - minCavityDepthMm).toFixed(1))));
  let baseT = Math.max(2.4, Math.min(14, config.bottomThicknessMm));
  if (baseT > maxSafeBaseT) {
    baseT = maxSafeBaseT;
    warnings.push(
      `Base acotada a ${baseT.toFixed(1)} mm para mantener cavidad útil mínima de ${minCavityDepthMm} mm.`
    );
  }
  const cavityDepth = Math.max(minCavityDepthMm, baseHeight - baseT);

  // 4. Top rim profile & radius bounded by wall thickness and cavity depth
  const rimProfile: TrayRimProfile = config.rimProfile || 'rounded';
  const rimRoundness = Math.max(0.15, Math.min(1.0, config.rimRoundness ?? 0.85));
  const { rimDropOut, rimDropIn, rimRadiusMm, rimSamples } = buildRimProfileSpec(
    rimProfile,
    wallT,
    cavityDepth,
    rimRoundness
  );

  // 5. Internal dividers: minimum printable wall (>= 3 perimeters) + slenderness guard for tall walls
  const innerW = Math.max(18, config.widthMm - wallT * 2);
  const innerL = Math.max(18, effLengthMm - wallT * 2);
  const slendernessMinDivT = cavityDepth > 42 ? Number((cavityDepth / 22).toFixed(1)) : 0;
  const minDivT = Math.max(1.6, Number((safeNozzle * 3).toFixed(1)), slendernessMinDivT);
  const requestedDivT = Math.max(1.2, Math.min(4.5, config.dividerThicknessMm));
  const effDivT = Math.max(minDivT, requestedDivT);

  // Minimum clear cell span (14 mm) so compartments remain usable & printable
  const MIN_CELL_MM = 14.0;
  const maxSafeDivisionsX = Math.max(
    1,
    Math.min(10, Math.floor((innerW + effDivT) / (MIN_CELL_MM + effDivT)))
  );
  const maxSafeDivisionsZ = Math.max(
    1,
    Math.min(10, Math.floor((innerL + effDivT) / (MIN_CELL_MM + effDivT)))
  );

  const reqDivX = Math.max(1, Math.min(10, Math.round(config.divisionsX)));
  const reqDivZ = Math.max(1, Math.min(10, Math.round(config.divisionsZ)));
  const effDivX = Math.min(reqDivX, maxSafeDivisionsX);
  const effDivZ = Math.min(reqDivZ, maxSafeDivisionsZ);

  const isRadial = config.divisionStyle === 'radial';
  const effRadialSpokes = Math.max(2, Math.min(6, Math.round(config.radialSpokeCount ?? 3)));

  // Compute true minimum inner radial clearance from radial origin (belly center on crescent, (0,0) elsewhere)
  const radialOriginX =
    config.shape === 'crescent'
      ? getNormalizedCrescentData().bellyCenterXNorm * (config.widthMm * 0.5)
      : 0;
  let minInnerRad = Math.min(innerW, innerL) * 0.5;
  if (probePoints && probePoints.length > 0) {
    let minD = Infinity;
    for (const p of probePoints) {
      const ix = p.x - p.nx * wallT;
      const iz = p.z - p.nz * wallT;
      const d = Math.hypot(ix - radialOriginX, iz);
      if (d < minD) minD = d;
    }
    if (Number.isFinite(minD) && minD > 8) {
      minInnerRad = minD;
    }
  }
  const MIN_RADIAL_GAP_MM = 10.0;
  const maxSafeCenterCircleDia = Math.max(
    18,
    Math.floor((minInnerRad - MIN_RADIAL_GAP_MM - effDivT) * 2)
  );
  const reqCenterDia = Math.max(18, Math.min(140, config.centerCircleDiameterMm ?? 48));
  const effCenterCircleDia = Math.max(18, Math.min(reqCenterDia, maxSafeCenterCircleDia));

  const hasDividers = isRadial || effDivX * effDivZ > 1;
  if (hasDividers && effDivT > requestedDivT + 0.05) {
    warnings.push(
      `Divisores reforzados a ${effDivT.toFixed(1)} mm para evitar pandeo en ${cavityDepth.toFixed(0)} mm de profundidad.`
    );
  }
  if (!isRadial && (reqDivX > maxSafeDivisionsX || reqDivZ > maxSafeDivisionsZ)) {
    warnings.push(
      `Divisiones acotadas a ${effDivX}×${effDivZ} (celda mínima funcional de ${MIN_CELL_MM} mm).`
    );
  }
  if (isRadial && reqCenterDia > maxSafeCenterCircleDia + 0.5) {
    warnings.push(
      `Círculo central acotado a Ø${effCenterCircleDia} mm para mantener ≥ ${MIN_RADIAL_GAP_MM} mm libres hasta la pared externa.`
    );
  }

  // 6. Outer relief overhang guard (<= 48° printable without supports)
  const pitchMm = estimatedPerimeterMm / Math.max(8, patternCols);
  let maxPrintableRelief = 3.5;
  if (config.pattern === 'pillars') {
    // True ceramic semi-cylinder proportions (<= 54% of cylinder width prevents fragile thin fins)
    maxPrintableRelief = Math.min(4.5, Math.max(1.2, Number((pitchMm * 0.54).toFixed(2))));
  } else if (config.pattern === 'bubbles' || config.pattern === 'pearls') {
    maxPrintableRelief = Math.min(3.5, Math.max(0.8, Number((pitchMm * 0.38).toFixed(2))));
  } else if (config.pattern === 'quilted') {
    maxPrintableRelief = Math.min(3.5, Math.max(0.9, Number((pitchMm * 0.36).toFixed(2))));
  } else if (config.pattern === 'knit' || config.pattern === 'waves') {
    maxPrintableRelief = Math.min(3.5, Math.max(0.9, Number((pitchMm * 0.45).toFixed(2))));
  }
  let effPatternDepth = Math.min(Math.max(0.4, config.patternDepthMm), maxPrintableRelief);
  let effMeltSpreadMm = Math.max(4, Math.min(20, config.meltSpreadMm ?? 13));
  let effPuffyCloudDepthMm = Math.max(3, Math.min(14, config.puffyCloudDepthMm ?? 8.5));

  if (config.pattern === 'melt') {
    const maxBedSpread = Math.max(
      3,
      Math.floor((maxBedSizeMm - Math.max(config.widthMm, effLengthMm)) * 0.5)
    );
    if (effMeltSpreadMm > maxBedSpread + 0.25) {
      effMeltSpreadMm = maxBedSpread;
      warnings.push(
        `Extensión del derretido acotada a ${effMeltSpreadMm.toFixed(1)} mm para respetar el área de cama (${maxBedSizeMm} mm).`
      );
    }
    effPatternDepth = effMeltSpreadMm;
  } else if (config.pattern === 'puffy-cloud') {
    const maxBedPuff = Math.max(
      3,
      Math.floor((maxBedSizeMm - Math.max(config.widthMm, effLengthMm)) * 0.5)
    );
    if (effPuffyCloudDepthMm > maxBedPuff + 0.25) {
      effPuffyCloudDepthMm = maxBedPuff;
      warnings.push(
        `Volumen mullido acotado a ${effPuffyCloudDepthMm.toFixed(1)} mm para respetar el área de cama (${maxBedSizeMm} mm).`
      );
    }
    effPatternDepth = effPuffyCloudDepthMm;
  } else if (config.pattern !== 'text' && config.patternDepthMm > maxPrintableRelief + 0.05) {
    warnings.push(
      config.pattern === 'pillars'
        ? `Relieve cilíndrico acotado a ${effPatternDepth.toFixed(1)} mm para proporción sólida FDM (paso ${pitchMm.toFixed(1)} mm).`
        : `Relieve acotado a ${effPatternDepth.toFixed(1)} mm para mantener voladizo ≤ 48° sin soportes.`
    );
  }

  return {
    wallT,
    baseT,
    baseHeight,
    cavityDepth,
    rimProfile,
    rimRoundness,
    rimDropOut,
    rimDropIn,
    rimRadiusMm,
    rimSamples,
    effPatternDepth,
    effMeltSpreadMm,
    effPuffyCloudDepthMm,
    effDivX,
    effDivZ,
    effDivT,
    effCenterCircleDia,
    maxSafeCenterCircleDia,
    effRadialSpokes,
    fdmReport: {
      effectiveWidthMm: Number(config.widthMm.toFixed(1)),
      effectiveLengthMm: Number(effLengthMm.toFixed(1)),
      effectiveHeightMm: Number(baseHeight.toFixed(1)),
      effectiveBaseThicknessMm: Number(baseT.toFixed(1)),
      effectiveWallThicknessMm: Number(wallT.toFixed(1)),
      effectiveCavityDepthMm: Number(cavityDepth.toFixed(1)),
      effectiveRimRadiusMm: Number(rimRadiusMm.toFixed(2)),
      effectivePatternDepthMm: Number(effPatternDepth.toFixed(2)),
      effectiveDividerThicknessMm: Number(effDivT.toFixed(1)),
      effectiveDivisionsX: effDivX,
      effectiveDivisionsZ: effDivZ,
      maxSafeDivisionsX,
      maxSafeDivisionsZ,
      effectiveCenterCircleDiameterMm: effCenterCircleDia,
      maxSafeCenterCircleDiameterMm: maxSafeCenterCircleDia,
      maxSafeHeightMm,
      warnings,
    },
  };
}

interface ClippedPolyVertex {
  x: number;
  z: number;
  /** Outward flare direction into straight divider walls (0 when on outer curved wall) */
  divDirX: number;
  divDirZ: number;
}

/**
 * Exact 2D Sutherland-Hodgman half-plane clipper for strictly convex polygons.
 * Keeps points where nx * x + nz * z >= d, tagging new intersection vertices
 * with their straight divider outward normal (-nx, -nz) so dividers get smooth
 * rounded top shoulders without ever protruding into the curved outer wall.
 */
function clipConvexPolygonByHalfPlane(
  poly: ClippedPolyVertex[],
  nx: number,
  nz: number,
  d: number,
  divOutX: number,
  divOutZ: number
): ClippedPolyVertex[] {
  if (poly.length < 3) return [];
  const out: ClippedPolyVertex[] = [];
  const eps = 1e-6;

  const evalDist = (v: ClippedPolyVertex) => nx * v.x + nz * v.z - d;

  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i];
    const next = poly[(i + 1) % poly.length];
    const dCurr = evalDist(curr);
    const dNext = evalDist(next);
    const inCurr = dCurr >= -eps;
    const inNext = dNext >= -eps;

    if (inCurr) {
      // If vertex lies right on this divider plane, merge its divider outward direction
      if (Math.abs(dCurr) <= 1e-4) {
        out.push({
          x: curr.x,
          z: curr.z,
          divDirX: curr.divDirX !== 0 ? curr.divDirX : divOutX,
          divDirZ: curr.divDirZ !== 0 ? curr.divDirZ : divOutZ,
        });
      } else {
        out.push(curr);
      }
    }

    if (inCurr !== inNext) {
      const denom = dCurr - dNext;
      const t = Math.abs(denom) > 1e-12 ? dCurr / denom : 0.5;
      const ix = curr.x + (next.x - curr.x) * t;
      const iz = curr.z + (next.z - curr.z) * t;
      // Preserve perpendicular divider direction if both endpoints shared it
      const sharedDivX = curr.divDirX !== 0 && curr.divDirX === next.divDirX ? curr.divDirX : 0;
      const sharedDivZ = curr.divDirZ !== 0 && curr.divDirZ === next.divDirZ ? curr.divDirZ : 0;
      out.push({
        x: ix,
        z: iz,
        divDirX: divOutX !== 0 ? divOutX : sharedDivX,
        divDirZ: divOutZ !== 0 ? divOutZ : sharedDivZ,
      });
    }
  }

  // Deduplicate near-identical consecutive vertices (< 0.08 mm prevents Float32 collapse on inner concave rings)
  const MIN_SEG_MM = 0.08;
  const cleaned: ClippedPolyVertex[] = [];
  for (let i = 0; i < out.length; i++) {
    const a = out[i];
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(a.x - prev.x, a.z - prev.z) > MIN_SEG_MM) {
      cleaned.push(a);
    }
  }
  if (
    cleaned.length > 2 &&
    Math.hypot(
      cleaned[0].x - cleaned[cleaned.length - 1].x,
      cleaned[0].z - cleaned[cleaned.length - 1].z
    ) <= MIN_SEG_MM
  ) {
    cleaned.pop();
  }
  return cleaned.length >= 3 ? cleaned : [];
}

/**
 * Gently fillets sharp internal compartment corners (> 22° turn, e.g., divider-divider '+'
 * intersections and divider-outerWall 'T' junctions) inward by ~1.2 mm.
 * Benefits:
 * 1. Eliminates sharp internal stress corners & CoreXY corner ringing in FDM printing.
 * 2. Prevents adjacent holes in N×M grids from ever sharing collinear bridge edges in earcut.
 */
function filletSharpPolygonCorners(
  poly: ClippedPolyVertex[],
  filletRadiusMm = 1.25
): ClippedPolyVertex[] {
  const N = poly.length;
  if (N < 3) return poly;
  const out: ClippedPolyVertex[] = [];

  for (let i = 0; i < N; i++) {
    const prev = poly[(i - 1 + N) % N];
    const curr = poly[i];
    const next = poly[(i + 1) % N];

    const e1x = curr.x - prev.x;
    const e1z = curr.z - prev.z;
    const l1 = Math.hypot(e1x, e1z);
    const e2x = next.x - curr.x;
    const e2z = next.z - curr.z;
    const l2 = Math.hypot(e2x, e2z);

    if (l1 < 1e-4 || l2 < 1e-4) {
      out.push(curr);
      continue;
    }

    const u1x = e1x / l1;
    const u1z = e1z / l1;
    const u2x = e2x / l2;
    const u2z = e2z / l2;
    const dot = Math.max(-1, Math.min(1, u1x * u2x + u1z * u2z));
    const turnAngle = Math.acos(dot);

    // Only fillet actual sharp corners (> 22°); leave smooth curved perimeter arcs untouched
    if (turnAngle < 0.38 || turnAngle > Math.PI - 0.1) {
      out.push(curr);
      continue;
    }

    const tanHalf = Math.tan(turnAngle * 0.5);
    const maxCut = Math.min(l1 * 0.32, l2 * 0.32);
    const cutDist = Math.min(filletRadiusMm * tanHalf, maxCut);
    if (cutDist < 0.15) {
      out.push(curr);
      continue;
    }

    const pInX = curr.x - u1x * cutDist;
    const pInZ = curr.z - u1z * cutDist;
    const pOutX = curr.x + u2x * cutDist;
    const pOutZ = curr.z + u2z * cutDist;

    // Quadratic Bezier midpoint pulls strictly inward into the convex compartment
    const pMidX = 0.25 * pInX + 0.5 * curr.x + 0.25 * pOutX;
    const pMidZ = 0.25 * pInZ + 0.5 * curr.z + 0.25 * pOutZ;

    const inDivX = prev.divDirX !== 0 && prev.divDirX === curr.divDirX ? prev.divDirX : 0;
    const inDivZ = prev.divDirZ !== 0 && prev.divDirZ === curr.divDirZ ? prev.divDirZ : 0;
    const outDivX = next.divDirX !== 0 && next.divDirX === curr.divDirX ? next.divDirX : 0;
    const outDivZ = next.divDirZ !== 0 && next.divDirZ === curr.divDirZ ? next.divDirZ : 0;

    out.push({ x: pInX, z: pInZ, divDirX: inDivX, divDirZ: inDivZ });
    out.push({
      x: pMidX,
      z: pMidZ,
      divDirX: inDivX !== 0 || outDivX !== 0 ? curr.divDirX : 0,
      divDirZ: inDivZ !== 0 || outDivZ !== 0 ? curr.divDirZ : 0,
    });
    out.push({ x: pOutX, z: pOutZ, divDirX: outDivX, divDirZ: outDivZ });
  }

  return out;
}

function resampleCompartmentPolygon(
  poly: ClippedPolyVertex[],
  maxSegLenMm = 2.6
): ClippedPolyVertex[] {
  const out: ClippedPolyVertex[] = [];
  const N = poly.length;
  for (let i = 0; i < N; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % N];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(segLen / maxSegLenMm));
    const edgeDivX = a.divDirX !== 0 && a.divDirX === b.divDirX ? a.divDirX : 0;
    const edgeDivZ = a.divDirZ !== 0 && a.divDirZ === b.divDirZ ? a.divDirZ : 0;

    for (let s = 0; s < steps; s++) {
      if (s === 0) {
        out.push(a);
      } else {
        const t = s / steps;
        out.push({
          x: a.x + (b.x - a.x) * t,
          z: a.z + (b.z - a.z) * t,
          divDirX: edgeDivX,
          divDirZ: edgeDivZ,
        });
      }
    }
  }
  return out;
}

function computePolygonAreaAndCentroid(poly: ClippedPolyVertex[]): {
  signedArea: number;
  cx: number;
  cz: number;
  minHalfSpan: number;
} {
  let area2 = 0;
  let cxAcc = 0;
  let czAcc = 0;
  const N = poly.length;
  for (let i = 0; i < N; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % N];
    const cross = a.x * b.z - b.x * a.z;
    area2 += cross;
    cxAcc += (a.x + b.x) * cross;
    czAcc += (a.z + b.z) * cross;
  }
  const signedArea = area2 * 0.5;
  if (Math.abs(area2) < 1e-6) {
    return { signedArea: 0, cx: 0, cz: 0, minHalfSpan: 0 };
  }
  const cx = cxAcc / (3 * area2);
  const cz = czAcc / (3 * area2);

  let minHalfSpan = Infinity;
  for (let i = 0; i < N; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % N];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const lenSq = ex * ex + ez * ez;
    if (lenSq < 1e-12) continue;
    // True point-to-segment distance (works identically on convex AND non-convex polygons!)
    const t = Math.max(0, Math.min(1, ((cx - a.x) * ex + (cz - a.z) * ez) / lenSq));
    const px = a.x + t * ex;
    const pz = a.z + t * ez;
    const dist = Math.hypot(cx - px, cz - pz);
    if (dist < minHalfSpan) minHalfSpan = dist;
  }
  if (!Number.isFinite(minHalfSpan)) minHalfSpan = 0;
  return { signedArea, cx, cz, minHalfSpan };
}

/**
 * Exact radial distance from point (x, z) inside the tray to the inner wall contour.
 * Used to fade divider top fillets cleanly to 0 before touching the outer curved wall.
 */
function distanceToInnerBoundary(
  shape: TrayShape,
  innerHalfW: number,
  innerHalfL: number,
  innerCornerR: number,
  x: number,
  z: number
): number {
  if (shape === 'circular') {
    return Math.max(0, innerHalfW - Math.hypot(x, z));
  }
  if (shape === 'oval') {
    const norm = Math.hypot(x / innerHalfW, z / innerHalfL);
    if (norm <= 1e-6) return Math.min(innerHalfW, innerHalfL);
    const scale = 1 / norm;
    return Math.max(0, Math.hypot((scale - 1) * x, (scale - 1) * z));
  }
  const r = Math.max(1, Math.min(innerCornerR, innerHalfW - 0.5, innerHalfL - 0.5));
  const coreX = innerHalfW - r;
  const coreZ = innerHalfL - r;
  const qx = Math.abs(x) - coreX;
  const qz = Math.abs(z) - coreZ;
  if (qx > 0 && qz > 0) {
    return Math.max(0, r - Math.hypot(qx, qz));
  }
  return Math.max(0, Math.min(innerHalfW - Math.abs(x), innerHalfL - Math.abs(z)));
}

/**
 * Appends a 100% ZERO-CSG, mathematically watertight (0 open edges, 0 degenerate triangles)
 * divided interior directly onto `trayPositions`, stitched vertex-for-vertex to the exact
 * inner rim loop (`innerLoop`) using exact 2D Sutherland-Hodgman compartment polygons + `earcut`.
 *
 * - Every compartment shares bit-for-bit identical vertices with the earcut top deck.
 * - Straight dividers receive smooth curved top shoulders (`divFilletMm`) that fade cleanly
 *   before reaching the outer curved rim.
 * - Zero T-junctions, zero non-manifold edges in Creality Print / Bambu Studio.
 */
/**
 * Applies a microscopic (0.008 mm = 8 µm, 50× smaller than a 0.4 mm nozzle) strictly-reflex
 * bow along contiguous collinear straight runs of a CW-oriented 2D ring.
 * Mathematically guarantees that earcut retains 100% of ring vertices (Euler-exact T = V + 2H - 2),
 * emits ZERO collinear degenerate triangles, and produces ZERO T-junctions or open edges.
 *
 * @param sign +1 bows inward into the deck (for outer ring), -1 bows outward into the deck (for holes)
 */
function applyMicroReflexBow(
  pts: Array<{ x: number; z: number }>,
  bowMm: number,
  sign: 1 | -1
): void {
  const L = pts.length;
  if (L < 4) return;

  const isStraight = new Uint8Array(L);
  for (let i = 0; i < L; i++) {
    const a = pts[(i - 1 + L) % L];
    const b = pts[i];
    const c = pts[(i + 1) % L];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const bcx = c.x - b.x;
    const bcz = c.z - b.z;
    const l1 = Math.hypot(abx, abz);
    const l2 = Math.hypot(bcx, bcz);
    if (l1 > 1e-6 && l2 > 1e-6) {
      const sinAng = Math.abs(abx * bcz - abz * bcx) / (l1 * l2);
      const dot = abx * bcx + abz * bcz;
      if (sinAng < 0.008 && dot > 0) {
        isStraight[i] = 1;
      }
    }
  }

  // Find a non-straight anchor index so straight runs don't split across wrap-around
  let anchor = -1;
  for (let i = 0; i < L; i++) {
    if (!isStraight[i]) {
      anchor = i;
      break;
    }
  }
  if (anchor === -1) return;

  const origX = new Float64Array(L);
  const origZ = new Float64Array(L);
  for (let i = 0; i < L; i++) {
    origX[i] = pts[i].x;
    origZ[i] = pts[i].z;
  }

  let k = 0;
  while (k < L) {
    const idx = (anchor + k) % L;
    if (!isStraight[idx]) {
      k++;
      continue;
    }
    const runStartK = k;
    while (k < L && isStraight[(anchor + k) % L]) {
      k++;
    }
    const runEndK = k - 1;
    const count = runEndK - runStartK + 1;

    const pPrevIdx = (anchor + runStartK - 1 + L) % L;
    const pNextIdx = (anchor + runEndK + 1) % L;
    const dx = origX[pNextIdx] - origX[pPrevIdx];
    const dz = origZ[pNextIdx] - origZ[pPrevIdx];
    const len = Math.hypot(dx, dz);
    if (len < 1e-5) continue;

    // For CW ring (positive area in XZ): inward = (-dz/len, +dx/len), outward = (+dz/len, -dx/len)
    const nx = (-dz / len) * sign;
    const nz = (dx / len) * sign;

    for (let j = 0; j < count; j++) {
      const vIdx = (anchor + runStartK + j) % L;
      const t = (j + 1) / (count + 1);
      // Blend sine + tent so curvature stays strictly non-zero even at midpoint t = 0.5 in Float32
      const profile = 0.65 * Math.sin(t * Math.PI) + 0.35 * (1 - Math.abs(2 * t - 1));
      const offset = profile * bowMm;
      pts[vIdx].x = origX[vIdx] + nx * offset;
      pts[vIdx].z = origZ[vIdx] + nz * offset;
    }
  }
}

interface RayLoopHit {
  x: number;
  z: number;
  segIdx: number;
  segT: number;
  dist: number;
}

/**
 * Exact 2D ray-polygon intersection for P(t) = (ox + t*dx, oz + t*dz), t > 0 against a closed loop.
 */
function intersectOffsetRayWithLoop(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  loop: ClippedPolyVertex[]
): RayLoopHit | null {
  const L = loop.length;
  let bestT = Infinity;
  let bestHit: RayLoopHit | null = null;
  for (let i = 0; i < L; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % L];
    const sx = b.x - a.x;
    const sz = b.z - a.z;
    const denom = dx * sz - dz * sx;
    if (Math.abs(denom) < 1e-10) continue;
    const rx = a.x - ox;
    const rz = a.z - oz;
    const t = (rx * sz - rz * sx) / denom;
    const u = (rx * dz - rz * dx) / denom;
    if (t > 1e-4 && u >= -1e-6 && u <= 1 + 1e-6 && t < bestT) {
      bestT = t;
      bestHit = {
        x: ox + t * dx,
        z: oz + t * dz,
        segIdx: i,
        segT: Math.max(0, Math.min(1, u)),
        dist: t,
      };
    }
  }
  return bestHit;
}

function pointToLoopDistance(x: number, z: number, loop: ClippedPolyVertex[]): number {
  let minD2 = Infinity;
  const L = loop.length;
  for (let i = 0; i < L; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % L];
    const sx = b.x - a.x;
    const sz = b.z - a.z;
    const l2 = sx * sx + sz * sz;
    const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((x - a.x) * sx + (z - a.z) * sz) / l2)) : 0;
    const px = a.x + t * sx;
    const pz = a.z + t * sz;
    const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d2 < minD2) minD2 = d2;
  }
  return Math.sqrt(minD2);
}

function appendZeroCsgDividedInterior(
  trayPositions: number[],
  config: TrayConfig,
  fdm: ResolvedFdmTrayParams,
  innerLoop: Array<{ x: number; y: number; z: number }>,
  topPerimeter: PerimeterPoint[],
  angleToSAligned: Float64Array
): number {
  const { wallT, baseT, baseHeight, rimDropIn, effDivX: divX, effDivZ: divZ, effDivT } = fdm;
  const halfDivT = effDivT * 0.5;
  const isRadial = config.divisionStyle === 'radial';

  const innerW = Math.max(18, config.widthMm - wallT * 2);
  const innerL = Math.max(
    18,
    (config.shape === 'circular' ? config.widthMm : config.lengthMm) - wallT * 2
  );
  const innerHalfW = innerW * 0.5;
  const innerHalfL = innerL * 0.5;

  const outerRx = Math.max(12, config.widthMm * 0.5);
  const outerRz = config.shape === 'circular' ? outerRx : Math.max(12, config.lengthMm * 0.5);
  const outerCornerR = computeCornerRadius(config.shape, outerRx, outerRz, wallT + 1.5);
  const innerCornerR = Math.max(1.5, outerCornerR - wallT);

  // Inset the clipping contour slightly inward (0.18 mm < half a nozzle line) so every
  // compartment hole lies STRICTLY inside innerLoop for 100% bulletproof earcut triangulation
  const rimSeatInsetMm = 0.18;
  const basePoly: ClippedPolyVertex[] = topPerimeter.map((p) => ({
    x: p.x - p.nx * (wallT + rimSeatInsetMm),
    z: p.z - p.nz * (wallT + rimSeatInsetMm),
    divDirX: 0,
    divDirZ: 0,
  }));

  // Ensure positive signed area in (x, z) (CW from +Y) so winding matches our manifold math
  const baseStats = computePolygonAreaAndCentroid(basePoly);
  if (baseStats.signedArea < 0) {
    basePoly.reverse();
  }

  const distToOuterWall = (x: number, z: number): number => {
    if (
      config.shape === 'heart' ||
      config.shape === 'paw' ||
      config.shape === 'cloud' ||
      config.shape === 'arch' ||
      config.shape === 'crescent'
    ) {
      return pointToLoopDistance(x, z, basePoly);
    }
    return distanceToInnerBoundary(config.shape, innerHalfW, innerHalfL, innerCornerR, x, z);
  };

  const centerTopY = baseHeight - rimDropIn;
  const evaluateInteriorTopY = (x: number, z: number): number => {
    if (!config.variableHeightEnabled) {
      return centerTopY;
    }
    const distToWall = distToOuterWall(x, z);
    const rCenter = Math.hypot(x, z);
    const rFrac = rCenter + distToWall > 1e-4 ? rCenter / (rCenter + distToWall) : 0;
    if (rFrac < 1e-4) return centerTopY;

    const phiFromFront = wrapAngle2Pi(Math.atan2(-x / outerRx, z / outerRz));
    const sAligned = lookupSAlignedFromAngle(angleToSAligned, phiFromFront);
    const localRimH = evaluateRimHeight(sAligned, phiFromFront, baseHeight, config);
    const rimInnerY = localRimH - rimDropIn;
    return centerTopY + (rimInnerY - centerTopY) * (rFrac * rFrac);
  };

  // Gently curved top shoulder on straight/circular dividers ("levemente rectos con bordes levemente curvos")
  const divFilletMm = Math.min(0.85, effDivT * 0.32, Math.max(0.35, fdm.cavityDepth * 0.14));
  const filletSteps = 4;
  const bowlSteps = config.interior === 'concave' ? 12 : 4;

  // Prepare earcut input: outer ring = exact innerLoop vertices (bit-for-bit identical to rimRing!)
  const flatXZ: number[] = [];
  const verts3D: Array<[number, number, number]> = [];
  const holeIndices: number[] = [];

  for (let u = 0; u < innerLoop.length; u++) {
    const pt = innerLoop[u];
    flatXZ.push(pt.x, pt.z);
    verts3D.push([pt.x, pt.y, pt.z]);
  }

  interface CompartmentMeshData {
    cx: number;
    cz: number;
    minHalfSpan: number;
    ringVerts: ClippedPolyVertex[];
    holePts: Array<{ x: number; z: number }>;
    vTopY: Float64Array;
    vFlareX: Float64Array;
    vFlareZ: Float64Array;
    vHasFillet: Uint8Array;
    /** Optional per-vertex curved medial spine target for non-convex radial sectors (C-shapes / heart lobes) */
    spineTargets?: Array<{ x: number; z: number }>;
  }

  const compartments: CompartmentMeshData[] = [];

  const registerCompartmentPolygon = (
    rawPoly: ClippedPolyVertex[],
    isCircleCup = false,
    radialSectorMeta?: {
      theta0: number;
      theta1: number;
      rOuterCyl: number;
      angleToWallR: Float64Array;
      originX?: number;
    }
  ) => {
    if (rawPoly.length < 3) return;
    const stats = computePolygonAreaAndCentroid(rawPoly);
    if (Math.abs(stats.signedArea) < 28) return;

    const polyWork = isCircleCup ? rawPoly : filletSharpPolygonCorners(rawPoly, 1.25);
    const ringVerts = isCircleCup ? polyWork : resampleCompartmentPolygon(polyWork, 3.2);
    const M = ringVerts.length;
    const vTopY = new Float64Array(M);
    const vFlareX = new Float64Array(M);
    const vFlareZ = new Float64Array(M);
    const vHasFillet = new Uint8Array(M);
    const holePts: Array<{ x: number; z: number }> = new Array(M);

    for (let i = 0; i < M; i++) {
      const v = ringVerts[i];
      vTopY[i] = evaluateInteriorTopY(v.x, v.z);

      if (v.divDirX !== 0 || v.divDirZ !== 0) {
        const distWall = distToOuterWall(v.x, v.z);
        const fade = isCircleCup ? 1.0 : smoothstep(0.35, 2.5, distWall);
        if (fade > 1e-3) {
          vFlareX[i] = v.divDirX * divFilletMm * fade;
          vFlareZ[i] = v.divDirZ * divFilletMm * fade;
          vHasFillet[i] = 1;
        }
      }

      holePts[i] = { x: v.x + vFlareX[i], z: v.z + vFlareZ[i] };
    }

    const uniqueHoleBow = 0.014 + (compartments.length % 7) * 0.0014;
    applyMicroReflexBow(holePts, uniqueHoleBow, -1);

    holeIndices.push(verts3D.length);
    for (let i = 0; i < M; i++) {
      flatXZ.push(holePts[i].x, holePts[i].z);
      verts3D.push([holePts[i].x, vTopY[i], holePts[i].z]);
    }

    // Build curved polar medial spine for outer radial sectors (prevents self-intersection even on 180° C-shapes!)
    let spineTargets: Array<{ x: number; z: number }> | undefined;
    let effMinHalfSpan = stats.minHalfSpan;

    if (radialSectorMeta) {
      const { theta0, theta1, rOuterCyl, angleToWallR } = radialSectorMeta;
      const sectorSpan = theta1 - theta0;
      const angPad = Math.min(sectorSpan * 0.24, 0.26);
      const aMin = theta0 + angPad;
      const aMax = theta1 - angPad;
      spineTargets = new Array(M);
      let minChannelHalf = Infinity;

      const originX = radialSectorMeta.originX ?? 0;
      for (let i = 0; i < M; i++) {
        const v = ringVerts[i];
        let a = Math.atan2(v.x - originX, -v.z);
        // Unwrap a into [theta0 - 0.5, theta1 + 0.5]
        while (a < theta0 - 0.5) a += Math.PI * 2;
        while (a > theta1 + 0.5) a -= Math.PI * 2;
        const aClamped = Math.max(aMin, Math.min(aMax, a));
        const aNorm = ((aClamped % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const bin = Math.floor((aNorm / (Math.PI * 2)) * angleToWallR.length) % angleToWallR.length;
        const rWall = angleToWallR[bin];
        const rMid = (rOuterCyl + rWall) * 0.5;
        const chHalf = Math.max(3, (rWall - rOuterCyl) * 0.5);
        if (chHalf < minChannelHalf) minChannelHalf = chHalf;
        spineTargets[i] = {
          x: originX + rMid * Math.sin(aClamped),
          z: -rMid * Math.cos(aClamped),
        };
      }
      effMinHalfSpan = Number.isFinite(minChannelHalf) ? minChannelHalf : Math.max(5, stats.minHalfSpan);
    }

    compartments.push({
      cx: stats.cx,
      cz: stats.cz,
      minHalfSpan: Math.max(3, effMinHalfSpan),
      ringVerts,
      holePts,
      vTopY,
      vFlareX,
      vFlareZ,
      vHasFillet,
      spineTargets,
    });
  };

  if (isRadial) {
    // RADIAL LAYOUT: 1 central circular cylinder + N radial outer compartments
    const rInnerCyl = fdm.effCenterCircleDia * 0.5;
    const rOuterCyl = rInnerCyl + effDivT;
    const spokeCount = fdm.effRadialSpokes;
    const rotRad = (((config.radialRotationDeg ?? 0) % 360) * Math.PI) / 180;
    const radCx =
      config.shape === 'crescent'
        ? getNormalizedCrescentData().bellyCenterXNorm * outerRx
        : 0;

    // Precompute 360-bin polar wall radius table around (radCx, 0) for smooth medial spine calculation
    const BINS = 360;
    const angleToWallR = new Float64Array(BINS);
    for (let b = 0; b < BINS; b++) {
      const th = (b / BINS) * Math.PI * 2;
      const hit = intersectOffsetRayWithLoop(radCx, 0, Math.sin(th), -Math.cos(th), basePoly);
      angleToWallR[b] = hit ? hit.dist : Math.min(innerHalfW, innerHalfL);
    }

    // Hole 0: Central circular compartment (36 smooth segments, CW from +Y)
    const N_CYL = 36;
    const centerPoly: ClippedPolyVertex[] = [];
    for (let i = 0; i < N_CYL; i++) {
      const th = (i / N_CYL) * Math.PI * 2;
      const dx = Math.sin(th);
      const dz = -Math.cos(th);
      centerPoly.push({
        x: radCx + rInnerCyl * dx,
        z: rInnerCyl * dz,
        divDirX: dx,
        divDirZ: dz,
      });
    }
    registerCompartmentPolygon(centerPoly, true);

    // Outer radial sectors (k = 0 .. spokeCount - 1)
    // On 'paw', 5 spokes align cleanly to the 5 concave paw valleys (4 toes + wide lower palm);
    // 6 spokes also split the lower palm at the 180° bottom dimple.
    const L = basePoly.length;
    const tCyl = Math.sqrt(Math.max(1, rOuterCyl * rOuterCyl - halfDivT * halfDivT));
    const paw5Deg = [0, 50, 103.6, 256.4, 310];
    const paw6Deg = [0, 50, 103.6, 180, 256.4, 310];
    const spokeAnglesRad: number[] =
      config.shape === 'paw' && spokeCount === 5
        ? paw5Deg.map((d) => rotRad + (d * Math.PI) / 180)
        : config.shape === 'paw' && spokeCount === 6
        ? paw6Deg.map((d) => rotRad + (d * Math.PI) / 180)
        : Array.from({ length: spokeCount }, (_, idx) => rotRad + (idx * Math.PI * 2) / spokeCount);

    for (let k = 0; k < spokeCount; k++) {
      const theta0 = spokeAnglesRad[k];
      const theta1 =
        k + 1 < spokeCount ? spokeAnglesRad[k + 1] : spokeAnglesRad[0] + Math.PI * 2;

      // Spoke 0 ray & inward normal into sector
      const d0x = Math.sin(theta0);
      const d0z = -Math.cos(theta0);
      const n0x = Math.cos(theta0);
      const n0z = Math.sin(theta0);

      // Spoke 1 ray & inward normal into sector
      const d1x = Math.sin(theta1);
      const d1z = -Math.cos(theta1);
      const n1x = -Math.cos(theta1);
      const n1z = -Math.sin(theta1);

      const hit0 = intersectOffsetRayWithLoop(
        radCx + halfDivT * n0x,
        halfDivT * n0z,
        d0x,
        d0z,
        basePoly
      );
      const hit1 = intersectOffsetRayWithLoop(
        radCx + halfDivT * n1x,
        halfDivT * n1z,
        d1x,
        d1z,
        basePoly
      );
      if (!hit0 || !hit1) continue;

      const ax0 = radCx + halfDivT * n0x + tCyl * d0x;
      const az0 = halfDivT * n0z + tCyl * d0z;
      const ax1 = radCx + halfDivT * n1x + tCyl * d1x;
      const az1 = halfDivT * n1z + tCyl * d1z;

      const sectorPoly: ClippedPolyVertex[] = [];
      const pushUnique = (v: ClippedPolyVertex) => {
        const prev = sectorPoly[sectorPoly.length - 1];
        if (!prev || Math.hypot(v.x - prev.x, v.z - prev.z) > 0.05) {
          sectorPoly.push(v);
        }
      };

      // 1. Spoke 0: inner circle -> outer wall (outward divider normal = -n0)
      pushUnique({ x: ax0, z: az0, divDirX: -n0x, divDirZ: -n0z });
      pushUnique({ x: hit0.x, z: hit0.z, divDirX: 0, divDirZ: 0 });

      // 2. Outer tray contour arc advancing CW from hit0.segIdx to hit1.segIdx
      if (!(hit0.segIdx === hit1.segIdx && hit1.segT >= hit0.segT)) {
        let cur = (hit0.segIdx + 1) % L;
        let safety = 0;
        while (safety++ < L + 2) {
          pushUnique({ x: basePoly[cur].x, z: basePoly[cur].z, divDirX: 0, divDirZ: 0 });
          if (cur === hit1.segIdx) break;
          cur = (cur + 1) % L;
        }
      }
      pushUnique({ x: hit1.x, z: hit1.z, divDirX: 0, divDirZ: 0 });

      // 3. Spoke 1: outer wall -> inner circle (outward divider normal = -n1)
      pushUnique({ x: ax1, z: az1, divDirX: -n1x, divDirZ: -n1z });

      // 4. Inner circular arc along rOuterCyl from A1 back to A0 (outward divider normal = toward center)
      let angA0 = Math.atan2(ax0 - radCx, -az0);
      let angA1 = Math.atan2(ax1 - radCx, -az1);
      while (angA1 < angA0) angA1 += Math.PI * 2;
      const arcSpan = angA1 - angA0;
      const arcSteps = Math.max(6, Math.ceil((arcSpan * rOuterCyl) / 3.0));
      for (let s = 1; s < arcSteps; s++) {
        const a = angA1 - (arcSpan * s) / arcSteps;
        const cxPt = radCx + rOuterCyl * Math.sin(a);
        const czPt = -rOuterCyl * Math.cos(a);
        pushUnique({
          x: cxPt,
          z: czPt,
          divDirX: -Math.sin(a),
          divDirZ: Math.cos(a),
        });
      }

      if (
        sectorPoly.length > 2 &&
        Math.hypot(
          sectorPoly[0].x - sectorPoly[sectorPoly.length - 1].x,
          sectorPoly[0].z - sectorPoly[sectorPoly.length - 1].z
        ) < 0.05
      ) {
        sectorPoly.pop();
      }

      registerCompartmentPolygon(sectorPoly, false, {
        theta0,
        theta1,
        rOuterCyl,
        angleToWallR,
        originX: radCx,
      });
    }
  } else {
    // GRID LAYOUT: X × Z rectangular divider grid (with optional off-center & T-layouts ONLY when divX <= 2 && divZ <= 2)
    const isFlexible2x2 = divX <= 2 && divZ <= 2 && (divX === 2 || divZ === 2);
    const MIN_FLEX_CELL_MM = 14.0;

    const xDivCenters: number[] = [];
    const crescentMaxX =
      config.shape === 'crescent'
        ? getNormalizedCrescentData().innerBiteXNorm * outerRx - wallT - 8
        : Infinity;
    if (isFlexible2x2 && divX === 2) {
      const splitX = Math.max(0.22, Math.min(0.78, config.gridSplitX ?? 0.5));
      const rawX = -innerHalfW + innerW * splitX;
      const maxCurvedX =
        config.shape === 'rectangular'
          ? innerHalfW
          : config.shape === 'capsule' || config.shape === 'arch'
          ? innerHalfW * 0.72
          : innerHalfW * 0.56;
      const limitX = Math.max(0, Math.min(maxCurvedX, innerHalfW - MIN_FLEX_CELL_MM - halfDivT));
      const xMinSafe = -limitX;
      const xMaxSafe = Math.min(limitX, crescentMaxX);
      xDivCenters.push(Math.max(xMinSafe, Math.min(xMaxSafe, rawX)));
    } else {
      const effXSpanMax = Math.min(innerHalfW, crescentMaxX + MIN_FLEX_CELL_MM);
      const effXSpanW = Math.max(24, effXSpanMax - -innerHalfW);
      for (let i = 1; i < divX; i++) {
        xDivCenters.push(-innerHalfW + (effXSpanW * i) / divX);
      }
    }

    const zDivCenters: number[] = [];
    if (isFlexible2x2 && divZ === 2) {
      const splitZ = Math.max(0.22, Math.min(0.78, config.gridSplitZ ?? 0.5));
      const rawZ = -innerHalfL + innerL * splitZ;
      const maxCurvedZ = config.shape === 'rectangular' ? innerHalfL : innerHalfL * 0.56;
      const limitZ = Math.max(0, Math.min(maxCurvedZ, innerHalfL - MIN_FLEX_CELL_MM - halfDivT));
      let zPos = Math.max(-limitZ, Math.min(limitZ, rawZ));
      if (config.shape === 'heart' || config.shape === 'paw') {
        const cleftHit = intersectOffsetRayWithLoop(0, 0, 0, -1, basePoly);
        const safetyMargin = config.shape === 'paw' ? 14 : 10;
        const minSafeZ = cleftHit ? -cleftHit.dist + safetyMargin : -innerHalfL * 0.35;
        zPos = Math.max(minSafeZ, Math.min(limitZ, zPos));
      }
      zDivCenters.push(zPos);
    } else {
      for (let j = 1; j < divZ; j++) {
        let zPos = -innerHalfL + (innerL * j) / divZ;
        // On heart/paw shapes, keep horizontal dividers safely below the top concave valleys so cells stay connected
        if (config.shape === 'heart' || config.shape === 'paw') {
          const cleftHit = intersectOffsetRayWithLoop(0, 0, 0, -1, basePoly);
          const safetyMargin = config.shape === 'paw' ? 14 : 10;
          const minSafeZ = cleftHit ? -cleftHit.dist + safetyMargin : -innerHalfL * 0.35;
          zPos = Math.max(minSafeZ, zPos);
        }
        zDivCenters.push(zPos);
      }
    }

    const clipAndRegisterCell = (
      xMin: number | null,
      xMax: number | null,
      zMin: number | null,
      zMax: number | null
    ) => {
      let poly: ClippedPolyVertex[] = basePoly;
      if (xMin !== null) poly = clipConvexPolygonByHalfPlane(poly, 1, 0, xMin, -1, 0);
      if (xMax !== null) poly = clipConvexPolygonByHalfPlane(poly, -1, 0, -xMax, 1, 0);
      if (zMin !== null) poly = clipConvexPolygonByHalfPlane(poly, 0, 1, zMin, 0, -1);
      if (zMax !== null) poly = clipConvexPolygonByHalfPlane(poly, 0, -1, -zMax, 0, 1);
      if (poly.length < 3) return;
      const stats = computePolygonAreaAndCentroid(poly);
      if (Math.abs(stats.signedArea) < 28 || stats.minHalfSpan < 2.2) return;
      registerCompartmentPolygon(poly, false);
    };

    const layout2x2 = config.grid2x2Layout || 'cross';
    if (divX === 2 && divZ === 2 && layout2x2 !== 'cross') {
      const xCut = xDivCenters[0];
      const zCut = zDivCenters[0];
      if (layout2x2 === 'left-full') {
        clipAndRegisterCell(null, xCut - halfDivT, null, null);
        clipAndRegisterCell(xCut + halfDivT, null, null, zCut - halfDivT);
        clipAndRegisterCell(xCut + halfDivT, null, zCut + halfDivT, null);
      } else if (layout2x2 === 'right-full') {
        clipAndRegisterCell(xCut + halfDivT, null, null, null);
        clipAndRegisterCell(null, xCut - halfDivT, null, zCut - halfDivT);
        clipAndRegisterCell(null, xCut - halfDivT, zCut + halfDivT, null);
      } else if (layout2x2 === 'top-full') {
        clipAndRegisterCell(null, null, null, zCut - halfDivT);
        clipAndRegisterCell(null, xCut - halfDivT, zCut + halfDivT, null);
        clipAndRegisterCell(xCut + halfDivT, null, zCut + halfDivT, null);
      } else {
        // 'bottom-full'
        clipAndRegisterCell(null, null, zCut + halfDivT, null);
        clipAndRegisterCell(null, xCut - halfDivT, null, zCut - halfDivT);
        clipAndRegisterCell(xCut + halfDivT, null, null, zCut - halfDivT);
      }
    } else {
      for (let ix = 0; ix < divX; ix++) {
        for (let iz = 0; iz < divZ; iz++) {
          clipAndRegisterCell(
            ix > 0 ? xDivCenters[ix - 1] + halfDivT : null,
            ix < divX - 1 ? xDivCenters[ix] - halfDivT : null,
            iz > 0 ? zDivCenters[iz - 1] + halfDivT : null,
            iz < divZ - 1 ? zDivCenters[iz] - halfDivT : null
          );
        }
      }
    }
  }

  // 1. Direct Euler-exact earcut triangulation (0 dropped vertices, 0 T-junctions, 0 deg tris!)
  const deckTris = earcut(flatXZ, holeIndices.length > 0 ? holeIndices : undefined, 2);
  let totalSignedArea = 0;
  for (let t = 0; t < deckTris.length; t += 3) {
    const a = verts3D[deckTris[t]];
    const b = verts3D[deckTris[t + 1]];
    const c = verts3D[deckTris[t + 2]];
    totalSignedArea += (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
  }
  const flipWinding = totalSignedArea < 0;

  for (let t = 0; t < deckTris.length; t += 3) {
    const a = verts3D[deckTris[t]];
    const b = verts3D[deckTris[t + 1]];
    const c = verts3D[deckTris[t + 2]];
    if (!flipWinding) {
      pushTri(trayPositions, a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    } else {
      pushTri(trayPositions, a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2]);
    }
  }

  // 2. Build each compartment's smooth concave/straight cavity + curved divider top shoulders
  for (const comp of compartments) {
    const { cx, cz, minHalfSpan, ringVerts, holePts, vTopY, vHasFillet, spineTargets } = comp;
    const M = ringVerts.length;
    const ringX: number[][] = [];
    const ringY: number[][] = [];
    const ringZ: number[][] = [];

    const useEarcutFloor = Boolean(spineTargets);
    const targetX = (i: number) => (spineTargets ? spineTargets[i].x : cx);
    const targetZ = (i: number) => (spineTargets ? spineTargets[i].z : cz);

    if (!useEarcutFloor) {
      // Ring 0: single center floor point (convex cells & central circle)
      ringX.push(new Array(M).fill(cx));
      ringY.push(new Array(M).fill(baseT));
      ringZ.push(new Array(M).fill(cz));
    }

    if (config.interior === 'concave') {
      const maxBowlRise = Math.max(12.0, minHalfSpan * 1.15);
      const minRFrac = useEarcutFloor ? 0.16 : 0.0;

      if (useEarcutFloor) {
        // Innermost flat floor ring hugging the curved medial spine (closed cleanly via earcut below!)
        const floorLoop = new Array<{ x: number; z: number }>(M);
        for (let i = 0; i < M; i++) {
          const tx = targetX(i);
          const tz = targetZ(i);
          floorLoop[i] = {
            x: tx + (ringVerts[i].x - tx) * minRFrac,
            z: tz + (ringVerts[i].z - tz) * minRFrac,
          };
        }
        applyMicroReflexBow(floorLoop, 0.01, 1);
        ringX.push(floorLoop.map((p) => p.x));
        ringY.push(new Array(M).fill(baseT));
        ringZ.push(floorLoop.map((p) => p.z));
      }

      for (let k = 1; k <= bowlSteps; k++) {
        const t = k / bowlSteps;
        const rx = new Array<number>(M);
        const ry = new Array<number>(M);
        const rz = new Array<number>(M);

        for (let i = 0; i < M; i++) {
          const v = ringVerts[i];
          const tx = targetX(i);
          const tz = targetZ(i);
          const shoulderBaseY = Math.max(baseT + 1.5, vTopY[i] - divFilletMm);
          const availRise = Math.max(1.0, shoulderBaseY - baseT);
          const scoopRise = Math.min(availRise, maxBowlRise);
          const straightRise = availRise - scoopRise;

          if (straightRise <= 0.1) {
            const angle = t * (Math.PI * 0.5);
            const rFrac = minRFrac + (1 - minRFrac) * Math.sin(angle);
            rx[i] = tx + (v.x - tx) * rFrac;
            rz[i] = tz + (v.z - tz) * rFrac;
            ry[i] = baseT + availRise * (1 - Math.cos(angle));
          } else {
            const split = 0.75;
            if (t <= split) {
              const angle = (t / split) * (Math.PI * 0.5);
              const rFrac = minRFrac + (1 - minRFrac) * Math.sin(angle);
              rx[i] = tx + (v.x - tx) * rFrac;
              rz[i] = tz + (v.z - tz) * rFrac;
              ry[i] = baseT + scoopRise * (1 - Math.cos(angle));
            } else {
              const fUp = (t - split) / (1 - split);
              rx[i] = v.x;
              rz[i] = v.z;
              ry[i] = baseT + scoopRise + straightRise * fUp;
            }
          }
        }
        ringX.push(rx);
        ringY.push(ry);
        ringZ.push(rz);
      }
    } else {
      // Straight interior with gentle FDM-friendly bottom corner fillet
      const botFillet = Math.min(1.4, minHalfSpan * 0.25, Math.max(0.4, fdm.cavityDepth * 0.12));
      const innerFlatFrac = Math.max(0.3, 1 - botFillet / Math.max(botFillet + 1, minHalfSpan));

      const floorLoop = new Array<{ x: number; z: number }>(M);
      for (let i = 0; i < M; i++) {
        const tx = targetX(i);
        const tz = targetZ(i);
        floorLoop[i] = {
          x: tx + (ringVerts[i].x - tx) * innerFlatFrac,
          z: tz + (ringVerts[i].z - tz) * innerFlatFrac,
        };
      }
      if (useEarcutFloor) {
        applyMicroReflexBow(floorLoop, 0.01, 1);
      }
      ringX.push(floorLoop.map((p) => p.x));
      ringY.push(new Array(M).fill(baseT));
      ringZ.push(floorLoop.map((p) => p.z));

      for (let k = 1; k <= 3; k++) {
        const a = (k / 3) * (Math.PI * 0.5);
        const frac = innerFlatFrac + (1 - innerFlatFrac) * Math.sin(a);
        const dy = botFillet * (1 - Math.cos(a));
        const rx = new Array<number>(M);
        const ry = new Array<number>(M);
        const rz = new Array<number>(M);
        for (let i = 0; i < M; i++) {
          const tx = targetX(i);
          const tz = targetZ(i);
          rx[i] = tx + (ringVerts[i].x - tx) * frac;
          rz[i] = tz + (ringVerts[i].z - tz) * frac;
          ry[i] = baseT + dy;
        }
        ringX.push(rx);
        ringY.push(ry);
        ringZ.push(rz);
      }

      const rxTop = new Array<number>(M);
      const ryTop = new Array<number>(M);
      const rzTop = new Array<number>(M);
      for (let i = 0; i < M; i++) {
        const v = ringVerts[i];
        rxTop[i] = v.x;
        rzTop[i] = v.z;
        ryTop[i] = Math.max(baseT + botFillet + 0.4, vTopY[i] - divFilletMm);
      }
      ringX.push(rxTop);
      ringY.push(ryTop);
      ringZ.push(rzTop);
    }

    // Smooth curved divider top shoulder band terminating BIT-FOR-BIT on exact earcut hole vertices!
    const shoulderStartY = ringY[ringY.length - 1];
    for (let f = 1; f <= filletSteps; f++) {
      const a = (f / filletSteps) * (Math.PI * 0.5);
      const outFrac = f === filletSteps ? 1.0 : 1 - Math.cos(a);
      const upFrac = f === filletSteps ? 1.0 : Math.sin(a);
      const rx = new Array<number>(M);
      const ry = new Array<number>(M);
      const rz = new Array<number>(M);

      for (let i = 0; i < M; i++) {
        const v = ringVerts[i];
        const y0 = shoulderStartY[i];
        const y1 = vTopY[i];
        if (f === filletSteps) {
          rx[i] = holePts[i].x;
          rz[i] = holePts[i].z;
          ry[i] = y1;
        } else if (vHasFillet[i]) {
          rx[i] = v.x + (holePts[i].x - v.x) * outFrac;
          rz[i] = v.z + (holePts[i].z - v.z) * outFrac;
          ry[i] = y0 + (y1 - y0) * upFrac;
        } else {
          const frac = f / filletSteps;
          rx[i] = v.x + (holePts[i].x - v.x) * frac;
          rz[i] = v.z + (holePts[i].z - v.z) * frac;
          ry[i] = y0 + (y1 - y0) * frac;
        }
      }
      ringX.push(rx);
      ringY.push(ry);
      ringZ.push(rz);
    }

    const totalRings = ringX.length;

    if (useEarcutFloor) {
      // Triangulate non-convex sector floor ring[0] at y = baseT using earcut (exact upward +Y normal, 0 open edges!)
      const floorCoords: number[] = [];
      for (let i = 0; i < M; i++) {
        floorCoords.push(ringX[0][i], ringZ[0][i]);
      }
      const fTris = earcut(floorCoords, undefined, 2);
      let fArea = 0;
      for (let t = 0; t < fTris.length; t += 3) {
        const ia = fTris[t], ib = fTris[t + 1], ic = fTris[t + 2];
        fArea +=
          (ringZ[0][ib] - ringZ[0][ia]) * (ringX[0][ic] - ringX[0][ia]) -
          (ringX[0][ib] - ringX[0][ia]) * (ringZ[0][ic] - ringZ[0][ia]);
      }
      const fFlip = fArea < 0;
      for (let t = 0; t < fTris.length; t += 3) {
        const ia = fTris[t], ib = fTris[t + 1], ic = fTris[t + 2];
        if (!fFlip) {
          pushTri(
            trayPositions,
            ringX[0][ia], baseT, ringZ[0][ia],
            ringX[0][ib], baseT, ringZ[0][ib],
            ringX[0][ic], baseT, ringZ[0][ic]
          );
        } else {
          pushTri(
            trayPositions,
            ringX[0][ia], baseT, ringZ[0][ia],
            ringX[0][ic], baseT, ringZ[0][ic],
            ringX[0][ib], baseT, ringZ[0][ib]
          );
        }
      }

      for (let r = 0; r < totalRings - 1; r++) {
        for (let i = 0; i < M; i++) {
          const iNext = (i + 1) % M;
          pushQuad(
            trayPositions,
            ringX[r][i], ringY[r][i], ringZ[r][i],
            ringX[r][iNext], ringY[r][iNext], ringZ[r][iNext],
            ringX[r + 1][iNext], ringY[r + 1][iNext], ringZ[r + 1][iNext],
            ringX[r + 1][i], ringY[r + 1][i], ringZ[r + 1][i]
          );
        }
      }
    } else {
      // Center floor fan (upward +Y normal)
      for (let i = 0; i < M; i++) {
        const iNext = (i + 1) % M;
        pushTri(
          trayPositions,
          cx, baseT, cz,
          ringX[1][iNext], ringY[1][iNext], ringZ[1][iNext],
          ringX[1][i], ringY[1][i], ringZ[1][i]
        );
      }

      // Concentric bowl + shoulder rings (inward/upward normal, top edge iNext -> i cancels earcut hole edge i -> iNext!)
      for (let r = 1; r < totalRings - 1; r++) {
        for (let i = 0; i < M; i++) {
          const iNext = (i + 1) % M;
          pushQuad(
            trayPositions,
            ringX[r][i], ringY[r][i], ringZ[r][i],
            ringX[r][iNext], ringY[r][iNext], ringZ[r][iNext],
            ringX[r + 1][iNext], ringY[r + 1][iNext], ringZ[r + 1][iNext],
            ringX[r + 1][i], ringY[r + 1][i], ringZ[r + 1][i]
          );
        }
      }
    }
  }

  return Math.max(1, compartments.length);
}

function buildIndexedCreasedGeometry(
  srcGeo: THREE.BufferGeometry,
  creaseAngleDeg = 42
): THREE.BufferGeometry {
  const nonIdx = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo;
  const posAttr = nonIdx.attributes.position;
  const cornerCount = posAttr.count;
  const triCount = Math.floor(cornerCount / 3);

  const faceNormals = new Float32Array(triCount * 3);
  const ax = new THREE.Vector3();
  const bx = new THREE.Vector3();
  const cx = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const fn = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    ax.fromBufferAttribute(posAttr, i0);
    bx.fromBufferAttribute(posAttr, i0 + 1);
    cx.fromBufferAttribute(posAttr, i0 + 2);
    ab.subVectors(bx, ax);
    ac.subVectors(cx, ax);
    fn.crossVectors(ab, ac);
    const len = fn.length();
    if (len > 1e-10) fn.divideScalar(len);
    else fn.set(0, 1, 0);
    faceNormals[i0] = fn.x;
    faceNormals[i0 + 1] = fn.y;
    faceNormals[i0 + 2] = fn.z;
  }

  const SCALE = 200;
  const OFFSET = 65536;
  const SHIFT1 = 131072;
  const SHIFT2 = 17179869184;

  const buckets = new Map<number, number[]>();
  for (let c = 0; c < cornerCount; c++) {
    const qx = Math.max(0, Math.min(131071, Math.round(posAttr.getX(c) * SCALE) + OFFSET));
    const qy = Math.max(0, Math.min(131071, Math.round(posAttr.getY(c) * SCALE) + OFFSET));
    const qz = Math.max(0, Math.min(131071, Math.round(posAttr.getZ(c) * SCALE) + OFFSET));
    const key = qx * SHIFT2 + qy * SHIFT1 + qz;
    let list = buckets.get(key);
    if (!list) {
      list = [c];
      buckets.set(key, list);
    } else {
      list.push(c);
    }
  }

  const cosThreshold = Math.cos(THREE.MathUtils.degToRad(creaseAngleDeg));
  const outPositions: number[] = [];
  const outIndices = new Uint32Array(cornerCount);
  let nextVertIdx = 0;

  for (const corners of buckets.values()) {
    const clusters: Array<{ nx: number; ny: number; nz: number; vertIdx: number }> = [];
    for (let i = 0; i < corners.length; i++) {
      const c = corners[i];
      const t = Math.floor(c / 3) * 3;
      const nx = faceNormals[t];
      const ny = faceNormals[t + 1];
      const nz = faceNormals[t + 2];

      let matchedVert = -1;
      for (let k = 0; k < clusters.length; k++) {
        const cl = clusters[k];
        if (nx * cl.nx + ny * cl.ny + nz * cl.nz >= cosThreshold) {
          matchedVert = cl.vertIdx;
          break;
        }
      }

      if (matchedVert === -1) {
        matchedVert = nextVertIdx++;
        outPositions.push(posAttr.getX(c), posAttr.getY(c), posAttr.getZ(c));
        clusters.push({ nx, ny, nz, vertIdx: matchedVert });
      }
      outIndices[c] = matchedVert;
    }
  }

  if (nonIdx !== srcGeo) {
    nonIdx.dispose();
  }

  const outGeo = new THREE.BufferGeometry();
  outGeo.setAttribute('position', new THREE.Float32BufferAttribute(outPositions, 3));
  outGeo.setIndex(new THREE.BufferAttribute(outIndices, 1));
  outGeo.computeVertexNormals();
  return outGeo;
}

function buildWatertightTrayAndCavity(
  rawConfig: TrayConfig,
  nozzleDiameterMm: number,
  maxBedSizeMm: number
): {
  trayGeo: THREE.BufferGeometry;
  effConfig: TrayConfig;
  cornerRadiusMm: number;
  angleToSAligned: Float64Array;
  fdm: ResolvedFdmTrayParams;
  compartmentCount: number;
  topPerimeter: PerimeterPoint[];
  hasDividers: boolean;
  sampleAtS: (sNorm: number) => PerimeterPoint;
  totalPerimeterMm: number;
  cols: number;
  vReps: number;
  baseOuterWallH: number;
  rimHeights: Float64Array;
} {
  const isTextPattern = rawConfig.pattern === 'text';
  const approxWallT = Math.max(2.4, Math.min(12, rawConfig.wallThicknessMm));
  const approxBaseHeight = Math.max(14, Math.min(120, rawConfig.heightMm));
  const approxBaseT = Math.max(2.4, Math.min(14, Math.min(rawConfig.bottomThicknessMm, approxBaseHeight - 6)));
  const approxRim = buildRimProfileSpec(
    rawConfig.rimProfile || 'rounded',
    approxWallT,
    Math.max(6, approxBaseHeight - approxBaseT),
    rawConfig.rimRoundness ?? 0.85
  );
  const tightCornerR = Math.max(3.8, approxWallT + 0.8);

  const autoSize = isTextPattern
    ? computeAutoSizedDimensionsForText(
        rawConfig,
        approxBaseHeight,
        approxRim.rimDropOut,
        tightCornerR,
        maxBedSizeMm
      )
    : {
        effectiveWidthMm: rawConfig.widthMm,
        effectiveLengthMm: rawConfig.lengthMm,
        warnings: [],
      };

  const config: TrayConfig = isTextPattern
    ? {
        ...rawConfig,
        shape: 'rectangular',
        widthMm: autoSize.effectiveWidthMm,
        lengthMm: autoSize.effectiveLengthMm,
      }
    : rawConfig;

  const approxMaxRimHeight = config.variableHeightEnabled
    ? approxBaseHeight + Math.max(2, Math.min(35, config.rimAmplitudeMm))
    : approxBaseHeight;
  const safePillarTiltDeg = Math.max(-34, Math.min(34, config.pillarTiltDeg ?? 0));

  const probe = sampleShapePerimeter(
    config.shape,
    config.widthMm,
    config.lengthMm,
    128,
    isTextPattern ? tightCornerR : approxWallT + 1.5,
    isTextPattern
  );

  const probeRes = resolvePatternMeshResolution(
    config.pattern,
    config.patternDensity,
    approxMaxRimHeight,
    probe.totalPerimeterMm,
    safePillarTiltDeg
  );

  const fdm = resolveFdmSafeTrayParams(
    config,
    nozzleDiameterMm,
    probe.totalPerimeterMm,
    probeRes.cols,
    probe.points,
    maxBedSizeMm
  );
  if (autoSize.warnings.length > 0) {
    fdm.fdmReport.warnings.unshift(...autoSize.warnings);
  }

  const {
    wallT,
    baseT,
    baseHeight,
    rimDropOut,
    rimDropIn,
    rimSamples,
    effPatternDepth,
    effMeltSpreadMm,
    effPuffyCloudDepthMm,
  } = fdm;
  const hasDividers = config.divisionStyle === 'radial' || fdm.effDivX * fdm.effDivZ > 1;
  const cornerRadiusMm = computeCornerRadius(
    config.shape,
    config.widthMm * 0.5,
    (config.shape === 'circular' ? config.widthMm : config.lengthMm) * 0.5,
    isTextPattern ? Math.max(3.8, wallT + 0.8) : wallT + 1.5,
    isTextPattern
  );
  const maxRimHeight = config.variableHeightEnabled
    ? baseHeight + Math.max(2, Math.min(35, config.rimAmplitudeMm))
    : baseHeight;

  const { U, V, cols, vReps } = resolvePatternMeshResolution(
    config.pattern,
    config.patternDensity,
    maxRimHeight,
    probe.totalPerimeterMm,
    safePillarTiltDeg
  );

  const isPillars = config.pattern === 'pillars';
  const isMelt = config.pattern === 'melt';
  const isPuffyCloud = config.pattern === 'puffy-cloud';
  const isQuilted = config.pattern === 'quilted';
  // For advected S-curve pillars, sample a dense 1024-pt table so curved corners stay silky smooth
  const {
    points: perimeter,
    totalPerimeterMm,
    angleToSAligned,
    sampleAtS,
  } = sampleShapePerimeter(
    config.shape,
    config.widthMm,
    config.lengthMm,
    isPillars && Math.abs(safePillarTiltDeg) > 0.25 ? Math.max(U, 720) : U,
    isTextPattern ? Math.max(3.8, wallT + 0.8) : wallT + 1.5,
    isTextPattern
  );

  const baseOuterWallH = Math.max(4, baseHeight - rimDropOut);
  const shiftAmpMm =
    isPillars && Math.abs(safePillarTiltDeg) > 0.25
      ? ((2 * Math.max(8, baseOuterWallH)) / Math.PI) *
        Math.tan((safePillarTiltDeg * Math.PI) / 180)
      : 0;
  const topShiftS = shiftAmpMm / Math.max(1, totalPerimeterMm);

  // Top perimeter frame at v = 1 (aligned with the top of every cylinder, including advected S-curve!)
  const topPerimeter: PerimeterPoint[] = new Array(U);
  for (let u = 0; u < U; u++) {
    topPerimeter[u] =
      isPillars && Math.abs(topShiftS) > 1e-6
        ? sampleAtS(u / U + topShiftS)
        : perimeter.length === U
        ? perimeter[u]
        : sampleAtS(u / U);
  }

  const rimHeights = new Float64Array(U);
  for (let u = 0; u < U; u++) {
    const p = topPerimeter[u];
    rimHeights[u] = evaluateRimHeight(p.sAligned, p.phiFromFront, baseHeight, config);
  }

  const innerContour = topPerimeter.map((p) => ({
    x: p.x - p.nx * wallT,
    z: p.z - p.nz * wallT,
  }));
  if (hasDividers) {
    // 14 µm inward reflex bow on straight outer rim edges so earcut retains 100% of vertices in Float32
    applyMicroReflexBow(innerContour, 0.014, 1);
  }

  const trayPositions: number[] = [];

  const outerGridX: number[][] = [];
  const outerGridY: number[][] = [];
  const outerGridZ: number[][] = [];

  const segsPerPillar = Math.max(2, Math.round(U / Math.max(1, cols)));
  const pillarTopArchs = isPillars ? new Float64Array(U) : null;
  const pillarCleftDips = isPillars ? new Float64Array(U) : null;
  const meltSafeCaps = isMelt
    ? computeSafeOutwardLimits(topPerimeter, effMeltSpreadMm)
    : isPuffyCloud
    ? computeSafeOutwardLimits(topPerimeter, effPuffyCloudDepthMm)
    : null;
  const meltSeedRad = ((config.meltSeedDeg ?? 18) * Math.PI) / 180;
  const meltHeightRatio = Math.max(0.35, Math.min(0.95, config.meltHeightRatio ?? 0.8));

  for (let u = 0; u < U; u++) {
    const sBase = u / U;
    const H_u = rimHeights[u];
    let outerWallTopH = Math.max(4, H_u - rimDropOut);
    let fixedPillarArch = 0;

    if (isPillars && pillarTopArchs && pillarCleftDips) {
      const sub = u % segsPerPillar;
      const uLocal = (2 * sub) / segsPerPillar - 1;
      fixedPillarArch = evaluatePillarArchFromLocal(uLocal);
      const cleftDipMm = Math.min(effPatternDepth * 0.48, Math.max(0.8, (H_u - baseT) * 0.16));
      pillarTopArchs[u] = fixedPillarArch;
      pillarCleftDips[u] = cleftDipMm;
      outerWallTopH = Math.max(4, H_u - rimDropOut - cleftDipMm * (1 - fixedPillarArch));
    }

    const puffyOffsets =
      isPuffyCloud && meltSafeCaps
        ? buildPuffyCloudColumnOffsets(
            topPerimeter[u].sAligned,
            outerWallTopH,
            V,
            cols,
            effPuffyCloudDepthMm,
            meltSafeCaps[u]
          )
        : null;

    const colX: number[] = [];
    const colY: number[] = [];
    const colZ: number[] = [];

    for (let vIdx = 0; vIdx <= V; vIdx++) {
      const vRaw = vIdx / V;
      const v = isMelt ? Math.pow(vRaw, 1.55) : vRaw;

      if (isPillars) {
        // Mesh-aligned S-curve advection: column u glides smoothly along the perimeter so
        // every cylinder cleft and peak follows ONE continuous mesh edge (ZERO diagonal sawtooth!)
        const deltaS =
          Math.abs(topShiftS) > 1e-6 ? topShiftS * 0.5 * (1 - Math.cos(Math.PI * v)) : 0;
        const pAtV =
          vIdx === V
            ? topPerimeter[u]
            : Math.abs(deltaS) > 1e-7 || perimeter.length !== U
            ? sampleAtS(sBase + deltaS)
            : perimeter[u];
        const radialOffsetMm = fixedPillarArch * effPatternDepth;
        colX.push(pAtV.x + pAtV.nx * radialOffsetMm);
        colZ.push(pAtV.z + pAtV.nz * radialOffsetMm);
        colY.push(v * outerWallTopH);
      } else if (isMelt && meltSafeCaps) {
        const p = topPerimeter[u];
        const yVal = v * outerWallTopH;
        const radialOffsetMm = evaluateMeltOffsetMm(
          p.s,
          yVal,
          outerWallTopH,
          cols,
          effMeltSpreadMm,
          meltHeightRatio,
          meltSeedRad,
          meltSafeCaps[u]
        );
        colX.push(p.x + p.nx * radialOffsetMm);
        colZ.push(p.z + p.nz * radialOffsetMm);
        colY.push(yVal);
      } else if (isPuffyCloud && puffyOffsets) {
        const p = topPerimeter[u];
        const radialOffsetMm = puffyOffsets[vIdx];
        colX.push(p.x + p.nx * radialOffsetMm);
        colZ.push(p.z + p.nz * radialOffsetMm);
        colY.push(v * outerWallTopH);
      } else if (isQuilted) {
        const p = topPerimeter[u];
        const yVal = v * outerWallTopH;
        const radialOffsetMm = evaluateQuiltedOffsetMm(
          p.s,
          yVal,
          baseOuterWallH,
          outerWallTopH,
          cols,
          vReps,
          effPatternDepth,
          config.quiltStyle || 'diamond',
          config.quiltAccent || 'none'
        );
        colX.push(p.x + p.nx * radialOffsetMm);
        colZ.push(p.z + p.nz * radialOffsetMm);
        colY.push(yVal);
      } else {
        const p = topPerimeter[u];
        const radialOffsetMm = evaluateOuterPatternOffset(
          config.pattern,
          p.s,
          v,
          cols,
          vReps,
          effPatternDepth,
          baseOuterWallH,
          outerWallTopH,
          totalPerimeterMm
        );

        colX.push(p.x + p.nx * radialOffsetMm);
        colZ.push(p.z + p.nz * radialOffsetMm);
        colY.push(v * outerWallTopH);
      }
    }
    outerGridX.push(colX);
    outerGridY.push(colY);
    outerGridZ.push(colZ);
  }

  // 1. Outer patterned side wall (outward normal), stopping cleanly at H_u - rimDropOut
  for (let u = 0; u < U; u++) {
    const uNext = (u + 1) % U;
    for (let vIdx = 0; vIdx < V; vIdx++) {
      pushQuad(
        trayPositions,
        outerGridX[u][vIdx], outerGridY[u][vIdx], outerGridZ[u][vIdx],
        outerGridX[u][vIdx + 1], outerGridY[u][vIdx + 1], outerGridZ[u][vIdx + 1],
        outerGridX[uNext][vIdx + 1], outerGridY[uNext][vIdx + 1], outerGridZ[uNext][vIdx + 1],
        outerGridX[uNext][vIdx], outerGridY[uNext][vIdx], outerGridZ[uNext][vIdx]
      );
    }
  }

  // 2. Bottom solid cap at Y = 0 (downward normal -Y)
  if (isMelt || config.shape === 'crescent') {
    // Use earcut for non-star-shaped footprints (melted puddles & deep concave crescent moons)
    const bottomCoords = new Array<number>(U * 2);
    for (let u = 0; u < U; u++) {
      bottomCoords[u * 2] = outerGridX[u][0];
      bottomCoords[u * 2 + 1] = outerGridZ[u][0];
    }
    const bottomTris = earcut(bottomCoords);
    for (let t = 0; t < bottomTris.length; t += 3) {
      const i0 = bottomTris[t];
      const i1 = bottomTris[t + 1];
      const i2 = bottomTris[t + 2];
      const ax = outerGridX[i0][0];
      const az = outerGridZ[i0][0];
      const bx = outerGridX[i1][0];
      const bz = outerGridZ[i1][0];
      const cx = outerGridX[i2][0];
      const cz = outerGridZ[i2][0];
      // Enforce downward (-Y) normal: crossY = (bz - az)*(cx - ax) - (bx - ax)*(cz - az) < 0
      const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      if (crossY <= 0) {
        pushTri(trayPositions, ax, 0, az, bx, 0, bz, cx, 0, cz);
      } else {
        pushTri(trayPositions, ax, 0, az, cx, 0, cz, bx, 0, bz);
      }
    }
  } else {
    for (let u = 0; u < U; u++) {
      const uNext = (u + 1) % U;
      pushTri(
        trayPositions,
        0, 0, 0,
        outerGridX[u][0], 0, outerGridZ[u][0],
        outerGridX[uNext][0], 0, outerGridZ[uNext][0]
      );
    }
  }

  // 3. Smooth high-resolution parametric top rim seamlessly linking outer wall -> crown -> inner cavity
  const rimCount = rimSamples.length;
  const rimRingX: number[][] = [];
  const rimRingY: number[][] = [];
  const rimRingZ: number[][] = [];

  for (let r = 0; r < rimCount; r++) {
    const sample = rimSamples[r];
    const rx: number[] = [];
    const ry: number[] = [];
    const rz: number[] = [];
    const scallopDecay = Math.pow(Math.max(0, 1 - sample.tRadial), 1.35);
    const pillowSine = Math.sin(sample.tRadial * Math.PI);
    for (let u = 0; u < U; u++) {
      const H_u = rimHeights[u];
      const ox = outerGridX[u][V];
      const oz = outerGridZ[u][V];
      const ix = innerContour[u].x;
      const iz = innerContour[u].z;
      let yVal = H_u + sample.yOffsetMm;
      if (isPillars && pillarTopArchs && pillarCleftDips) {
        const topArch = pillarTopArchs[u];
        const cleftDip = pillarCleftDips[u];
        const pillowLift = pillowSine * Math.min(0.65, effPatternDepth * 0.22) * topArch;
        yVal = yVal - cleftDip * (1 - topArch) * scallopDecay + pillowLift;
      }
      rx.push(ox + (ix - ox) * sample.tRadial);
      ry.push(yVal);
      rz.push(oz + (iz - oz) * sample.tRadial);
    }
    rimRingX.push(rx);
    rimRingY.push(ry);
    rimRingZ.push(rz);
  }

  for (let u = 0; u < U; u++) {
    const uNext = (u + 1) % U;
    for (let r = 0; r < rimCount - 1; r++) {
      pushQuad(
        trayPositions,
        rimRingX[r][u], rimRingY[r][u], rimRingZ[r][u],
        rimRingX[r + 1][u], rimRingY[r + 1][u], rimRingZ[r + 1][u],
        rimRingX[r + 1][uNext], rimRingY[r + 1][uNext], rimRingZ[r + 1][uNext],
        rimRingX[r][uNext], rimRingY[r][uNext], rimRingZ[r][uNext]
      );
    }
  }

  // 4. Inner cavity (100% ZERO-CSG watertight: either direct earcut divided interior OR single-piece cavity)
  let compartmentCount = 1;

  if (hasDividers) {
    const innerLoop = new Array<{ x: number; y: number; z: number }>(U);
    const lastRimIdx = rimCount - 1;
    for (let u = 0; u < U; u++) {
      innerLoop[u] = {
        x: rimRingX[lastRimIdx][u],
        y: rimRingY[lastRimIdx][u],
        z: rimRingZ[lastRimIdx][u],
      };
    }
    compartmentCount = appendZeroCsgDividedInterior(
      trayPositions,
      config,
      fdm,
      innerLoop,
      topPerimeter,
      angleToSAligned
    );
  } else {
    const cavRingsX: number[][] = [];
    const cavRingsY: number[][] = [];
    const cavRingsZ: number[][] = [];
    const lastRimIdx = rimCount - 1;
    const useCrescentSpine = config.shape === 'crescent';

    let spineTargets: Array<{ x: number; z: number }> | null = null;
    if (useCrescentSpine) {
      const cRx = Math.max(12, config.widthMm * 0.5);
      const cRz = Math.max(12, config.lengthMm * 0.5);
      const spineWorld = getNormalizedCrescentData().spineNorm.map((s) => ({
        x: s.x * cRx,
        z: s.z * cRz,
      }));
      spineTargets = innerContour.map((c) => closestPointOnPolyline(c.x, c.z, spineWorld));
    }

    const lerpTargetX = (u: number, frac: number) =>
      spineTargets
        ? spineTargets[u].x + (innerContour[u].x - spineTargets[u].x) * frac
        : innerContour[u].x * frac;
    const lerpTargetZ = (u: number, frac: number) =>
      spineTargets
        ? spineTargets[u].z + (innerContour[u].z - spineTargets[u].z) * frac
        : innerContour[u].z * frac;

    if (config.interior === 'straight') {
      const innerHalfMin =
        Math.min(
          config.widthMm,
          config.shape === 'circular' ? config.widthMm : config.lengthMm
        ) *
          0.5 -
        wallT;
      const botFillet = Math.min(1.6, Math.max(0.5, fdm.cavityDepth * 0.12), Math.max(0.5, innerHalfMin * 0.25));
      const flatFrac = Math.max(0.25, 1 - botFillet / Math.max(botFillet + 1, innerHalfMin));

      if (!useCrescentSpine) {
        cavRingsX.push(new Array(U).fill(0));
        cavRingsY.push(new Array(U).fill(baseT));
        cavRingsZ.push(new Array(U).fill(0));
      }

      const floorLoop = innerContour.map((_, u) => ({
        x: lerpTargetX(u, flatFrac),
        z: lerpTargetZ(u, flatFrac),
      }));
      if (useCrescentSpine) applyMicroReflexBow(floorLoop, 0.012, 1);
      cavRingsX.push(floorLoop.map((p) => p.x));
      cavRingsY.push(new Array(U).fill(baseT));
      cavRingsZ.push(floorLoop.map((p) => p.z));

      for (let s = 1; s <= 3; s++) {
        const a = (s / 3) * (Math.PI * 0.5);
        const frac = flatFrac + (1 - flatFrac) * Math.sin(a);
        const yVal = baseT + botFillet * (1 - Math.cos(a));
        cavRingsX.push(innerContour.map((_, u) => lerpTargetX(u, frac)));
        cavRingsY.push(new Array(U).fill(yVal));
        cavRingsZ.push(innerContour.map((_, u) => lerpTargetZ(u, frac)));
      }

      cavRingsX.push(rimRingX[lastRimIdx].slice());
      cavRingsY.push(rimRingY[lastRimIdx].slice());
      cavRingsZ.push(rimRingZ[lastRimIdx].slice());
    } else {
      // Single-piece concave bowl: C1 tangent-continuous with the curved top rim (14 smooth rings)
      const K = 14;
      const innerHalfMin =
        Math.min(
          config.widthMm,
          config.shape === 'circular' ? config.widthMm : config.lengthMm
        ) *
          0.5 -
        wallT;
      const maxBowlRise = Math.max(14, innerHalfMin * (useCrescentSpine ? 0.65 : 1.15));
      const minRFrac = useCrescentSpine ? 0.16 : 0.0;

      for (let k = 0; k <= K; k++) {
        const t = k / K;
        const angle = t * (Math.PI * 0.5);
        const rFrac = k === K ? 1.0 : minRFrac + (1 - minRFrac) * Math.sin(angle);
        const yFrac = k === K ? 1.0 : 1 - Math.cos(angle);
        const ringX: number[] = [];
        const ringY: number[] = [];
        const ringZ: number[] = [];

        for (let u = 0; u < U; u++) {
          const rimInnerY = rimRingY[lastRimIdx][u];
          const availRise = Math.max(1, rimInnerY - baseT);
          const scoopRise = Math.min(availRise, maxBowlRise);
          ringX.push(k === K ? rimRingX[lastRimIdx][u] : lerpTargetX(u, rFrac));
          ringZ.push(k === K ? rimRingZ[lastRimIdx][u] : lerpTargetZ(u, rFrac));
          ringY.push(k === K && scoopRise >= availRise - 1e-6 ? rimInnerY : baseT + scoopRise * yFrac);
        }
        if (useCrescentSpine && k === 0) {
          const floorLoop = ringX.map((x, u) => ({ x, z: ringZ[u] }));
          applyMicroReflexBow(floorLoop, 0.012, 1);
          for (let u = 0; u < U; u++) {
            ringX[u] = floorLoop[u].x;
            ringZ[u] = floorLoop[u].z;
          }
        }
        cavRingsX.push(ringX);
        cavRingsY.push(ringY);
        cavRingsZ.push(ringZ);
      }

      let needsUpperRing = false;
      const lastY = cavRingsY[cavRingsY.length - 1];
      for (let u = 0; u < U; u++) {
        if (rimRingY[lastRimIdx][u] - lastY[u] > 0.05) {
          needsUpperRing = true;
          break;
        }
      }
      if (needsUpperRing) {
        cavRingsX.push(rimRingX[lastRimIdx].slice());
        cavRingsY.push(rimRingY[lastRimIdx].slice());
        cavRingsZ.push(rimRingZ[lastRimIdx].slice());
      }
    }

    const totalCavRings = cavRingsX.length;
    if (useCrescentSpine) {
      // Close innermost floor ring (k = 0) with earcut (+Y upward normal)
      const fCoords = new Array<number>(U * 2);
      for (let u = 0; u < U; u++) {
        fCoords[u * 2] = cavRingsX[0][u];
        fCoords[u * 2 + 1] = cavRingsZ[0][u];
      }
      const fTris = earcut(fCoords);
      for (let t = 0; t < fTris.length; t += 3) {
        const i0 = fTris[t];
        const i1 = fTris[t + 1];
        const i2 = fTris[t + 2];
        const ax = cavRingsX[0][i0], az = cavRingsZ[0][i0];
        const bx = cavRingsX[0][i1], bz = cavRingsZ[0][i1];
        const cx = cavRingsX[0][i2], cz = cavRingsZ[0][i2];
        const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
        if (crossY >= 0) {
          pushTri(trayPositions, ax, baseT, az, bx, baseT, bz, cx, baseT, cz);
        } else {
          pushTri(trayPositions, ax, baseT, az, cx, baseT, cz, bx, baseT, bz);
        }
      }
      for (let u = 0; u < U; u++) {
        const uNext = (u + 1) % U;
        for (let k = 0; k < totalCavRings - 1; k++) {
          pushQuad(
            trayPositions,
            cavRingsX[k][u], cavRingsY[k][u], cavRingsZ[k][u],
            cavRingsX[k][uNext], cavRingsY[k][uNext], cavRingsZ[k][uNext],
            cavRingsX[k + 1][uNext], cavRingsY[k + 1][uNext], cavRingsZ[k + 1][uNext],
            cavRingsX[k + 1][u], cavRingsY[k + 1][u], cavRingsZ[k + 1][u]
          );
        }
      }
    } else {
      for (let u = 0; u < U; u++) {
        const uNext = (u + 1) % U;
        pushTri(
          trayPositions,
          0, cavRingsY[0][0], 0,
          cavRingsX[1][uNext], cavRingsY[1][uNext], cavRingsZ[1][uNext],
          cavRingsX[1][u], cavRingsY[1][u], cavRingsZ[1][u]
        );
        for (let k = 1; k < totalCavRings - 1; k++) {
          pushQuad(
            trayPositions,
            cavRingsX[k][u], cavRingsY[k][u], cavRingsZ[k][u],
            cavRingsX[k][uNext], cavRingsY[k][uNext], cavRingsZ[k][uNext],
            cavRingsX[k + 1][uNext], cavRingsY[k + 1][uNext], cavRingsZ[k + 1][uNext],
            cavRingsX[k + 1][u], cavRingsY[k + 1][u], cavRingsZ[k + 1][u]
          );
        }
      }
    }
  }

  const trayGeo = new THREE.BufferGeometry();
  trayGeo.setAttribute('position', new THREE.Float32BufferAttribute(trayPositions, 3));
  trayGeo.computeVertexNormals();

  return {
    trayGeo,
    effConfig: config,
    cornerRadiusMm,
    angleToSAligned,
    fdm,
    compartmentCount,
    topPerimeter,
    hasDividers,
    sampleAtS,
    totalPerimeterMm,
    cols,
    vReps,
    baseOuterWallH,
    rimHeights,
  };
}

interface DovetailSpec {
  outerRx: number;
  outerRz: number;
  outerCornerR: number;
  bossHalfZ: number;
  xBossOuter: number;
  slotNeckTopY: number;
  slotTopY: number;
  bossTopY: number;
  femaleNeckHalfZ: number;
  femaleInnerHalfZ: number;
  femaleDepthX: number;
}

function computeDovetailSpec(
  config: TrayConfig,
  wallT: number,
  baseHeight: number,
  angleToSAligned: Float64Array
): DovetailSpec {
  const outerRx = Math.max(12, config.widthMm / 2);
  const outerRz = config.shape === 'circular' ? outerRx : Math.max(12, config.lengthMm / 2);
  const outerCornerR = computeCornerRadius(config.shape, outerRx, outerRz, wallT + 1.5);

  const bossHalfZ = Math.min(22.0, Math.max(17.5, outerRz * 0.52));
  const scaleZ = Math.min(1, (bossHalfZ - 3.5) / 14.0);

  let minRightRimH = baseHeight;
  if (config.variableHeightEnabled) {
    minRightRimH = Infinity;
    for (let k = -4; k <= 4; k++) {
      const zSample = (k / 4) * bossHalfZ;
      const xSample = Math.max(
        4,
        innerHalfSpanXAtZ(config.shape, outerRx, outerRz, outerCornerR, zSample)
      );
      const phi = wrapAngle2Pi(Math.atan2(-xSample / outerRx, zSample / outerRz));
      const sAl = lookupSAlignedFromAngle(angleToSAligned, phi);
      minRightRimH = Math.min(minRightRimH, evaluateRimHeight(sAl, phi, baseHeight, config));
    }
  }

  const slotNeckTopY = 6.0;
  const dovetailFlareH = Math.max(4.5, Math.min(6.0, minRightRimH - 10.5));
  const slotTopY = slotNeckTopY + dovetailFlareH;
  const bossTopY = Math.min(minRightRimH - 1.4, slotTopY + 3.4);
  const xBossOuter = outerRx + Math.max(6.2, config.patternDepthMm * 1.2 + 4.2);

  return {
    outerRx,
    outerRz,
    outerCornerR,
    bossHalfZ,
    xBossOuter,
    slotNeckTopY,
    slotTopY,
    bossTopY,
    femaleNeckHalfZ: 9.5 * scaleZ,
    femaleInnerHalfZ: 13.5 * scaleZ,
    femaleDepthX: 6.4,
  };
}

function toCleanBrush(geo: THREE.BufferGeometry): Brush {
  const cloned = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const attr of Object.keys(cloned.attributes)) {
    if (attr !== 'position' && attr !== 'normal') {
      cloned.deleteAttribute(attr);
    }
  }
  if (!cloned.attributes.normal) {
    cloned.computeVertexNormals();
  }
  const brush = new Brush(cloned);
  brush.updateMatrixWorld(true);
  return brush;
}

/**
 * Generates the integrated mounting boss + female blind dovetail slot on the
 * bottom face (Y = 0) and right flank (+X) of the tray, matching the male
 * dovetail tenon on the top face of the stand's 6 mm horizontal base arm, with
 * a closed top stop ("tope cerrado arriba") so the top rim stays clean.
 */
function applyTrayDovetailSocket(
  evaluator: Evaluator,
  trayBrush: Brush,
  config: TrayConfig,
  wallT: number,
  spec: DovetailSpec
): Brush {
  const {
    outerRx,
    outerRz,
    outerCornerR,
    bossHalfZ,
    xBossOuter,
    slotNeckTopY,
    slotTopY,
    bossTopY,
    femaleNeckHalfZ,
    femaleInnerHalfZ,
    femaleDepthX,
  } = spec;

  const zSteps = 16;
  const anchorDepth = Math.min(wallT * 0.45, 2.0);
  const flatHalfZ = Math.max(femaleInnerHalfZ + 1.5, bossHalfZ - 2.2);

  const buildBossRing = (y: number, rightPushIn: number): Array<{ x: number; z: number }> => {
    const ring: Array<{ x: number; z: number }> = [];
    const xRight = xBossOuter - rightPushIn;
    const zChamfer = Math.max(flatHalfZ, bossHalfZ - rightPushIn * 0.45);

    ring.push({ x: Math.max(outerRx - 0.5, xRight - 1.4), z: zChamfer });
    ring.push({ x: xRight, z: flatHalfZ });
    ring.push({ x: xRight, z: -flatHalfZ });
    ring.push({ x: Math.max(outerRx - 0.5, xRight - 1.4), z: -zChamfer });

    for (let i = 0; i <= zSteps; i++) {
      const z = -zChamfer + (2 * zChamfer * i) / zSteps;
      const xWall = innerHalfSpanXAtZ(config.shape, outerRx, outerRz, outerCornerR, z);
      ring.push({ x: Math.min(xRight - 1.2, xWall - anchorDepth), z });
    }
    return ring;
  };

  const bossLevels = [
    { y: 0.0, push: 0.0 },
    { y: slotTopY + 1.0, push: 0.0 },
    { y: bossTopY, push: Math.min(4.2, xBossOuter - outerRx + 0.4) },
  ];

  const rings = bossLevels.map((lvl) => buildBossRing(lvl.y, lvl.push));
  const U = rings[0].length;
  const bossPos: number[] = [];

  for (let v = 0; v < rings.length - 1; v++) {
    const y0 = bossLevels[v].y;
    const y1 = bossLevels[v + 1].y;
    for (let u = 0; u < U; u++) {
      const uNext = (u + 1) % U;
      pushQuad(
        bossPos,
        rings[v][u].x, y0, rings[v][u].z,
        rings[v][uNext].x, y0, rings[v][uNext].z,
        rings[v + 1][uNext].x, y1, rings[v + 1][uNext].z,
        rings[v + 1][u].x, y1, rings[v + 1][u].z
      );
    }
  }

  let c0x = 0;
  let c0z = 0;
  let cTopX = 0;
  let cTopZ = 0;
  for (let u = 0; u < U; u++) {
    c0x += rings[0][u].x;
    c0z += rings[0][u].z;
    cTopX += rings[rings.length - 1][u].x;
    cTopZ += rings[rings.length - 1][u].z;
  }
  c0x /= U;
  c0z /= U;
  cTopX /= U;
  cTopZ /= U;

  for (let u = 0; u < U; u++) {
    const uNext = (u + 1) % U;
    pushTri(
      bossPos,
      c0x, 0, c0z,
      rings[0][uNext].x, 0, rings[0][uNext].z,
      rings[0][u].x, 0, rings[0][u].z
    );
    pushTri(
      bossPos,
      cTopX, bossTopY, cTopZ,
      rings[rings.length - 1][u].x, bossTopY, rings[rings.length - 1][u].z,
      rings[rings.length - 1][uNext].x, bossTopY, rings[rings.length - 1][uNext].z
    );
  }

  const bossGeo = new THREE.BufferGeometry();
  bossGeo.setAttribute('position', new THREE.Float32BufferAttribute(bossPos, 3));
  bossGeo.computeVertexNormals();

  const bossBrush = toCleanBrush(bossGeo);
  bossGeo.dispose();

  const withBoss = evaluator.evaluate(trayBrush, bossBrush, ADDITION);
  trayBrush.geometry.dispose();
  bossBrush.geometry.dispose();

  // Female dovetail pocket cutter in ZY plane extruded along X:
  // open at Y=0 & +X, narrow neck (Y in [0, 6]), flared dovetail (Y in [6, slotTopY]), closed above slotTopY.
  const xStart = xBossOuter - femaleDepthX;
  const xEnd = xBossOuter + 2.2;
  const slotShape = new THREE.Shape();
  slotShape.moveTo(-femaleNeckHalfZ - 0.35, -0.8);
  slotShape.lineTo(femaleNeckHalfZ + 0.35, -0.8);
  slotShape.lineTo(femaleNeckHalfZ, slotNeckTopY);
  slotShape.lineTo(femaleInnerHalfZ, slotTopY);
  slotShape.lineTo(-femaleInnerHalfZ, slotTopY);
  slotShape.lineTo(-femaleNeckHalfZ, slotNeckTopY);
  slotShape.closePath();

  const slotCutterGeo = new THREE.ExtrudeGeometry(slotShape, {
    depth: xEnd - xStart,
    bevelEnabled: false,
    curveSegments: 2,
  });
  slotCutterGeo.rotateY(Math.PI / 2);
  slotCutterGeo.translate(xStart, 0, 0);

  const slotBrush = toCleanBrush(slotCutterGeo);
  slotCutterGeo.dispose();

  const carvedTray = evaluator.evaluate(withBoss, slotBrush, SUBTRACTION);
  withBoss.geometry.dispose();
  slotBrush.geometry.dispose();

  return carvedTray;
}

/**
 * Ensures strictly CCW 2D Shape from points so ExtrudeGeometry normals always face outward.
 */
function buildCCWShape(points: Array<[number, number]>): THREE.Shape {
  const vecs = points.map(([x, y]) => new THREE.Vector2(x, y));
  if (THREE.ShapeUtils.isClockWise(vecs)) {
    vecs.reverse();
  }
  return new THREE.Shape(vecs);
}

/**
 * Builds one lateral curved 'U' cradle wing (uniform 6 mm thickness) extruded/lofted
 * along X at the bottom front end of the ~62° inclined ramp.
 */
function buildLoftedUHookGeo(
  xStart: number,
  xEnd: number,
  scaleStart: number,
  scaleEnd: number,
  pOutEnd: [number, number],
  pInEnd: [number, number],
  theta: number
): THREE.BufferGeometry {
  const T = 6.0;
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const dirZ = cosT;
  const dirY = -sinT;
  const nZ = sinT;
  const nY = cosT;

  // Overlap 3.5 mm back into the 62° ramp for rock-solid CSG union
  const pOutBack: [number, number] = [pOutEnd[0] - 3.5 * dirZ, pOutEnd[1] - 3.5 * dirY];
  const pInBack: [number, number] = [pInEnd[0] - 3.5 * dirZ, pInEnd[1] - 3.5 * dirY];
  const pMidEnd: [number, number] = [
    (pOutEnd[0] + pInEnd[0]) * 0.5,
    (pOutEnd[1] + pInEnd[1]) * 0.5,
  ];

  // Inner cradle radius 6.5 mm -> outer radius 12.5 mm (uniform 6.0 mm wall)
  const rUIn = 6.5;
  const rUOut = rUIn + T;
  const cUZ = pOutEnd[0] + rUIn * nZ;
  const cUY = pOutEnd[1] + rUIn * nY;
  const aUStart = Math.atan2(-cosT, -sinT);
  const aUEnd = Math.PI / 2 - theta;
  const lipLen = 5.5;
  const uSegs = 12;
  const capSegs = 6;

  // Tangent direction at aUEnd (CCW) leans back cleanly to retain phone bezel
  const lipDirZ = -cosT;
  const lipDirY = sinT;
  const lipInEndZ = cUZ + rUIn * Math.cos(aUEnd) + lipLen * lipDirZ;
  const lipInEndY = cUY + rUIn * Math.sin(aUEnd) + lipLen * lipDirY;
  const lipOutEndZ = cUZ + rUOut * Math.cos(aUEnd) + lipLen * lipDirZ;
  const lipOutEndY = cUY + rUOut * Math.sin(aUEnd) + lipLen * lipDirY;
  const tipCZ = (lipInEndZ + lipOutEndZ) * 0.5;
  const tipCY = (lipInEndY + lipOutEndY) * 0.5;

  // Build full 100% U-hook ring & 0% ring mapped cleanly onto the rounded ramp tip cap (non-degenerate)
  const fullPts: Array<[number, number]> = [];
  const zeroPts: Array<[number, number]> = [];

  // 1. Anchor along outer ramp
  fullPts.push(pOutBack);
  zeroPts.push(pOutBack);

  // 2. Inner cradle U-arc (pOutEnd -> front lip inner face)
  for (let i = 0; i <= uSegs; i++) {
    const a = aUStart + (aUEnd - aUStart) * (i / uSegs);
    fullPts.push([cUZ + rUIn * Math.cos(a), cUY + rUIn * Math.sin(a)]);
    const frac = i / uSegs;
    const capAng = aUStart + Math.PI * 0.35 * frac;
    zeroPts.push([
      pMidEnd[0] + (T * 0.44) * Math.cos(capAng) - 0.35 * dirZ,
      pMidEnd[1] + (T * 0.44) * Math.sin(capAng) - 0.35 * dirY,
    ]);
  }

  // 3. Rounded lip tip cap (R = 3.0 mm)
  const aTipStart = aUEnd + Math.PI;
  for (let i = 1; i < capSegs; i++) {
    const a = aTipStart - (Math.PI * i) / capSegs;
    fullPts.push([tipCZ + (T * 0.5) * Math.cos(a), tipCY + (T * 0.5) * Math.sin(a)]);
    const frac = i / capSegs;
    const capAng = aUStart + Math.PI * (0.35 + 0.3 * frac);
    zeroPts.push([
      pMidEnd[0] + (T * 0.44) * Math.cos(capAng) - 0.35 * dirZ,
      pMidEnd[1] + (T * 0.44) * Math.sin(capAng) - 0.35 * dirY,
    ]);
  }

  // 4. Outer cradle U-arc returning to pInEnd
  for (let i = uSegs; i >= 0; i--) {
    const a = aUStart + (aUEnd - aUStart) * (i / uSegs);
    fullPts.push([cUZ + rUOut * Math.cos(a), cUY + rUOut * Math.sin(a)]);
    const frac = (uSegs - i) / uSegs;
    const capAng = aUStart + Math.PI * (0.65 + 0.35 * frac);
    zeroPts.push([
      pMidEnd[0] + (T * 0.44) * Math.cos(capAng) - 0.35 * dirZ,
      pMidEnd[1] + (T * 0.44) * Math.sin(capAng) - 0.35 * dirY,
    ]);
  }

  // 5. Anchor along inner ramp
  fullPts.push(pInBack);
  zeroPts.push(pInBack);

  const makeRing = (sc: number): Array<[number, number]> =>
    fullPts.map((fp, idx) => [
      zeroPts[idx][0] + (fp[0] - zeroPts[idx][0]) * sc,
      zeroPts[idx][1] + (fp[1] - zeroPts[idx][1]) * sc,
    ]);

  const r0 = makeRing(scaleStart);
  const r1 = makeRing(scaleEnd);
  const N = r0.length;
  const pos: number[] = [];

  for (let i = 0; i < N; i++) {
    const iNext = (i + 1) % N;
    pushQuad(
      pos,
      xStart, r0[i][1], r0[i][0],
      xStart, r0[iNext][1], r0[iNext][0],
      xEnd, r1[iNext][1], r1[iNext][0],
      xEnd, r1[i][1], r1[i][0]
    );
  }

  let c0z = 0;
  let c0y = 0;
  let c1z = 0;
  let c1y = 0;
  for (let i = 0; i < N; i++) {
    c0z += r0[i][0];
    c0y += r0[i][1];
    c1z += r1[i][0];
    c1y += r1[i][1];
  }
  c0z /= N;
  c0y /= N;
  c1z /= N;
  c1y /= N;

  for (let i = 0; i < N; i++) {
    const iNext = (i + 1) % N;
    pushTri(pos, xStart, c0y, c0z, xStart, r0[iNext][1], r0[iNext][0], xStart, r0[i][1], r0[i][0]);
    pushTri(pos, xEnd, c1y, c1z, xEnd, r1[i][1], r1[i][0], xEnd, r1[iNext][1], r1[iNext][0]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the independent Phone + Watch Support Module as a true open-underneath
 * 6 mm uniform-thickness C-ribbon with split 25 mm lateral U-hooks + 25 mm central
 * USB-C cable slot, left rounded watch tongue with 28 mm circular recess aligned
 * to the vertical rear column plane, and male dovetail tenon on top of the 6 mm
 * horizontal base arm — rotated 90° flat on Y = 0 for 0% support printing.
 */
function buildModularStandGeometry(
  config: TrayConfig,
  spec: DovetailSpec
): THREE.BufferGeometry {
  const tol = Math.max(0.1, Math.min(0.35, config.dovetailToleranceMm));
  const tiltDeg = Math.max(58, Math.min(70, config.phoneTiltDeg));
  const theta = (tiltDeg * Math.PI) / 180;
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);

  const phoneH = Math.max(90, Math.min(130, config.phoneTowerHeightMm));
  const watchH = Math.max(45, Math.min(64, config.watchTowerHeightMm));

  // Ribbon dimensions: 6 mm uniform wall, 36 mm watch tongue + 75 mm phone ribbon (25+25+25)
  const T = 6.0;
  const watchW = 36.0; // X in [0, 36]
  const phoneW = 75.0; // X in [36, 111] -> 25 left hook + 25 USB-C slot + 25 right hook
  const totalX = watchW + phoneW; // 111.0 mm

  const zBackOuter = -48.0;
  const zBackInner = zBackOuter + T; // -42.0
  const zBaseFront = 18.0;

  const rBotOut = 10.0;
  const rBotIn = rBotOut - T; // 4.0
  const botArcCZ = zBackOuter + rBotOut; // -38.0
  const botArcCY = rBotOut; // 10.0

  const rTopOut = 12.0; // smooth top bend R = 12 mm
  const rTopIn = rTopOut - T; // 6.0
  const topArcCZ = zBackOuter + rTopOut; // -36.0
  const topArcCY = phoneH - rTopOut;

  const dirZ = cosT;
  const dirY = -sinT;
  const nZ = sinT;
  const nY = cosT;

  const pOutTop: [number, number] = [topArcCZ + rTopOut * nZ, topArcCY + rTopOut * nY];
  const pInTop: [number, number] = [topArcCZ + rTopIn * nZ, topArcCY + rTopIn * nY];

  const yRampEnd = 18.0; // leaves 12 mm open clearance above Y=6 base arm
  const tRamp = Math.max(12.0, (pOutTop[1] - yRampEnd) / sinT);
  const pOutEnd: [number, number] = [pOutTop[0] + tRamp * dirZ, pOutTop[1] + tRamp * dirY];
  const pInEnd: [number, number] = [pOutEnd[0] - T * nZ, pOutEnd[1] - T * nY];
  const pMidEnd: [number, number] = [
    (pOutEnd[0] + pInEnd[0]) * 0.5,
    (pOutEnd[1] + pInEnd[1]) * 0.5,
  ];

  // 1. Open-underneath 6 mm C-ribbon profile for phone (X in [36, 111])
  const cPts: Array<[number, number]> = [];
  const arcSegs = 12;

  // Inner horizontal base -> inner lower 90° arc -> inner vertical rear column
  cPts.push([zBaseFront, T]);
  for (let i = 0; i <= arcSegs; i++) {
    const a = -Math.PI / 2 - (Math.PI / 2) * (i / arcSegs);
    cPts.push([botArcCZ + rBotIn * Math.cos(a), botArcCY + rBotIn * Math.sin(a)]);
  }
  cPts.push([zBackInner, topArcCY]);

  // Inner top curve (R = 6 mm) -> inner 62° ramp
  const aTopRamp = Math.PI / 2 - theta;
  for (let i = 1; i <= arcSegs; i++) {
    const a = Math.PI - (Math.PI - aTopRamp) * (i / arcSegs);
    cPts.push([topArcCZ + rTopIn * Math.cos(a), topArcCY + rTopIn * Math.sin(a)]);
  }
  cPts.push(pInEnd);

  // Semicircular ramp end cap (R = 3 mm)
  const aCapStart = Math.atan2(-cosT, -sinT);
  for (let i = 1; i < 8; i++) {
    const a = aCapStart + Math.PI * (i / 8);
    cPts.push([pMidEnd[0] + (T * 0.5) * Math.cos(a), pMidEnd[1] + (T * 0.5) * Math.sin(a)]);
  }
  cPts.push(pOutEnd);

  // Outer 62° ramp -> outer top curve (R = 12 mm)
  cPts.push(pOutTop);
  for (let i = 1; i <= arcSegs; i++) {
    const a = aTopRamp + (Math.PI - aTopRamp) * (i / arcSegs);
    cPts.push([topArcCZ + rTopOut * Math.cos(a), topArcCY + rTopOut * Math.sin(a)]);
  }

  // Outer vertical rear column -> outer lower 90° arc -> outer horizontal base
  cPts.push([zBackOuter, botArcCY]);
  for (let i = 1; i <= arcSegs; i++) {
    const a = -Math.PI + (Math.PI / 2) * (i / arcSegs);
    cPts.push([botArcCZ + rBotOut * Math.cos(a), botArcCY + rBotOut * Math.sin(a)]);
  }
  cPts.push([zBaseFront, 0.0]);

  // Front rounded cap of horizontal base arm (R = 3 mm)
  for (let i = 1; i < 8; i++) {
    const a = -Math.PI / 2 + Math.PI * (i / 8);
    cPts.push([zBaseFront + (T * 0.5) * Math.cos(a), (T * 0.5) + (T * 0.5) * Math.sin(a)]);
  }

  const phoneCShape = buildCCWShape(cPts);
  const phoneGeo = new THREE.ExtrudeGeometry(phoneCShape, {
    depth: phoneW,
    bevelEnabled: false,
    curveSegments: 8,
  });
  phoneGeo.rotateY(-Math.PI / 2);
  phoneGeo.translate(totalX, 0, 0); // X in [36, 111]

  // 2. Two lateral curved 'U' cradle hooks (25 mm each) + 25 mm open central USB-C slot ([61, 86])
  const leftHookFlat = buildLoftedUHookGeo(36.0, 46.0, 1.0, 1.0, pOutEnd, pInEnd, theta);
  const leftHookRamp = buildLoftedUHookGeo(46.0, 61.0, 1.0, 0.0, pOutEnd, pInEnd, theta);
  const rightHookRamp = buildLoftedUHookGeo(86.0, 101.0, 0.0, 1.0, pOutEnd, pInEnd, theta);
  const rightHookFlat = buildLoftedUHookGeo(101.0, totalX, 1.0, 1.0, pOutEnd, pInEnd, theta);

  // 3. Watch zone lower base + 90° bend (X in [0, 36.5], identical ZY lower footprint)
  const watchBasePts: Array<[number, number]> = [];
  watchBasePts.push([zBaseFront, T]);
  for (let i = 0; i <= arcSegs; i++) {
    const a = -Math.PI / 2 - (Math.PI / 2) * (i / arcSegs);
    watchBasePts.push([botArcCZ + rBotIn * Math.cos(a), botArcCY + rBotIn * Math.sin(a)]);
  }
  watchBasePts.push([zBackInner, 14.0]);
  watchBasePts.push([zBackOuter, 14.0]);
  watchBasePts.push([zBackOuter, botArcCY]);
  for (let i = 1; i <= arcSegs; i++) {
    const a = -Math.PI + (Math.PI / 2) * (i / arcSegs);
    watchBasePts.push([botArcCZ + rBotOut * Math.cos(a), botArcCY + rBotOut * Math.sin(a)]);
  }
  watchBasePts.push([zBaseFront, 0.0]);
  for (let i = 1; i < 8; i++) {
    const a = -Math.PI / 2 + Math.PI * (i / 8);
    watchBasePts.push([zBaseFront + (T * 0.5) * Math.cos(a), (T * 0.5) + (T * 0.5) * Math.sin(a)]);
  }
  const watchBaseShape = buildCCWShape(watchBasePts);
  const watchBaseGeo = new THREE.ExtrudeGeometry(watchBaseShape, {
    depth: watchW + 0.5,
    bevelEnabled: false,
    curveSegments: 8,
  });
  watchBaseGeo.rotateY(-Math.PI / 2);
  watchBaseGeo.translate(watchW + 0.5, 0, 0); // X in [0, 36.5]

  // 4. Rounded vertical watch tongue on left side of vertical rear column (6 mm thick in Z,
  //    strictly aligned flush to Z in [zBackOuter, zBackInner]) with Ø 28 mm circular recess
  const wR = watchW * 0.5; // 18.0 mm
  const wCenterY = Math.max(26.0, watchH - wR);
  const wCenterX = wR; // 18.0 mm
  const tonguePts: Array<[number, number]> = [
    [0.0, 9.0],
    [watchW + 0.5, 9.0],
    [watchW + 0.5, wCenterY],
    [watchW, wCenterY],
  ];
  const wArcSegs = 20;
  for (let i = 1; i < wArcSegs; i++) {
    const a = (i / wArcSegs) * Math.PI;
    tonguePts.push([wCenterX + wR * Math.cos(a), wCenterY + wR * Math.sin(a)]);
  }
  tonguePts.push([0.0, wCenterY]);

  const watchTongueShape = buildCCWShape(tonguePts);
  const watchTongueGeo = new THREE.ExtrudeGeometry(watchTongueShape, {
    depth: T,
    bevelEnabled: false,
    curveSegments: 12,
  });
  watchTongueGeo.translate(0, 0, zBackOuter); // Z in [zBackOuter, zBackInner]

  // Ø 28.0 mm circular watch charger recess cutter on +Z face (2.2 mm deep + 0.6 mm front chamfer)
  const pocketR = 14.0;
  const pocketDepth = 2.2;
  const pocketGeo = new THREE.CylinderGeometry(pocketR, pocketR, pocketDepth + 0.8, 36);
  pocketGeo.rotateX(Math.PI / 2);
  pocketGeo.translate(wCenterX, wCenterY, zBackInner - pocketDepth * 0.5 + 0.4);

  const chamferGeo = new THREE.CylinderGeometry(pocketR + 0.7, pocketR, 0.7, 36);
  chamferGeo.rotateX(Math.PI / 2);
  chamferGeo.translate(wCenterX, wCenterY, zBackInner - 0.15);

  // 5. Male dovetail tenon on the top face (Y = 6..slotTopY) of the horizontal base arm
  //    with 45° self-supporting shoulder in X in [0, 6] so printing flat requires 0% supports
  const maleNeckHalfZ = Math.max(4.0, spec.femaleNeckHalfZ - 1.15 * tol);
  const maleInnerHalfZ = Math.max(5.5, spec.femaleInnerHalfZ - 1.15 * tol);
  const maleDepthX = Math.max(3.0, spec.femaleDepthX - tol);
  const maleTopY = Math.max(9.5, spec.slotTopY - tol);
  const zDovetailCenter = -12.0;

  const dovetailProfilePts: Array<[number, number]> = [
    [zDovetailCenter - maleNeckHalfZ, 0.0],
    [zDovetailCenter + maleNeckHalfZ, 0.0],
    [zDovetailCenter + maleNeckHalfZ, T],
    [zDovetailCenter + maleInnerHalfZ, maleTopY],
    [zDovetailCenter - maleInnerHalfZ, maleTopY],
    [zDovetailCenter - maleNeckHalfZ, T],
  ];
  const tenonShape = buildCCWShape(dovetailProfilePts);
  const tenonGeo = new THREE.ExtrudeGeometry(tenonShape, {
    depth: maleDepthX + 0.5,
    bevelEnabled: false,
    curveSegments: 2,
  });
  tenonGeo.rotateY(-Math.PI / 2);
  tenonGeo.translate(0.5, 0, 0); // X in [-maleDepthX, +0.5]

  // 45° self-supporting transition ramp (X from -0.2 to +rampLenX) from full tenon down to Y = 6.0
  const rampZeroRing: Array<[number, number]> = [
    [zDovetailCenter - maleNeckHalfZ, 0.0],
    [zDovetailCenter + maleNeckHalfZ, 0.0],
    [zDovetailCenter + maleNeckHalfZ, T - 0.12],
    [zDovetailCenter + maleNeckHalfZ - 0.15, T],
    [zDovetailCenter - maleNeckHalfZ + 0.15, T],
    [zDovetailCenter - maleNeckHalfZ, T - 0.12],
  ];
  const rampStartX = -0.2;
  const rampLenX = Math.max(5.0, maleTopY - T);
  const rampPos: number[] = [];
  const RN = dovetailProfilePts.length;
  for (let i = 0; i < RN; i++) {
    const iNext = (i + 1) % RN;
    pushQuad(
      rampPos,
      rampStartX, dovetailProfilePts[iNext][1], dovetailProfilePts[iNext][0],
      rampStartX, dovetailProfilePts[i][1], dovetailProfilePts[i][0],
      rampLenX, rampZeroRing[i][1], rampZeroRing[i][0],
      rampLenX, rampZeroRing[iNext][1], rampZeroRing[iNext][0]
    );
  }
  const c0Z = zDovetailCenter;
  const c0Y = maleTopY * 0.5;
  const c1Y = T * 0.5;
  for (let i = 0; i < RN; i++) {
    const iNext = (i + 1) % RN;
    pushTri(rampPos, rampStartX, c0Y, c0Z, rampStartX, dovetailProfilePts[i][1], dovetailProfilePts[i][0], rampStartX, dovetailProfilePts[iNext][1], dovetailProfilePts[iNext][0]);
    pushTri(rampPos, rampLenX, c1Y, c0Z, rampLenX, rampZeroRing[iNext][1], rampZeroRing[iNext][0], rampLenX, rampZeroRing[i][1], rampZeroRing[i][0]);
  }
  const rampGeo = new THREE.BufferGeometry();
  rampGeo.setAttribute('position', new THREE.Float32BufferAttribute(rampPos, 3));
  rampGeo.computeVertexNormals();

  // Union structural solid parts & carve watch charger Ø 28 mm pocket via BVH CSG
  const evaluator = new Evaluator();
  evaluator.attributes = ['position', 'normal'];
  evaluator.useGroups = false;
  evaluator.consolidateMaterials = true;

  const partGeos = [
    phoneGeo,
    leftHookFlat,
    leftHookRamp,
    rightHookRamp,
    rightHookFlat,
    watchBaseGeo,
    watchTongueGeo,
    tenonGeo,
    rampGeo,
  ];

  let standBrush = toCleanBrush(partGeos[0]);
  partGeos[0].dispose();
  for (let i = 1; i < partGeos.length; i++) {
    const nextBrush = toCleanBrush(partGeos[i]);
    partGeos[i].dispose();
    const merged = evaluator.evaluate(standBrush, nextBrush, ADDITION);
    standBrush.geometry.dispose();
    nextBrush.geometry.dispose();
    standBrush = merged;
  }

  const pocketBrush = toCleanBrush(pocketGeo);
  const chamferBrush = toCleanBrush(chamferGeo);
  pocketGeo.dispose();
  chamferGeo.dispose();

  const cutterBrush = evaluator.evaluate(pocketBrush, chamferBrush, ADDITION);
  pocketBrush.geometry.dispose();
  chamferBrush.geometry.dispose();

  const carvedStandBrush = evaluator.evaluate(standBrush, cutterBrush, SUBTRACTION);
  standBrush.geometry.dispose();
  cutterBrush.geometry.dispose();

  const rawStand = carvedStandBrush.geometry;
  const creasedStand = buildIndexedCreasedGeometry(rawStand, 42);
  rawStand.dispose();

  // Rotate 90° onto flat lateral side (X = 111 -> Y = 0) for 0% support printing
  creasedStand.rotateZ(-Math.PI / 2);
  creasedStand.computeBoundingBox();
  const box = creasedStand.boundingBox!;
  const cx = (box.min.x + box.max.x) / 2;
  const cz = (box.min.z + box.max.z) / 2;
  creasedStand.translate(-cx, -box.min.y, -cz);
  creasedStand.computeBoundingBox();
  creasedStand.computeBoundingSphere();
  creasedStand.computeVertexNormals();

  return creasedStand;
}

function mergeCleanGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g.clone()));
  let totalVerts = 0;
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const g of nonIndexed) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute;
    positions.set(pos.array as Float32Array, offset * 3);
    normals.set(norm.array as Float32Array, offset * 3);
    offset += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

export function buildParametricTray(
  config: TrayConfig,
  nozzleDiameterMm = 0.4,
  maxBedSizeMm = 330
): TrayBuildResult {
  const {
    trayGeo,
    effConfig,
    cornerRadiusMm,
    angleToSAligned,
    fdm,
    compartmentCount,
    topPerimeter,
    hasDividers,
    sampleAtS,
    totalPerimeterMm,
    cols,
    vReps,
    baseOuterWallH,
    rimHeights,
  } = buildWatertightTrayAndCavity(config, nozzleDiameterMm, maxBedSizeMm);

  const { wallT, baseHeight, cavityDepth, rimDropOut, rimDropIn, effPatternDepth } = fdm;

  let rawTrayGeo: THREE.BufferGeometry = trayGeo;
  const dovetailSpec = effConfig.modularStandEnabled
    ? computeDovetailSpec(effConfig, wallT, baseHeight, angleToSAligned)
    : null;

  // CSG is now ONLY used when the modular dovetail stand socket is enabled
  if (effConfig.modularStandEnabled && dovetailSpec) {
    const evaluator = new Evaluator();
    evaluator.attributes = ['position', 'normal'];
    evaluator.useGroups = false;
    evaluator.consolidateMaterials = true;

    const currentBrush = toCleanBrush(trayGeo);
    trayGeo.dispose();

    const carved = applyTrayDovetailSocket(evaluator, currentBrush, effConfig, wallT, dovetailSpec);
    rawTrayGeo = carved.geometry;
  }

  let finalTrayGeo = buildIndexedCreasedGeometry(rawTrayGeo, 42);
  rawTrayGeo.dispose();

  // Solid manifold embedded 3D relief text (0 CSG, 0 open edges, AMS/CFS multicolor-ready)
  if (effConfig.pattern === 'text') {
    const { geometries: letterGeos, warnings: textWarnings } = buildEmbeddedReliefTextGeometries({
      config: effConfig,
      effectiveWidthMm: effConfig.widthMm,
      effectiveLengthMm: effConfig.lengthMm,
      baseHeight,
      wallT,
      rimDropOut,
      cornerRadiusMm,
      nozzleDiameterMm,
    });
    if (textWarnings.length > 0) {
      fdm.fdmReport.warnings.push(...textWarnings);
    }
    if (letterGeos.length > 0) {
      const creasedLetters = letterGeos.map((lg) => {
        const c = buildIndexedCreasedGeometry(lg, 42);
        lg.dispose();
        return c;
      });
      const mergedWithText = mergeCleanGeometries([finalTrayGeo, ...creasedLetters]);
      finalTrayGeo.dispose();
      for (const c of creasedLetters) c.dispose();
      finalTrayGeo = mergedWithText;
    }
  }

  // Solid manifold embedded 3D bows for 'quilted' pattern (0 CSG, 0 open edges, AMS/CFS ready)
  if (
    effConfig.pattern === 'quilted' &&
    (effConfig.quiltAccent === 'front-bow' || effConfig.quiltAccent === 'grid-bows')
  ) {
    const bowBuilt = buildQuiltBowGeometries({
      config: effConfig,
      perimeter: topPerimeter,
      sampleAtS,
      totalPerimeterMm,
      cols,
      vReps,
      effPatternDepth,
      baseOuterWallH,
      rimHeights,
      rimDropOut,
    });
    if (bowBuilt.warnings.length > 0) {
      fdm.fdmReport.warnings.push(...bowBuilt.warnings);
    }
    if (bowBuilt.geometry) {
      const creasedBows = buildIndexedCreasedGeometry(bowBuilt.geometry, 42);
      bowBuilt.geometry.dispose();
      const mergedWithBows = mergeCleanGeometries([finalTrayGeo, creasedBows]);
      finalTrayGeo.dispose();
      creasedBows.dispose();
      finalTrayGeo = mergedWithBows;
    }
  }

  // Center the tray at (0, 0) in XZ and ground at Y = 0
  finalTrayGeo.computeBoundingBox();
  const trayBox = finalTrayGeo.boundingBox!;
  const tCx = (trayBox.min.x + trayBox.max.x) / 2;
  const tCz = (trayBox.min.z + trayBox.max.z) / 2;
  finalTrayGeo.translate(-tCx, -trayBox.min.y, -tCz);
  finalTrayGeo.computeBoundingBox();
  finalTrayGeo.computeBoundingSphere();
  if (!finalTrayGeo.attributes.normal) {
    finalTrayGeo.computeVertexNormals();
  }

  let standGeometry: THREE.BufferGeometry | null = null;
  let lidGeometry: THREE.BufferGeometry | null = null;
  const combinedParts: THREE.BufferGeometry[] = [finalTrayGeo];
  const tempPartsToDispose: THREE.BufferGeometry[] = [];

  if (effConfig.modularStandEnabled && dovetailSpec) {
    standGeometry = buildModularStandGeometry(effConfig, dovetailSpec);

    // Clone stand for combined bed layout: tray at center, stand 25 mm to its right at Y = 0
    const standForBed = standGeometry.clone();
    standForBed.computeBoundingBox();
    const sBox = standForBed.boundingBox!;
    const trayMaxX = finalTrayGeo.boundingBox!.max.x;
    const shiftX = trayMaxX + 25.0 - sBox.min.x;
    standForBed.translate(shiftX, -sBox.min.y, 0);

    combinedParts.push(standForBed);
    tempPartsToDispose.push(standForBed);
  }

  if (effConfig.lidEnabled) {
    const lidBuilt = buildParametricLidGeometry({
      config: effConfig,
      outerPerimeter: topPerimeter,
      wallT,
      baseHeight,
      cavityDepth,
      rimDropIn,
      hasDividers,
      nozzleDiameterMm,
    });
    if (lidBuilt.warnings.length > 0) {
      fdm.fdmReport.warnings.push(...lidBuilt.warnings);
    }

    const creasedLid = buildIndexedCreasedGeometry(lidBuilt.lidGeometry, 42);
    lidBuilt.lidGeometry.dispose();

    // Clone for combined viewport BEFORE centering standalone lidGeometry
    const lidForBed = creasedLid.clone();
    if (effConfig.lidPlacement === 'fitted') {
      // Align lid directly onto the tray rim using the exact same centering shift as finalTrayGeo
      lidForBed.translate(-tCx, lidBuilt.fittedYOffsetMm - trayBox.min.y, -tCz);
    } else {
      // Side-by-side flat on Y = 0 ready to slice (left if modular stand occupies right, else right)
      lidForBed.computeBoundingBox();
      const lBox = lidForBed.boundingBox!;
      const lCx = (lBox.min.x + lBox.max.x) / 2;
      const lCz = (lBox.min.z + lBox.max.z) / 2;
      lidForBed.translate(-lCx, -lBox.min.y, -lCz);
      lidForBed.computeBoundingBox();
      const lb2 = lidForBed.boundingBox!;
      const gap = 20.0;
      if (effConfig.modularStandEnabled) {
        const trayMinX = finalTrayGeo.boundingBox!.min.x;
        lidForBed.translate(trayMinX - gap - lb2.max.x, 0, 0);
      } else {
        const trayMaxX = finalTrayGeo.boundingBox!.max.x;
        lidForBed.translate(trayMaxX + gap - lb2.min.x, 0, 0);
      }
    }
    combinedParts.push(lidForBed);
    tempPartsToDispose.push(lidForBed);

    // Standalone printable lidGeometry: always centered at (0,0) and grounded flat at Y = 0
    creasedLid.computeBoundingBox();
    const standaloneBox = creasedLid.boundingBox!;
    const slCx = (standaloneBox.min.x + standaloneBox.max.x) / 2;
    const slCz = (standaloneBox.min.z + standaloneBox.max.z) / 2;
    creasedLid.translate(-slCx, -standaloneBox.min.y, -slCz);
    creasedLid.computeBoundingBox();
    creasedLid.computeBoundingSphere();
    if (!creasedLid.attributes.normal) creasedLid.computeVertexNormals();
    lidGeometry = creasedLid;
  }

  const combinedGeometry: THREE.BufferGeometry =
    combinedParts.length > 1 ? mergeCleanGeometries(combinedParts) : finalTrayGeo;
  for (const tmp of tempPartsToDispose) tmp.dispose();

  combinedGeometry.computeBoundingBox();
  combinedGeometry.computeBoundingSphere();
  const size = new THREE.Vector3();
  combinedGeometry.boundingBox!.getSize(size);

  const triangleCount = combinedGeometry.index
    ? Math.floor(combinedGeometry.index.count / 3)
    : Math.floor(combinedGeometry.attributes.position.count / 3);

  return {
    geometry: combinedGeometry,
    trayGeometry: finalTrayGeo,
    standGeometry,
    lidGeometry,
    naturalSizeMm: {
      x: Math.max(1, Number(size.x.toFixed(2))),
      y: Math.max(1, Number(size.y.toFixed(2))),
      z: Math.max(1, Number(size.z.toFixed(2))),
    },
    triangleCount,
    compartmentCount,
    fdmReport: fdm.fdmReport,
  };
}

