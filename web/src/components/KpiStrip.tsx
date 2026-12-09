import { Activity, AlertOctagon, CalendarRange, Car, HeartPulse, Skull } from 'lucide-react';
import type { KpiSummary, OlapFilters } from '../types';
import { formatDec, formatInt, formatPct } from '../utils/format';

interface KpiStripProps {
  kpi: KpiSummary | null;
  loading: boolean;
  filters: OlapFilters;
}

export function KpiStrip({ kpi, loading, filters }: KpiStripProps) {
  const shareSiniestros =
    kpi && kpi.totalNacionalSiniestros > 0
      ? (kpi.siniestros / kpi.totalNacionalSiniestros) * 100
      : 0;
  const shareFallecidos =
    kpi && kpi.totalNacionalFallecidos > 0
      ? (kpi.fallecidos / kpi.totalNacionalFallecidos) * 100
      : 0;
  const lesionadosPorSin =
    kpi && kpi.siniestros > 0 ? kpi.lesionados / kpi.siniestros : 0;
  const vehPorSin =
    kpi && kpi.siniestros > 0 ? kpi.vehiculosInvolucrados / kpi.siniestros : 0;

  const scopeLabel =
    filters.anios.length > 0
      ? filters.anios.join(', ')
      : filters.include2025
      ? '2021–2025*'
      : '2021–2024';

  const cards = [
    {
      label: 'Siniestros Fatales',
      value: kpi ? formatInt(kpi.siniestros) : '—',
      sub: kpi ? `${formatPct(shareSiniestros)} del alcance nacional` : 'Cargando…',
      icon: AlertOctagon,
      accent: 'text-[#0F4C81] dark:text-sky-400',
      borderAccent: 'border-t-[#0F4C81] dark:border-t-sky-500',
    },
    {
      label: 'Personas Fallecidas',
      value: kpi ? formatInt(kpi.fallecidos) : '—',
      sub: kpi
        ? `${formatInt(kpi.promedioAnualFallecidos)}/año · ${formatPct(shareFallecidos)} nac.`
        : 'Cargando…',
      icon: Skull,
      accent: 'text-[#C81E1E] dark:text-red-400',
      borderAccent: 'border-t-[#C81E1E] dark:border-t-red-500',
      valueClass: 'text-[#C81E1E] dark:text-red-400',
    },
    {
      label: 'Personas Lesionadas',
      value: kpi ? formatInt(kpi.lesionados) : '—',
      sub: kpi ? `${formatDec(lesionadosPorSin, 2)} lesionados / siniestro` : 'Cargando…',
      icon: HeartPulse,
      accent: 'text-[#D97706] dark:text-amber-400',
      borderAccent: 'border-t-[#D97706] dark:border-t-amber-500',
    },
    {
      label: 'Índice de Letalidad',
      value: kpi ? formatDec(kpi.letalidad, 2) : '—',
      sub: 'Fallecidos por siniestro fatal',
      icon: Activity,
      accent: 'text-rose-700 dark:text-rose-400',
      borderAccent: 'border-t-rose-600 dark:border-t-rose-500',
    },
    {
      label: 'Vehículos Involucrados',
      value: kpi ? formatInt(kpi.vehiculosInvolucrados) : '—',
      sub: kpi ? `${formatDec(vehPorSin, 2)} veh./sin. (fact_vehiculos)` : 'Cargando…',
      icon: Car,
      accent: 'text-[#0D9488] dark:text-teal-400',
      borderAccent: 'border-t-[#0D9488] dark:border-t-teal-500',
      title: 'Consultado de forma independiente sobre fact_vehiculos (constelación sin fan-trap).',
    },
    {
      label: 'Cobertura Activa',
      value: scopeLabel,
      sub: kpi
        ? `${kpi.departamentosActivos} de 25 departamentos · ${kpi.aniosActivos} ${
            kpi.aniosActivos === 1 ? 'año' : 'años'
          }`
        : 'Cargando…',
      icon: CalendarRange,
      accent: 'text-slate-600 dark:text-slate-300',
      borderAccent: 'border-t-slate-400 dark:border-t-slate-600',
    },
  ];

  return (
    <section aria-label="Indicadores ejecutivos" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <article
            key={card.label}
            title={card.title}
            className={`editorial-card border-t-2 ${card.borderAccent} px-3.5 py-3 flex flex-col justify-between transition-opacity ${
              loading ? 'opacity-65' : 'opacity-100'
            }`}
          >
            <div className="flex items-start justify-between gap-1.5 min-h-[26px]">
              <span className="text-[10.5px] font-semibold uppercase tracking-wide leading-tight text-slate-500 dark:text-slate-400">
                {card.label}
              </span>
              <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${card.accent}`} />
            </div>
            <div
              className={`mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight leading-none ${
                card.valueClass ?? 'text-slate-900 dark:text-white'
              }`}
            >
              {card.value}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {card.sub}
            </p>
          </article>
        );
      })}
    </section>
  );
}
