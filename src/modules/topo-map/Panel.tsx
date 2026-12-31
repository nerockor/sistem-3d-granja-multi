import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Compass,
  Globe,
  Lightbulb,
  Link2,
  Link2Off,
  Loader2,
  Mountain,
  RotateCcw,
  Search,
  Sliders,
} from 'lucide-react';
import { CountrySummary, TopoConfig, Vec3Mm } from '../../types/studio';

interface TopoGeneratorPanelProps {
  countries: CountrySummary[];
  countriesLoading: boolean;
  config: TopoConfig;
  onChangeConfig: (next: TopoConfig) => void;
  isBuilding: boolean;
  buildStage: string;
  buildError: string | null;
  lastTopoStats: {
    maxAltitudeM: number;
    maxReliefMm: number;
    topVertexCount: number;
    gridResolution: number;
  } | null;
  onBuildTopo: (overrideConfig?: TopoConfig) => void;
  naturalSizeMm: Vec3Mm;
  targetSizeMm: Vec3Mm;
  lockAspect: boolean;
  onToggleLockAspect: () => void;
  onChangeAxisMm: (axis: 'x' | 'y' | 'z', mm: number) => void;
  onResetDimensions: () => void;
}

const FEATURED_LATAM_NAMES = [
  'Venezuela',
  'Argentina',
  'Colombia',
  'Chile',
  'Peru',
  'Mexico',
  'Brazil',
  'Ecuador',
  'Bolivia',
  'Uruguay',
  'Paraguay',
  'Costa Rica',
];

const DISPLAY_LABELS_ES: Record<string, string> = {
  Peru: 'Perú',
  Mexico: 'México',
  Brazil: 'Brasil',
  'Dominican Rep.': 'Rep. Dominicana',
};

