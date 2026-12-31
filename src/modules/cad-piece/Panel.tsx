import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ImagePlus,
  Link2,
  Link2Off,
  Loader2,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { AIModelId, PromptPreset, Vec3Mm } from '../../types/studio';
import { PROMPT_PRESETS } from '../../constants/studioData';

interface LeftGeneratorPanelProps {
  prompt: string;
  onChangePrompt: (value: string) => void;
  sketchPreviewUrl: string | null;
  onSelectSketch: (file: File | null) => void;
  selectedModel: AIModelId;
  onChangeModel: (model: AIModelId) => void;
  isGenerating: boolean;
  generationError: string | null;
  onGenerate: () => void;
  onSelectPreset: (preset: PromptPreset) => void;
  activeTitle: string;
  activeSummary: string;
  naturalSizeMm: Vec3Mm;
  targetSizeMm: Vec3Mm;
  lockAspect: boolean;
  onToggleLockAspect: () => void;
  onChangeAxisMm: (axis: 'x' | 'y' | 'z', mm: number) => void;
  onResetDimensions: () => void;
}

export const LeftGeneratorPanel: React.FC<LeftGeneratorPanelProps> = ({
  prompt,
  onChangePrompt,
  sketchPreviewUrl,
  onSelectSketch,
  selectedModel,
  onChangeModel,
  isGenerating,
  generationError,
  onGenerate,
  onSelectPreset,
  activeTitle,
  activeSummary,
  naturalSizeMm,
  targetSizeMm,
  lockAspect,
  onToggleLockAspect,
  onChangeAxisMm,
  onResetDimensions,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      onSelectSketch(file);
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
      max: Math.max(350, Math.ceil(naturalSizeMm.x * 2.5)),
    },
    {
      axis: 'z',
      label: 'Profundidad (Z)',
      colorClass: 'text-sky-400',
      value: targetSizeMm.z,
      max: Math.max(350, Math.ceil(naturalSizeMm.z * 2.5)),
    },
    {
      axis: 'y',
      label: 'Altura (Y)',
      colorClass: 'text-emerald-400',
      value: targetSizeMm.y,
      max: Math.max(350, Math.ceil(naturalSizeMm.y * 2.5)),
    },
  ];

  return (
    <div className="flex-1 flex flex-col overflow-y-auto cad-scroll">
      {/* Section 1: Multimodal Generator */}
      <div className="p-4 border-b border-[#262D3B] space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-white">
            Generador Multimodal
          </h2>
          <select
            aria-label="Modelo Gemini"
            value={selectedModel}
            onChange={(e) => onChangeModel(e.target.value as AIModelId)}
            className="bg-[#1A202B] border border-[#2B3444] rounded-md px-2 py-1 text-[11px] font-mono text-slate-300 focus:outline-none focus:border-amber-500 cursor-pointer"
          >
            <option value="gemini-4-argon">gemini-4-argon</option>
            <option value="gemini-3.1-pro-preview">gemini-3.1-pro</option>
            <option value="gemini-4-hydrogen">gemini-4-hydrogen</option>
          </select>
        </div>

        {/* Spanish Prompt Input */}
        <div>
          <label
            htmlFor="part-prompt"
            className="block text-xs font-medium text-slate-300 mb-1.5"
          >
            Descripción de la pieza y medidas (mm)
          </label>
          <textarea
            id="part-prompt"
            rows={4}
            value={prompt}
            onChange={(e) => onChangePrompt(e.target.value)}
            placeholder="Ej: soporte de pared para taladro de 90x70mm con 2 agujeros de 5mm..."
            className="w-full rounded-lg bg-[#0E1117] border border-[#2A3241] px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500 resize-none leading-relaxed"
          />
        </div>

        {/* Drag & Drop Sketch / Photo Uploader */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-medium text-slate-300">
              Boceto o foto de referencia (opcional)
            </span>
            {sketchPreviewUrl && (
              <button
                type="button"
                onClick={() => onSelectSketch(null)}
                className="inline-flex items-center gap-1 text-[11px] text-red-400 hover:text-red-300 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                Quitar
              </button>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => onSelectSketch(e.target.files?.[0] || null)}
          />

          {sketchPreviewUrl ? (
            <div className="relative rounded-lg border border-[#2A3241] bg-[#0E1117] p-2 flex items-center gap-3">
              <img
                src={sketchPreviewUrl}
                alt="Vista previa del boceto"
                className="w-16 h-16 object-cover rounded border border-[#2A3241] shrink-0"
                referrerPolicy="no-referrer"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-200 truncate">
                  Imagen lista para análisis CAD
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-1 text-[11px] text-amber-400 hover:text-amber-300 cursor-pointer"
                >
                  Cambiar imagen
                </button>
              </div>
            </div>
          ) : (
            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`rounded-lg border border-dashed px-3 py-3.5 text-center transition-colors cursor-pointer ${
                isDragging
                  ? 'border-amber-400 bg-amber-500/10'
                  : 'border-[#2D3646] bg-[#0E1117] hover:border-slate-500'
              }`}
            >
              <div className="flex items-center justify-center gap-2 text-xs text-slate-400">
                {isDragging ? (
                  <Upload className="w-4 h-4 text-amber-400" />
                ) : (
                  <ImagePlus className="w-4 h-4 text-slate-400" />
                )}
                <span>Arrastra tu boceto o haz clic para subir</span>
              </div>
            </div>
          )}
        </div>

        {/* Generate CTA */}
        <button
          type="button"
          onClick={onGenerate}
          disabled={isGenerating || (!prompt.trim() && !sketchPreviewUrl)}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-amber-500/40 disabled:cursor-not-allowed text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
        >
          {isGenerating ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Sintetizando malla CSG...
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              Generar Pieza 3D
            </>
          )}
        </button>

        {generationError && (
          <div className="rounded-lg border border-red-500/50 bg-red-950/50 p-2.5 flex items-start gap-2 text-xs text-red-200">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span className="leading-snug">{generationError}</span>
          </div>
        )}
      </div>

      {/* Section 2: Prompt Gallery (Preloaded Examples) */}
      <div className="p-4 border-b border-[#262D3B] space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-200">
            Galería de Prompts Funcionales
          </h3>
          <span className="text-[11px] text-slate-500 font-mono tabular-nums">
            {PROMPT_PRESETS.length} piezas
          </span>
        </div>

        <div className="grid grid-cols-1 gap-1.5">
          {PROMPT_PRESETS.map((preset) => {
            const isActive = activeTitle === preset.title;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPreset(preset)}
                className={`w-full text-left px-3 py-2 rounded-md border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                  isActive
                    ? 'bg-[#1D2432] border-amber-500/60 text-white'
                    : 'bg-[#0E1117] border-[#242B38] text-slate-300 hover:border-slate-500 hover:text-white'
                }`}
              >
                <span className="text-xs font-medium truncate">{preset.title}</span>
                <span className="text-[11px] text-slate-500 shrink-0">
                  {preset.category}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 3: Real-time Parametric Quick Controls */}
      <div className="p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-amber-400" />
            <h3 className="text-xs font-semibold text-slate-200">
              Controles Paramétricos Rápidos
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

        <p className="text-[11px] text-slate-400 leading-snug">
          {activeSummary}
        </p>

        <div className="space-y-3">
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
