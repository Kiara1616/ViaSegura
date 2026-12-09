import { AlertOctagon, Car, HeartPulse, Skull } from 'lucide-react';
import type { KpiSummary } from '../types';
import { formatDec, formatInt, formatPct } from '../utils/format';

interface KpiStripProps {
  kpi: KpiSummary | null;
  loading: boolean;
}

export function KpiStrip({ kpi, loading }: KpiStripProps) {
  const shareSiniestros =
    kpi && kpi.totalNacionalSiniestros > 0
      ? (kpi.siniestros / kpi.totalNacionalSiniestros) * 100
      : 0;
  const lesionadosPorSin =
    kpi && kpi.siniestros > 0 ? kpi.lesionados / kpi.siniestros : 0;
  const vehPorSin =
    kpi && kpi.siniestros > 0 ? kpi.vehiculosInvolucrados / kpi.siniestros : 0;

  const isFullPeriod = Math.abs(shareSiniestros - 100) < 0.05;

  const cards = [
    {
      label: 'Siniestros Fatales',
      value: kpi ? formatInt(kpi.siniestros) : '—',
      sub: kpi
        ? isFullPeriod
          ? '100% del periodo seleccionado'
          : `${formatPct(shareSiniestros)} del periodo seleccionado`
        : 'Cargando…',
      icon: AlertOctagon,
      accent: 'text-[#0F4C81] dark:text-sky-400',
      borderAccent: 'border-t-[#0F4C81] dark:border-t-sky-500',
    },
    {
      label: 'Personas Fallecidas',
      value: kpi ? formatInt(kpi.fallecidos) : '—',
      sub: kpi ? `${formatDec(kpi.letalidad, 2)} fallecidos por siniestro` : 'Cargando…',
      icon: Skull,
      accent: 'text-[#C81E1E] dark:text-red-400',
      borderAccent: 'border-t-[#C81E1E] dark:border-t-red-500',
      valueClass: 'text-[#C81E1E] dark:text-red-400',
    },
    {
      label: 'Personas Lesionadas',
      value: kpi ? formatInt(kpi.lesionados) : '—',
      sub: kpi ? `${formatDec(lesionadosPorSin, 2)} lesionados por siniestro` : 'Cargando…',
      icon: HeartPulse,
      accent: 'text-[#D97706] dark:text-amber-400',
      borderAccent: 'border-t-[#D97706] dark:border-t-amber-500',
    },
    {
      label: 'Vehículos Involucrados',
      value: kpi ? formatInt(kpi.vehiculosInvolucrados) : '—',
      sub: kpi ? `${formatDec(vehPorSin, 2)} vehículos por siniestro` : 'Cargando…',
      icon: Car,
      accent: 'text-[#0D9488] dark:text-teal-400',
      borderAccent: 'border-t-[#0D9488] dark:border-t-teal-500',
    },
  ];

  return (
    <section
      aria-label="Indicadores principales"
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
    >
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <article
            key={card.label}
            className={`editorial-card border-t-2 ${card.borderAccent} px-5 py-4 flex flex-col justify-between transition-opacity ${
              loading ? 'opacity-65' : 'opacity-100'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {card.label}
              </span>
              <Icon className={`w-4 h-4 shrink-0 ${card.accent}`} />
            </div>
            <div
              className={`mt-2.5 text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight leading-none ${
                card.valueClass ?? 'text-slate-900 dark:text-white'
              }`}
            >
              {card.value}
            </div>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {card.sub}
            </p>
          </article>
        );
      })}
    </section>
  );
}
