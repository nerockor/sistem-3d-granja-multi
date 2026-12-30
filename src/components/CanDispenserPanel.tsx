import React, { useState } from 'react';
import {
  CheckCircle2,
  CupSoda,
  Download,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  CanDispenserBarrelSpec,
  CanDispenserConfig,
  CanDispenserFdmReport,
  CanPresetId,
} from '../types/studio';

interface CanDispenserPanelProps {
  config: CanDispenserConfig;
  onChangeConfig: (next: CanDispenserConfig) => void;
  triangleCount: number;
  fdmReport: CanDispenserFdmReport | null;
  barrelSpec: CanDispenserBarrelSpec | null;
  nozzleDiameter: number;
  printerMaxZMm: number;
  onExportSTL: () => void;
}

const CAN_PRESETS: Array<{
  id: CanPresetId;
  label: string;
  desc: string;
  diameterMm: number;
  heightMm: number;
  topExposeMm: number;
}> = [
  {
    id: 'std-355',
    label: 'Estándar 355 ml',
    desc: 'Ø 66 × 122 mm',
    diameterMm: 66.0,
    heightMm: 122.0,
    topExposeMm: 18,
  },
  {
    id: 'slim-250',
    label: 'Slim 250 ml',
    desc: 'Ø 53 × 134 mm',
    diameterMm: 53.0,
    heightMm: 134.0,
    topExposeMm: 18,
  },
  {
    id: 'sleek-355',
    label: 'Sleek 355 ml',
    desc: 'Ø 58 × 156 mm',
    diameterMm: 58.0,
    heightMm: 156.0,
    topExposeMm: 20,
  },
  {
    id: 'tall-473',
    label: 'Alta 473 ml',
    desc: 'Ø 66 × 157 mm',
    diameterMm: 66.0,
    heightMm: 157.0,
    topExposeMm: 20,
  },
];

type PanelTab = 'mechanics' | 'personalize';

