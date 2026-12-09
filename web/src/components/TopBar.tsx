import { AlertTriangle, Database, Github, Moon, Sun } from 'lucide-react';
import type { EngineStatus } from '../db/duckdb';

interface TopBarProps {
  engineStatus: EngineStatus;
  lastQueryMs: number | null;
  include2025: boolean;
  onToggle2025: (next: boolean) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

export function TopBar({
  engineStatus,
  lastQueryMs,
  include2025,
  onToggle2025,
  isDark,
  onToggleTheme,
}: TopBarProps) {
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-slate-200/90 dark:border-slate-800 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Brand Identity */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#0F4C81] dark:bg-sky-600 flex items-center justify-center shadow-sm shrink-0">
              <svg viewBox="0 0 32 32" className="w-5 h-5" aria-hidden="true">
                <path
                  d="M8.5 26L13.2 6h5.6l4.7 20h-4.1l-3.4-14.2L12.6 26H8.5z"
                  fill="#FFFFFF"
                />
                <rect x="15" y="18.5" width="2" height="7.5" rx="1" fill="#F59E0B" />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white leading-none">
                  VíaSegura
                </h1>
                <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-semibold uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700">
                  OLAP · Perú
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                Observatorio OLAP de Siniestros Fatales · Perú ({include2025 ? '2021–2025*' : '2021–2024'})
              </p>
            </div>
          </div>

          {/* Controls */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Engine Status Badge */}
            <div
              className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 text-xs font-mono"
              title={`Motor DuckDB-WASM (${engineStatus.bundleType.toUpperCase()}) · ${engineStatus.tablesLoaded} vistas Parquet cargadas en ${engineStatus.initMs} ms`}
            >
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              <Database className="w-3.5 h-3.5 text-[#0F4C81] dark:text-sky-400" />
              <span className="text-slate-700 dark:text-slate-200 font-semibold">DuckDB-WASM</span>
              <span className="text-slate-400">·</span>
              <span className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                {lastQueryMs !== null ? `${lastQueryMs.toFixed(1)} ms` : `${engineStatus.initMs} ms`}
              </span>
            </div>

            {/* Preliminary 2025 Toggle */}
            <label
              className={`flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg border cursor-pointer select-none transition-colors text-xs font-medium ${
                include2025
                  ? 'border-amber-400/80 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-600/60 text-amber-900 dark:text-amber-200'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
              }`}
            >
              <input
                type="checkbox"
                checked={include2025}
                onChange={(e) => onToggle2025(e.target.checked)}
                className="sr-only"
              />
              <span
                className={`w-7 h-4 rounded-full p-0.5 transition-colors flex items-center ${
                  include2025 ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`w-3 h-3 rounded-full bg-white shadow transition-transform ${
                    include2025 ? 'translate-x-3' : 'translate-x-0'
                  }`}
                />
              </span>
              <span className="hidden sm:inline">Incluir 2025 (preliminar)</span>
              <span className="sm:hidden">2025*</span>
            </label>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              title={isDark ? 'Modo Claro' : 'Modo Oscuro'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* GitHub Repo Link */}
            <a
              href="https://github.com/Kiara1616/ViaSegura"
              target="_blank"
              rel="noreferrer"
              title="Repositorio GitHub de VíaSegura"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
            >
              <Github className="w-4 h-4" />
            </a>
          </div>
        </div>
      </header>

      {/* Preliminary 2025 Notice Banner */}
      {include2025 && (
        <div className="border-b border-amber-200 dark:border-amber-800/70 bg-amber-50/90 dark:bg-amber-950/30">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2 flex items-start sm:items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-start sm:items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
              <span>
                <strong className="font-semibold">Modo preliminar activo (2025 incluido):</strong>{' '}
                Los registros de 2025 corresponden a un corte parcial del ONSV (678 siniestros y 789 fallecidos) y no son directamente comparables en volumen anual con la serie consolidada 2021–2024.
              </span>
            </div>
            <button
              type="button"
              onClick={() => onToggle2025(false)}
              className="shrink-0 font-semibold underline hover:text-amber-950 dark:hover:text-amber-100"
            >
              Volver a 2021–2024
            </button>
          </div>
        </div>
      )}
    </>
  );
}
