import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Layers,
  Ruler,
  Scale,
} from 'lucide-react';
import {
  MaterialId,
  NozzleDiameter,
  PrinterProfile,
  SlicerConfig,
  SlicerMetrics,
} from '../types/studio';
import { MATERIAL_PROFILES } from '../constants/studioData';

interface RightPreSlicerPanelProps {
  slicerConfig: SlicerConfig;
  onChangeSlicerConfig: (next: SlicerConfig) => void;
  metrics: SlicerMetrics;
  printer: PrinterProfile;
  cloneCount: number;
  triangleCount: number;
  hasGeometry: boolean;
  onExportSTL: () => void;
  hasSeparateParts?: boolean;
  onExportTraySTL?: () => void;
  onExportStandSTL?: () => void;
}

function formatDuration(minutes: number): string {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins} min`;
  return `${hrs} h ${mins.toString().padStart(2, '0')} min`;
}

export const RightPreSlicerPanel: React.FC<RightPreSlicerPanelProps> = ({
  slicerConfig,
  onChangeSlicerConfig,
  metrics,
  printer,
  cloneCount,
  triangleCount,
  hasGeometry,
  onExportSTL,
  hasSeparateParts = false,
  onExportTraySTL,
  onExportStandSTL,
}) => {
  const activeMaterial = MATERIAL_PROFILES[slicerConfig.materialId];

  const updateConfig = <K extends keyof SlicerConfig>(key: K, val: SlicerConfig[K]) => {
    onChangeSlicerConfig({ ...slicerConfig, [key]: val });
  };

  return (
    <aside className="w-full lg:w-[348px] shrink-0 h-full bg-[#13171F] border-l border-[#262D3B] flex flex-col overflow-y-auto cad-scroll">
      {/* Section 1: Print Configuration */}
      <div className="p-4 border-b border-[#262D3B] space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-tight text-white">
            Configuración de Impresión
          </h2>
          <span className="text-[11px] text-slate-400 font-mono">
            1.75 mm
          </span>
        </div>

        {/* Nozzle selector */}
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-slate-300">
            Diámetro de Boquilla
          </span>
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#0E1117] border border-[#242B38]">
            {([0.4, 0.6] as NozzleDiameter[]).map((nozzle) => {
              const active = slicerConfig.nozzleDiameter === nozzle;
              return (
                <button
                  key={nozzle}
                  type="button"
                  onClick={() => updateConfig('nozzleDiameter', nozzle)}
                  className={`py-2 px-2.5 rounded-md text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#202736] text-amber-400 border border-amber-500/40'
                      : 'text-slate-300 hover:text-white border border-transparent'
                  }`}
                >
                  <div className="font-mono text-xs font-semibold tabular-nums">
                    {nozzle.toFixed(1)} mm
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {nozzle === 0.4 ? 'Detalle estándar' : 'Alto caudal'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Material selector */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">Material y Densidad</span>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              {activeMaterial.nozzleTempC}°C / {activeMaterial.bedTempC}°C
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {Object.values(MATERIAL_PROFILES).map((mat) => {
              const active = mat.id === slicerConfig.materialId;
              return (
                <button
                  key={mat.id}
                  type="button"
                  onClick={() => updateConfig('materialId', mat.id as MaterialId)}
                  className={`px-2.5 py-2 rounded-md border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                    active
                      ? 'bg-[#1D2432] border-amber-500/60 text-white'
                      : 'bg-[#0E1117] border-[#242B38] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: mat.previewColor }}
                    />
                    <span className="text-xs font-semibold truncate">{mat.name}</span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                    {mat.densityGcm3}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Infill slider (10% - 100%) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">Relleno (Infill)</span>
            <span className="font-mono font-semibold text-amber-400 tabular-nums">
              {slicerConfig.infillPercent}%
            </span>
          </div>
          <input
            type="range"
            min={10}
            max={100}
            step={5}
            value={slicerConfig.infillPercent}
            onChange={(e) => updateConfig('infillPercent', parseInt(e.target.value, 10))}
            className="w-full cad-slider"
          />
          <div className="flex justify-between text-[10px] font-mono text-slate-500">
            <span>10% Ligero</span>
            <span>20% Estándar</span>
            <span>100% Sólido</span>
          </div>
        </div>

        {/* Walls / Perimeters (2 - 6) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">Paredes / Perímetros</span>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              {(slicerConfig.wallCount * slicerConfig.nozzleDiameter).toFixed(1)} mm espesor
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1 p-1 rounded-lg bg-[#0E1117] border border-[#242B38]">
            {[2, 3, 4, 5, 6].map((walls) => {
              const active = slicerConfig.wallCount === walls;
              return (
                <button
                  key={walls}
                  type="button"
                  onClick={() => updateConfig('wallCount', walls)}
                  className={`py-1.5 rounded font-mono text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                    active
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:bg-[#1B2230] hover:text-white'
                  }`}
                >
                  {walls}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Section 2: Real-Time Pre-Slicer Readout Cards */}
      <div className="p-4 flex-1 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-tight text-white">
            Estimación Pre-Laminador
          </h2>
          {metrics.outOfBounds.any ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-400">
              <AlertTriangle className="w-3.5 h-3.5" />
              Excede cama
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Apto en placa
            </span>
          )}
        </div>

        {/* Card 1: Dimensions & Volume */}
        <div className="rounded-lg bg-[#0E1117] border border-[#262D3B] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Ruler className="w-3.5 h-3.5 text-amber-400" />
              Dimensiones finales
            </span>
            <span className="font-mono text-[11px] tabular-nums text-slate-500">
              {cloneCount > 1 ? `${cloneCount} copias` : '1 pieza'}
            </span>
          </div>
          <div className="font-mono text-base font-semibold text-white tabular-nums">
            {metrics.finalDimensionsMm.x} × {metrics.finalDimensionsMm.z} × {metrics.finalDimensionsMm.y} mm
          </div>
          <div className="pt-2 border-t border-[#1E2430] flex items-center justify-between text-xs">
            <span className="text-slate-400">Volumen exacto en cama</span>
            <span className="font-mono font-semibold text-slate-200 tabular-nums">
              {metrics.totalVolumeCm3.toFixed(2)} cm³
            </span>
          </div>
          {cloneCount > 1 && (
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Huella total (margen 5 mm)</span>
              <span className="font-mono tabular-nums text-slate-300">
                {metrics.bedFootprintMm.width} × {metrics.bedFootprintMm.depth} mm
              </span>
            </div>
          )}
        </div>

        {/* Card 2: Filament Weight & Meters */}
        <div className="rounded-lg bg-[#0E1117] border border-[#262D3B] p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Scale className="w-3.5 h-3.5 text-amber-400" />
              Filamento estimado ({activeMaterial.name})
            </span>
            <span className="font-mono text-[11px] tabular-nums text-slate-500">
              {activeMaterial.densityGcm3} g/cm³
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <div className="font-mono text-2xl font-bold text-amber-400 tabular-nums">
              {metrics.weightGrams.toFixed(1)} <span className="text-sm font-medium text-amber-300/80">g</span>
            </div>
            <div className="font-mono text-base font-semibold text-slate-200 tabular-nums">
              {metrics.filamentMeters.toFixed(2)} <span className="text-xs font-normal text-slate-400">m de hilo</span>
            </div>
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            Paredes: {slicerConfig.wallCount} ({(slicerConfig.wallCount * slicerConfig.nozzleDiameter).toFixed(1)} mm) · Relleno: {slicerConfig.infillPercent}%
          </div>
        </div>

        {/* Card 3: Estimated Print Time */}
        <div className="rounded-lg bg-[#0E1117] border border-[#262D3B] p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              Tiempo estimado ({printer.name})
            </span>
            <span className="font-mono text-[11px] tabular-nums text-slate-500">
              {metrics.volumetricFlowMm3s} mm³/s
            </span>
          </div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums">
            {formatDuration(metrics.estimatedMinutes)}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            Incluye {printer.warmupMinutes} min de calentamiento inicial · {triangleCount.toLocaleString('es-ES')} triángulos
          </div>
        </div>
      </div>

      {/* Section 3: Binary STL Export Footer */}
      <div className="p-4 border-t border-[#262D3B] bg-[#10141B] space-y-2">
        <button
          type="button"
          onClick={onExportSTL}
          disabled={!hasGeometry}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
        >
          <Download className="w-4 h-4" />
          {hasSeparateParts ? 'Descargar STL Completo (Cama)' : 'Descargar .STL (Binario)'}
        </button>
        {hasSeparateParts && onExportTraySTL && onExportStandSTL && (
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onExportTraySTL}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md border border-[#2D3648] bg-[#141923] hover:border-amber-500/60 hover:text-amber-300 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Bandeja (.STL)
            </button>
            <button
              type="button"
              onClick={onExportStandSTL}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md border border-[#2D3648] bg-[#141923] hover:border-sky-400/60 hover:text-sky-300 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Soporte (.STL)
            </button>
          </div>
        )}
        <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
          <Layers className="w-3.5 h-3.5 text-slate-500" />
          <span>Listo para Creality Print u OrcaSlicer (mm · eje Z arriba)</span>
        </div>
      </div>
    </aside>
  );
};