export const CanDispenserPanel: React.FC<CanDispenserPanelProps> = ({
  config,
  onChangeConfig,
  triangleCount,
  fdmReport,
  barrelSpec,
  nozzleDiameter,
  printerMaxZMm,
  onExportSTL,
}) => {
  const [activeTab, setActiveTab] = useState<PanelTab>('mechanics');

  const update = <K extends keyof CanDispenserConfig>(key: K, value: CanDispenserConfig[K]) => {
    const next: CanDispenserConfig = { ...config, [key]: value };
    if (key === 'canDiameterMm' || key === 'canHeightMm') {
      next.presetId = 'custom';
    }
    onChangeConfig(next);
  };

  const applyPreset = (preset: (typeof CAN_PRESETS)[number]) => {
    onChangeConfig({
      ...config,
      presetId: preset.id,
      canDiameterMm: preset.diameterMm,
      canHeightMm: preset.heightMm,
      topExposeMm: preset.topExposeMm,
      midSupportHeightMm: Math.round(preset.heightMm + 11),
    });
  };

  const recommendedMidHeightMm = Math.round(config.canHeightMm + 11);
  const midMinH = fdmReport?.midSupportMinHeightMm ?? 68;
  const midMaxH = fdmReport?.midSupportMaxHeightMm ?? 190;

  return (
    <div className="flex-1 flex flex-col overflow-y-auto cad-scroll">
      {/* Header & Modular Phase Sub-Tabs */}
      <div className="p-4 border-b border-[#262D3B] space-y-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <CupSoda className="w-4 h-4 text-amber-400 shrink-0" />
            <h2 className="text-sm font-semibold tracking-tight text-white">
              Dispensador 2 Latas (Push-Through)
            </h2>
          </div>
          <p className="text-[11px] text-slate-400 leading-snug">
            Recarga por empuje inferior con pestañas elásticas FDM · 0% soportes · Malla cerrada.
          </p>
        </div>

        {/* Modular Sub-Tabs (Phase 1 Mechanics / Phase 2 Ready Hook) */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#090B0E] border border-[#242B38]">
          <button
            type="button"
            onClick={() => setActiveTab('mechanics')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
              activeTab === 'mechanics'
                ? 'bg-[#1E2532] text-amber-400 font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            Mecánica (Fase 1)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('personalize')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
              activeTab === 'personalize'
                ? 'bg-[#1E2532] text-amber-400 font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            Personalizar
          </button>
        </div>
      </div>

      {activeTab === 'personalize' ? (
        <div className="p-4 space-y-3">
          <div className="p-3.5 rounded-lg bg-[#0E1117] border border-[#262D3B] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-400">
                Módulo Fase 2 · Preparado
              </span>
              <span className="text-[10px] font-mono text-emerald-400">Acabado liso activo</span>
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              El cuerpo cilíndrico central está arquitectónicamente separado del mecanismo de retención para acoplar en Fase 2: texto 3D envolvente, nombres, logotipos y texturas antideslizantes sin rehacer las pestañas elásticas.
            </p>
            {barrelSpec && (
              <div className="pt-2 border-t border-[#202736] grid grid-cols-2 gap-2 text-[10px] font-mono text-slate-400">
                <div>
                  Radio barril: <span className="text-slate-200">{barrelSpec.outerRadiusMm} mm</span>
                </div>
                <div>
                  Zona útil Y:{' '}
                  <span className="text-slate-200">
                    {barrelSpec.barrelStartYMm}–{barrelSpec.barrelEndYMm} mm
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Section 1: Presets de Lata */}
          <div className="p-4 border-b border-[#262D3B] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">Formato de lata (2 apiladas)</span>
              <span className="text-[10px] font-mono text-slate-500">
                {config.presetId === 'custom' ? 'Personalizado' : 'Preset estándar'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {CAN_PRESETS.map((preset) => {
                const active = config.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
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
                      {preset.label}
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 mt-0.5">{preset.desc}</div>
                  </button>
                );
              })}
            </div>

            {/* Diámetro y Altura de lata */}
            <div className="space-y-2.5 pt-1">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-amber-400 font-medium">Diámetro de lata (Ø)</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={44}
                      max={92}
                      step={0.5}
                      value={config.canDiameterMm}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (!Number.isNaN(v)) update('canDiameterMm', Math.max(44, Math.min(92, v)));
                      }}
                      className="w-16 text-right font-mono text-xs tabular-nums bg-[#0E1117] border border-[#262D3B] rounded px-1.5 py-0.5 text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                    <span className="text-[11px] font-mono text-slate-500">mm</span>
                  </div>
                </div>
                <input
                  type="range"
                  min={44}
                  max={92}
                  step={0.5}
                  value={config.canDiameterMm}
                  onChange={(e) => update('canDiameterMm', parseFloat(e.target.value))}
                  className="w-full cad-slider"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-emerald-400 font-medium">Altura de 1 lata</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={85}
                      max={190}
                      step={1}
                      value={config.canHeightMm}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (!Number.isNaN(v)) update('canHeightMm', Math.max(85, Math.min(190, v)));
                      }}
                      className="w-16 text-right font-mono text-xs tabular-nums bg-[#0E1117] border border-[#262D3B] rounded px-1.5 py-0.5 text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                    <span className="text-[11px] font-mono text-slate-500">mm</span>
                  </div>
                </div>
                <input
                  type="range"
                  min={85}
                  max={190}
                  step={1}
                  value={config.canHeightMm}
                  onChange={(e) => update('canHeightMm', parseFloat(e.target.value))}
                  className="w-full cad-slider"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Estructura y Holgura */}
          <div className="p-4 border-b border-[#262D3B] space-y-3">
            <span className="block text-xs font-semibold text-slate-200">
              Estructura y deslizamiento interno
            </span>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300">Holgura interna</span>
                  <span className="font-mono text-sky-400 font-semibold tabular-nums">
                    +{config.clearanceMm.toFixed(1)} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={2.4}
                  step={0.1}
                  value={config.clearanceMm}
                  onChange={(e) => update('clearanceMm', parseFloat(e.target.value))}
                  className="w-full cad-slider"
                />
                <div className="flex justify-between text-[9px] font-mono text-slate-500">
                  <span>Ajustado</span>
                  <span>1.0 Ideal</span>
                  <span>Holgado</span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300">Espesor pared</span>
                  <span className="font-mono text-amber-400 font-semibold tabular-nums">
                    {config.wallThicknessMm.toFixed(1)} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={2.2}
                  max={6.0}
                  step={0.2}
                  value={config.wallThicknessMm}
                  onChange={(e) => update('wallThicknessMm', parseFloat(e.target.value))}
                  className="w-full cad-slider"
                />
                <div className="flex justify-between text-[9px] font-mono text-slate-500">
                  <span>2.2 Flex</span>
                  <span>3.0 Óptimo</span>
                  <span>6.0 Rígido</span>
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-300">Borde superior libre (para beber)</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {config.topExposeMm} mm
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={34}
                step={1}
                value={config.topExposeMm}
                onChange={(e) => update('topExposeMm', parseInt(e.target.value, 10))}
                className="w-full cad-slider"
              />
            </div>
          </div>

          {/* Section 3: Retención Elástica (Base Push-Through + Collar Superior) */}
          <div className="p-4 border-b border-[#262D3B] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                Pestañas elásticas de retención
              </span>
              <span className="text-[10px] font-mono text-emerald-400">Arco 42° · 0% sop.</span>
            </div>

            {/* Cantidad de pestañas */}
            <div className="space-y-1.5">
              <span className="block text-[10px] text-slate-400">
                Pestañas con ranuras de alivio perimetrales
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {[4, 6, 8].map((cnt) => {
                  const active = config.tabCount === cnt;
                  return (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => update('tabCount', cnt)}
                      className={`py-1.5 px-2 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1D2432] border-amber-500/70 text-amber-400 font-semibold'
                          : 'bg-[#0E1117] border-[#242B38] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {cnt} pestañas
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Saliente / Tensión inferior */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-200 font-medium">
                  Tensión / saliente base (retención)
                </span>
                <span className="font-mono text-amber-400 font-semibold tabular-nums">
                  {config.bottomRetentionMm.toFixed(1)} mm
                </span>
              </div>
              <input
                type="range"
                min={0.4}
                max={2.6}
                step={0.1}
                value={config.bottomRetentionMm}
                onChange={(e) => update('bottomRetentionMm', parseFloat(e.target.value))}
                className="w-full cad-slider"
              />
              <div className="flex justify-between text-[9px] font-mono text-slate-500">
                <span>0.4 Suave (PLA)</span>
                <span>1.2 Equilibrado</span>
                <span>2.6 Firme (PETG)</span>
              </div>
            </div>

            {/* Largo de viga flexible + Retención superior */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300">Largo ranura base</span>
                  <span className="font-mono text-slate-200 tabular-nums">
                    {config.bottomTabLengthMm} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={22}
                  max={50}
                  step={2}
                  value={config.bottomTabLengthMm}
                  onChange={(e) => update('bottomTabLengthMm', parseInt(e.target.value, 10))}
                  className="w-full cad-slider"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300">Collar superior</span>
                  <span className="font-mono text-sky-400 tabular-nums">
                    {config.topRetentionMm.toFixed(1)} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={1.8}
                  step={0.1}
                  value={config.topRetentionMm}
                  onChange={(e) => update('topRetentionMm', parseFloat(e.target.value))}
                  className="w-full cad-slider"
                />
              </div>
            </div>
          </div>

          {/* Section 3B: Apoyo Intermedio (Reparto de peso 50/50 para lata superior) */}
          <div className="p-4 border-b border-[#262D3B] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="space-y-0.5">
                <span className="block text-xs font-semibold text-slate-200">
                  Apoyo intermedio (reparto 50/50)
                </span>
                <span className="block text-[10px] text-slate-400 leading-tight">
                  Sostiene la lata superior a media altura para aliviar las pestañas inferiores
                </span>
              </div>
              <button
                type="button"
                onClick={() => update('midSupportEnabled', !config.midSupportEnabled)}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold border transition-colors cursor-pointer shrink-0 ${
                  config.midSupportEnabled
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                    : 'bg-[#0E1117] border-[#262D3B] text-slate-400 hover:text-slate-200'
                }`}
              >
                {config.midSupportEnabled ? 'Activo' : 'Desactivado'}
              </button>
            </div>

            {config.midSupportEnabled && (
              <div className="space-y-3 pt-1">
                {/* Altura ajustable de pestañas intermedias */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-emerald-400 font-medium">
                      Altura de apoyo (desde base)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => update('midSupportHeightMm', recommendedMidHeightMm)}
                        className="px-1.5 py-0.5 rounded bg-[#1A2130] hover:bg-[#232D42] border border-[#2C3649] text-[10px] font-mono text-amber-300 transition-colors cursor-pointer"
                        title={`Ajustar automáticamente a 1 lata (${recommendedMidHeightMm} mm)`}
                      >
                        Auto ({recommendedMidHeightMm} mm)
                      </button>
                      <input
                        type="number"
                        min={midMinH}
                        max={midMaxH}
                        step={1}
                        value={config.midSupportHeightMm}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isNaN(v)) {
                            update('midSupportHeightMm', Math.max(midMinH, Math.min(midMaxH, v)));
                          }
                        }}
                        className="w-16 text-right font-mono text-xs tabular-nums bg-[#0E1117] border border-[#262D3B] rounded px-1.5 py-0.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                      />
                      <span className="text-[10px] font-mono text-slate-500">mm</span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={midMinH}
                    max={midMaxH}
                    step={1}
                    value={Math.max(midMinH, Math.min(midMaxH, config.midSupportHeightMm))}
                    onChange={(e) => update('midSupportHeightMm', parseInt(e.target.value, 10))}
                    className="w-full cad-slider"
                  />
                  <div className="flex justify-between text-[9px] font-mono text-slate-500">
                    <span>Mín {midMinH} mm</span>
                    <span>1 lata ≈ {recommendedMidHeightMm} mm</span>
                    <span>Máx {midMaxH} mm</span>
                  </div>
                </div>

                {/* Saliente / Tensión intermedia */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-300">Saliente / agarre intermedio</span>
                    <span className="font-mono text-emerald-400 font-semibold tabular-nums">
                      {config.midRetentionMm.toFixed(1)} mm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.4}
                    step={0.1}
                    value={config.midRetentionMm}
                    onChange={(e) => update('midRetentionMm', parseFloat(e.target.value))}
                    className="w-full cad-slider"
                  />
                  <div className="flex justify-between text-[9px] font-mono text-slate-500">
                    <span>0.5 Paso suave</span>
                    <span>1.2 Equilibrado</span>
                    <span>2.4 Apoyo firme</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Section 4: Estado FDM, cotas finales y exportación */}
          <div className="p-4 space-y-3">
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
                        <span className="text-amber-300">Revisar ajuste FDM</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="text-emerald-300">Óptimo para FDM</span>
                      </>
                    )}
                  </div>
                  <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                    Ø {nozzleDiameter.toFixed(1)} · Z máx {printerMaxZMm} mm
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] font-mono text-slate-300">
                  <div>
                    Ø Ext:{' '}
                    <span className="text-white">{fdmReport.effectiveOuterDiameterMm} mm</span>
                  </div>
                  <div>
                    Alto:{' '}
                    <span className="text-white">{fdmReport.effectiveTotalHeightMm} mm</span>
                  </div>
                  <div>
                    Ø Paso inf:{' '}
                    <span className="text-amber-300">
                      {fdmReport.effectiveBottomPinchDiameterMm} mm
                    </span>
                  </div>
                  <div>
                    Ø Boca sup:{' '}
                    <span className="text-sky-300">{fdmReport.effectiveTopPinchDiameterMm} mm</span>
                  </div>
                  {fdmReport.midSupportEnabled && (
                    <div className="col-span-2 pt-0.5 text-emerald-300">
                      Apoyo medio ({fdmReport.effectiveMidTabCount} pestañas):{' '}
                      <span className="text-white">
                        Y = {fdmReport.effectiveMidSupportHeightMm} mm
                      </span>{' '}
                      · Ø {fdmReport.effectiveMidPinchDiameterMm} mm
                    </div>
                  )}
                </div>

                {fdmReport.warnings.length > 0 ? (
                  <ul className="space-y-1 text-[10px] text-amber-200/90 leading-snug pt-1 border-t border-amber-500/20">
                    {fdmReport.warnings.map((w, idx) => (
                      <li key={idx}>• {w}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[10px] text-slate-400 leading-snug">
                    Impresión vertical 0% soportes (voladizo ≤ {fdmReport.maxOverhangDeg}°) · Empuje desde la base con retención superior.
                  </p>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={onExportSTL}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar Dispensador (.STL)
            </button>

            <div className="text-[11px] font-mono text-slate-500 tabular-nums">
              Malla procedural cerrada · {triangleCount.toLocaleString('es-ES')} triángulos
            </div>
          </div>
        </>
      )}
    </div>
  );
};
