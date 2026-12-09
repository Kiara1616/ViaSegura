import { Github, Moon, Sun } from 'lucide-react';

interface TopBarProps {
  isDark: boolean;
  onToggleTheme: () => void;
}

export function TopBar({ isDark, onToggleTheme }: TopBarProps) {
  return (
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
            <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
              VíaSegura
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              Observatorio de Siniestros Fatales de Tránsito · Perú
            </p>
          </div>
        </div>

        {/* Minimalist Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            title={isDark ? 'Modo Claro' : 'Modo Oscuro'}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span className="hidden sm:inline">{isDark ? 'Claro' : 'Oscuro'}</span>
          </button>

          <a
            href="https://github.com/Kiara1616/ViaSegura"
            target="_blank"
            rel="noreferrer"
            title="Ver repositorio en GitHub"
            aria-label="Repositorio GitHub de VíaSegura"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
          >
            <Github className="w-4 h-4" />
          </a>
        </div>
      </div>
    </header>
  );
}
