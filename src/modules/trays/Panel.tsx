import React, { useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Cloud,
  Columns2,
  Disc,
  Download,
  Heart,
  Layers,
  LayoutGrid,
  Lock,
  Moon,
  Package,
  PanelTop,
  PawPrint,
  Puzzle,
  RectangleHorizontal,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Unlock,
  Waves,
} from 'lucide-react';
import {
  applyKitPieceWithDNA,
  captureKitAestheticDNA,
  computeKitScaledDensity,
  TRAY_KIT_PIECES,
  TrayKitAestheticDNA,
  TrayKitPieceId,
  TrayKitSilhouette,
} from './kitPresets';
import {
  TrayConfig,
  TrayDivisionStyle,
  TrayFdmReport,
  TrayGrid2x2Layout,
  TrayInterior,
  TrayLidKnobStyle,
  TrayLidPlacement,
  TrayLidStyle,
  TrayPattern,
  TrayQuiltAccent,
  TrayQuiltStyle,
  TrayRimCurveStyle,
  TrayRimProfile,
  TrayShape,
  TrayTextBevelStyle,
  TrayTextSideId,
} from './types';

const TEXT_SIDE_OPTIONS: Array<{ id: TrayTextSideId; label: string; short: string }> = [
  { id: 'front', label: 'Frente (+Z)', short: 'Frente' },
  { id: 'back', label: 'Atrás (-Z)', short: 'Atrás' },
  { id: 'left', label: 'Izquierda (-X)', short: 'Izq.' },
  { id: 'right', label: 'Derecha (+X)', short: 'Der.' },
];

const TEXT_BEVEL_OPTIONS: Array<{ id: TrayTextBevelStyle; label: string }> = [
  { id: 'rounded', label: 'Redondeado' },
  { id: 'chamfer', label: 'Bisel 45°' },
  { id: 'flat', label: 'Plano' },
];

const RIM_PROFILE_OPTIONS: Array<{
  id: TrayRimProfile;
  label: string;
  desc: string;
}> = [
  {
    id: 'rounded',
    label: 'Curvo Homogéneo',
    desc: 'Arco continuo sin aristas',
  },
  {
    id: 'inner-roll',
    label: 'Labio Interior',
    desc: 'Caída curva suave al cuenco',
  },
  {
    id: 'beveled',
    label: 'Biselado 45°',
    desc: 'Chaflán limpio FDM',
  },
  {
    id: 'flat',
    label: 'Plano Clásico',
    desc: 'Micro-bisel de borde',
  },
];

const RIM_CURVE_OPTIONS: Array<{
  id: TrayRimCurveStyle;
  label: string;
  desc: string;
}> = [
  {
    id: 'ergonomic',
    label: 'Frente Bajo / Atrás Alto (ergonómico)',
    desc: 'Acceso frontal cómodo y respaldo elevado',
  },
  {
    id: 'symmetric',
    label: 'Olas Simétricas por Lado',
    desc: 'Ondulación espejada en caras opuestas',
  },
  {
    id: 'continuous',
    label: 'Onda Continua Perimetral',
    desc: 'Flujo continuo de olas alrededor del borde',
  },
];

interface TrayGeneratorPanelProps {
  config: TrayConfig;
  onChangeConfig: (next: TrayConfig) => void;
  compartmentCount: number;
  triangleCount: number;
  fdmReport: TrayFdmReport | null;
  nozzleDiameter: number;
  hasSeparateParts: boolean;
  hasSeparateLid: boolean;
  onExportFullSTL: () => void;
  onExportTraySTL: () => void;
  onExportStandSTL: () => void;
  onExportLidSTL: () => void;
}

const SHAPE_OPTIONS: Array<{ id: TrayShape; label: string; icon: React.ReactNode }> = [
  { id: 'circular', label: 'Circular', icon: <Circle className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'oval', label: 'Ovalada', icon: <Circle className="w-4 h-3 shrink-0" /> },
  { id: 'capsule', label: 'Cápsula', icon: <RectangleHorizontal className="w-3.5 h-3.5 rounded-full shrink-0" /> },
  { id: 'rectangular', label: 'Rectangular', icon: <RectangleHorizontal className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'heart', label: 'Corazón', icon: <Heart className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'paw', label: 'Pata de Gato', icon: <PawPrint className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'cloud', label: 'Nube', icon: <Cloud className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'crescent', label: 'Luna Creciente', icon: <Moon className="w-3.5 h-3.5 shrink-0" /> },
  {
    id: 'arch',
    label: 'Rect. Lado Curvo',
    icon: (
      <svg viewBox="0 0 16 12" className="w-3.5 h-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M1.5 1.5 H10 A4.5 4.5 0 0 1 10 10.5 H1.5 Z" />
      </svg>
    ),
  },
];

const PATTERN_OPTIONS: Array<{
  id: TrayPattern;
  label: string;
  desc: string;
  defaultDepthMm: number;
}> = [
  { id: 'pleated', label: 'Líneas Verticales Finas', desc: 'Plisado delicado 0.8–1.5 mm', defaultDepthMm: 1.1 },
  { id: 'pillars', label: 'Cilindros Cerámicos', desc: 'Columnas completas + curva S', defaultDepthMm: 3.0 },
  { id: 'melt', label: 'Efecto Derretido', desc: 'Charco orgánico base (0% sop.)', defaultDepthMm: 13.0 },
  { id: 'puffy-cloud', label: 'Nube Mullida 3D', desc: 'Doble nivel cúmulo (≤42° FDM)', defaultDepthMm: 8.5 },
  { id: 'quilted', label: 'Acolchado / Capitoné', desc: 'Romboidal o almohadón + moño', defaultDepthMm: 2.2 },
  { id: 'text', label: 'Letras en Relieve 3D', desc: 'Texto personalizable (4 lados)', defaultDepthMm: 2.8 },
  { id: 'knit', label: 'Punto de Tejido', desc: 'Espiga suave entrelazada', defaultDepthMm: 1.8 },
  { id: 'waves', label: 'Olas de Mar', desc: 'Ondas fluidas en fase Z', defaultDepthMm: 1.8 },
  { id: 'bubbles', label: 'Burbujas Homogéneas', desc: 'Acolchado + borde liso 4 mm', defaultDepthMm: 2.0 },
  { id: 'pearls', label: 'Perlas Suaves', desc: 'Borde de cuentas esféricas', defaultDepthMm: 2.2 },
  { id: 'cloud', label: 'Nube / Pétalo', desc: 'Ondas orgánicas redondeadas', defaultDepthMm: 2.0 },
];

