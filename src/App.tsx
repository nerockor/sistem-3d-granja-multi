import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Code2, Columns2, Cpu, CupSoda, Download, History, LogOut, Mountain } from 'lucide-react';
import {
  AIModelId,
  CanDispenserBarrelSpec,
  CanDispenserConfig,
  CanDispenserFdmReport,
  ClonePlacement,
  CountryGeoPayload,
  CountrySummary,
  PartVersion,
  PrinterId,
  PromptPreset,
  SlicerConfig,
  StudioMode,
  TopoConfig,
  TrayConfig,
  TrayFdmReport,
  Vec3Mm,
  ViewMode,
} from './types/studio';
import {
  MATERIAL_PROFILES,
  PRINTER_PROFILES,
  PROMPT_PRESETS,
} from './constants/studioData';
import { evaluatePartCode } from './utils/csgSandbox';
import {
  calculatePreSlicerMetrics,
  computeCloneGridLayout,
} from './utils/preSlicer';
import { exportBinarySTL } from './utils/stlExporter';
import { buildTopographicCountryMesh } from './utils/topoBuilder';
import { buildParametricTray } from './utils/trayBuilder';
import { buildCanDispenserMesh } from './utils/canDispenserBuilder';
import { LeftGeneratorPanel } from './components/LeftGeneratorPanel';
import { TopoGeneratorPanel } from './components/TopoGeneratorPanel';
import { TrayGeneratorPanel } from './components/TrayGeneratorPanel';
import { CanDispenserPanel } from './components/CanDispenserPanel';
import { Viewport3D } from './components/Viewport3D';
import { RightPreSlicerPanel } from './components/RightPreSlicerPanel';
import { CodeHistoryDrawer } from './components/CodeHistoryDrawer';
import { LoginScreen } from './components/LoginScreen';

const TRAY_SHAPE_LABELS: Record<TrayConfig['shape'], string> = {
  circular: 'Circular',
  oval: 'Ovalada',
  capsule: 'Cápsula',
  rectangular: 'Rectangular',
  heart: 'Corazón',
  paw: 'Pata de Gato',
  cloud: 'Nube',
  arch: 'Rect. Lado Curvo',
  crescent: 'Luna Creciente',
};

const TRAY_PATTERN_LABELS: Record<TrayConfig['pattern'], string> = {
  pleated: 'Plisado Fino',
  pillars: 'Cilindros Cerámicos',
  melt: 'Efecto Derretido',
  'puffy-cloud': 'Nube Mullida 3D',
  quilted: 'Acolchado / Capitoné',
  text: 'Letras 3D',
  knit: 'Punto de Tejido',
  waves: 'Olas de Mar',
  bubbles: 'Burbujas',
  pearls: 'Perlas Suaves',
  cloud: 'Nube / Pétalo',
};

function formatTimeNow(): string {
  const now = new Date();
  return now.toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fileToDataUrl(file: File): Promise<{ base64: string; mimeType: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.replace(/^data:[^;]+;base64,/, '');
      resolve({
        base64,
        mimeType: file.type || 'image/png',
        dataUrl,
      });
    };
    reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
    reader.readAsDataURL(file);
  });
}

interface StudioWorkspaceProps {
  currentUser: string;
  onLogout: () => void;
}