export const TopoGeneratorPanel: React.FC<TopoGeneratorPanelProps> = ({
  countries,
  countriesLoading,
  config,
  onChangeConfig,
  isBuilding,
  buildStage,
  buildError,
  lastTopoStats,
  onBuildTopo,
  naturalSizeMm,
  targetSizeMm,
  lockAspect,
  onToggleLockAspect,
  onChangeAxisMm,
  onResetDimensions,
}) => {
  const [searchTerm, setSearchTerm] = useState('');

  const featuredCountries = useMemo(() => {
    const out: CountrySummary[] = [];
    for (const targetName of FEATURED_LATAM_NAMES) {
      const found = countries.find(
        (c) => c.name.toLowerCase() === targetName.toLowerCase()
      );
      if (found) out.push(found);
    }
    return out;
  }, [countries]);

  const filteredCountries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter((c) => {
      const es = (DISPLAY_LABELS_ES[c.name] || c.name).toLowerCase();
      return c.name.toLowerCase().includes(q) || es.includes(q);
    });
  }, [countries, searchTerm]);

  const handleSelectCountry = (c: CountrySummary, autoBuild = false) => {
    const next: TopoConfig = {
      ...config,
      countryId: c.id,
      countryName: DISPLAY_LABELS_ES[c.name] || c.name,
    };
    onChangeConfig(next);
    if (autoBuild) {
      onBuildTopo(next);
    }
  };

  const axisRows: Array<{
    axis: 'x' | 'y' | 'z';
    label: string;
    colorClass: string;
    value: number;
    max: number;
  }> = [
    {
      axis: 'x',
      label: 'Ancho (X)',
      colorClass: 'text-amber-400',
      value: targetSizeMm.x,
      max: Math.max(350, Math.ceil(naturalSizeMm.x * 2)),
    },
    {
      axis: 'z',
      label: 'Profundidad (Z)',
      colorClass: 'text-sky-400',
      value: targetSizeMm.z,
      max: Math.max(350, Math.ceil(naturalSizeMm.z * 2)),
    },
    {
      axis: 'y',
      label: 'Altura (Y)',
      colorClass: 'text-emerald-400',
      value: targetSizeMm.y,
      max: Math.max(120, Math.ceil(naturalSizeMm.y * 2.5)),
    },
  ];

  return (
    <div className="flex-1 flex flex-col overflow-y-auto cad-scroll">
      {/* Header & Country Selection */}
      <div className="p-4 border-b border-[#262D3B] space-y-3.5">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <Mountain className="w-4 h-4 text-amber-400 shrink-0" />
            <h2 className="text-sm font-semibold tracking-tight text-white">
              Generador Topográfico Real (Mapa 3D)
            </h2>
          </div>
          <p className="text-[11px] text-slate-400 leading-snug">
            Contorno GeoJSON 10m + Elevación real AWS Terrarium · Sin créditos IA.
          </p>
        </div>

        {/* Preloaded LATAM Quick Chips */}
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-slate-300">
            Latinoamérica precargada (clic para generar)
          </span>
          <div className="flex flex-wrap gap-1.5">
            {featuredCountries.map((c) => {
              const active = c.id === config.countryId;
              const label = DISPLAY_LABELS_ES[c.name] || c.name;
              return (
                <button
                  key={c.id}
                  type="button"
                  disabled={isBuilding}
                  onClick={() => handleSelectCountry(c, true)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-amber-500 border-amber-400 text-slate-950 font-semibold'
                      : 'bg-[#0E1117] border-[#262D3B] text-slate-300 hover:border-slate-500 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Worldwide Country / Region Search & Select */}
        <div className="space-y-2">
          <label
            htmlFor="country-search"
            className="block text-xs font-medium text-slate-300"
          >
            Cualquier país o región del mundo
          </label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="country-search"
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar país (ej. Japón, Suiza, Italia...)"
              className="w-full rounded-md bg-[#0E1117] border border-[#2A3241] pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
          </div>

          <select
            aria-label="Seleccionar país o región"
            disabled={countriesLoading || isBuilding}
            value={config.countryId}
            onChange={(e) => {
              const found = countries.find((c) => c.id === e.target.value);
              if (found) handleSelectCountry(found, false);
            }}
            className="w-full rounded-md bg-[#0E1117] border border-[#2A3241] px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-500 cursor-pointer"
          >
            {countriesLoading ? (
              <option value="">Cargando atlas mundial...</option>
            ) : (
              filteredCountries.map((c) => (
                <option key={c.id} value={c.id}>
                  {DISPLAY_LABELS_ES[c.name] || c.name} ({c.name})
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      {/* DEM & LED Channel Controls */}
      <div className="p-4 border-b border-[#262D3B] space-y-4">
        {/* Vertical Exaggeration 1x to 15x */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-200">
              Exageración Vertical
            </span>
            <span className="font-mono font-semibold text-amber-400 tabular-nums">
              {config.verticalExaggeration.toFixed(1)}x
            </span>
          </div>
          <input
            type="range"
            min={1}
            max={15}
            step={0.5}
            value={config.verticalExaggeration}
            onChange={(e) =>
              onChangeConfig({
                ...config,
                verticalExaggeration: parseFloat(e.target.value),
              })
            }
            className="w-full cad-slider"
          />
          <div className="flex justify-between text-[10px] font-mono text-slate-500">
            <span>1x Natural</span>
            <span>6x Relieve medio</span>
            <span>15x Cordilleras/Tepuyes</span>
          </div>
        </div>

        {/* Target Footprint Size */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">
              Tamaño en placa (lado mayor)
            </span>
            <span className="font-mono font-semibold text-slate-100 tabular-nums">
              {config.maxSizeMm} mm
            </span>
          </div>
          <input
            type="range"
            min={100}
            max={340}
            step={5}
            value={config.maxSizeMm}
            onChange={(e) =>
              onChangeConfig({
                ...config,
                maxSizeMm: parseInt(e.target.value, 10),
              })
            }
            className="w-full cad-slider"
          />
        </div>

        {/* Base Thickness */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">
              Espesor base sólido
            </span>
            <span className="font-mono font-semibold text-slate-100 tabular-nums">
              {config.baseThicknessMm} mm
            </span>
          </div>
          <input
            type="range"
            min={10}
            max={20}
            step={1}
            value={config.baseThicknessMm}
            onChange={(e) =>
              onChangeConfig({
                ...config,
                baseThicknessMm: parseInt(e.target.value, 10),
              })
            }
            className="w-full cad-slider"
          />
        </div>

        {/* Mesh Density (>= 300x300) */}
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-slate-300">
            Densidad de malla topográfica
          </span>
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#0E1117] border border-[#242B38]">
            {[
              { res: 304, label: '305 × 305', sub: '~93k vértices' },
              { res: 340, label: '341 × 341', sub: '~116k vértices' },
            ].map((opt) => {
              const active = config.gridResolution === opt.res;
              return (
                <button
                  key={opt.res}
                  type="button"
                  onClick={() =>
                    onChangeConfig({ ...config, gridResolution: opt.res })
                  }
                  className={`py-1.5 px-2 rounded-md text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#202736] text-amber-400 border border-amber-500/40'
                      : 'text-slate-300 hover:text-white border border-transparent'
                  }`}
                >
                  <div className="font-mono text-xs font-semibold tabular-nums">
                    {opt.label}
                  </div>
                  <div className="text-[10px] text-slate-400">{opt.sub}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* LED Channel Toggle */}
        <button
          type="button"
          onClick={() =>
            onChangeConfig({
              ...config,
              ledChannelEnabled: !config.ledChannelEnabled,
            })
          }
          className={`w-full rounded-lg border p-2.5 text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
            config.ledChannelEnabled
              ? 'bg-[#1A212E] border-amber-500/50 text-white'
              : 'bg-[#0E1117] border-[#262D3B] text-slate-400'
          }`}
        >
          <Lightbulb
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              config.ledChannelEnabled ? 'text-amber-400' : 'text-slate-500'
            }`}
          />
          <div className="space-y-0.5 min-w-0">
            <div className="text-xs font-semibold flex items-center justify-between gap-2">
              <span>Canaleta perimetral LED + Pasacables</span>
              <span className="font-mono text-[10px] text-amber-400">
                {config.ledChannelEnabled ? 'ACTIVO' : 'DESACTIVADO'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 leading-snug">
              Rebaje trasero de 10 × 6 mm, pared exterior de 2 mm y puerto inferior pasacables.
            </p>
          </div>
        </button>

        {/* Build Map Button */}
        <button
          type="button"
          disabled={isBuilding || !config.countryId}
          onClick={() => onBuildTopo()}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-amber-500/40 disabled:cursor-not-allowed text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
        >
          {isBuilding ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Construyendo DEM 3D...
            </>
          ) : (
            <>
              <Globe className="w-4 h-4" />
              Construir Mapa 3D Topográfico
            </>
          )}
        </button>

        {isBuilding && buildStage && (
          <p className="text-[11px] font-mono text-amber-300 text-center">
            {buildStage}
          </p>
        )}

        {buildError && (
          <div className="rounded-lg border border-red-500/50 bg-red-950/50 p-2.5 flex items-start gap-2 text-xs text-red-200">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span className="leading-snug">{buildError}</span>
          </div>
        )}

        {lastTopoStats && !isBuilding && (
          <div className="rounded-md bg-[#0E1117] border border-[#242B38] p-2.5 space-y-1 text-[11px] font-mono tabular-nums text-slate-300">
            <div className="flex items-center justify-between">
              <span className="text-slate-400 inline-flex items-center gap-1">
                <Compass className="w-3 h-3 text-amber-400" />
                Altitud real máx.
              </span>
              <span className="text-white font-semibold">
                {lastTopoStats.maxAltitudeM.toLocaleString('es-ES')} m
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Relieve Z generado</span>
              <span className="text-amber-400 font-semibold">
                +{lastTopoStats.maxReliefMm} mm ({config.verticalExaggeration}x)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Malla superior</span>
              <span>
                {lastTopoStats.gridResolution + 1}×{lastTopoStats.gridResolution + 1} ({lastTopoStats.topVertexCount.toLocaleString('es-ES')} vért.)
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Real-time Parametric Quick Scaling */}
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-amber-400" />
            <h3 className="text-xs font-semibold text-slate-200">
              Ajuste de Escala en Cama (mm)
            </h3>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleLockAspect}
              title={lockAspect ? 'Proporción bloqueada' : 'Escala independiente'}
              className={`p-1.5 rounded border text-xs transition-colors cursor-pointer ${
                lockAspect
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-400'
                  : 'bg-[#0E1117] border-[#262D3B] text-slate-400 hover:text-white'
              }`}
            >
              {lockAspect ? <Link2 className="w-3.5 h-3.5" /> : <Link2Off className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={onResetDimensions}
              title="Restaurar medidas originales"
              className="p-1.5 rounded border bg-[#0E1117] border-[#262D3B] text-slate-400 hover:text-white transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="space-y-2.5">
          {axisRows.map((row) => (
            <div key={row.axis} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className={`font-medium ${row.colorClass}`}>{row.label}</span>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={4}
                    max={400}
                    step={0.5}
                    value={Number(row.value.toFixed(1))}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isNaN(val) && val >= 2 && val <= 450) {
                        onChangeAxisMm(row.axis, val);
                      }
                    }}
                    className="w-16 text-right font-mono text-xs tabular-nums bg-[#0E1117] border border-[#262D3B] rounded px-1.5 py-0.5 text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                  <span className="text-[11px] font-mono text-slate-500">mm</span>
                </div>
              </div>
              <input
                type="range"
                min={5}
                max={row.max}
                step={0.5}
                value={row.value}
                onChange={(e) => onChangeAxisMm(row.axis, parseFloat(e.target.value))}
                className="w-full cad-slider"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