const TRAY_PRESETS: Array<{ label: string; patch: Partial<TrayConfig> }> = [
  {
    label: 'Tocador Plisado',
    patch: {
      shape: 'capsule',
      widthMm: 185,
      lengthMm: 95,
      heightMm: 28,
      pattern: 'pleated',
      patternDepthMm: 1.1,
      patternDensity: 32,
      interior: 'concave',
      divisionStyle: 'grid',
      divisionsX: 2,
      divisionsZ: 1,
      modularStandEnabled: false,
    },
  },
  {
    label: 'Modular 2 Colores',
    patch: {
      shape: 'rectangular',
      widthMm: 175,
      lengthMm: 105,
      heightMm: 28,
      bottomThicknessMm: 4.5,
      pattern: 'knit',
      patternDepthMm: 1.8,
      patternDensity: 24,
      interior: 'concave',
      divisionStyle: 'grid',
      divisionsX: 2,
      divisionsZ: 1,
      modularStandEnabled: true,
      dovetailToleranceMm: 0.2,
      phoneTiltDeg: 62,
      phoneTowerHeightMm: 108,
      watchTowerHeightMm: 54,
    },
  },
  {
    label: 'Burbujas Borde 4mm',
    patch: {
      shape: 'oval',
      widthMm: 175,
      lengthMm: 115,
      heightMm: 30,
      pattern: 'bubbles',
      patternDepthMm: 2.0,
      patternDensity: 24,
      interior: 'concave',
      divisionStyle: 'grid',
      divisionsX: 1,
      divisionsZ: 1,
      modularStandEnabled: false,
    },
  },
  {
    label: 'Joyero Perlas',
    patch: {
      shape: 'circular',
      widthMm: 125,
      lengthMm: 125,
      heightMm: 28,
      pattern: 'pearls',
      patternDepthMm: 2.2,
      patternDensity: 28,
      interior: 'concave',
      divisionStyle: 'grid',
      divisionsX: 2,
      divisionsZ: 2,
      modularStandEnabled: false,
    },
  },
  {
    label: 'Cilindros Cerámicos',
    patch: {
      shape: 'circular',
      widthMm: 165,
      lengthMm: 165,
      heightMm: 30,
      wallThicknessMm: 5.0,
      bottomThicknessMm: 5.0,
      rimProfile: 'rounded',
      rimRoundness: 0.95,
      pattern: 'pillars',
      patternDepthMm: 3.0,
      patternDensity: 34,
      pillarTiltDeg: 0,
      interior: 'concave',
      divisionStyle: 'grid',
      divisionsX: 1,
      divisionsZ: 1,
      variableHeightEnabled: true,
      rimCurveStyle: 'ergonomic',
      rimAmplitudeMm: 12,
      modularStandEnabled: false,
    },
  },
  {
    label: 'Nombre 3D (SOPHIA)',
    patch: {
      shape: 'rectangular',
      widthMm: 175,
      lengthMm: 78,
      heightMm: 46,
      wallThicknessMm: 4.5,
      bottomThicknessMm: 4.5,
      rimProfile: 'rounded',
      rimRoundness: 0.85,
      pattern: 'text',
      textSides: {
        front: { enabled: true, text: 'SOPHIA' },
        back: { enabled: false, text: '' },
        left: { enabled: false, text: '' },
        right: { enabled: false, text: '' },
      },
      textDepthMm: 3.0,
      textBevelStyle: 'rounded',
      textBevelMm: 0.65,
      textLetterSpacingMm: -0.6,
      textScaleX: 0.95,
      textAutoResizeEnabled: true,
      interior: 'straight',
      divisionStyle: 'grid',
      divisionsX: 3,
      divisionsZ: 1,
      dividerThicknessMm: 2.2,
      variableHeightEnabled: false,
      modularStandEnabled: false,
    },
  },
  {
    label: 'Corazón Radial',
    patch: {
      shape: 'heart',
      widthMm: 168,
      lengthMm: 155,
      heightMm: 52,
      wallThicknessMm: 5.0,
      bottomThicknessMm: 4.5,
      rimProfile: 'rounded',
      rimRoundness: 0.95,
      pattern: 'pillars',
      patternDepthMm: 2.8,
      patternDensity: 36,
      pillarTiltDeg: 26,
      interior: 'straight',
      divisionStyle: 'radial',
      centerCircleDiameterMm: 52,
      radialSpokeCount: 3,
      radialRotationDeg: 0,
      dividerThicknessMm: 2.2,
      variableHeightEnabled: false,
      modularStandEnabled: false,
    },
  },
  {
    label: 'Corazón Derretido',
    patch: {
      shape: 'heart',
      widthMm: 165,
      lengthMm: 152,
      heightMm: 54,
      wallThicknessMm: 5.0,
      bottomThicknessMm: 4.5,
      rimProfile: 'rounded',
      rimRoundness: 0.95,
      pattern: 'melt',
      patternDensity: 10,
      meltSpreadMm: 14,
      meltHeightRatio: 0.82,
      meltSeedDeg: 18,
      interior: 'straight',
      divisionStyle: 'grid',
      divisionsX: 3,
      divisionsZ: 3,
      dividerThicknessMm: 2.4,
      variableHeightEnabled: false,
      modularStandEnabled: false,
    },
  },
  {
    label: 'Pañuelera con Tapa',
    patch: {
      shape: 'rectangular',
      widthMm: 185,
      lengthMm: 115,
      heightMm: 74,
      wallThicknessMm: 4.5,
      bottomThicknessMm: 4.0,
      rimProfile: 'rounded',
      rimRoundness: 0.85,
      pattern: 'pillars',
      patternDepthMm: 2.6,
      patternDensity: 34,
      pillarTiltDeg: 0,
      interior: 'straight',
      divisionStyle: 'grid',
      divisionsX: 1,
      divisionsZ: 1,
      variableHeightEnabled: false,
      modularStandEnabled: false,
      lidEnabled: true,
      lidStyle: 'slot',
      lidPlacement: 'fitted',
      lidThicknessMm: 3.2,
      lidToleranceMm: 0.3,
      lidLipHeightMm: 4.0,
      lidSlotLengthMm: 108,
      lidSlotWidthMm: 22,
    },
  },
  {
    label: 'Capitoné Rombo + Moño',
    patch: {
      shape: 'capsule',
      widthMm: 185,
      lengthMm: 95,
      heightMm: 26,
      wallThicknessMm: 4.5,
      bottomThicknessMm: 4.0,
      rimProfile: 'rounded',
      rimRoundness: 0.9,
      pattern: 'quilted',
      quiltStyle: 'diamond',
      quiltAccent: 'front-bow',
      patternDepthMm: 1.6,
      patternDensity: 18,
      interior: 'concave',
      divisionStyle: 'grid',
      divisionsX: 1,
      divisionsZ: 1,
      variableHeightEnabled: false,
      modularStandEnabled: false,
    },
  },
  {
    label: 'Almohadón + Moños',
    patch: {
      shape: 'rectangular',
      widthMm: 165,
      lengthMm: 112,
      heightMm: 72,
      wallThicknessMm: 4.5,
      bottomThicknessMm: 4.5,
      rimProfile: 'rounded',
      rimRoundness: 0.9,
      pattern: 'quilted',
      quiltStyle: 'tufted',
      quiltAccent: 'grid-bows',
      patternDepthMm: 2.4,
      patternDensity: 16,
      interior: 'straight',
      divisionStyle: 'grid',
      divisionsX: 3,
      divisionsZ: 2,
      dividerThicknessMm: 3.2,
      variableHeightEnabled: false,
      modularStandEnabled: false,
    },
  },
  {
    label: 'Pata de Gato Radial',
    patch: {
      shape: 'paw',
      widthMm: 170,
      lengthMm: 156,
      heightMm: 50,
      wallThicknessMm: 5.0,
      bottomThicknessMm: 4.5,
      rimProfile: 'rounded',
      rimRoundness: 0.95,
      pattern: 'pillars',
      patternDepthMm: 2.6,
      patternDensity: 36,
      pillarTiltDeg: 22,
      interior: 'straight',
      divisionStyle: 'radial',
      centerCircleDiameterMm: 56,
      radialSpokeCount: 5,
      radialRotationDeg: 0,
      dividerThicknessMm: 2.4,
      variableHeightEnabled: false,
      modularStandEnabled: false,
    },
  },
  {
    label: 'Nube Mullida 3D',
    patch: {
      shape: 'cloud',
      widthMm: 174,
      lengthMm: 112,
      heightMm: 58,
      wallThicknessMm: 5.0,
      bottomThicknessMm: 4.5,
      rimProfile: 'rounded',
      rimRoundness: 1.0,
      pattern: 'puffy-cloud',
      patternDensity: 8,
      puffyCloudDepthMm: 8.5,
      interior: 'straight',
      divisionStyle: 'grid',
      divisionsX: 1,
      divisionsZ: 1,
      gridSplitX: 0.5,
      gridSplitZ: 0.5,
      grid2x2Layout: 'cross',
      variableHeightEnabled: true,
      rimCurveStyle: 'symmetric',
      rimAmplitudeMm: 16,
      rimWaveCount: 1,
      rimPhaseDeg: 0,
      modularStandEnabled: false,
    },
  },
  {
    label: 'Luna Creciente',
    patch: {
      shape: 'crescent',
      widthMm: 146,
      lengthMm: 175,
      heightMm: 30,
      wallThicknessMm: 4.5,
      bottomThicknessMm: 4.0,
      rimProfile: 'rounded',
      rimRoundness: 0.95,
      pattern: 'pleated',
      patternDepthMm: 1.1,
      patternDensity: 32,
      interior: 'concave',
      divisionStyle: 'grid',
      divisionsX: 1,
      divisionsZ: 1,
      variableHeightEnabled: false,
      modularStandEnabled: false,
    },
  },
  {
    label: 'Bandeja Arco D',
    patch: {
      shape: 'arch',
      widthMm: 185,
      lengthMm: 105,
      heightMm: 34,
      wallThicknessMm: 4.5,
      bottomThicknessMm: 4.5,
      rimProfile: 'rounded',
      rimRoundness: 0.9,
      pattern: 'pillars',
      patternDepthMm: 2.6,
      patternDensity: 34,
      pillarTiltDeg: 0,
      interior: 'concave',
      divisionStyle: 'grid',
      divisionsX: 2,
      divisionsZ: 1,
      gridSplitX: 0.42,
      gridSplitZ: 0.5,
      grid2x2Layout: 'cross',
      variableHeightEnabled: false,
      modularStandEnabled: false,
    },
  },
];

