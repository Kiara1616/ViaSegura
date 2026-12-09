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
      label: 'Siniestros fatales',
      value: kpi ? formatInt(kpi.siniestros) : '—',
      sub: kpi
        ? isFullPeriod
          ? '100% del periodo seleccionado'
          : `${formatPct(shareSiniestros)} del periodo seleccionado`
        : 'Cargando…',
    },
    {
      label: 'Personas fallecidas',
      value: kpi ? formatInt(kpi.fallecidos) : '—',
      sub: kpi ? `${formatDec(kpi.letalidad, 2)} fallecidos por siniestro` : 'Cargando…',
      highlight: true,
    },
    {
      label: 'Personas lesionadas',
      value: kpi ? formatInt(kpi.lesionados) : '—',
      sub: kpi ? `${formatDec(lesionadosPorSin, 2)} lesionados por siniestro` : 'Cargando…',
    },
    {
      label: 'Vehículos involucrados',
      value: kpi ? formatInt(kpi.vehiculosInvolucrados) : '—',
      sub: kpi ? `${formatDec(vehPorSin, 2)} vehículos por siniestro` : 'Cargando…',
    },
  ];

  return (
    <section aria-label="Panorama de indicadores" className="space-y-3">
      <div>
        <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
          Panorama
        </h2>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card) => (
          <article
            key={card.label}
            className={`editorial-card border-t-2 border-t-[#0F4C81] dark:border-t-[#2B7AB8] px-5 py-5 flex flex-col justify-between transition-opacity ${
              loading ? 'opacity-65' : 'opacity-100'
            }`}
          >
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {card.label}
            </span>
            <div
              className={`mt-2.5 text-3xl sm:text-[32px] font-bold font-mono tabular-nums tracking-tight leading-none ${
                card.highlight
                  ? 'text-[#B91C1C] dark:text-[#F87171]'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {card.value}
            </div>
            <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
              {card.sub}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}
