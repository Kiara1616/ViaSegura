import { ExternalLink, Moon, Sun } from 'lucide-react';

interface TopBarProps {
  isDark: boolean;
  onToggleTheme: () => void;
}

export function TopBar({ isDark, onToggleTheme }: TopBarProps) {
  return (
    <header className="w-full pt-5 sm:pt-6">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6">
        <div
          className="relative overflow-hidden rounded-2xl px-6 py-7 sm:px-9 sm:py-9 text-white shadow-lg border border-white/10"
          style={{
            background:
              'linear-gradient(115deg, #09192F 0%, #0E3A64 52%, #1B6499 100%)',
          }}
        >
          {/* Subtle top-right actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-200/90">
              Observatorio de Seguridad Vial · Perú
            </p>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/25 bg-white/[0.06] hover:bg-white/[0.14] text-xs font-medium text-white transition-colors"
              >
                {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                <span>{isDark ? 'Modo claro' : 'Modo oscuro'}</span>
              </button>

              <a
                href="https://github.com/Kiara1616/ViaSegura"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/25 bg-white/[0.06] hover:bg-white/[0.14] text-xs font-medium text-white transition-colors"
              >
                <span>GitHub</span>
                <ExternalLink className="w-3 h-3 opacity-80" />
              </a>
            </div>
          </div>

          {/* Display Title & Editorial Lead */}
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.08]">
            VíaSegura
          </h1>
          <p className="mt-3 max-w-2xl text-sm sm:text-base text-slate-100/90 leading-relaxed font-normal">
            Explora dónde, cuándo y cómo se concentran los siniestros fatales de tránsito en Perú, con el contexto de cada registro oficial.
          </p>

          {/* Clean Outlined Metadata Pills */}
          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center px-3.5 py-1.5 rounded-full border border-white/30 bg-white/[0.05] text-xs font-semibold text-white/95">
              Datos oficiales ONSV · MTC
            </span>
            <span className="inline-flex items-center px-3.5 py-1.5 rounded-full border border-white/30 bg-white/[0.05] text-xs font-semibold text-white/95">
              Cobertura: 2021–2024 (+ 2025* prelim.)
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}
