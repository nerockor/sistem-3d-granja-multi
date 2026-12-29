import * as THREE from 'three';
import {
  CountryGeoPayload,
  GeoFeature,
  TopoBuildResult,
  TopoConfig,
} from '../types/studio';

interface Ring2D {
  points: Array<[number, number]>;
}

interface Polygon2D {
  outer: Ring2D;
  holes: Ring2D[];
}

function deg2rad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function lonToTileX(lon: number, zoom: number): number {
  const n = Math.pow(2, zoom);
  return ((lon + 180) / 360) * n;
}

function latToTileY(lat: number, zoom: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = deg2rad(clamped);
  const n = Math.pow(2, zoom);
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
}

function chooseDemZoom(minLon: number, minLat: number, maxLon: number, maxLat: number): number {
  for (let z = 8; z >= 2; z--) {
    const x0 = Math.floor(lonToTileX(minLon, z));
    const x1 = Math.floor(lonToTileX(maxLon, z));
    const y0 = Math.floor(latToTileY(maxLat, z));
    const y1 = Math.floor(latToTileY(minLat, z));
    const count = (x1 - x0 + 1) * (y1 - y0 + 1);
    if (count <= 20) return z;
  }
  return 2;
}

function loadTileImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Error cargando mosaico DEM: ${url}`));
    img.src = url;
  });
}

interface DemRaster {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  zoom: number;
  minTileX: number;
  minTileY: number;
  nTiles: number;
}

async function fetchAndDecodeDemCanvas(
  minLon: number,
  minLat: number,
  maxLon: number,
  maxLat: number
): Promise<DemRaster> {
  const zoom = chooseDemZoom(minLon, minLat, maxLon, maxLat);
  const nTiles = Math.pow(2, zoom);

  const minTileX = Math.max(0, Math.floor(lonToTileX(minLon, zoom)));
  const maxTileX = Math.min(nTiles - 1, Math.floor(lonToTileX(maxLon, zoom)));
  const minTileY = Math.max(0, Math.floor(latToTileY(maxLat, zoom)));
  const maxTileY = Math.min(nTiles - 1, Math.floor(latToTileY(minLat, zoom)));

  const cols = maxTileX - minTileX + 1;
  const rows = maxTileY - minTileY + 1;

  // Hidden <canvas> to stitch Terrarium PNG tiles and read RGB elevation pixels
  const canvas = document.createElement('canvas');
  canvas.width = cols * 256;
  canvas.height = rows * 256;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('No se pudo crear el contexto 2D para decodificar DEM.');
  }

  const jobs: Array<Promise<void>> = [];
  for (let ty = minTileY; ty <= maxTileY; ty++) {
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      const wrappedTx = ((tx % nTiles) + nTiles) % nTiles;
      const url = `/api/dem-tile/${zoom}/${wrappedTx}/${ty}.png`;
      jobs.push(
        loadTileImage(url)
          .then((img) => {
            ctx.drawImage(img, (tx - minTileX) * 256, (ty - minTileY) * 256);
          })
          .catch(() => {
            // Leave sea-level datum if an ocean edge tile is unavailable
          })
      );
    }
  }

  await Promise.all(jobs);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

  return {
    width: canvas.width,
    height: canvas.height,
    data: imageData.data,
    zoom,
    minTileX,
    minTileY,
    nTiles,
  };
}

function sampleTerrariumPixel(raster: DemRaster, px: number, py: number): number {
  const cx = Math.max(0, Math.min(raster.width - 1, px));
  const cy = Math.max(0, Math.min(raster.height - 1, py));
  const idx = (cy * raster.width + cx) * 4;
  const r = raster.data[idx];
  const g = raster.data[idx + 1];
  const b = raster.data[idx + 2];
  // AWS Terrarium decoding formula: (R * 256 + G + B / 256) - 32768
  const elev = r * 256 + g + b / 256 - 32768;
  return elev > 0 ? elev : 0;
}

function sampleDemMeters(raster: DemRaster, lon: number, lat: number): number {
  const fx = (lonToTileX(lon, raster.zoom) - raster.minTileX) * 256;
  const fy = (latToTileY(lat, raster.zoom) - raster.minTileY) * 256;

  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;

  const e00 = sampleTerrariumPixel(raster, x0, y0);
  const e10 = sampleTerrariumPixel(raster, x0 + 1, y0);
  const e01 = sampleTerrariumPixel(raster, x0, y0 + 1);
  const e11 = sampleTerrariumPixel(raster, x0 + 1, y0 + 1);

  const top = e00 * (1 - tx) + e10 * tx;
  const bot = e01 * (1 - tx) + e11 * tx;
  return top * (1 - ty) + bot * ty;
}

function extractRawPolygons(feature: GeoFeature): number[][][][] {
  if (feature.geometry.type === 'Polygon') {
    return [feature.geometry.coordinates as number[][][]];
  }
  return feature.geometry.coordinates as number[][][][];
}

function shouldShiftAntimeridian(rawPolygons: number[][][][]): boolean {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minShifted = Infinity;
  let maxShifted = -Infinity;

  for (const poly of rawPolygons) {
    for (const ring of poly) {
      for (const pt of ring) {
        const lon = pt[0];
        const shifted = lon < 0 ? lon + 360 : lon;
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (shifted < minShifted) minShifted = shifted;
        if (shifted > maxShifted) maxShifted = shifted;
      }
    }
  }
  return maxShifted - minShifted < maxLon - minLon - 20;
}

/**
 * Computes scanline X-intersections for a horizontal line z = rowZ across a 2D ring.
 */
function scanlineIntersections(ring: Ring2D, rowZ: number, out: number[]): void {
  const pts = ring.points;
  const n = pts.length;
  if (n < 3) return;

  for (let i = 0; i < n; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % n];

    if ((z1 <= rowZ && z2 > rowZ) || (z2 <= rowZ && z1 > rowZ)) {
      const t = (rowZ - z1) / (z2 - z1);
      out.push(x1 + t * (x2 - x1));
    }
  }
}

function rasterizePolygonMask(
  polygons: Polygon2D[],
  gridSize: number,
  minX: number,
  minZ: number,
  stepX: number,
  stepZ: number
): Uint8Array {
  const mask = new Uint8Array(gridSize * gridSize);
  const xs: number[] = [];

  for (let cj = 0; cj < gridSize; cj++) {
    const rowZ = minZ + (cj + 0.5) * stepZ;

    for (const poly of polygons) {
      xs.length = 0;
      scanlineIntersections(poly.outer, rowZ, xs);
      if (xs.length < 2) continue;
      xs.sort((a, b) => a - b);

      for (let k = 0; k + 1 < xs.length; k += 2) {
        const startCi = Math.max(0, Math.ceil((xs[k] - minX) / stepX - 0.5));
        const endCi = Math.min(gridSize - 1, Math.floor((xs[k + 1] - minX) / stepX - 0.5));
        for (let ci = startCi; ci <= endCi; ci++) {
          mask[cj * gridSize + ci] = 1;
        }
      }

      // Carve out GeoJSON interior holes if present
      for (const hole of poly.holes) {
        xs.length = 0;
        scanlineIntersections(hole, rowZ, xs);
        if (xs.length < 2) continue;
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const startCi = Math.max(0, Math.ceil((xs[k] - minX) / stepX - 0.5));
          const endCi = Math.min(gridSize - 1, Math.floor((xs[k + 1] - minX) / stepX - 0.5));
          for (let ci = startCi; ci <= endCi; ci++) {
            mask[cj * gridSize + ci] = 0;
          }
        }
      }
    }
  }

  return mask;
}

/**
 * 1D squared Euclidean Distance Transform (Felzenszwalb & Huttenlocher)
 */
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;

  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }

  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const diff = q - v[k];
    d[q] = diff * diff + f[v[k]];
  }
}

/**
 * Exact 2D Euclidean distance (in cells) from every inside cell to the nearest outside cell.
 */
function computeDistanceToBoundaryCells(mask: Uint8Array, n: number): Float32Array {
  const INF = 1e12;
  const grid = new Float64Array(n * n);
  for (let i = 0; i < n * n; i++) {
    grid[i] = mask[i] === 1 ? INF : 0;
  }

  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);

  // Transform along columns
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) f[y] = grid[y * n + x];
    edt1d(f, n, d, v, z);
    for (let y = 0; y < n; y++) grid[y * n + x] = d[y];
  }

  // Transform along rows
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) f[x] = grid[y * n + x];
    edt1d(f, n, d, v, z);
    for (let x = 0; x < n; x++) grid[y * n + x] = d[x];
  }

  const out = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    out[i] = Math.sqrt(grid[i]);
  }
  return out;
}

export async function buildTopographicCountryMesh(
  geoPayload: CountryGeoPayload,
  config: TopoConfig,
  onProgress?: (stage: string) => void
): Promise<TopoBuildResult> {
  onProgress?.('Proyectando contorno cartográfico GeoJSON...');

  const rawCountryPolys = extractRawPolygons(geoPayload.feature);
  const shiftAnti = shouldShiftAntimeridian(rawCountryPolys);
  const normLon = (lon: number) => (shiftAnti && lon < 0 ? lon + 360 : lon);

  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;

  for (const poly of rawCountryPolys) {
    for (const ring of poly) {
      for (const pt of ring) {
        const lon = normLon(pt[0]);
        const lat = pt[1];
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }
  }

  const centerLon = (minLon + maxLon) / 2;
  const centerLat = (minLat + maxLat) / 2;
  const cosLat = Math.max(0.2, Math.cos(deg2rad(centerLat)));

  const lonSpan = Math.max(0.05, maxLon - minLon);
  const latSpan = Math.max(0.05, maxLat - minLat);

  const projectedSpanX = lonSpan * cosLat;
  const projectedSpanZ = latSpan;
  const scaleMmPerDeg = config.maxSizeMm / Math.max(projectedSpanX, projectedSpanZ);

  const projectPt = (lon: number, lat: number): [number, number] => [
    (normLon(lon) - centerLon) * cosLat * scaleMmPerDeg,
    -(lat - centerLat) * scaleMmPerDeg,
  ];

  const countryPolys2D: Polygon2D[] = rawCountryPolys.map((poly) => ({
    outer: { points: poly[0].map(([lon, lat]) => projectPt(lon, lat)) },
    holes: poly.slice(1).map((ring) => ({
      points: ring.map(([lon, lat]) => projectPt(lon, lat)),
    })),
  }));

  const lakePolys2D: Polygon2D[] = [];
  for (const lake of geoPayload.lakes || []) {
    const rawLakePolys = extractRawPolygons(lake);
    for (const poly of rawLakePolys) {
      if (!poly[0]) continue;
      lakePolys2D.push({
        outer: { points: poly[0].map(([lon, lat]) => projectPt(lon, lat)) },
        holes: [],
      });
    }
  }

  const widthMm = projectedSpanX * scaleMmPerDeg;
  const depthMm = projectedSpanZ * scaleMmPerDeg;

  // Pad bounding box slightly so boundary cells always have an inactive outer neighbor
  const gridCells = Math.max(304, config.gridResolution);
  const padMm = (Math.max(widthMm, depthMm) / gridCells) * 2;
  const minX = -widthMm / 2 - padMm;
  const maxX = widthMm / 2 + padMm;
  const minZ = -depthMm / 2 - padMm;
  const maxZ = depthMm / 2 + padMm;
  const stepX = (maxX - minX) / gridCells;
  const stepZ = (maxZ - minZ) / gridCells;
  const cellSizeMm = (stepX + stepZ) * 0.5;

  onProgress?.('Descargando mosaicos DEM reales (AWS Terrarium)...');

  // For DEM sampling, handle normal longitudes cleanly
  const demMinLon = shiftAnti ? -180 : minLon;
  const demMaxLon = shiftAnti ? 180 : maxLon;
  const demRaster = await fetchAndDecodeDemCanvas(demMinLon, minLat, demMaxLon, maxLat);

  onProgress?.('Decodificando elevación y recortando contorno...');

  const countryMask = rasterizePolygonMask(countryPolys2D, gridCells, minX, minZ, stepX, stepZ);
  if (lakePolys2D.length > 0) {
    const lakeMask = rasterizePolygonMask(lakePolys2D, gridCells, minX, minZ, stepX, stepZ);
    for (let i = 0; i < countryMask.length; i++) {
      if (lakeMask[i] === 1) countryMask[i] = 0;
    }
  }

  // Verify at least some cells are active
  let activeCount = 0;
  for (let i = 0; i < countryMask.length; i++) {
    if (countryMask[i] === 1) activeCount++;
  }
  if (activeCount < 16) {
    throw new Error('La región seleccionada es demasiado pequeña para la resolución actual.');
  }

  // Sample DEM elevation on (gridCells + 1) x (gridCells + 1) corner vertices (>= 305x305 vertices)
  const vSize = gridCells + 1;
  const elevMeters = new Float32Array(vSize * vSize);
  let maxAltitudeM = 0;

  for (let vj = 0; vj < vSize; vj++) {
    const zMm = minZ + vj * stepZ;
    const lat = centerLat - zMm / scaleMmPerDeg;
    for (let vi = 0; vi < vSize; vi++) {
      const xMm = minX + vi * stepX;
      let lon = centerLon + xMm / (cosLat * scaleMmPerDeg);
      if (lon > 180) lon -= 360;
      if (lon < -180) lon += 360;

      const m = sampleDemMeters(demRaster, lon, lat);
      elevMeters[vj * vSize + vi] = m;

      // Track max altitude strictly within active country land cells
      const nearCi = Math.min(gridCells - 1, Math.max(0, vi));
      const nearCj = Math.min(gridCells - 1, Math.max(0, vj));
      if (
        countryMask[nearCj * gridCells + nearCi] === 1 ||
        countryMask[Math.max(0, nearCj - 1) * gridCells + nearCi] === 1
      ) {
        if (m > maxAltitudeM) maxAltitudeM = m;
      }
    }
  }

  // Physical scale: map meters -> mm with exaggeration 1x..15x
  const geoWidthKm = Math.max(10, lonSpan * 111.32 * cosLat);
  const geoHeightKm = Math.max(10, latSpan * 110.57);
  const mmPerKm = config.maxSizeMm / Math.max(geoWidthKm, geoHeightKm);
  // 1.6 baseline factor ensures 1x..15x gives crisp readable mountain & tepuy relief across continental or small countries
  const verticalFactorMmPerMeter = (mmPerKm / 1000) * 1.6 * config.verticalExaggeration;

  const baseMm = Math.max(9.5, config.baseThicknessMm);
  const topY = new Float32Array(vSize * vSize);
  let maxReliefMm = 0;

  for (let i = 0; i < vSize * vSize; i++) {
    const relief = elevMeters[i] * verticalFactorMmPerMeter;
    if (relief > maxReliefMm) maxReliefMm = relief;
    topY[i] = baseMm + relief;
  }

  onProgress?.('Construyendo base cerrada, canaleta LED y pasacables...');

  // Exact Euclidean distance to coastline/island/lake boundary for 2mm wall + 10x6mm LED channel
  const distCells = computeDistanceToBoundaryCells(countryMask, gridCells);
  const botY = new Float32Array(gridCells * gridCells);

  let cableSlotCenterX = 0;
  let cableSlotMaxZ = -Infinity;

  for (let cj = 0; cj < gridCells; cj++) {
    const cz = minZ + (cj + 0.5) * stepZ;
    for (let ci = 0; ci < gridCells; ci++) {
      const idx = cj * gridCells + ci;
      if (countryMask[idx] === 0) continue;

      const distMm = distCells[idx] * cellSizeMm;
      if (config.ledChannelEnabled) {
        if (distMm <= 2.0) {
          botY[idx] = 0; // 2 mm outer perimeter wall
        } else if (distMm <= 12.0) {
          botY[idx] = 6.0; // 10 mm wide x 6 mm deep rear LED channel
        } else {
          botY[idx] = 0; // Solid inner backing core
        }

        // Track southernmost channel-adjacent rim for the bottom cable pass-through hole
        if (distMm > 2.0 && distMm <= 6.0 && cz > cableSlotMaxZ) {
          cableSlotMaxZ = cz;
          cableSlotCenterX = minX + (ci + 0.5) * stepX;
        }
      } else {
        botY[idx] = 0;
      }
    }
  }

  // Carve bottom cable pass-through port (9 mm wide x 6 mm deep opening through the 2 mm outer wall)
  if (config.ledChannelEnabled && cableSlotMaxZ > -Infinity) {
    for (let cj = 0; cj < gridCells; cj++) {
      const cz = minZ + (cj + 0.5) * stepZ;
      if (cz < cableSlotMaxZ - 2.0) continue;
      for (let ci = 0; ci < gridCells; ci++) {
        const idx = cj * gridCells + ci;
        if (countryMask[idx] === 0) continue;
        const cx = minX + (ci + 0.5) * stepX;
        const distMm = distCells[idx] * cellSizeMm;
        if (distMm <= 3.0 && Math.abs(cx - cableSlotCenterX) <= 4.5) {
          botY[idx] = 6.0;
        }
      }
    }
  }

  // Emit watertight manifold triangles into dynamic float chunks
  const positions: number[] = [];

  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number
  ) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  };

  const pushQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number
  ) => {
    pushTri(ax, ay, az, bx, by, bz, cx, cy, cz);
    pushTri(ax, ay, az, cx, cy, cz, dx, dy, dz);
  };

  for (let cj = 0; cj < gridCells; cj++) {
    const z0 = minZ + cj * stepZ;
    const z1 = z0 + stepZ;

    for (let ci = 0; ci < gridCells; ci++) {
      const cIdx = cj * gridCells + ci;
      if (countryMask[cIdx] === 0) continue;

      const x0 = minX + ci * stepX;
      const x1 = x0 + stepX;

      const ty00 = topY[cj * vSize + ci];
      const ty10 = topY[cj * vSize + (ci + 1)];
      const ty01 = topY[(cj + 1) * vSize + ci];
      const ty11 = topY[(cj + 1) * vSize + (ci + 1)];
      const by = botY[cIdx];

      // 1. Top displaced terrain quad (+Y outward)
      pushQuad(
        x0, ty00, z0,
        x0, ty01, z1,
        x1, ty11, z1,
        x1, ty10, z0
      );

      // 2. Bottom base / recessed channel quad (-Y outward)
      pushQuad(
        x0, by, z0,
        x1, by, z0,
        x1, by, z1,
        x0, by, z1
      );

      // 3. Left edge (-X)
      const leftActive = ci > 0 && countryMask[cIdx - 1] === 1;
      if (!leftActive) {
        pushQuad(
          x0, by, z0,
          x0, by, z1,
          x0, ty01, z1,
          x0, ty00, z0
        );
      } else {
        const nBy = botY[cIdx - 1];
        if (by < nBy) {
          pushQuad(
            x0, by, z1,
            x0, by, z0,
            x0, nBy, z0,
            x0, nBy, z1
          );
        }
      }

      // 4. Right edge (+X)
      const rightActive = ci + 1 < gridCells && countryMask[cIdx + 1] === 1;
      if (!rightActive) {
        pushQuad(
          x1, by, z1,
          x1, by, z0,
          x1, ty10, z0,
          x1, ty11, z1
        );
      } else {
        const nBy = botY[cIdx + 1];
        if (by < nBy) {
          pushQuad(
            x1, by, z0,
            x1, by, z1,
            x1, nBy, z1,
            x1, nBy, z0
          );
        }
      }

      // 5. North edge (-Z)
      const northActive = cj > 0 && countryMask[cIdx - gridCells] === 1;
      if (!northActive) {
        pushQuad(
          x1, by, z0,
          x0, by, z0,
          x0, ty00, z0,
          x1, ty10, z0
        );
      } else {
        const nBy = botY[cIdx - gridCells];
        if (by < nBy) {
          pushQuad(
            x0, by, z0,
            x1, by, z0,
            x1, nBy, z0,
            x0, nBy, z0
          );
        }
      }

      // 6. South edge (+Z)
      const southActive = cj + 1 < gridCells && countryMask[cIdx + gridCells] === 1;
      if (!southActive) {
        pushQuad(
          x0, by, z1,
          x1, by, z1,
          x1, ty11, z1,
          x0, ty01, z1
        );
      } else {
        const nBy = botY[cIdx + gridCells];
        if (by < nBy) {
          pushQuad(
            x1, by, z1,
            x0, by, z1,
            x0, nBy, z1,
            x1, nBy, z1
          );
        }
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();

  const box = geometry.boundingBox!;
  const cx = (box.min.x + box.max.x) / 2;
  const cz = (box.min.z + box.max.z) / 2;
  geometry.translate(-cx, -box.min.y, -cz);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const finalSize = new THREE.Vector3();
  geometry.boundingBox!.getSize(finalSize);

  return {
    geometry,
    naturalSizeMm: {
      x: Math.max(1, Number(finalSize.x.toFixed(2))),
      y: Math.max(1, Number(finalSize.y.toFixed(2))),
      z: Math.max(1, Number(finalSize.z.toFixed(2))),
    },
    triangleCount: Math.floor(positions.length / 9),
    topVertexCount: vSize * vSize,
    maxAltitudeM: Math.round(maxAltitudeM),
    maxReliefMm: Number(maxReliefMm.toFixed(1)),
    gridResolution: gridCells,
  };
}
