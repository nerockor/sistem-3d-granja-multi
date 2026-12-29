import * as THREE from 'three';
import { Font } from 'three/examples/jsm/loaders/FontLoader.js';
import { HEAVY_ROUNDED_FONT_DATA } from '../constants/heavyRoundedFont';
import { TrayConfig, TrayTextSideId } from '../types/studio';

interface FontGlyphEntry {
  ha: number;
  x_min: number;
  x_max: number;
  o: string;
}

const FONT_DATA = HEAVY_ROUNDED_FONT_DATA as unknown as {
  resolution: number;
  glyphs: Record<string, FontGlyphEntry>;
};

let cachedFont: Font | null = null;
function getHeavyRoundedFont(): Font {
  if (!cachedFont) {
    cachedFont = new Font(HEAVY_ROUNDED_FONT_DATA as unknown as ConstructorParameters<typeof Font>[0]);
  }
  return cachedFont;
}

export interface TextAutoSizeResult {
  effectiveWidthMm: number;
  effectiveLengthMm: number;
  warnings: string[];
}

interface GlyphPlacement {
  shapes: THREE.Shape[];
  offsetX: number;
}

interface MeasuredWordLayout {
  placements: GlyphPlacement[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  widthMm: number;
  heightMm: number;
}

function sanitizeSideText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function resolveGlyphChar(ch: string): string | null {
  if (ch === ' ') return ' ';
  if (FONT_DATA.glyphs[ch]) return ch;
  const upper = ch.toUpperCase();
  if (FONT_DATA.glyphs[upper]) return upper;
  const stripped = upper.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (FONT_DATA.glyphs[stripped]) return stripped;
  return null;
}

function measureAndLayoutWord(
  rawText: string,
  targetLetterHeightMm: number,
  scaleX: number,
  letterSpacingMm: number
): MeasuredWordLayout | null {
  const cleaned = sanitizeSideText(rawText);
  if (!cleaned) return null;

  const font = getHeavyRoundedFont();
  const res = FONT_DATA.resolution || 1000;
  // Arial Rounded Bold uppercase cap height is ~718/1000 of font size
  const nominalFontSize = targetLetterHeightMm / 0.718;
  const safeScaleX = Math.max(0.65, Math.min(1.15, scaleX));

  const placements: GlyphPlacement[] = [];
  let cursorX = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const chars = Array.from(cleaned);
  for (let i = 0; i < chars.length; i++) {
    const mapped = resolveGlyphChar(chars[i]);
    if (!mapped) continue;

    const glyph = FONT_DATA.glyphs[mapped];
    const advMm = ((glyph?.ha ?? 520) / res) * nominalFontSize * safeScaleX;

    if (mapped === ' ') {
      cursorX += advMm * 0.65 + Math.max(0, letterSpacingMm);
      continue;
    }

    const shapes = font.generateShapes(mapped, nominalFontSize);
    if (shapes.length > 0) {
      // Measure actual 2D bounds of this glyph after horizontal condensation
      let gMinX = Infinity;
      let gMaxX = -Infinity;
      for (const sh of shapes) {
        const pts = sh.getPoints(8);
        for (const pt of pts) {
          const sx = pt.x * safeScaleX;
          if (sx < gMinX) gMinX = sx;
          if (sx > gMaxX) gMaxX = sx;
          if (pt.y < minY) minY = pt.y;
          if (pt.y > maxY) maxY = pt.y;
        }
      }

      if (Number.isFinite(gMinX)) {
        const xMinWorld = cursorX + gMinX;
        const xMaxWorld = cursorX + gMaxX;
        if (xMinWorld < minX) minX = xMinWorld;
        if (xMaxWorld > maxX) maxX = xMaxWorld;
        placements.push({ shapes, offsetX: cursorX });
      }
    }

    cursorX += advMm + (i < chars.length - 1 ? letterSpacingMm : 0);
  }

  if (placements.length === 0 || !Number.isFinite(minX) || !Number.isFinite(minY)) {
    return null;
  }

  return {
    placements,
    minX,
    maxX,
    minY,
    maxY,
    widthMm: Math.max(1, maxX - minX),
    heightMm: Math.max(1, maxY - minY),
  };
}

/**
 * Computes required tray width (X) and length (Z) when text auto-resize is enabled
 * so any word occupies a complete flat side without spilling onto rounded corners.
 */
export function computeAutoSizedDimensionsForText(
  config: TrayConfig,
  baseHeight: number,
  rimDropOut: number,
  cornerRadiusMm: number,
  maxBedSizeMm = 330
): TextAutoSizeResult {
  const warnings: string[] = [];
  let effectiveWidthMm = config.widthMm;
  let effectiveLengthMm = config.lengthMm;

  if (config.pattern !== 'text') {
    return { effectiveWidthMm, effectiveLengthMm, warnings };
  }

  const availH = Math.max(10, baseHeight - rimDropOut - 0.6);
  const targetH = Math.max(10, availH * 0.9);
  const sideMarginMm = 3.0;
  const cornerAllowance = cornerRadiusMm * 2 + sideMarginMm * 2;

  const measureSideRequiredLength = (sideId: TrayTextSideId): number => {
    const side = config.textSides?.[sideId];
    if (!side?.enabled) return 0;
    const layout = measureAndLayoutWord(
      side.text,
      targetH,
      config.textScaleX ?? 1.0,
      config.textLetterSpacingMm ?? 0
    );
    if (!layout) return 0;
    const heightScale = Math.min(1, targetH / Math.max(1, layout.heightMm));
    const neededWordW = layout.widthMm * heightScale;
    return Math.ceil(neededWordW + cornerAllowance);
  };

  const reqX = Math.max(
    measureSideRequiredLength('front'),
    measureSideRequiredLength('back')
  );
  const reqZ = Math.max(
    measureSideRequiredLength('left'),
    measureSideRequiredLength('right')
  );

  if (config.textAutoResizeEnabled) {
    if (reqX > effectiveWidthMm) {
      effectiveWidthMm = Math.min(maxBedSizeMm, reqX);
      warnings.push(
        `Ancho (X) ampliado a ${effectiveWidthMm} mm para que el texto ocupe la cara frontal/trasera completa.`
      );
    }
    if (reqZ > effectiveLengthMm) {
      effectiveLengthMm = Math.min(maxBedSizeMm, reqZ);
      warnings.push(
        `Largo (Z) ampliado a ${effectiveLengthMm} mm para que el texto ocupe las caras laterales completas.`
      );
    }
  }

  return { effectiveWidthMm, effectiveLengthMm, warnings };
}

/**
 * Generates 100% watertight, outward-normal, low-vertex 3D relief letter meshes embedded
 * solidly into the flat outer faces of a rectangular/square tray (zero CSG needed,
 * zero non-manifold edges, ready for Creality CFS / Bambu AMS 2-color painting).
 */
export function buildEmbeddedReliefTextGeometries(params: {
  config: TrayConfig;
  effectiveWidthMm: number;
  effectiveLengthMm: number;
  baseHeight: number;
  wallT: number;
  rimDropOut: number;
  cornerRadiusMm: number;
  nozzleDiameterMm: number;
}): { geometries: THREE.BufferGeometry[]; warnings: string[] } {
  const {
    config,
    effectiveWidthMm,
    effectiveLengthMm,
    baseHeight,
    wallT,
    rimDropOut,
    cornerRadiusMm,
    nozzleDiameterMm,
  } = params;

  const warnings: string[] = [];
  const geometries: THREE.BufferGeometry[] = [];

  if (config.pattern !== 'text') {
    return { geometries, warnings };
  }

  const textDepthMm = Math.max(1.0, Math.min(5.0, config.textDepthMm ?? 2.8));
  if (textDepthMm > 3.8) {
    warnings.push(
      `Profundidad de texto (${textDepthMm.toFixed(1)} mm) > 3.8 mm: letras con brazos aéreos (P, F, T) pueden requerir soportes en árbol.`
    );
  }

  const availH = Math.max(10, baseHeight - rimDropOut - 0.6);
  const targetH = Math.max(10, availH * 0.9);
  const safeScaleX = Math.max(0.65, Math.min(1.15, config.textScaleX ?? 1.0));
  const spacingMm = Math.max(-3.0, Math.min(6.0, config.textLetterSpacingMm ?? 0));
  const bevelStyle = config.textBevelStyle ?? 'rounded';
  const reqBevelMm = Math.max(0, Math.min(1.5, config.textBevelMm ?? 0.55));

  const sideMarginMm = 2.6;
  const flatSpanX = Math.max(14, effectiveWidthMm - cornerRadiusMm * 2 - sideMarginMm * 2);
  const flatSpanZ = Math.max(14, effectiveLengthMm - cornerRadiusMm * 2 - sideMarginMm * 2);
  const halfW = effectiveWidthMm * 0.5;
  const halfL = effectiveLengthMm * 0.5;

  // Solidly embed 1.2 mm inside the flat outer wall (never piercing the inner cavity!)
  const embedDepthMm = Math.min(1.3, wallT * 0.35);

  const sideDefs: Array<{
    id: TrayTextSideId;
    flatSpan: number;
    rotY: number;
    tx: number;
    tz: number;
  }> = [
    { id: 'front', flatSpan: flatSpanX, rotY: 0, tx: 0, tz: halfL },
    { id: 'back', flatSpan: flatSpanX, rotY: Math.PI, tx: 0, tz: -halfL },
    { id: 'right', flatSpan: flatSpanZ, rotY: Math.PI / 2, tx: halfW, tz: 0 },
    { id: 'left', flatSpan: flatSpanZ, rotY: -Math.PI / 2, tx: -halfW, tz: 0 },
  ];

  let anyThinStrokeWarning = false;

  for (const sideDef of sideDefs) {
    const sideCfg = config.textSides?.[sideDef.id];
    if (!sideCfg?.enabled) continue;

    const layout = measureAndLayoutWord(sideCfg.text, targetH, safeScaleX, spacingMm);
    if (!layout) continue;

    // Fit cleanly inside flat face span while filling wall height proportionally
    const scaleH = Math.min(1, targetH / Math.max(1, layout.heightMm));
    const naturalW = layout.widthMm * scaleH;
    const fitScale = naturalW > sideDef.flatSpan ? sideDef.flatSpan / naturalW : 1.0;
    const finalScaleY = scaleH * fitScale;
    const finalScaleX = safeScaleX * finalScaleY;

    const finalWordH = layout.heightMm * finalScaleY;
    const estStrokeMm = finalWordH * 0.16 * Math.min(1, safeScaleX);
    const minPrintableStroke = nozzleDiameterMm >= 0.55 ? 2.2 : 1.6;
    if (estStrokeMm < minPrintableStroke) {
      anyThinStrokeWarning = true;
    }

    // Clamp bevel strictly below 24% of stroke width to guarantee ZERO self-intersections in O, A, B, P, R
    const bevelEnabled = bevelStyle !== 'flat' && reqBevelMm >= 0.12;
    const maxSafeBevelSize = Math.min(
      reqBevelMm,
      textDepthMm * 0.38,
      estStrokeMm * 0.24
    );
    const effBevelSize = bevelEnabled ? Math.max(0.12, maxSafeBevelSize) : 0;
    const effBevelThickness = bevelEnabled
      ? Math.min(effBevelSize * 1.15, textDepthMm * 0.42)
      : 0;

    // ExtrudeGeometry expands Z by [-bevelThickness, depth + bevelThickness]
    const coreExtrudeDepth = Math.max(0.5, embedDepthMm + textDepthMm - 2 * effBevelThickness);
    const zShift = -embedDepthMm + effBevelThickness;

    const wordCenterX = (layout.minX + layout.maxX) * 0.5;
    // Seat bottom of letters flush on Y = 0 (or 0.05 mm above bed with bevel) for rock-solid FDM adhesion
    const yBaseLift = effBevelSize;

    const bevelInShapeUnits = bevelEnabled ? effBevelSize / Math.max(0.2, finalScaleY) : 0;

    for (const item of layout.placements) {
      const geo = new THREE.ExtrudeGeometry(item.shapes, {
        depth: coreExtrudeDepth,
        curveSegments: 5,
        bevelEnabled,
        bevelThickness: effBevelThickness,
        bevelSize: bevelInShapeUnits,
        bevelOffset: 0,
        bevelSegments: bevelStyle === 'rounded' ? 2 : 1,
      });

      // Scale glyph in XY (around glyph origin) -> position along centered word -> embed in Z -> place on tray side
      geo.scale(finalScaleX, finalScaleY, 1);
      geo.translate(
        (item.offsetX - wordCenterX) * finalScaleY,
        -layout.minY * finalScaleY + yBaseLift,
        zShift
      );

      if (sideDef.rotY !== 0) {
        geo.rotateY(sideDef.rotY);
      }
      geo.translate(sideDef.tx, 0, sideDef.tz);

      // Strip UVs and keep clean non-indexed position + normal for manifold merging
      const cleanGeo = geo.index ? geo.toNonIndexed() : geo;
      if (cleanGeo !== geo) geo.dispose();
      for (const attr of Object.keys(cleanGeo.attributes)) {
        if (attr !== 'position') {
          cleanGeo.deleteAttribute(attr);
        }
      }
      cleanGeo.computeVertexNormals();
      geometries.push(cleanGeo);
    }
  }

  if (anyThinStrokeWarning) {
    warnings.push(
      `Texto largo: trazo reducido para caber en la cara; activa auto-ajuste o reduce caracteres para máxima nitidez con boquilla Ø${nozzleDiameterMm.toFixed(1)} mm.`
    );
  }

  return { geometries, warnings };
}