function StudioWorkspace({ currentUser, onLogout }: StudioWorkspaceProps) {
  const initialPreset = PROMPT_PRESETS[0];

  const [studioMode, setStudioMode] = useState<StudioMode>('cad');

  const [prompt, setPrompt] = useState(initialPreset.prompt);
  const [sketchFile, setSketchFile] = useState<File | null>(null);
  const [sketchPreviewUrl, setSketchPreviewUrl] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState<AIModelId>('gemini-4-argon');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);

  const [activeTitle, setActiveTitle] = useState(initialPreset.title);
  const [activeSummary, setActiveSummary] = useState(initialPreset.summary);
  const [activeCode, setActiveCode] = useState(initialPreset.code);
  const [geometry, setGeometry] = useState<THREE.BufferGeometry | null>(null);
  const [naturalSizeMm, setNaturalSizeMm] = useState<Vec3Mm>({ x: 70, y: 85, z: 90 });
  const [targetSizeMm, setTargetSizeMm] = useState<Vec3Mm>({ x: 70, y: 85, z: 90 });
  const [triangleCount, setTriangleCount] = useState(0);
  const [lockAspect, setLockAspect] = useState(false);

  const [printerId, setPrinterId] = useState<PrinterId>('creality-k2-pro');
  const [viewMode, setViewMode] = useState<ViewMode>('solid');
  const [partOffsetXZ, setPartOffsetXZ] = useState<ClonePlacement>({ x: 0, z: 0 });
  const [cloneCount, setCloneCount] = useState(1);

  const [slicerConfig, setSlicerConfig] = useState<SlicerConfig>({
    nozzleDiameter: 0.4,
    materialId: 'pla_plus',
    infillPercent: 20,
    wallCount: 3,
  });

  const [versions, setVersions] = useState<PartVersion[]>([
    {
      id: 'preset-initial',
      title: initialPreset.title,
      summary: initialPreset.summary,
      prompt: initialPreset.prompt,
      hasSketch: false,
      modelUsed: 'Preset CAD',
      code: initialPreset.code,
      createdAt: formatTimeNow(),
    },
  ]);
  const [activeVersionId, setActiveVersionId] = useState('preset-initial');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'code' | 'history'>('code');
  const [codeDrawerError, setCodeDrawerError] = useState<string | null>(null);

  // Topographic 3D Map Generator state
  const [countries, setCountries] = useState<CountrySummary[]>([]);
  const [countriesLoading, setCountriesLoading] = useState(true);
  const [topoConfig, setTopoConfig] = useState<TopoConfig>({
    countryId: '',
    countryName: 'Venezuela',
    maxSizeMm: 220,
    verticalExaggeration: 6,
    baseThicknessMm: 12,
    gridResolution: 304,
    ledChannelEnabled: true,
  });
  const [isBuildingTopo, setIsBuildingTopo] = useState(false);
  const [topoBuildStage, setTopoBuildStage] = useState('');
  const [topoBuildError, setTopoBuildError] = useState<string | null>(null);
  const [lastTopoStats, setLastTopoStats] = useState<{
    maxAltitudeM: number;
    maxReliefMm: number;
    topVertexCount: number;
    gridResolution: number;
  } | null>(null);

  // Parametric Tray & Organizers state
  const [trayConfig, setTrayConfig] = useState<TrayConfig>({
    shape: 'capsule',
    widthMm: 185,
    lengthMm: 95,
    heightMm: 28,
    wallThicknessMm: 4.5,
    bottomThicknessMm: 4.5,
    rimProfile: 'rounded',
    rimRoundness: 0.9,
    pattern: 'pleated',
    patternDepthMm: 1.1,
    patternDensity: 32,
    pillarTiltDeg: 0,
    meltSpreadMm: 13,
    meltHeightRatio: 0.8,
    meltSeedDeg: 18,
    puffyCloudDepthMm: 8.5,
    quiltStyle: 'diamond',
    quiltAccent: 'front-bow',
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
    interior: 'concave',
    divisionStyle: 'grid',
    divisionsX: 2,
    divisionsZ: 1,
    gridSplitX: 0.5,
    gridSplitZ: 0.5,
    grid2x2Layout: 'cross',
    centerCircleDiameterMm: 50,
    radialSpokeCount: 3,
    radialRotationDeg: 0,
    dividerThicknessMm: 2.2,
    variableHeightEnabled: false,
    rimCurveStyle: 'ergonomic',
    rimAmplitudeMm: 14,
    rimWaveCount: 3,
    rimPhaseDeg: 0,
    modularStandEnabled: false,
    dovetailToleranceMm: 0.2,
    phoneTowerHeightMm: 108,
    phoneTiltDeg: 62,
    watchTowerHeightMm: 54,
    lidEnabled: false,
    lidStyle: 'knob',
    lidPlacement: 'bed',
    lidThicknessMm: 3.2,
    lidToleranceMm: 0.3,
    lidLipHeightMm: 3.8,
    lidKnobStyle: 'round',
    lidKnobDiameterMm: 22,
    lidKnobHeightMm: 18,
    lidSlotLengthMm: 92,
    lidSlotWidthMm: 20,
  });
  const [trayCompartments, setTrayCompartments] = useState(2);
  const [trayFdmReport, setTrayFdmReport] = useState<TrayFdmReport | null>(null);
  const [hasSeparateTrayParts, setHasSeparateTrayParts] = useState(false);
  const [hasSeparateLid, setHasSeparateLid] = useState(false);

  // 2-Can Push-Through Dispenser state (Phase 1 Mechanics)
  const [canDispenserConfig, setCanDispenserConfig] = useState<CanDispenserConfig>({
    presetId: 'std-355',
    canDiameterMm: 66.0,
    canHeightMm: 122.0,
    clearanceMm: 1.0,
    wallThicknessMm: 3.0,
    topExposeMm: 18,
    tabCount: 6,
    bottomRetentionMm: 1.2,
    topRetentionMm: 0.8,
    bottomTabLengthMm: 36,
    midSupportEnabled: true,
    midSupportHeightMm: 133,
    midRetentionMm: 1.2,
    decorMode: 'smooth',
  });
  const [canFdmReport, setCanFdmReport] = useState<CanDispenserFdmReport | null>(null);
  const [canBarrelSpec, setCanBarrelSpec] = useState<CanDispenserBarrelSpec | null>(null);
  const separateTrayPartsRef = useRef<{
    tray: THREE.BufferGeometry;
    stand: THREE.BufferGeometry | null;
    lid: THREE.BufferGeometry | null;
  } | null>(null);

  const clearSeparateTrayParts = useCallback(() => {
    if (separateTrayPartsRef.current) {
      separateTrayPartsRef.current.tray.dispose();
      separateTrayPartsRef.current.stand?.dispose();
      separateTrayPartsRef.current.lid?.dispose();
      separateTrayPartsRef.current = null;
    }
    setHasSeparateTrayParts(false);
    setHasSeparateLid(false);
  }, []);

  const compileAndLoadGeometry = useCallback(
    (code: string) => {
      clearSeparateTrayParts();
      const result = evaluatePartCode(code);
      setGeometry((prev) => {
        if (prev) prev.dispose();
        return result.geometry;
      });
      setNaturalSizeMm(result.naturalSizeMm);
      setTargetSizeMm(result.naturalSizeMm);
      setTriangleCount(result.triangleCount);
      setPartOffsetXZ({ x: 0, z: 0 });
      setCloneCount(1);
      return result;
    },
    [clearSeparateTrayParts]
  );

  // Load initial preloaded model + world country directory on mount
  useEffect(() => {
    try {
      compileAndLoadGeometry(initialPreset.code);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setGenerationError(msg);
    }

    let cancelled = false;
    fetch('/api/geo/countries')
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        const list: CountrySummary[] = data?.countries || [];
        setCountries(list);
        const vz =
          list.find((c) => c.name.toLowerCase() === 'venezuela') || list[0];
        if (vz) {
          setTopoConfig((prev) => ({
            ...prev,
            countryId: vz.id,
            countryName: vz.name,
          }));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTopoBuildError('No se pudo cargar el índice de países GeoJSON.');
        }
      })
      .finally(() => {
        if (!cancelled) setCountriesLoading(false);
      });

    return () => {
      cancelled = true;
      clearSeparateTrayParts();
      setGeometry((prev) => {
        if (prev) prev.dispose();
        return null;
      });
    };
  }, [compileAndLoadGeometry, clearSeparateTrayParts, initialPreset.code]);

  const handleBuildTopo = useCallback(
    async (overrideConfig?: TopoConfig) => {
      const cfg = overrideConfig || topoConfig;
      if (!cfg.countryId) return;

      setIsBuildingTopo(true);
      setTopoBuildError(null);
      setTopoBuildStage('Descargando límites GeoJSON 10m...');

      try {
        const resp = await fetch(`/api/geo/country/${encodeURIComponent(cfg.countryId)}`);
        const payload = await resp.json();
        if (!resp.ok) {
          throw new Error(payload?.error || 'Error obteniendo contorno GeoJSON.');
        }

        const result = await buildTopographicCountryMesh(
          payload as CountryGeoPayload,
          cfg,
          setTopoBuildStage
        );

        clearSeparateTrayParts();
        setGeometry((prev) => {
          if (prev) prev.dispose();
          return result.geometry;
        });
        setNaturalSizeMm(result.naturalSizeMm);
        setTargetSizeMm(result.naturalSizeMm);
        setTriangleCount(result.triangleCount);
        setPartOffsetXZ({ x: 0, z: 0 });
        setCloneCount(1);

        const title = `Mapa 3D · ${cfg.countryName}`;
        const summary = `${cfg.countryName} (${cfg.verticalExaggeration}x) · Relieve +${result.maxReliefMm} mm · ${
          cfg.ledChannelEnabled ? 'Canaleta LED 10×6 mm + pasacables' : 'Base sólida'
        }`;
        setActiveTitle(title);
        setActiveSummary(summary);
        setLastTopoStats({
          maxAltitudeM: result.maxAltitudeM,
          maxReliefMm: result.maxReliefMm,
          topVertexCount: result.topVertexCount,
          gridResolution: result.gridResolution,
        });
      } catch (err) {
        setTopoBuildError(
          err instanceof Error ? err.message : 'Error generando mapa topográfico 3D.'
        );
      } finally {
        setIsBuildingTopo(false);
        setTopoBuildStage('');
      }
    },
    [topoConfig, clearSeparateTrayParts]
  );

  const rebuildTray = useCallback(
    (cfg: TrayConfig, nozzleMm: number, maxBedMm: number) => {
      try {
        const result = buildParametricTray(cfg, nozzleMm, maxBedMm);
        clearSeparateTrayParts();
        if (result.standGeometry || result.lidGeometry) {
          separateTrayPartsRef.current = {
            tray: result.trayGeometry,
            stand: result.standGeometry,
            lid: result.lidGeometry,
          };
          setHasSeparateTrayParts(Boolean(result.standGeometry));
          setHasSeparateLid(Boolean(result.lidGeometry));
        }

        setGeometry((prev) => {
          if (prev) prev.dispose();
          return result.geometry;
        });
        setNaturalSizeMm(result.naturalSizeMm);
        setTargetSizeMm(result.naturalSizeMm);
        setTriangleCount(result.triangleCount);
        setTrayCompartments(result.compartmentCount);
        setTrayFdmReport(result.fdmReport);
        setPartOffsetXZ({ x: 0, z: 0 });
        setCloneCount(1);

        const shapeLabel = TRAY_SHAPE_LABELS[cfg.pattern === 'text' ? 'rectangular' : cfg.shape];
        const patternLabel = TRAY_PATTERN_LABELS[cfg.pattern];
        const interiorLabel = cfg.interior === 'concave' ? 'Cóncavo' : 'Recto';
        const lidSuffix = cfg.lidEnabled
          ? cfg.lidStyle === 'slot'
            ? ' + Tapa Pañuelos'
            : cfg.lidStyle === 'knob'
            ? ' + Tapa con Pomo'
            : ' + Tapa Lisa'
          : '';
        setActiveTitle(
          cfg.modularStandEnabled
            ? `Bandeja ${shapeLabel} + Soporte Encastrable${lidSuffix}`
            : cfg.pattern === 'text' && cfg.textSides.front.text.trim()
            ? `Bandeja ${cfg.textSides.front.text.trim().toUpperCase()} · Letras 3D${lidSuffix}`
            : `Bandeja ${shapeLabel} · ${patternLabel}${lidSuffix}`
        );
        setActiveSummary(
          cfg.modularStandEnabled
            ? `${result.fdmReport.effectiveWidthMm}×${result.fdmReport.effectiveLengthMm}×${result.fdmReport.effectiveHeightMm} mm + Soporte acostado (Tol ${cfg.dovetailToleranceMm.toFixed(2)} mm)`
            : `${result.fdmReport.effectiveWidthMm}×${result.fdmReport.effectiveLengthMm}×${result.fdmReport.effectiveHeightMm} mm · Interior ${interiorLabel} · ${
                cfg.divisionStyle === 'radial'
                  ? `Centro Ø${result.fdmReport.effectiveCenterCircleDiameterMm} mm + ${cfg.radialSpokeCount} espacios`
                  : result.compartmentCount === 1
                  ? '1 espacio libre'
                  : `${result.compartmentCount} divisiones`
              }`
        );
      } catch {
        // Ignore transient invalid geometry states during rapid slider drags
      }
    },
    [clearSeparateTrayParts]
  );

  useEffect(() => {
    if (studioMode !== 'tray') return;
    const maxBed = Math.min(
      PRINTER_PROFILES[printerId].volumeMm.x,
      PRINTER_PROFILES[printerId].volumeMm.z
    ) - 10;
    const timer = window.setTimeout(() => {
      rebuildTray(trayConfig, slicerConfig.nozzleDiameter, maxBed);
    }, 65);
    return () => window.clearTimeout(timer);
  }, [studioMode, trayConfig, slicerConfig.nozzleDiameter, printerId, rebuildTray]);

  const rebuildCanDispenser = useCallback(
    (cfg: CanDispenserConfig, nozzleMm: number, maxBedZMm: number) => {
      try {
        const result = buildCanDispenserMesh(cfg, nozzleMm, maxBedZMm);
        clearSeparateTrayParts();
        setGeometry((prev) => {
          if (prev) prev.dispose();
          return result.geometry;
        });
        setNaturalSizeMm(result.naturalSizeMm);
        setTargetSizeMm(result.naturalSizeMm);
        setTriangleCount(result.triangleCount);
        setCanFdmReport(result.fdmReport);
        setCanBarrelSpec(result.barrelSpec);
        setPartOffsetXZ({ x: 0, z: 0 });
        setCloneCount(1);

        setActiveTitle(`Dispensador 2 Latas · Ø${cfg.canDiameterMm} mm`);
        setActiveSummary(
          `Ø${result.fdmReport.effectiveOuterDiameterMm}×${result.fdmReport.effectiveTotalHeightMm} mm · ${cfg.tabCount} pestañas push-through · Pared ${result.fdmReport.effectiveWallThicknessMm} mm`
        );
      } catch {
        // Ignore transient states during slider drag
      }
    },
    [clearSeparateTrayParts]
  );

  useEffect(() => {
    if (studioMode !== 'can-dispenser') return;
    const maxBedZ = PRINTER_PROFILES[printerId].volumeMm.y;
    const timer = window.setTimeout(() => {
      rebuildCanDispenser(canDispenserConfig, slicerConfig.nozzleDiameter, maxBedZ);
    }, 55);
    return () => window.clearTimeout(timer);
  }, [studioMode, canDispenserConfig, slicerConfig.nozzleDiameter, printerId, rebuildCanDispenser]);

  const handleSwitchStudioMode = (mode: StudioMode) => {
    setStudioMode(mode);
    if (mode === 'topo' && !lastTopoStats && topoConfig.countryId && !isBuildingTopo) {
      void handleBuildTopo(topoConfig);
    }
  };

  const handleSelectSketch = async (file: File | null) => {
    if (!file) {
      setSketchFile(null);
      setSketchPreviewUrl(null);
      return;
    }
    setSketchFile(file);
    try {
      const { dataUrl } = await fileToDataUrl(file);
      setSketchPreviewUrl(dataUrl);
    } catch (err) {
      setGenerationError(err instanceof Error ? err.message : 'Error leyendo la imagen.');
    }
  };

  const handleGenerate = async () => {
    if (!prompt.trim() && !sketchFile) return;
    setIsGenerating(true);
    setGenerationError(null);
    setCodeDrawerError(null);

    try {
      let imageBase64: string | undefined;
      let imageMimeType: string | undefined;
      if (sketchFile) {
        const encoded = await fileToDataUrl(sketchFile);
        imageBase64 = encoded.base64;
        imageMimeType = encoded.mimeType;
      }

      const response = await fetch('/api/generate-part', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          imageBase64,
          imageMimeType,
          model: selectedModel,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Error generando la pieza 3D.');
      }

      compileAndLoadGeometry(data.code);
      setActiveTitle(data.title);
      setActiveSummary(data.summary);
      setActiveCode(data.code);

      const newId = `ver-${Date.now()}`;
      const newVersion: PartVersion = {
        id: newId,
        title: data.title,
        summary: data.summary,
        prompt: prompt.trim(),
        hasSketch: Boolean(sketchFile),
        modelUsed: data.modelUsed || selectedModel,
        code: data.code,
        createdAt: formatTimeNow(),
      };

      setVersions((prev) => [newVersion, ...prev]);
      setActiveVersionId(newId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error inesperado al generar.';
      setGenerationError(msg);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSelectPreset = (preset: PromptPreset) => {
    setGenerationError(null);
    setCodeDrawerError(null);
    setPrompt(preset.prompt);
    try {
      compileAndLoadGeometry(preset.code);
      setActiveTitle(preset.title);
      setActiveSummary(preset.summary);
      setActiveCode(preset.code);

      const existing = versions.find((v) => v.code === preset.code);
      if (existing) {
        setActiveVersionId(existing.id);
      } else {
        const newId = `preset-${preset.id}-${Date.now()}`;
        setVersions((prev) => [
          {
            id: newId,
            title: preset.title,
            summary: preset.summary,
            prompt: preset.prompt,
            hasSketch: false,
            modelUsed: 'Preset CAD',
            code: preset.code,
            createdAt: formatTimeNow(),
          },
          ...prev,
        ]);
        setActiveVersionId(newId);
      }
    } catch (err) {
      setGenerationError(err instanceof Error ? err.message : 'Error compilando preset.');
    }
  };

  const handleApplyManualCode = (newCode: string) => {
    setCodeDrawerError(null);
    setGenerationError(null);
    try {
      compileAndLoadGeometry(newCode);
      setActiveCode(newCode);
      const revId = `manual-${Date.now()}`;
      const rev: PartVersion = {
        id: revId,
        title: `${activeTitle} (Editado)`,
        summary: 'Compilación manual desde el visor de código Three.js.',
        prompt,
        hasSketch: false,
        modelUsed: 'Edición manual',
        code: newCode,
        createdAt: formatTimeNow(),
      };
      setVersions((prev) => [rev, ...prev]);
      setActiveVersionId(revId);
      setActiveTitle(rev.title);
      setActiveSummary(rev.summary);
    } catch (err) {
      setCodeDrawerError(err instanceof Error ? err.message : 'Error compilando código.');
    }
  };

  const handleRestoreVersion = (version: PartVersion) => {
    setCodeDrawerError(null);
    setGenerationError(null);
    try {
      setStudioMode('cad');
      compileAndLoadGeometry(version.code);
      setActiveTitle(version.title);
      setActiveSummary(version.summary);
      setActiveCode(version.code);
      if (version.prompt) setPrompt(version.prompt);
      setActiveVersionId(version.id);
    } catch (err) {
      setCodeDrawerError(err instanceof Error ? err.message : 'Error restaurando versión.');
    }
  };

  const handleChangeAxisMm = (axis: 'x' | 'y' | 'z', mm: number) => {
    const safeMm = Math.max(2, Math.min(450, mm));
    if (!lockAspect) {
      setTargetSizeMm((prev) => ({ ...prev, [axis]: safeMm }));
      return;
    }
    const ratio = safeMm / Math.max(0.001, targetSizeMm[axis]);
    setTargetSizeMm({
      x: Math.max(2, Number((targetSizeMm.x * ratio).toFixed(2))),
      y: Math.max(2, Number((targetSizeMm.y * ratio).toFixed(2))),
      z: Math.max(2, Number((targetSizeMm.z * ratio).toFixed(2))),
    });
  };

  const handleResetDimensions = () => {
    setTargetSizeMm(naturalSizeMm);
  };

  const handleCenterBed = () => {
    setPartOffsetXZ({ x: 0, z: 0 });
  };

  const handleDropToFloor = () => {
    if (!geometry) return;
    const grounded = geometry.clone();
    grounded.computeBoundingBox();
    const box = grounded.boundingBox!;
    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    grounded.translate(-cx, -box.min.y, -cz);
    grounded.computeBoundingBox();
    grounded.computeBoundingSphere();
    setGeometry((prev) => {
      if (prev) prev.dispose();
      return grounded;
    });
  };

  const handleRotate90 = (axis: 'x' | 'y' | 'z') => {
    if (!geometry) return;
    const scaleX = targetSizeMm.x / Math.max(0.001, naturalSizeMm.x);
    const scaleY = targetSizeMm.y / Math.max(0.001, naturalSizeMm.y);
    const scaleZ = targetSizeMm.z / Math.max(0.001, naturalSizeMm.z);

    const rotated = geometry.clone();
    rotated.scale(scaleX, scaleY, scaleZ);
    if (axis === 'x') rotated.rotateX(Math.PI / 2);
    if (axis === 'y') rotated.rotateY(Math.PI / 2);
    if (axis === 'z') rotated.rotateZ(Math.PI / 2);

    rotated.computeBoundingBox();
    const box = rotated.boundingBox!;
    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    rotated.translate(-cx, -box.min.y, -cz);
    rotated.computeBoundingBox();
    rotated.computeBoundingSphere();
    rotated.computeVertexNormals();

    const newSize = new THREE.Vector3();
    rotated.boundingBox!.getSize(newSize);
    const dimVec: Vec3Mm = {
      x: Math.max(1, Number(newSize.x.toFixed(2))),
      y: Math.max(1, Number(newSize.y.toFixed(2))),
      z: Math.max(1, Number(newSize.z.toFixed(2))),
    };

    setGeometry((prev) => {
      if (prev) prev.dispose();
      return rotated;
    });
    setNaturalSizeMm(dimVec);
    setTargetSizeMm(dimVec);
  };

  const printer = PRINTER_PROFILES[printerId];
  const material = MATERIAL_PROFILES[slicerConfig.materialId];

  const cloneLayout = useMemo(
    () => computeCloneGridLayout(targetSizeMm.x, targetSizeMm.z, cloneCount, 5),
    [targetSizeMm.x, targetSizeMm.z, cloneCount]
  );

  const metrics = useMemo(() => {
    if (!geometry) {
      return {
        singleVolumeCm3: 0,
        totalVolumeCm3: 0,
        surfaceAreaCm2: 0,
        finalDimensionsMm: { x: 0, y: 0, z: 0 },
        bedFootprintMm: { width: 0, depth: 0, height: 0 },
        weightGrams: 0,
        filamentMeters: 0,
        estimatedMinutes: 0,
        volumetricFlowMm3s: slicerConfig.nozzleDiameter === 0.4 ? 14 : 22,
        outOfBounds: { x: false, y: false, z: false, any: false },
      };
    }

    return calculatePreSlicerMetrics({
      geometry,
      naturalSizeMm,
      targetSizeMm,
      cloneCount,
      partOffsetXZ,
      printer,
      material,
      slicerConfig,
    });
  }, [
    geometry,
    naturalSizeMm,
    targetSizeMm,
    cloneCount,
    partOffsetXZ,
    printer,
    material,
    slicerConfig,
  ]);

  const buildExportSlug = () =>
    activeTitle
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

  const handleExportSTL = () => {
    if (!geometry) return;
    const scale: Vec3Mm = {
      x: targetSizeMm.x / Math.max(0.001, naturalSizeMm.x),
      y: targetSizeMm.y / Math.max(0.001, naturalSizeMm.y),
      z: targetSizeMm.z / Math.max(0.001, naturalSizeMm.z),
    };

    const placements = cloneLayout.placements.map((p) => ({
      x: p.x + (cloneCount === 1 ? partOffsetXZ.x : 0),
      z: p.z + (cloneCount === 1 ? partOffsetXZ.z : 0),
    }));

    exportBinarySTL({
      geometry,
      scale,
      placements,
      filename: `${buildExportSlug() || 'pieza-forge'}.stl`,
    });
  };

  const handleExportTrayOnlySTL = () => {
    const trayGeo = separateTrayPartsRef.current?.tray;
    if (!trayGeo) return;
    exportBinarySTL({
      geometry: trayGeo,
      scale: { x: 1, y: 1, z: 1 },
      placements: [{ x: 0, z: 0 }],
      filename: `${buildExportSlug() || 'bandeja'}-solo-bandeja.stl`,
    });
  };

  const handleExportStandOnlySTL = () => {
    const standGeo = separateTrayPartsRef.current?.stand;
    if (!standGeo) return;
    exportBinarySTL({
      geometry: standGeo,
      scale: { x: 1, y: 1, z: 1 },
      placements: [{ x: 0, z: 0 }],
      filename: `${buildExportSlug() || 'soporte'}-solo-soporte.stl`,
    });
  };

  const handleExportLidOnlySTL = () => {
    const lidGeo = separateTrayPartsRef.current?.lid;
    if (!lidGeo) return;
    exportBinarySTL({
      geometry: lidGeo,
      scale: { x: 1, y: 1, z: 1 },
      placements: [{ x: 0, z: 0 }],
      filename: `${buildExportSlug() || 'tapa'}-solo-tapa.stl`,
    });
  };

  const openDrawerTab = (tab: 'code' | 'history') => {
    if (drawerOpen && drawerTab === tab) {
      setDrawerOpen(false);
    } else {
      setDrawerTab(tab);
      setDrawerOpen(true);
    }
  };

  return (
    <div className="min-h-screen lg:h-screen w-full bg-[#0B0D10] text-slate-100 flex flex-col lg:overflow-hidden">
      {/* Top 3-Zone Studio Bar */}
      <header className="h-13 shrink-0 px-5 border-b border-[#262D3B] bg-[#10141B] flex items-center justify-between gap-8">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => e.preventDefault()}
          className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          3D Forge &amp; Pre-Slicer Studio
        </a>

        {/* Zone 2: Clean Single-Line Studio Links */}
        <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-300">
          <button
            type="button"
            onClick={() => openDrawerTab('code')}
            className={`inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              drawerOpen && drawerTab === 'code'
                ? 'text-amber-400'
                : 'hover:text-white'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            Código Three.js
          </button>
          <button
            type="button"
            onClick={() => openDrawerTab('history')}
            className={`inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              drawerOpen && drawerTab === 'history'
                ? 'text-amber-400'
                : 'hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Historial ({versions.length})
          </button>
        </nav>

        {/* Zone 3: Single Primary Action + Logout */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportSTL}
            disabled={!geometry}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar .STL
          </button>
          <button
            type="button"
            onClick={onLogout}
            title={`Cerrar sesión (${currentUser})`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#262D3B] bg-[#0E1117] hover:border-slate-500 text-slate-300 hover:text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Salir</span>
          </button>
        </div>
      </header>

      {/* Main 3-Column Slicer Workspace */}
      <main className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Unified Left Sidebar with CAD AI / Real Topographic Map 3D / Parametric Trays Mode Switcher */}
        <aside className="w-full lg:w-[364px] shrink-0 h-full bg-[#13171F] border-r border-[#262D3B] flex flex-col min-h-0">
          <div className="p-2.5 border-b border-[#262D3B] bg-[#0F131A] shrink-0">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#090B0E] border border-[#242B38]">
              <button
                type="button"
                onClick={() => handleSwitchStudioMode('cad')}
                className={`inline-flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  studioMode === 'cad'
                    ? 'bg-[#1E2532] text-amber-400 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Cpu className="w-3.5 h-3.5 shrink-0" />
                Pieza CAD
              </button>
              <button
                type="button"
                onClick={() => handleSwitchStudioMode('topo')}
                className={`inline-flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  studioMode === 'topo'
                    ? 'bg-[#1E2532] text-amber-400 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Mountain className="w-3.5 h-3.5 shrink-0" />
                Mapa 3D
              </button>
              <button
                type="button"
                onClick={() => handleSwitchStudioMode('tray')}
                className={`inline-flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  studioMode === 'tray'
                    ? 'bg-[#1E2532] text-amber-400 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5 shrink-0" />
                Bandejas
              </button>
              <button
                type="button"
                onClick={() => handleSwitchStudioMode('can-dispenser')}
                className={`inline-flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  studioMode === 'can-dispenser'
                    ? 'bg-[#1E2532] text-amber-400 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <CupSoda className="w-3.5 h-3.5 shrink-0" />
                2 Latas
              </button>
            </div>
          </div>

          {studioMode === 'cad' ? (
            <LeftGeneratorPanel
              prompt={prompt}
              onChangePrompt={setPrompt}
              sketchPreviewUrl={sketchPreviewUrl}
              onSelectSketch={handleSelectSketch}
              selectedModel={selectedModel}
              onChangeModel={setSelectedModel}
              isGenerating={isGenerating}
              generationError={generationError}
              onGenerate={handleGenerate}
              onSelectPreset={handleSelectPreset}
              activeTitle={activeTitle}
              activeSummary={activeSummary}
              naturalSizeMm={naturalSizeMm}
              targetSizeMm={targetSizeMm}
              lockAspect={lockAspect}
              onToggleLockAspect={() => setLockAspect((v) => !v)}
              onChangeAxisMm={handleChangeAxisMm}
              onResetDimensions={handleResetDimensions}
            />
          ) : studioMode === 'topo' ? (
            <TopoGeneratorPanel
              countries={countries}
              countriesLoading={countriesLoading}
              config={topoConfig}
              onChangeConfig={setTopoConfig}
              isBuilding={isBuildingTopo}
              buildStage={topoBuildStage}
              buildError={topoBuildError}
              lastTopoStats={lastTopoStats}
              onBuildTopo={handleBuildTopo}
              naturalSizeMm={naturalSizeMm}
              targetSizeMm={targetSizeMm}
              lockAspect={lockAspect}
              onToggleLockAspect={() => setLockAspect((v) => !v)}
              onChangeAxisMm={handleChangeAxisMm}
              onResetDimensions={handleResetDimensions}
            />
          ) : studioMode === 'tray' ? (
            <TrayGeneratorPanel
              config={trayConfig}
              onChangeConfig={setTrayConfig}
              compartmentCount={trayCompartments}
              triangleCount={triangleCount}
              fdmReport={trayFdmReport}
              nozzleDiameter={slicerConfig.nozzleDiameter}
              hasSeparateParts={hasSeparateTrayParts}
              hasSeparateLid={hasSeparateLid}
              onExportFullSTL={handleExportSTL}
              onExportTraySTL={handleExportTrayOnlySTL}
              onExportStandSTL={handleExportStandOnlySTL}
              onExportLidSTL={handleExportLidOnlySTL}
            />
          ) : (
            <CanDispenserPanel
              config={canDispenserConfig}
              onChangeConfig={setCanDispenserConfig}
              triangleCount={triangleCount}
              fdmReport={canFdmReport}
              barrelSpec={canBarrelSpec}
              nozzleDiameter={slicerConfig.nozzleDiameter}
              printerMaxZMm={printer.volumeMm.y}
              onExportSTL={handleExportSTL}
            />
          )}
        </aside>

        {/* Center 3D Viewport */}
        <section className="h-[520px] lg:h-full flex-1 min-w-0 flex flex-col">
          <Viewport3D
            geometry={geometry}
            naturalSizeMm={naturalSizeMm}
            targetSizeMm={targetSizeMm}
            partOffsetXZ={partOffsetXZ}
            clonePlacements={cloneLayout.placements}
            cloneCount={cloneCount}
            printer={printer}
            material={material}
            viewMode={viewMode}
            outOfBounds={metrics.outOfBounds}
            onChangePrinter={setPrinterId}
            onChangeViewMode={setViewMode}
            onCenterBed={handleCenterBed}
            onDropToFloor={handleDropToFloor}
            onRotate90={handleRotate90}
            onChangeCloneCount={setCloneCount}
          />
        </section>

        <RightPreSlicerPanel
          slicerConfig={slicerConfig}
          onChangeSlicerConfig={setSlicerConfig}
          metrics={metrics}
          printer={printer}
          cloneCount={cloneCount}
          triangleCount={triangleCount}
          hasGeometry={Boolean(geometry)}
          onExportSTL={handleExportSTL}
          hasSeparateParts={studioMode === 'tray' && hasSeparateTrayParts}
          onExportTraySTL={handleExportTrayOnlySTL}
          onExportStandSTL={handleExportStandOnlySTL}
        />
      </main>

      {/* Mobile shortcut bar for Code & History */}
      <div className="flex md:hidden items-center justify-around py-2 px-4 border-t border-[#262D3B] bg-[#10141B] text-xs text-slate-300">
        <button
          type="button"
          onClick={() => openDrawerTab('code')}
          className="inline-flex items-center gap-1.5 py-1 text-amber-400"
        >
          <Code2 className="w-3.5 h-3.5" />
          Código Three.js
        </button>
        <button
          type="button"
          onClick={() => openDrawerTab('history')}
          className="inline-flex items-center gap-1.5 py-1 text-slate-200"
        >
          <History className="w-3.5 h-3.5" />
          Historial ({versions.length})
        </button>
      </div>

      {/* Inspectable Three.js Code & Version History Drawer */}
      <CodeHistoryDrawer
        isOpen={drawerOpen}
        initialTab={drawerTab}
        currentCode={activeCode}
        activeVersionId={activeVersionId}
        versions={versions}
        codeError={codeDrawerError}
        onClose={() => setDrawerOpen(false)}
        onApplyCode={handleApplyManualCode}
        onRestoreVersion={handleRestoreVersion}
      />
    </div>
  );
}

export default function App() {
  const [authStatus, setAuthStatus] = useState<'checking' | 'unauthenticated' | 'authenticated'>(
    'checking'
  );
  const [currentUser, setCurrentUser] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/me', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.authenticated && data?.user) {
          setCurrentUser(String(data.user));
          setAuthStatus('authenticated');
        } else {
          setAuthStatus('unauthenticated');
        }
      })
      .catch(() => {
        if (!cancelled) setAuthStatus('unauthenticated');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      // Clear client state even if offline
    }
    setCurrentUser('');
    setAuthStatus('unauthenticated');
  }, []);

  if (authStatus === 'checking') {
    return <div className="min-h-screen w-full bg-black" />;
  }

  if (authStatus !== 'authenticated') {
    return (
      <LoginScreen
        onSuccess={(user) => {
          setCurrentUser(user);
          setAuthStatus('authenticated');
        }}
      />
    );
  }

  return <StudioWorkspace currentUser={currentUser} onLogout={handleLogout} />;
}
