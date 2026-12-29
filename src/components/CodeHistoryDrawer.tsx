import React, { useEffect, useState } from 'react';
import { Check, Code2, Copy, History, Play, RotateCcw, X } from 'lucide-react';
import { PartVersion } from '../types/studio';

interface CodeHistoryDrawerProps {
  isOpen: boolean;
  initialTab: 'code' | 'history';
  currentCode: string;
  activeVersionId: string;
  versions: PartVersion[];
  codeError: string | null;
  onClose: () => void;
  onApplyCode: (code: string) => void;
  onRestoreVersion: (version: PartVersion) => void;
}

export const CodeHistoryDrawer: React.FC<CodeHistoryDrawerProps> = ({
  isOpen,
  initialTab,
  currentCode,
  activeVersionId,
  versions,
  codeError,
  onClose,
  onApplyCode,
  onRestoreVersion,
}) => {
  const [tab, setTab] = useState<'code' | 'history'>(initialTab);
  const [draftCode, setDraftCode] = useState(currentCode);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setDraftCode(currentCode);
  }, [currentCode]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(draftCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 h-[44vh] min-h-[300px] bg-[#13171F] border-t border-[#2E3748] shadow-2xl flex flex-col">
      {/* Drawer Header */}
      <div className="flex items-center justify-between gap-4 px-4 py-2.5 border-b border-[#262D3B] bg-[#0F131A]">
        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#171C26] border border-[#262D3B]">
          <button
            type="button"
            onClick={() => setTab('code')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'code'
                ? 'bg-[#252E3E] text-amber-400'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            Código Three.js & CSG
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'history'
                ? 'bg-[#252E3E] text-amber-400'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Historial de Versiones ({versions.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {tab === 'code' && (
            <>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#2A3241] bg-[#181D27] text-xs font-medium text-slate-200 hover:border-slate-500 cursor-pointer whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copiado' : 'Copiar'}
              </button>
              <button
                type="button"
                onClick={() => onApplyCode(draftCode)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                Aplicar y Compilar
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel"
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#1E2532] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Drawer Content */}
      {tab === 'code' ? (
        <div className="flex-1 flex flex-col min-h-0 p-3 gap-2">
          {codeError && (
            <div className="px-3 py-2 rounded-md bg-red-950/60 border border-red-500/50 text-xs text-red-200">
              {codeError}
            </div>
          )}
          <textarea
            value={draftCode}
            onChange={(e) => setDraftCode(e.target.value)}
            spellCheck={false}
            className="flex-1 w-full rounded-lg bg-[#0A0C10] border border-[#242B38] p-3 font-mono text-xs text-slate-200 leading-relaxed focus:outline-none focus:border-amber-500 resize-none cad-scroll"
          />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-4 cad-scroll">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {versions.map((v) => {
              const isCurrent = v.id === activeVersionId;
              return (
                <div
                  key={v.id}
                  className={`rounded-lg border p-3.5 flex flex-col justify-between gap-3 ${
                    isCurrent
                      ? 'bg-[#1A212E] border-amber-500/60'
                      : 'bg-[#0E1117] border-[#262D3B]'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold text-white truncate">
                        {v.title}
                      </h4>
                      <span className="text-[11px] font-mono text-slate-500 shrink-0 tabular-nums">
                        {v.createdAt}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">
                      {v.prompt || v.summary}
                    </p>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {v.modelUsed} {v.hasSketch ? '· Boceto' : ''}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onRestoreVersion(v)}
                    className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                        : 'bg-[#19202C] hover:bg-[#232D3E] text-slate-200 border border-[#2B3444]'
                    }`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {isCurrent ? 'Versión Activa' : 'Restaurar Versión'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