export const TrayGeneratorPanel: React.FC<TrayGeneratorPanelProps> = ({
  config,
  onChangeConfig,
  compartmentCount,
  triangleCount,
  fdmReport,
  nozzleDiameter,
  hasSeparateParts,
  hasSeparateLid,
  onExportFullSTL,
  onExportTraySTL,
  onExportStandSTL,
  onExportLidSTL,
}) => {
  const [kitDNA, setKitDNA] = useState<TrayKitAestheticDNA | null>(null);
  const [kitSilhouette, setKitSilhouette] = useState<TrayKitSilhouette>('rounded');
  const [kitProportionalScale, setKitProportionalScale] = useState<boolean>(true);
  const [activeKitPieceId, setActiveKitPieceId] = useState<TrayKitPieceId | null>(null);

  const handleToggleKitMode = () => {
    if (kitDNA) {
      setKitDNA(null);
      setActiveKitPieceId(null);
    } else {
      const captured = captureKitAestheticDNA(config);
      setKitDNA(captured);
      if (captured.pattern === 'text') {
        setKitSilhouette('prism');
      }
      setActiveKitPieceId(null);
    }
  };

  const handleRefreshKitDNA = () => {
    const captured = captureKitAestheticDNA(config);
    setKitDNA(captured);
    if (captured.pattern === 'text') {
      setKitSilhouette('prism');
    }
  };

  const handleSelectKitPiece = (
    pieceId: TrayKitPieceId,
    silhouetteOverride?: TrayKitSilhouette,
    proportionalOverride?: boolean
  ) => {
    const dna = kitDNA ?? captureKitAestheticDNA(config);
    if (!kitDNA) setKitDNA(dna);
    const piece = TRAY_KIT_PIECES.find((p) => p.id === pieceId);
    if (!piece) return;
    const effSilhouette = silhouetteOverride ?? kitSilhouette;
    const effProp = proportionalOverride ?? kitProportionalScale;
    setActiveKitPieceId(pieceId);
    onChangeConfig(applyKitPieceWithDNA(config, dna, piece, effSilhouette, effProp));
  };

  const handleChangeKitSilhouette = (nextSil: TrayKitSilhouette) => {
    setKitSilhouette(nextSil);
    if (kitDNA && activeKitPieceId) {
      handleSelectKitPiece(activeKitPieceId, nextSil, kitProportionalScale);
    }
  };

  const handleToggleKitProportional = (checked: boolean) => {
    setKitProportionalScale(checked);
    if (kitDNA && activeKitPieceId) {
      handleSelectKitPiece(activeKitPieceId, kitSilhouette, checked);
    }
  };

  const update = <K extends keyof TrayConfig>(key: K, value: TrayConfig[K]) => {
    if (key === 'widthMm' && config.shape === 'circular') {
      onChangeConfig({
        ...config,
        widthMm: value as number,
        lengthMm: value as number,
      });
      return;
    }
    if (key === 'shape') {
      const nextShape = value as TrayShape;
      const nextLen = nextShape === 'circular' ? config.widthMm : config.lengthMm;
      const nextPattern: TrayPattern =
        nextShape !== 'rectangular' && config.pattern === 'text'
          ? nextShape === 'cloud'
            ? 'puffy-cloud'
            : nextShape === 'heart' || nextShape === 'paw'
            ? 'pillars'
            : 'pleated'
          : config.pattern;
      const nextDensity =
        kitDNA && nextPattern === kitDNA.pattern
          ? computeKitScaledDensity(kitDNA, nextShape, config.widthMm, nextLen, kitProportionalScale)
          : config.patternDensity;
      setActiveKitPieceId(null);
      onChangeConfig({
        ...config,
        shape: nextShape,
        pattern: nextPattern,
        patternDensity: nextDensity,
        lengthMm: nextLen,
      });
      return;
    }
    if (key === 'pattern') {
      const nextPattern = value as TrayPattern;
      if (nextPattern === 'text') {
        onChangeConfig({
          ...config,
          shape: 'rectangular',
          pattern: 'text',
          variableHeightEnabled: false,
        });
        return;
      }
      if (nextPattern === 'melt') {
        const nextLobes =
          config.patternDensity >= 6 && config.patternDensity <= 18
            ? config.patternDensity
            : 10;
        onChangeConfig({
          ...config,
          pattern: 'melt',
          patternDensity: nextLobes,
        });
        return;
      }
      if (nextPattern === 'puffy-cloud') {
        const nextPuffs =
          config.patternDensity >= 6 && config.patternDensity <= 14
            ? config.patternDensity
            : 8;
        onChangeConfig({
          ...config,
          pattern: 'puffy-cloud',
          patternDensity: nextPuffs,
        });
        return;
      }
      if (nextPattern === 'quilted') {
        const nextCells =
          config.patternDensity >= 10 && config.patternDensity <= 32
            ? config.patternDensity
            : 18;
        onChangeConfig({
          ...config,
          pattern: 'quilted',
          patternDensity: nextCells,
          patternDepthMm: Math.max(1.2, Math.min(2.8, config.patternDepthMm < 1.2 ? 2.0 : config.patternDepthMm)),
        });
        return;
      }
      const meta = PATTERN_OPTIONS.find((p) => p.id === nextPattern);
      const nextDensity =
        (config.pattern === 'melt' || config.pattern === 'puffy-cloud') && config.patternDensity < 14
          ? 24
          : config.patternDensity;
      const nextDepth =
        nextPattern === 'pillars'
          ? Math.max(2.4, Math.min(4.2, config.patternDepthMm < 2.2 ? meta?.defaultDepthMm ?? 3.0 : config.patternDepthMm))
          : nextPattern === 'pleated' && config.patternDepthMm > 1.5
          ? 1.1
          : nextPattern !== 'pleated' && config.patternDepthMm < 1.4
          ? meta?.defaultDepthMm ?? 1.8
          : Math.min(3.5, config.patternDepthMm);
      onChangeConfig({
        ...config,
        pattern: nextPattern,
        patternDepthMm: nextDepth,
        patternDensity: nextDensity,
      });
      return;
    }
    onChangeConfig({ ...config, [key]: value });
  };

  return (
    <div className="flex-1 flex flex-col overflow-y-auto cad-scroll">
      {/* Title & Presets */}
      <div className="p-4 border-b border-[#262D3B] space-y-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <Columns2 className="w-4 h-4 text-amber-400 shrink-0" />
            <h2 className="text-sm font-semibold tracking-tight text-white">
              Estudio Paramétrico: Bandejas y Organizadores
            </h2>
          </div>
          <p className="text-[11px] text-slate-400 leading-snug">
            Geometría paramétrica cerrada lista para imprimir · Actualización instantánea en 3D.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {TRAY_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => onChangeConfig({ ...config, ...preset.patch })}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#262D3B] bg-[#0E1117] hover:border-amber-500/60 text-[11px] text-slate-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3 h-3 text-amber-400 shrink-0" />
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Section 1: 4 Formas Base + Soporte Encastrable Modular */}
      <div className="p-4 border-b border-[#262D3B] space-y-3">
        <span className="block text-xs font-semibold text-slate-200">
          Forma de la bandeja
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {SHAPE_OPTIONS.map((opt) => {
            const active = config.shape === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => update('shape', opt.id)}
                className={`inline-flex items-center gap-2 px-2.5 py-2 rounded-md border text-[11px] font-medium text-left leading-tight transition-colors cursor-pointer ${
                  opt.id === 'arch' ? 'col-span-2' : ''
                } ${
                  active
                    ? 'bg-[#1D2432] border-amber-500/70 text-amber-400'
                    : 'bg-[#0E1117] border-[#242B38] text-slate-300 hover:border-slate-500 hover:text-white'
                }`}
              >
                {opt.icon}
                <span>{opt.label}</span>
                {opt.id === 'arch' && (
                  <span className="ml-auto text-[10px] font-normal text-slate-400">
                    Rectángulo con un extremo semicircular
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Modular Dovetail Stand Checkbox */}
        <label className="flex items-center justify-between gap-2.5 pt-2.5 border-t border-[#202736] cursor-pointer select-none">
          <div className="flex items-start gap-2 min-w-0">
            <Puzzle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-200 leading-snug">
                Añadir soporte encastrable (Celular + Reloj)
              </div>
              <div className="text-[10px] text-slate-400 leading-tight mt-0.5">
                Cola de milano inferior · Impresión acostada 0% soportes
              </div>
            </div>
          </div>
          <div className="relative shrink-0">
            <input
              type="checkbox"
              checked={config.modularStandEnabled}
              onChange={(e) => update('modularStandEnabled', e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-9 h-5 rounded-full bg-[#0E1117] border border-[#2D3648] peer-checked:bg-amber-500/25 peer-checked:border-amber-500 transition-colors" />
            <div className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-slate-400 peer-checked:translate-x-4 peer-checked:bg-amber-400 transition-transform" />
          </div>
        </label>

        {config.modularStandEnabled && (
          <div className="p-3 rounded-lg bg-[#0E1117] border border-amber-500/35 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-amber-400">
                Sistema Encastre Dovetail · Tope Ciego
              </span>
              <span className="text-[10px] font-mono text-emerald-400">
                +25 mm a la derecha
              </span>
            </div>

            {/* Tolerancia de Encastre (0.10 - 0.35 mm, default 0.20 mm) */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-200 font-medium">Tolerancia de Encastre</span>
                <span className="font-mono text-amber-400 font-semibold tabular-nums">
                  {config.dovetailToleranceMm.toFixed(2)} mm
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={0.35}
                step={0.01}
                value={config.dovetailToleranceMm}
                onChange={(e) => update('dovetailToleranceMm', parseFloat(e.target.value))}
                className="w-full cad-slider"
              />
              <div className="flex justify-between text-[9px] font-mono text-slate-500">
                <span>0.10 Ajustado</span>
                <span>0.20 Estándar</span>
                <span>0.35 Holgado</span>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-300">Inclinación cinta celular</span>
                <span className="font-mono text-sky-400 font-semibold tabular-nums">
                  {config.phoneTiltDeg}°
                </span>
              </div>
              <input
                type="range"
                min={58}
                max={70}
                step={1}
                value={config.phoneTiltDeg}
                onChange={(e) => update('phoneTiltDeg', parseInt(e.target.value, 10))}
                className="w-full cad-slider"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300">Alto celular</span>
                  <span className="font-mono text-slate-200 tabular-nums">
                    {config.phoneTowerHeightMm} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={90}
                  max={130}
                  step={1}
                  value={config.phoneTowerHeightMm}
                  onChange={(e) => update('phoneTowerHeightMm', parseInt(e.target.value, 10))}
                  className="w-full cad-slider"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300">Alto reloj</span>
                  <span className="font-mono text-emerald-400 tabular-nums">
                    {config.watchTowerHeightMm} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={45}
                  max={64}
                  step={1}
                  value={config.watchTowerHeightMm}
                  onChange={(e) => update('watchTowerHeightMm', parseInt(e.target.value, 10))}
                  className="w-full cad-slider"
                />
              </div>
            </div>

            {/* Export buttons for full bed OR separate 2-color STLs */}
            <div className="pt-2 border-t border-[#202736] space-y-1.5">
              <button
                type="button"
                onClick={onExportFullSTL}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-semibold transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                STL Completo (Ambas piezas en cama)
              </button>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={onExportTraySTL}
                  disabled={!hasSeparateParts}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-[#2D3648] bg-[#141923] hover:border-amber-500/60 hover:text-amber-300 disabled:opacity-40 text-[11px] font-medium text-slate-200 transition-colors cursor-pointer"
                >
                  <Layers className="w-3 h-3 shrink-0" />
                  Bandeja (.STL)
                </button>
                <button
                  type="button"
                  onClick={onExportStandSTL}
                  disabled={!hasSeparateParts}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-[#2D3648] bg-[#141923] hover:border-sky-400/60 hover:text-sky-300 disabled:opacity-40 text-[11px] font-medium text-slate-200 transition-colors cursor-pointer"
                >
                  <Puzzle className="w-3 h-3 shrink-0" />
                  Soporte (.STL)
                </button>
              </div>
              <div className="text-[10px] text-slate-400 text-center">
                Ideal para imprimir bandeja y soporte en dos colores
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Section 2: Medidas (Ancho, Largo, Alto, Pared, Base) */}
      <div className="p-4 border-b border-[#262D3B] space-y-3">
        <span className="block text-xs font-semibold text-slate-200">
          Medidas principales (mm)
        </span>

        {/* Ancho / Diámetro */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-amber-400 font-medium">
              {config.shape === 'circular' ? 'Diámetro (Ancho)' : 'Ancho (X)'}
            </span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={50}
                max={330}
                step={1}
                value={config.widthMm}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (!Number.isNaN(v)) update('widthMm', Math.max(50, Math.min(330, v)));
                }}
                className="w-16 text-right font-mono text-xs tabular-nums bg-[#0E1117] border border-[#262D3B] rounded px-1.5 py-0.5 text-slate-100 focus:outline-none focus:border-amber-500"
              />
              <span className="text-[11px] font-mono text-slate-500">mm</span>
            </div>
          </div>
          <input
            type="range"
            min={50}
            max={330}
            step={1}
            value={config.widthMm}
            onChange={(e) => update('widthMm', parseFloat(e.target.value))}
            className="w-full cad-slider"
          />
        </div>

        {/* Largo */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span
              className={`font-medium ${
                config.shape === 'circular' ? 'text-slate-500' : 'text-sky-400'
              }`}
            >
              Largo (Z)
            </span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={50}
                max={330}
                step={1}
                disabled={config.shape === 'circular'}
                value={config.shape === 'circular' ? config.widthMm : config.lengthMm}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (!Number.isNaN(v)) update('lengthMm', Math.max(50, Math.min(330, v)));
                }}
                className="w-16 text-right font-mono text-xs tabular-nums bg-[#0E1117] border border-[#262D3B] rounded px-1.5 py-0.5 text-slate-100 disabled:opacity-45 focus:outline-none focus:border-amber-500"
              />
              <span className="text-[11px] font-mono text-slate-500">mm</span>
            </div>
          </div>
          <input
            type="range"
            min={50}
            max={330}
            step={1}
            disabled={config.shape === 'circular'}
            value={config.shape === 'circular' ? config.widthMm : config.lengthMm}
            onChange={(e) => update('lengthMm', parseFloat(e.target.value))}
            className="w-full cad-slider disabled:opacity-40"
          />
        </div>

        {/* Alto */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-emerald-400 font-medium">Alto (Y)</span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={14}
                max={130}
                step={1}
                value={config.heightMm}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (!Number.isNaN(v)) update('heightMm', Math.max(14, Math.min(130, v)));
                }}
                className="w-16 text-right font-mono text-xs tabular-nums bg-[#0E1117] border border-[#262D3B] rounded px-1.5 py-0.5 text-slate-100 focus:outline-none focus:border-amber-500"
              />
              <span className="text-[11px] font-mono text-slate-500">mm</span>
            </div>
          </div>
          <input
            type="range"
            min={14}
            max={130}
            step={1}
            value={config.heightMm}
            onChange={(e) => update('heightMm', parseFloat(e.target.value))}
            className="w-full cad-slider"
          />
        </div>

        {/* Pared y Base */}
        <div className="grid grid-cols-2 gap-3 pt-1">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Pared</span>
              <span className="font-mono text-slate-200 tabular-nums">
                {config.wallThicknessMm.toFixed(1)} mm
              </span>
            </div>
            <input
              type="range"
              min={2.5}
              max={10}
              step={0.5}
              value={config.wallThicknessMm}
              onChange={(e) => update('wallThicknessMm', parseFloat(e.target.value))}
              className="w-full cad-slider"
            />
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Base</span>
              <span className="font-mono text-slate-200 tabular-nums">
                {config.bottomThicknessMm.toFixed(1)} mm
              </span>
            </div>
            <input
              type="range"
              min={2.5}
              max={12}
              step={0.5}
              value={config.bottomThicknessMm}
              onChange={(e) => update('bottomThicknessMm', parseFloat(e.target.value))}
              className="w-full cad-slider"
            />
          </div>
        </div>
      </div>

      {/* Section 2.5: Perfil y Suavizado del Borde Superior */}
      <div className="p-4 border-b border-[#262D3B] space-y-3">
        <div className="flex items-center justify-between">
          <span className="block text-xs font-semibold text-slate-200">
            Borde superior (unión homogénea)
          </span>
          <span className="text-[10px] font-mono text-amber-400 tabular-nums">
            R {fdmReport ? fdmReport.effectiveRimRadiusMm.toFixed(2) : (config.wallThicknessMm * 0.45).toFixed(2)} mm
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {RIM_PROFILE_OPTIONS.map((opt) => {
            const active = config.rimProfile === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => update('rimProfile', opt.id)}
                className={`px-2.5 py-2 rounded-md border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1D2432] border-amber-500/70 text-white'
                    : 'bg-[#0E1117] border-[#242B38] text-slate-300 hover:border-slate-500'
                }`}
              >
                <div
                  className={`text-[11px] font-semibold leading-tight ${
                    active ? 'text-amber-400' : ''
                  }`}
                >
                  {opt.label}
                </div>
                <div className="text-[10px] text-slate-400 truncate mt-0.5">{opt.desc}</div>
              </button>
            );
          })}
        </div>

        {config.rimProfile !== 'flat' && (
          <div className="space-y-1 pt-0.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300">
                {config.rimProfile === 'beveled' ? 'Amplitud del bisel' : 'Curvatura del borde'}
              </span>
              <span className="font-mono text-amber-400 font-semibold tabular-nums">
                {Math.round(config.rimRoundness * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.15}
              max={1}
              step={0.05}
              value={config.rimRoundness}
              onChange={(e) => update('rimRoundness', parseFloat(e.target.value))}
              className="w-full cad-slider"
            />
            <div className="flex justify-between text-[9px] font-mono text-slate-500">
              <span>Sutil</span>
              <span>Equilibrado</span>
              <span>Máximo FDM</span>
            </div>
          </div>
        )}
      </div>

      {/* Section 3: 6 Patrones Exteriores Elegantes */}
      <div className="p-4 border-b border-[#262D3B] space-y-3">
        <div className="flex items-center justify-between">
          <span className="block text-xs font-semibold text-slate-200">
            Patrón exterior (acabado cerámico)
          </span>
          <span className="text-[10px] font-mono text-slate-500">Arco uniforme</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {PATTERN_OPTIONS.map((opt) => {
            const active = config.pattern === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => update('pattern', opt.id)}
                className={`px-2.5 py-2 rounded-md border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1D2432] border-amber-500/70 text-white'
                    : 'bg-[#0E1117] border-[#242B38] text-slate-300 hover:border-slate-500'
                }`}
              >
                <div
                  className={`text-[11px] font-semibold leading-tight ${
                    active ? 'text-amber-400' : ''
                  }`}
                >
                  {opt.label}
                </div>
                <div className="text-[10px] text-slate-400 truncate mt-0.5">{opt.desc}</div>
              </button>
            );
          })}
        </div>

        {config.pattern === 'text' ? (
          <div className="p-3 rounded-lg bg-[#0E1117] border border-amber-500/35 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-amber-400">
                Tipografía 3D Incrustada (4 lados)
              </span>
              <span className="text-[10px] font-mono text-emerald-400">
                AMS / CFS listo
              </span>
            </div>

            {/* 4-Side Independent Toggles */}
            <div className="space-y-1.5">
              <span className="block text-[10px] font-medium text-slate-400">
                Activar caras con texto independiente
              </span>
              <div className="grid grid-cols-4 gap-1">
                {TEXT_SIDE_OPTIONS.map((side) => {
                  const active = config.textSides[side.id].enabled;
                  return (
                    <button
                      key={side.id}
                      type="button"
                      onClick={() =>
                        update('textSides', {
                          ...config.textSides,
                          [side.id]: {
                            ...config.textSides[side.id],
                            enabled: !active,
                            text:
                              !active && !config.textSides[side.id].text
                                ? config.textSides.front.text || 'SOPHIA'
                                : config.textSides[side.id].text,
                          },
                        })
                      }
                      className={`py-1.5 px-1 rounded border text-[10px] font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                          : 'bg-[#141923] border-[#262D3B] text-slate-400 hover:text-white'
                      }`}
                    >
                      {side.short}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Text Inputs for each active side */}
            <div className="space-y-2">
              {TEXT_SIDE_OPTIONS.filter((s) => config.textSides[s.id].enabled).map((side) => (
                <div key={side.id} className="space-y-1">
                  <label className="flex items-center justify-between text-[10px] text-slate-300 font-medium">
                    <span>Texto · {side.label}</span>
                    <span className="font-mono text-slate-500">
                      {config.textSides[side.id].text.trim().length} car.
                    </span>
                  </label>
                  <input
                    type="text"
                    maxLength={22}
                    placeholder="Escribe una palabra..."
                    value={config.textSides[side.id].text}
                    onChange={(e) =>
                      update('textSides', {
                        ...config.textSides,
                        [side.id]: {
                          ...config.textSides[side.id],
                          text: e.target.value,
                        },
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-md bg-[#141923] border border-[#2D3648] text-xs font-semibold tracking-wide text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                  />
                </div>
              ))}
            </div>

            {/* Auto-resize side to fit word */}
            <label className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#202736] cursor-pointer select-none">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-200 leading-tight">
                  Auto-ampliar lado si la palabra no cabe
                </div>
                <div className="text-[10px] text-slate-400 leading-tight mt-0.5">
                  Mantiene trazo grueso imprimible sin recortar letras
                </div>
              </div>
              <div className="relative shrink-0">
                <input
                  type="checkbox"
                  checked={config.textAutoResizeEnabled}
                  onChange={(e) => update('textAutoResizeEnabled', e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-8 h-4.5 rounded-full bg-[#141923] border border-[#2D3648] peer-checked:bg-amber-500/25 peer-checked:border-amber-500 transition-colors" />
                <div className="absolute top-0.5 left-0.5 w-3.5 h-3.5 rounded-full bg-slate-400 peer-checked:translate-x-3.5 peer-checked:bg-amber-400 transition-transform" />
              </div>
            </label>

            {/* Spacing & Condense (Width Scale) */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-300">Espaciado</span>
                  <span className="font-mono text-amber-400 tabular-nums">
                    {config.textLetterSpacingMm > 0 ? '+' : ''}
                    {config.textLetterSpacingMm.toFixed(1)} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={-2.5}
                  max={4.0}
                  step={0.1}
                  value={config.textLetterSpacingMm}
                  onChange={(e) => update('textLetterSpacingMm', parseFloat(e.target.value))}
                  className="w-full cad-slider"
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-300">Estrechar letra</span>
                  <span className="font-mono text-sky-400 tabular-nums">
                    {Math.round(config.textScaleX * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.65}
                  max={1.15}
                  step={0.05}
                  value={config.textScaleX}
                  onChange={(e) => update('textScaleX', parseFloat(e.target.value))}
                  className="w-full cad-slider"
                />
              </div>
            </div>

            {/* Depth & Bevel Intensity */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-300">Profundidad</span>
                  <span className="font-mono text-amber-400 tabular-nums">
                    {config.textDepthMm.toFixed(1)} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={1.2}
                  max={5.0}
                  step={0.2}
                  value={config.textDepthMm}
                  onChange={(e) => update('textDepthMm', parseFloat(e.target.value))}
                  className="w-full cad-slider"
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span
                    className={
                      config.textBevelStyle === 'flat' ? 'text-slate-500' : 'text-slate-300'
                    }
                  >
                    Bisel letra
                  </span>
                  <span className="font-mono text-slate-200 tabular-nums">
                    {config.textBevelStyle === 'flat'
                      ? '0.0 mm'
                      : `${config.textBevelMm.toFixed(2)} mm`}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={1.2}
                  step={0.05}
                  disabled={config.textBevelStyle === 'flat'}
                  value={config.textBevelMm}
                  onChange={(e) => update('textBevelMm', parseFloat(e.target.value))}
                  className="w-full cad-slider disabled:opacity-40"
                />
              </div>
            </div>

            {/* Bevel Style Selector */}
            <div className="grid grid-cols-3 gap-1">
              {TEXT_BEVEL_OPTIONS.map((opt) => {
                const active = config.textBevelStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => update('textBevelStyle', opt.id)}
                    className={`py-1.5 px-1.5 rounded border text-[10px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1D2432] border-amber-500/70 text-amber-400 font-semibold'
                        : 'bg-[#141923] border-[#242B38] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        ) : config.pattern === 'melt' ? (
          <div className="p-3 rounded-lg bg-[#0E1117] border border-amber-500/35 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-amber-400">
                Efecto Derretido Orgánico (Charco FDM)
              </span>
              <span className="text-[10px] font-mono text-emerald-400">
                0° voladizo
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-300">Extensión charco</span>
                  <span className="font-mono text-amber-400 font-semibold tabular-nums">
                    +{config.meltSpreadMm.toFixed(1)} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={20}
                  step={0.5}
                  value={config.meltSpreadMm}
                  onChange={(e) => update('meltSpreadMm', parseFloat(e.target.value))}
                  className="w-full cad-slider"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-300">Lóbulos / pliegues</span>
                  <span className="font-mono text-slate-200 font-semibold tabular-nums">
                    {Math.max(6, Math.min(18, config.patternDensity))}
                  </span>
                </div>
                <input
                  type="range"
                  min={6}
                  max={18}
                  step={1}
                  value={Math.max(6, Math.min(18, config.patternDensity))}
                  onChange={(e) => update('patternDensity', parseInt(e.target.value, 10))}
                  className="w-full cad-slider"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-300">Altura pliegues</span>
                  <span className="font-mono text-emerald-400 tabular-nums">
                    {Math.round(config.meltHeightRatio * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.35}
                  max={0.95}
                  step={0.05}
                  value={config.meltHeightRatio}
                  onChange={(e) => update('meltHeightRatio', parseFloat(e.target.value))}
                  className="w-full cad-slider"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-300">Variación (fase)</span>
                  <span className="font-mono text-sky-400 tabular-nums">
                    {config.meltSeedDeg}°
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={360}
                  step={10}
                  value={config.meltSeedDeg}
                  onChange={(e) => update('meltSeedDeg', parseInt(e.target.value, 10))}
                  className="w-full cad-slider"
                />
              </div>
            </div>
          </div>
        ) : config.pattern === 'puffy-cloud' ? (
          <div className="p-3 rounded-lg bg-[#0E1117] border border-amber-500/35 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-amber-400">
                Volumen Nube Mullida 3D (2 niveles)
              </span>
              <span className="text-[10px] font-mono text-emerald-400">
                ≤42° FDM · 0% sop.
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-300">Volumen abombado</span>
                  <span className="font-mono text-amber-400 font-semibold tabular-nums">
                    +{config.puffyCloudDepthMm.toFixed(1)} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={3}
                  max={14}
                  step={0.5}
                  value={config.puffyCloudDepthMm}
                  onChange={(e) => update('puffyCloudDepthMm', parseFloat(e.target.value))}
                  className="w-full cad-slider"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-300">Lóbulos por nivel</span>
                  <span className="font-mono text-slate-200 font-semibold tabular-nums">
                    {Math.max(6, Math.min(14, config.patternDensity))}
                  </span>
                </div>
                <input
                  type="range"
                  min={6}
                  max={14}
                  step={1}
                  value={Math.max(6, Math.min(14, config.patternDensity))}
                  onChange={(e) => update('patternDensity', parseInt(e.target.value, 10))}
                  className="w-full cad-slider"
                />
              </div>
            </div>

            <p className="text-[10px] text-slate-400 leading-tight">
              Doble fila escalonada de lóbulos esféricos con limitador automático de voladizo ≤42° para imprimir sin soportes.
            </p>
          </div>
        ) : config.pattern === 'quilted' ? (
          <div className="p-3 rounded-lg bg-[#0E1117] border border-amber-500/35 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-amber-400">
                Acolchado / Capitoné FDM
              </span>
              <span className="text-[10px] font-mono text-emerald-400">
                0% soportes
              </span>
            </div>

            {/* Sub-estilo: Romboidal vs Almohadón */}
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  {
                    id: 'diamond',
                    label: 'Romboidal (Diamond)',
                    desc: 'Diagonales 45° + rombos',
                  },
                  {
                    id: 'tufted',
                    label: 'Almohadón (Tufted)',
                    desc: 'Grilla mullida + vértices',
                  },
                ] as Array<{ id: TrayQuiltStyle; label: string; desc: string }>
              ).map((opt) => {
                const active = config.quiltStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => update('quiltStyle', opt.id)}
                    className={`px-2 py-1.5 rounded border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1D2432] border-amber-500/70 text-amber-400'
                        : 'bg-[#141923] border-[#242B38] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <div className="text-[10px] font-semibold leading-tight">{opt.label}</div>
                    <div className="text-[9px] text-slate-400 truncate mt-0.5">{opt.desc}</div>
                  </button>
                );
              })}
            </div>

            {/* Adorno opcional: Sin adorno / Botones / Moño frontal / Moños en nodos */}
            <div className="space-y-1">
              <span className="block text-[10px] font-medium text-slate-400">
                Botón / Moño (lazo 3D opcional)
              </span>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { id: 'none', label: 'Sin adorno' },
                    { id: 'buttons', label: 'Botones / Perlas' },
                    { id: 'front-bow', label: 'Moño frontal (+448 tris)' },
                    { id: 'grid-bows', label: 'Moños en nodos (damero)' },
                  ] as Array<{ id: TrayQuiltAccent; label: string }>
                ).map((opt) => {
                  const active = config.quiltAccent === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => update('quiltAccent', opt.id)}
                      className={`py-1.5 px-1.5 rounded border text-[10px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1D2432] border-amber-500/70 text-amber-400 font-semibold'
                          : 'bg-[#141923] border-[#242B38] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-0.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-300">Relieve acolchado</span>
                  <span className="font-mono text-amber-400 tabular-nums">
                    {config.patternDepthMm.toFixed(1)} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={0.8}
                  max={3.5}
                  step={0.1}
                  value={config.patternDepthMm}
                  onChange={(e) => update('patternDepthMm', parseFloat(e.target.value))}
                  className="w-full cad-slider"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-300">Celdas / Romboides</span>
                  <span className="font-mono text-slate-200 tabular-nums">
                    {Math.max(10, Math.min(34, config.patternDensity))}
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={34}
                  step={2}
                  value={Math.max(10, Math.min(34, config.patternDensity))}
                  onChange={(e) => update('patternDensity', parseInt(e.target.value, 10))}
                  className="w-full cad-slider"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Relieve</span>
                <span className="font-mono text-amber-400 tabular-nums">
                  {config.patternDepthMm.toFixed(1)} mm
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={config.pattern === 'pillars' ? 4.5 : 3.5}
                step={0.1}
                value={config.patternDepthMm}
                onChange={(e) => update('patternDepthMm', parseFloat(e.target.value))}
                className="w-full cad-slider"
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Repeticiones</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {config.patternDensity}
                </span>
              </div>
              <input
                type="range"
                min={14}
                max={48}
                step={2}
                value={config.patternDensity}
                onChange={(e) => update('patternDensity', parseInt(e.target.value, 10))}
                className="w-full cad-slider"
              />
            </div>
          </div>
        )}

        {config.pattern === 'pillars' && (
          <div className="p-2.5 rounded-lg bg-[#0E1117] border border-amber-500/30 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-200 font-medium">
                Inclinación S chata (cilindros)
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-amber-400 font-semibold tabular-nums">
                  {config.pillarTiltDeg === 0
                    ? '0° Recto'
                    : `${config.pillarTiltDeg > 0 ? '+' : ''}${config.pillarTiltDeg}°`}
                </span>
                {config.pillarTiltDeg !== 0 && (
                  <button
                    type="button"
                    onClick={() => update('pillarTiltDeg', 0)}
                    className="text-[10px] text-slate-400 hover:text-white underline cursor-pointer"
                  >
                    Recto
                  </button>
                )}
              </div>
            </div>
            <input
              type="range"
              min={-34}
              max={34}
              step={2}
              value={config.pillarTiltDeg}
              onChange={(e) => update('pillarTiltDeg', parseInt(e.target.value, 10))}
              className="w-full cad-slider"
            />
            <div className="flex justify-between text-[9px] font-mono text-slate-500">
              <span>-34° S izq.</span>
              <span>0° Vertical</span>
              <span>+34° S der. (FDM ≤45°)</span>
            </div>
          </div>
        )}
      </div>

      {/* Section 3.5: Altura Variable del Borde Superior */}
      <div className="p-4 border-b border-[#262D3B] space-y-3">
        <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
          <div className="flex items-center gap-2 min-w-0">
            <Waves className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-xs font-semibold text-slate-200 leading-snug">
              Activar altura variable (borde ondulado)
            </span>
          </div>
          <div className="relative shrink-0">
            <input
              type="checkbox"
              checked={config.variableHeightEnabled}
              onChange={(e) => update('variableHeightEnabled', e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-9 h-5 rounded-full bg-[#0E1117] border border-[#2D3648] peer-checked:bg-amber-500/25 peer-checked:border-amber-500 transition-colors" />
            <div className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-slate-400 peer-checked:translate-x-4 peer-checked:bg-amber-400 transition-transform" />
          </div>
        </label>

        {config.variableHeightEnabled && (
          <div className="space-y-3 pt-2 border-t border-[#202736]">
            <div className="space-y-1.5">
              <span className="block text-[11px] font-medium text-slate-300">
                Estilo de curva
              </span>
              <div className="space-y-1.5">
                {RIM_CURVE_OPTIONS.map((opt) => {
                  const active = config.rimCurveStyle === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => update('rimCurveStyle', opt.id)}
                      className={`w-full px-2.5 py-2 rounded-md border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1D2432] border-amber-500/70 text-white'
                          : 'bg-[#0E1117] border-[#242B38] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <div
                        className={`text-[11px] font-semibold leading-tight ${
                          active ? 'text-amber-400' : ''
                        }`}
                      >
                        {opt.label}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Amplitud de Curva (2 a 35 mm) */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-300">Amplitud de Curva</span>
                <span className="font-mono text-amber-400 font-semibold tabular-nums">
                  +{config.rimAmplitudeMm.toFixed(0)} mm
                </span>
              </div>
              <input
                type="range"
                min={2}
                max={35}
                step={1}
                value={config.rimAmplitudeMm}
                onChange={(e) => update('rimAmplitudeMm', parseFloat(e.target.value))}
                className="w-full cad-slider"
              />
            </div>

            {/* Cantidad de Ondas (1 a 8) + Rotación / Fase (0° a 360°) */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span
                    className={
                      config.rimCurveStyle === 'ergonomic'
                        ? 'text-slate-500'
                        : 'text-slate-300'
                    }
                  >
                    Cantidad de Ondas
                  </span>
                  <span className="font-mono text-slate-200 tabular-nums">
                    {config.rimCurveStyle === 'ergonomic' ? '1' : config.rimWaveCount}
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={8}
                  step={1}
                  disabled={config.rimCurveStyle === 'ergonomic'}
                  value={config.rimWaveCount}
                  onChange={(e) => update('rimWaveCount', parseInt(e.target.value, 10))}
                  className="w-full cad-slider disabled:opacity-40"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300">Rotación / Fase</span>
                  <span className="font-mono text-sky-400 tabular-nums">
                    {config.rimPhaseDeg}°
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={360}
                  step={5}
                  value={config.rimPhaseDeg}
                  onChange={(e) => update('rimPhaseDeg', parseInt(e.target.value, 10))}
                  className="w-full cad-slider"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Section 4: Interior (Recto / Cóncavo) y Divisiones */}
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-200">
            Interior y Divisiones
          </span>
          <span className="font-mono text-[11px] text-amber-400 font-semibold tabular-nums">
            {compartmentCount === 1
              ? '1 espacio libre'
              : `${compartmentCount} compartimentos`}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#0E1117] border border-[#242B38]">
          {(
            [
              { id: 'straight', label: 'Interior Recto', desc: 'Fondo plano 90°' },
              { id: 'concave', label: 'Interior Cóncavo', desc: 'Cuenco suave por celda' },
            ] as Array<{ id: TrayInterior; label: string; desc: string }>
          ).map((opt) => {
            const active = config.interior === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => update('interior', opt.id)}
                className={`py-1.5 px-2 rounded-md text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#202736] text-amber-400 border border-amber-500/40'
                    : 'text-slate-300 hover:text-white border border-transparent'
                }`}
              >
                <div className="text-xs font-semibold">{opt.label}</div>
                <div className="text-[10px] text-slate-400 truncate">{opt.desc}</div>
              </button>
            );
          })}
        </div>

        {/* Division Style Selector: Grid vs Center Circle + Radial Spokes */}
        <div className="space-y-1.5 pt-0.5">
          <span className="block text-[11px] font-medium text-slate-300">
            Estilo de divisiones
          </span>
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#0E1117] border border-[#242B38]">
            {(
              [
                {
                  id: 'grid',
                  label: 'Grilla (X × Z)',
                  desc: 'Filas y columnas',
                  icon: <LayoutGrid className="w-3.5 h-3.5 shrink-0" />,
                },
                {
                  id: 'radial',
                  label: 'Centro + Radios',
                  desc: 'Círculo central + lados',
                  icon: <Disc className="w-3.5 h-3.5 shrink-0" />,
                },
              ] as Array<{
                id: TrayDivisionStyle;
                label: string;
                desc: string;
                icon: React.ReactNode;
              }>
            ).map((opt) => {
              const active = config.divisionStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => update('divisionStyle', opt.id)}
                  className={`py-1.5 px-2 rounded-md text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#202736] text-amber-400 border border-amber-500/40'
                      : 'text-slate-300 hover:text-white border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                    {opt.icon}
                    <span>{opt.label}</span>
                  </div>
                  <div className="text-[10px] text-slate-400 truncate mt-0.5">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {config.divisionStyle === 'radial' ? (
          <div className="p-2.5 rounded-lg bg-[#0E1117] border border-amber-500/30 space-y-2.5">
            {/* Diámetro círculo central */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-200 font-medium">Diámetro círculo central</span>
                <span className="font-mono text-amber-400 font-semibold tabular-nums">
                  Ø {config.centerCircleDiameterMm} mm
                  {fdmReport &&
                    fdmReport.effectiveCenterCircleDiameterMm !== config.centerCircleDiameterMm && (
                      <span className="text-[10px] text-slate-400 font-normal ml-1">
                        (efec. Ø{fdmReport.effectiveCenterCircleDiameterMm})
                      </span>
                    )}
                </span>
              </div>
              <input
                type="range"
                min={18}
                max={110}
                step={1}
                value={config.centerCircleDiameterMm}
                onChange={(e) => update('centerCircleDiameterMm', parseInt(e.target.value, 10))}
                className="w-full cad-slider"
              />
              <div className="flex justify-between text-[9px] font-mono text-slate-500">
                <span>18 mm</span>
                <span>
                  Máx. seguro Ø{fdmReport ? fdmReport.maxSafeCenterCircleDiameterMm : 80} mm
                </span>
                <span>110 mm</span>
              </div>
            </div>

            {/* Espacios laterales (radios) + Rotación */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300 font-medium">Espacios laterales</span>
                  <span className="font-mono text-amber-400 font-semibold tabular-nums">
                    {config.radialSpokeCount}
                  </span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={6}
                  step={1}
                  value={config.radialSpokeCount}
                  onChange={(e) => update('radialSpokeCount', parseInt(e.target.value, 10))}
                  className="w-full cad-slider"
                />
                <div className="flex justify-between text-[9px] font-mono text-slate-500">
                  <span>2</span>
                  <span>3 (clásico)</span>
                  <span>6</span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300 font-medium">Rotar radios</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-sky-400 font-semibold tabular-nums">
                      {config.radialRotationDeg}°
                    </span>
                    {config.radialRotationDeg !== 0 && (
                      <button
                        type="button"
                        onClick={() => update('radialRotationDeg', 0)}
                        className="text-[9px] text-slate-400 hover:text-white underline cursor-pointer"
                      >
                        0°
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={360}
                  step={5}
                  value={config.radialRotationDeg}
                  onChange={(e) => update('radialRotationDeg', parseInt(e.target.value, 10))}
                  className="w-full cad-slider"
                />
                <div className="flex justify-between text-[9px] font-mono text-slate-500">
                  <span>0° Muesca</span>
                  <span>180°</span>
                  <span>360°</span>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Divisions X and Z (Sliders 1 to 10 -> up to 100 compartments) */
          <div className="space-y-2.5 pt-1">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300 font-medium">Columnas (X)</span>
                  <span className="font-mono text-amber-400 font-semibold tabular-nums">
                    {config.divisionsX}
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={config.divisionsX}
                  onChange={(e) => update('divisionsX', parseInt(e.target.value, 10))}
                  className="w-full cad-slider"
                />
                <div className="flex justify-between text-[9px] font-mono text-slate-500">
                  <span>1</span>
                  <span>5</span>
                  <span>10</span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300 font-medium">Filas (Z)</span>
                  <span className="font-mono text-sky-400 font-semibold tabular-nums">
                    {config.divisionsZ}
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={config.divisionsZ}
                  onChange={(e) => update('divisionsZ', parseInt(e.target.value, 10))}
                  className="w-full cad-slider"
                />
                <div className="flex justify-between text-[9px] font-mono text-slate-500">
                  <span>1</span>
                  <span>5</span>
                  <span>10</span>
                </div>
              </div>
            </div>

            {/* Asymmetric wall positioning & T-layouts ONLY for 2x1, 1x2, or 2x2 */}
            {config.divisionsX <= 2 &&
              config.divisionsZ <= 2 &&
              (config.divisionsX === 2 || config.divisionsZ === 2) && (
                <div className="p-2.5 rounded-lg bg-[#0E1117] border border-amber-500/30 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-amber-400">
                      Desplazar paredes (hasta 2×2)
                    </span>
                    {(Math.abs(config.gridSplitX - 0.5) > 0.005 ||
                      Math.abs(config.gridSplitZ - 0.5) > 0.005 ||
                      config.grid2x2Layout !== 'cross') && (
                      <button
                        type="button"
                        onClick={() =>
                          onChangeConfig({
                            ...config,
                            gridSplitX: 0.5,
                            gridSplitZ: 0.5,
                            grid2x2Layout: 'cross',
                          })
                        }
                        className="text-[10px] text-slate-400 hover:text-white underline cursor-pointer"
                      >
                        Centrar 50/50
                      </button>
                    )}
                  </div>

                  {config.divisionsX === 2 && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-slate-300">Pared vertical (Izq. / Der.)</span>
                        <span className="font-mono text-amber-400 tabular-nums">
                          {Math.round(config.gridSplitX * 100)}% /{' '}
                          {100 - Math.round(config.gridSplitX * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.22}
                        max={0.78}
                        step={0.02}
                        value={config.gridSplitX}
                        onChange={(e) => update('gridSplitX', parseFloat(e.target.value))}
                        className="w-full cad-slider"
                      />
                    </div>
                  )}

                  {config.divisionsZ === 2 && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-slate-300">Pared horizontal (Atrás / Frente)</span>
                        <span className="font-mono text-sky-400 tabular-nums">
                          {Math.round(config.gridSplitZ * 100)}% /{' '}
                          {100 - Math.round(config.gridSplitZ * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.22}
                        max={0.78}
                        step={0.02}
                        value={config.gridSplitZ}
                        onChange={(e) => update('gridSplitZ', parseFloat(e.target.value))}
                        className="w-full cad-slider"
                      />
                    </div>
                  )}

                  {config.divisionsX === 2 && config.divisionsZ === 2 && (
                    <div className="space-y-1 pt-1 border-t border-[#202736]">
                      <span className="block text-[10px] text-slate-400">
                        Distribución asimétrica (2×2)
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: 'cross', label: 'Cruz (4)' },
                            { id: 'left-full', label: 'Izq. larga' },
                            { id: 'right-full', label: 'Der. larga' },
                            { id: 'top-full', label: 'Atrás largo' },
                            { id: 'bottom-full', label: 'Frente largo' },
                          ] as Array<{ id: TrayGrid2x2Layout; label: string }>
                        ).map((opt) => {
                          const active = config.grid2x2Layout === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => update('grid2x2Layout', opt.id)}
                              className={`py-1 px-1.5 rounded border text-[10px] font-medium transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[#1D2432] border-amber-500/70 text-amber-400 font-semibold'
                                  : 'bg-[#141923] border-[#242B38] text-slate-300 hover:border-slate-500'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
          </div>
        )}

        {compartmentCount > 1 && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Grosor de divisores</span>
              <span className="font-mono text-slate-200 tabular-nums">
                {config.dividerThicknessMm.toFixed(1)} mm
              </span>
            </div>
            <input
              type="range"
              min={1.6}
              max={4.0}
              step={0.2}
              value={config.dividerThicknessMm}
              onChange={(e) => update('dividerThicknessMm', parseFloat(e.target.value))}
              className="w-full cad-slider"
            />
          </div>
        )}
      </div>

      {/* Section 5: Tapas (Opción independiente para cualquier bandeja) */}
      <div className="p-4 border-t border-[#262D3B] space-y-3">
        <label className="flex items-center justify-between gap-2.5 cursor-pointer select-none">
          <div className="flex items-start gap-2 min-w-0">
            <PanelTop className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-200 leading-snug">
                Tapas (Pomo / Perilla o Abertura Pañuelos)
              </div>
              <div className="text-[10px] text-slate-400 leading-tight mt-0.5">
                Independiente · Encaje 45° FDM 0% soportes · STL separado
              </div>
            </div>
          </div>
          <div className="relative shrink-0">
            <input
              type="checkbox"
              checked={config.lidEnabled}
              onChange={(e) => update('lidEnabled', e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-9 h-5 rounded-full bg-[#0E1117] border border-[#2D3648] peer-checked:bg-amber-500/25 peer-checked:border-amber-500 transition-colors" />
            <div className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-slate-400 peer-checked:translate-x-4 peer-checked:bg-amber-400 transition-transform" />
          </div>
        </label>

        {config.lidEnabled && (
          <div className="p-3 rounded-lg bg-[#0E1117] border border-amber-500/35 space-y-3">
            {/* Estilo de tapa */}
            <div className="space-y-1.5">
              <span className="block text-[10px] font-medium text-slate-400">
                Tipo de tapa
              </span>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'knob', label: 'Pomo / Perilla' },
                    { id: 'slot', label: 'Pañuelos' },
                    { id: 'plain', label: 'Lisa' },
                  ] as Array<{ id: TrayLidStyle; label: string }>
                ).map((opt) => {
                  const active = config.lidStyle === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => update('lidStyle', opt.id)}
                      className={`py-1.5 px-1.5 rounded border text-[10px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1D2432] border-amber-500/70 text-amber-400 font-semibold'
                          : 'bg-[#141923] border-[#242B38] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Vista 3D: Al lado en cama vs Puesta sobre la bandeja */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-md bg-[#141923] border border-[#242B38]">
              {(
                [
                  { id: 'bed', label: 'En cama (imprimir)' },
                  { id: 'fitted', label: 'Puesta (vista previa)' },
                ] as Array<{ id: TrayLidPlacement; label: string }>
              ).map((opt) => {
                const active = config.lidPlacement === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => update('lidPlacement', opt.id)}
                    className={`py-1 px-1.5 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#202736] text-amber-400 border border-amber-500/40'
                        : 'text-slate-400 hover:text-white border border-transparent'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Controles específicos: Pomo / Perilla */}
            {config.lidStyle === 'knob' && (
              <div className="space-y-2.5 pt-1 border-t border-[#202736]">
                <div className="space-y-1">
                  <span className="block text-[10px] font-medium text-slate-400">
                    Forma del pomo central (0% soportes)
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'round', label: 'Esférica' },
                        { id: 'cylinder', label: 'Cilíndrica' },
                        { id: 'bar', label: 'Barra' },
                      ] as Array<{ id: TrayLidKnobStyle; label: string }>
                    ).map((opt) => {
                      const active = config.lidKnobStyle === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => update('lidKnobStyle', opt.id)}
                          className={`py-1.5 px-1.5 rounded border text-[10px] font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#1D2432] border-amber-500/70 text-amber-400 font-semibold'
                              : 'bg-[#141923] border-[#242B38] text-slate-300 hover:border-slate-500'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-slate-300">Diámetro pomo</span>
                      <span className="font-mono text-amber-400 tabular-nums">
                        Ø {config.lidKnobDiameterMm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={14}
                      max={34}
                      step={1}
                      value={config.lidKnobDiameterMm}
                      onChange={(e) => update('lidKnobDiameterMm', parseInt(e.target.value, 10))}
                      className="w-full cad-slider"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-slate-300">Alto pomo</span>
                      <span className="font-mono text-sky-400 tabular-nums">
                        {config.lidKnobHeightMm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={12}
                      max={28}
                      step={1}
                      value={config.lidKnobHeightMm}
                      onChange={(e) => update('lidKnobHeightMm', parseInt(e.target.value, 10))}
                      className="w-full cad-slider"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Controles específicos: Abertura lineal para pañuelos / papeles */}
            {config.lidStyle === 'slot' && (
              <div className="space-y-2.5 pt-1 border-t border-[#202736]">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-slate-300">Largo abertura</span>
                      <span className="font-mono text-amber-400 tabular-nums">
                        {config.lidSlotLengthMm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={35}
                      max={160}
                      step={2}
                      value={config.lidSlotLengthMm}
                      onChange={(e) => update('lidSlotLengthMm', parseInt(e.target.value, 10))}
                      className="w-full cad-slider"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-slate-300">Ancho abertura</span>
                      <span className="font-mono text-sky-400 tabular-nums">
                        {config.lidSlotWidthMm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={12}
                      max={34}
                      step={1}
                      value={config.lidSlotWidthMm}
                      onChange={(e) => update('lidSlotWidthMm', parseInt(e.target.value, 10))}
                      className="w-full cad-slider"
                    />
                  </div>
                </div>
                <p className="text-[10px] text-slate-400 leading-tight">
                  Ranura lineal sin perilla con bisel superior 45° para deslizar pañuelos o papeles sin enganches.
                </p>
              </div>
            )}

            {/* Ajustes FDM de encaje y grosor */}
            <div className="space-y-2 pt-1.5 border-t border-[#202736]">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-200 font-medium">Holgura de encaje (tolerancia)</span>
                  <span className="font-mono text-amber-400 font-semibold tabular-nums">
                    {config.lidToleranceMm.toFixed(2)} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={0.6}
                  step={0.05}
                  value={config.lidToleranceMm}
                  onChange={(e) => update('lidToleranceMm', parseFloat(e.target.value))}
                  className="w-full cad-slider"
                />
                <div className="flex justify-between text-[9px] font-mono text-slate-500">
                  <span>0.15 Ajustado</span>
                  <span>0.30 Estándar</span>
                  <span>0.60 Holgado</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-slate-300">Grosor tapa</span>
                    <span className="font-mono text-slate-200 tabular-nums">
                      {config.lidThicknessMm.toFixed(1)} mm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={2.4}
                    max={5.5}
                    step={0.2}
                    value={config.lidThicknessMm}
                    onChange={(e) => update('lidThicknessMm', parseFloat(e.target.value))}
                    className="w-full cad-slider"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-slate-300">Encaje interno</span>
                    <span className="font-mono text-emerald-400 tabular-nums">
                      {config.lidLipHeightMm.toFixed(1)} mm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={2.0}
                    max={6.5}
                    step={0.2}
                    value={config.lidLipHeightMm}
                    onChange={(e) => update('lidLipHeightMm', parseFloat(e.target.value))}
                    className="w-full cad-slider"
                  />
                </div>
              </div>
            </div>

            {/* Descarga directa por separado (Bandeja / Tapa) */}
            <div className="pt-2 border-t border-[#202736] space-y-1.5">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={onExportTraySTL}
                  disabled={!hasSeparateLid}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-[#2D3648] bg-[#141923] hover:border-amber-500/60 hover:text-amber-300 disabled:opacity-40 text-[11px] font-medium text-slate-200 transition-colors cursor-pointer"
                >
                  <Layers className="w-3 h-3 shrink-0" />
                  Solo Bandeja (.STL)
                </button>
                <button
                  type="button"
                  onClick={onExportLidSTL}
                  disabled={!hasSeparateLid}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  <Download className="w-3 h-3 shrink-0" />
                  Solo Tapa (.STL)
                </button>
              </div>
              <div className="text-[10px] text-slate-400 text-center">
                Solo Tapa siempre se exporta plana en Y=0 (0% soportes · ideal 2 colores)
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Section 7 (Final Abajo): Kit / Colección — Aplicar misma estética exterior a múltiples piezas */}
      <div className="p-4 border-b border-[#262D3B] space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <Package className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white leading-snug">
                Kit / Colección (Mismo estilo exterior)
              </div>
              <div className="text-[10px] text-slate-400 leading-tight mt-0.5">
                Bloquea textura, biselado y borde actual para crear el set completo sin desconfigurar nada
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleToggleKitMode}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
              kitDNA
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                : 'bg-[#0E1117] border-[#2D3648] text-slate-300 hover:border-amber-500/60 hover:text-amber-300'
            }`}
          >
            {kitDNA ? (
              <>
                <Lock className="w-3 h-3 shrink-0" />
                Activo
              </>
            ) : (
              <>
                <Unlock className="w-3 h-3 shrink-0" />
                Activar Kit
              </>
            )}
          </button>
        </div>

        {kitDNA && (
          <div className="p-3 rounded-lg bg-[#0E1117] border border-emerald-500/30 space-y-3">
            {/* Resumen del ADN Estético bloqueado */}
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#202736]">
              <div className="min-w-0 space-y-0.5">
                <div className="text-[10px] font-semibold text-emerald-400 uppercase tracking-wide">
                  ADN Estético Bloqueado
                </div>
                <div className="text-[11px] text-slate-200 truncate">
                  {PATTERN_OPTIONS.find((p) => p.id === kitDNA.pattern)?.label ?? kitDNA.pattern} ·{' '}
                  <span className="font-mono text-amber-300">{kitDNA.pitchMm} mm/motivo</span>
                </div>
                <div className="text-[10px] font-mono text-slate-400">
                  Borde: {RIM_PROFILE_OPTIONS.find((r) => r.id === kitDNA.rimProfile)?.label} · Pared{' '}
                  {kitDNA.wallThicknessMm.toFixed(1)} mm
                </div>
              </div>
              <button
                type="button"
                onClick={handleRefreshKitDNA}
                title="Capturar tus ajustes estéticos actuales como nuevo ADN del Kit"
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#18202E] hover:bg-[#222D40] border border-[#2C3649] text-[10px] font-medium text-amber-300 transition-colors cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3 h-3 shrink-0" />
                Capturar
              </button>
            </div>

            {/* Silueta del Kit: Cilíndrico / Orgánico vs Prisma Elevado */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-slate-300 font-medium">Geometría de piezas del kit</span>
                {kitDNA.pattern === 'text' && (
                  <span className="font-mono text-amber-300">Auto-Prisma (Texto 3D)</span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={kitDNA.pattern === 'text'}
                  onClick={() => handleChangeKitSilhouette('rounded')}
                  className={`py-1.5 px-2 rounded border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    kitSilhouette === 'rounded' && kitDNA.pattern !== 'text'
                      ? 'bg-[#1D2432] border-amber-500/70 text-amber-400 font-semibold'
                      : 'bg-[#121620] border-[#242B38] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  Cilíndrico / Orgánico
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeKitSilhouette('prism')}
                  className={`py-1.5 px-2 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                    kitSilhouette === 'prism' || kitDNA.pattern === 'text'
                      ? 'bg-[#1D2432] border-amber-500/70 text-amber-400 font-semibold'
                      : 'bg-[#121620] border-[#242B38] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  Prisma Elevado
                </button>
              </div>
              {kitDNA.pattern === 'text' && (
                <p className="text-[10px] text-amber-200/80 leading-snug">
                  Con Letras 3D se usa Prisma Elevado automáticamente para caras planas imprimibles (0% soportes).
                </p>
              )}
            </div>

            {/* Escala proporcional por perímetro */}
            <label className="flex items-center justify-between gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
              <span>Escala proporcional por perímetro</span>
              <input
                type="checkbox"
                checked={kitProportionalScale}
                onChange={(e) => handleToggleKitProportional(e.target.checked)}
                className="accent-amber-500 w-3.5 h-3.5 cursor-pointer"
              />
            </label>

            {/* Selector de las 6 piezas del Kit */}
            <div className="space-y-1.5">
              <span className="block text-[10px] font-medium text-slate-400">
                Elige la pieza del set (aplica tu ADN estético en 1 clic):
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {TRAY_KIT_PIECES.map((piece) => {
                  const isSelected = activeKitPieceId === piece.id;
                  return (
                    <button
                      key={piece.id}
                      type="button"
                      onClick={() => handleSelectKitPiece(piece.id)}
                      className={`px-2.5 py-2 rounded-md border text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#1D2432] border-emerald-500/75 text-white'
                          : 'bg-[#121620] border-[#242B38] text-slate-300 hover:border-amber-500/60'
                      }`}
                    >
                      <div
                        className={`text-[11px] font-semibold leading-tight ${
                          isSelected ? 'text-emerald-300' : 'text-slate-200'
                        }`}
                      >
                        {piece.label}
                      </div>
                      <div className="text-[9px] font-mono text-slate-400 mt-0.5 flex items-center justify-between gap-1">
                        <span>{piece.subtitle}</span>
                        {piece.lidEnabled && (
                          <span className="text-amber-400">
                            {piece.lidStyle === 'slot' ? '· Abertura' : '· Tapa'}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Estado FDM y conteo de malla */}
      <div className="px-4 pb-4 space-y-2">
        {fdmReport && (
          <div
            className={`p-2.5 rounded-lg border space-y-1.5 ${
              fdmReport.warnings.length > 0
                ? 'bg-amber-500/8 border-amber-500/35'
                : 'bg-emerald-500/6 border-emerald-500/25'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                {fdmReport.warnings.length > 0 ? (
                  <>
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="text-amber-300">Límite FDM activo</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="text-emerald-300">Óptimo para FDM</span>
                  </>
                )}
              </div>
              <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                Ø {nozzleDiameter.toFixed(1)} · Cav. {fdmReport.effectiveCavityDepthMm} mm
              </span>
            </div>
            {fdmReport.warnings.length > 0 ? (
              <ul className="space-y-1 text-[10px] text-amber-200/90 leading-snug">
                {fdmReport.warnings.map((w, idx) => (
                  <li key={idx}>• {w}</li>
                ))}
              </ul>
            ) : (
              <p className="text-[10px] text-slate-400 leading-snug">
                {config.divisionStyle === 'radial'
                  ? `Malla cerrada sin soportes · Centro Ø ${fdmReport.effectiveCenterCircleDiameterMm} mm (máx. seguro Ø ${fdmReport.maxSafeCenterCircleDiameterMm} mm) + ${config.radialSpokeCount} radios.`
                  : `Malla cerrada sin soportes · Divisores rectos con cantos curvos · Máx. seguro ${fdmReport.maxSafeDivisionsX}×${fdmReport.maxSafeDivisionsZ} celdas.`}
              </p>
            )}
          </div>
        )}

        <div className="pt-1 text-[11px] font-mono text-slate-500 tabular-nums">
          Malla paramétrica activa · {triangleCount.toLocaleString('es-ES')} triángulos
        </div>
      </div>
    </div>
  );
};
