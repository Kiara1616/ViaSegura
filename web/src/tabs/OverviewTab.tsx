import { useEffect, useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { ArrowUpLeft, ChevronRight, Clock, Flame, Layers, TrendingUp } from 'lucide-react';
import { EChart } from '../components/EChart';
import { runQuery } from '../db/duckdb';
import { buildSiniestrosWhere } from '../db/filters';
import type { OlapFilters } from '../types';
import { formatDec, formatInt, formatPct, getChartThemeTokens } from '../utils/format';

type TemporalLevel = 'anio' | 'trimestre' | 'mes' | 'dia_semana';

interface DrillPath {
  anio?: number;
  trimestre?: number;
  trimestreLabel?: string;
  mes?: number;
  mesNombre?: string;
}

interface TemporalRow {
  clave: number;
  etiqueta: string;
  siniestros: number;
  fallecidos: number;
  lesionados: number;
  letalidad: number;
}

interface HeatmapRow {
  dia_num: number;
  dia_nombre: string;
  slot_num: number;
  slot_label: string;
  siniestros: number;
  fallecidos: number;
}

interface RankRow {
  nombre: string;
  siniestros: number;
  fallecidos: number;
  letalidad: number;
}

interface OverviewTabProps {
  filters: OlapFilters;
  isDark: boolean;
}

const LEVEL_ORDER: TemporalLevel[] = ['anio', 'trimestre', 'mes', 'dia_semana'];
const LEVEL_LABELS: Record<TemporalLevel, string> = {
  anio: 'Año',
  trimestre: 'Trimestre',
  mes: 'Mes',
  dia_semana: 'Día de Semana',
};

const DAYS_ORDER = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

export function OverviewTab({ filters, isDark }: OverviewTabProps) {
  const [level, setLevel] = useState<TemporalLevel>('anio');
  const [drill, setDrill] = useState<DrillPath>({});
  const [lineMetric, setLineMetric] = useState<'fallecidos' | 'letalidad'>('fallecidos');
  const [heatmapMode, setHeatmapMode] = useState<'hora' | 'franja'>('hora');

  const [temporalRows, setTemporalRows] = useState<TemporalRow[]>([]);
  const [heatmapRows, setHeatmapRows] = useState<HeatmapRow[]>([]);
  const [causasRows, setCausasRows] = useState<RankRow[]>([]);
  const [clasesRows, setClasesRows] = useState<RankRow[]>([]);
  const [loading, setLoading] = useState(true);

  // Reset drill path if user disables 2025 while drilled into 2025
  useEffect(() => {
    if (!filters.include2025 && drill.anio === 2025) {
      setDrill({});
      setLevel('anio');
    }
  }, [filters.include2025, drill.anio]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    const baseWhere = buildSiniestrosWhere(filters);
    const extraDrillClauses: string[] = [];
    if (drill.anio !== undefined && level !== 'anio') {
      extraDrillClauses.push(`dt.anio = ${drill.anio}`);
    }
    if (drill.trimestre !== undefined && (level === 'mes' || level === 'dia_semana')) {
      extraDrillClauses.push(`dt.trimestre = ${drill.trimestre}`);
    }
    if (drill.mes !== undefined && level === 'dia_semana') {
      extraDrillClauses.push(`dt.mes = ${drill.mes}`);
    }

    const temporalWhere = [baseWhere.replace(/^WHERE\s+/i, ''), ...extraDrillClauses]
      .filter(Boolean)
      .join(' AND ');
    const temporalWhereSql = temporalWhere ? `WHERE ${temporalWhere}` : '';

    let selectCols = '';
    let groupBy = '';
    if (level === 'anio') {
      selectCols = `dt.anio AS clave, CAST(dt.anio AS VARCHAR) || CASE WHEN dt.es_preliminar THEN '*' ELSE '' END AS etiqueta`;
      groupBy = `dt.anio, dt.es_preliminar`;
    } else if (level === 'trimestre') {
      selectCols = `dt.trimestre AS clave, dt.trimestre_label AS etiqueta`;
      groupBy = `dt.trimestre, dt.trimestre_label`;
    } else if (level === 'mes') {
      selectCols = `dt.mes AS clave, dt.mes_corto AS etiqueta`;
      groupBy = `dt.mes, dt.mes_corto`;
    } else {
      selectCols = `dt.dia_semana_num AS clave, dt.dia_semana AS etiqueta`;
      groupBy = `dt.dia_semana_num, dt.dia_semana`;
    }

    const temporalSql = `
      SELECT
        ${selectCols},
        COUNT(*) AS siniestros,
        SUM(fs.fallecidos) AS fallecidos,
        SUM(fs.lesionados) AS lesionados,
        ROUND(CAST(SUM(fs.fallecidos) AS DOUBLE) / NULLIF(COUNT(*), 0), 3) AS letalidad
      FROM fact_siniestros fs
      JOIN dim_tiempo dt ON fs.fecha_key = dt.fecha_key
      JOIN dim_territorio dter ON fs.territorio_key = dter.territorio_key
      JOIN dim_tipo_siniestro dts ON fs.tipo_siniestro_key = dts.tipo_siniestro_key
      JOIN dim_via dv ON fs.via_key = dv.via_key
      ${temporalWhereSql}
      GROUP BY ${groupBy}
      ORDER BY clave
    `;

    const heatmapSql =
      heatmapMode === 'hora'
        ? `
      SELECT
        dt.dia_semana_num AS dia_num,
        dt.dia_semana AS dia_nombre,
        dh.hora_key AS slot_num,
        dh.hora_label AS slot_label,
        COUNT(*) AS siniestros,
        SUM(fs.fallecidos) AS fallecidos
      FROM fact_siniestros fs
      JOIN dim_tiempo dt ON fs.fecha_key = dt.fecha_key
      JOIN dim_hora dh ON fs.hora_key = dh.hora_key
      JOIN dim_territorio dter ON fs.territorio_key = dter.territorio_key
      JOIN dim_tipo_siniestro dts ON fs.tipo_siniestro_key = dts.tipo_siniestro_key
      JOIN dim_via dv ON fs.via_key = dv.via_key
      ${baseWhere ? `${baseWhere} AND dh.hora_key >= 0` : 'WHERE dh.hora_key >= 0'}
      GROUP BY 1, 2, 3, 4
      ORDER BY 1, 3
    `
        : `
      SELECT
        dt.dia_semana_num AS dia_num,
        dt.dia_semana AS dia_nombre,
        dh.orden_franja AS slot_num,
        dh.franja_horaria AS slot_label,
        COUNT(*) AS siniestros,
        SUM(fs.fallecidos) AS fallecidos
      FROM fact_siniestros fs
      JOIN dim_tiempo dt ON fs.fecha_key = dt.fecha_key
      JOIN dim_hora dh ON fs.hora_key = dh.hora_key
      JOIN dim_territorio dter ON fs.territorio_key = dter.territorio_key
      JOIN dim_tipo_siniestro dts ON fs.tipo_siniestro_key = dts.tipo_siniestro_key
      JOIN dim_via dv ON fs.via_key = dv.via_key
      ${baseWhere ? `${baseWhere} AND dh.orden_franja <= 4` : 'WHERE dh.orden_franja <= 4'}
      GROUP BY 1, 2, 3, 4
      ORDER BY 1, 3
    `;

    const causasSql = `
      SELECT
        dc.factor_principal AS nombre,
        COUNT(*) AS siniestros,
        SUM(fs.fallecidos) AS fallecidos,
        ROUND(CAST(SUM(fs.fallecidos) AS DOUBLE) / NULLIF(COUNT(*), 0), 2) AS letalidad
      FROM fact_siniestros fs
      JOIN dim_tiempo dt ON fs.fecha_key = dt.fecha_key
      JOIN dim_territorio dter ON fs.territorio_key = dter.territorio_key
      JOIN dim_tipo_siniestro dts ON fs.tipo_siniestro_key = dts.tipo_siniestro_key
      JOIN dim_via dv ON fs.via_key = dv.via_key
      JOIN dim_causa dc ON fs.causa_key = dc.causa_key
      ${baseWhere}
      GROUP BY 1
      ORDER BY fallecidos DESC
      LIMIT 8
    `;

    const clasesSql = `
      SELECT
        dts.clase_siniestro AS nombre,
        COUNT(*) AS siniestros,
        SUM(fs.fallecidos) AS fallecidos,
        ROUND(CAST(SUM(fs.fallecidos) AS DOUBLE) / NULLIF(COUNT(*), 0), 2) AS letalidad
      FROM fact_siniestros fs
      JOIN dim_tiempo dt ON fs.fecha_key = dt.fecha_key
      JOIN dim_territorio dter ON fs.territorio_key = dter.territorio_key
      JOIN dim_tipo_siniestro dts ON fs.tipo_siniestro_key = dts.tipo_siniestro_key
      JOIN dim_via dv ON fs.via_key = dv.via_key
      ${baseWhere}
      GROUP BY 1
      ORDER BY fallecidos DESC
      LIMIT 10
    `;

    Promise.all([
      runQuery<TemporalRow>(temporalSql),
      runQuery<HeatmapRow>(heatmapSql),
      runQuery<RankRow>(causasSql),
      runQuery<RankRow>(clasesSql),
    ])
      .then(([tRes, hRes, caRes, clRes]) => {
        if (cancelled) return;
        setTemporalRows(tRes.rows);
        setHeatmapRows(hRes.rows);
        setCausasRows(caRes.rows);
        setClasesRows(clRes.rows);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [filters, level, drill, heatmapMode]);

  const handleBarClick = (params: { dataIndex?: number }) => {
    if (params.dataIndex === undefined) return;
    const row = temporalRows[params.dataIndex];
    if (!row) return;

    if (level === 'anio') {
      setDrill({ anio: row.clave });
      setLevel('trimestre');
    } else if (level === 'trimestre') {
      setDrill((prev) => ({ ...prev, trimestre: row.clave, trimestreLabel: row.etiqueta }));
      setLevel('mes');
    } else if (level === 'mes') {
      setDrill((prev) => ({ ...prev, mes: row.clave, mesNombre: row.etiqueta }));
      setLevel('dia_semana');
    }
  };

  const handleRollUp = () => {
    if (level === 'dia_semana') {
      setDrill((prev) => ({ anio: prev.anio, trimestre: prev.trimestre, trimestreLabel: prev.trimestreLabel }));
      setLevel('mes');
    } else if (level === 'mes') {
      setDrill((prev) => ({ anio: prev.anio }));
      setLevel('trimestre');
    } else if (level === 'trimestre') {
      setDrill({});
      setLevel('anio');
    }
  };

  const jumpToLevel = (target: TemporalLevel) => {
    setLevel(target);
    if (target === 'anio') setDrill({});
    else if (target === 'trimestre') setDrill((prev) => ({ anio: prev.anio }));
    else if (target === 'mes')
      setDrill((prev) => ({
        anio: prev.anio,
        trimestre: prev.trimestre,
        trimestreLabel: prev.trimestreLabel,
      }));
  };

  const tokens = getChartThemeTokens(isDark);

  const temporalOption: EChartsOption = useMemo(() => {
    const labels = temporalRows.map((r) => r.etiqueta);
    const siniestros = temporalRows.map((r) => Number(r.siniestros));
    const secondary = temporalRows.map((r) =>
      lineMetric === 'fallecidos' ? Number(r.fallecidos) : Number(r.letalidad)
    );

    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: tokens.tooltipBg,
        borderColor: tokens.tooltipBorder,
        textStyle: { color: tokens.textPrimary, fontSize: 12, fontFamily: 'Plus Jakarta Sans' },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [];
          const idx = list[0]?.dataIndex ?? 0;
          const row = temporalRows[idx];
          if (!row) return '';
          return `
            <div style="font-weight:700;margin-bottom:6px;">${row.etiqueta}</div>
            <div style="display:flex;justify-content:space-between;gap:16px;font-family:'JetBrains Mono',monospace;font-size:11px;">
              <span>Siniestros fatales</span><strong>${formatInt(row.siniestros)}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;gap:16px;font-family:'JetBrains Mono',monospace;font-size:11px;color:${tokens.crimson};">
              <span>Fallecidos</span><strong>${formatInt(row.fallecidos)}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;gap:16px;font-family:'JetBrains Mono',monospace;font-size:11px;">
              <span>Lesionados</span><strong>${formatInt(row.lesionados)}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;gap:16px;font-family:'JetBrains Mono',monospace;font-size:11px;margin-top:4px;padding-top:4px;border-top:1px solid ${tokens.gridLine};">
              <span>Letalidad (fall./sin.)</span><strong>${formatDec(row.letalidad, 2)}</strong>
            </div>
            ${
              level !== 'dia_semana'
                ? `<div style="margin-top:6px;font-size:10px;color:${tokens.textMuted};">Clic en barra para Drill-Down → ${LEVEL_LABELS[LEVEL_ORDER[LEVEL_ORDER.indexOf(level) + 1]]}</div>`
                : ''
            }
          `;
        },
      },
      legend: {
        top: 0,
        left: 'center',
        itemGap: 20,
        textStyle: { color: tokens.textSecondary, fontSize: 11 },
      },
      grid: { left: 58, right: 58, top: 54, bottom: 32 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: tokens.axisLine } },
        axisLabel: { color: tokens.textSecondary, fontSize: 11, fontFamily: 'JetBrains Mono' },
      },
      yAxis: [
        {
          type: 'value',
          name: 'Siniestros',
          nameGap: 14,
          nameTextStyle: { color: tokens.textMuted, fontSize: 11 },
          splitLine: { lineStyle: { color: tokens.gridLine } },
          axisLabel: { color: tokens.textSecondary, fontSize: 11, fontFamily: 'JetBrains Mono' },
        },
        {
          type: 'value',
          name: lineMetric === 'fallecidos' ? 'Fallecidos' : 'Letalidad',
          nameGap: 14,
          min: lineMetric === 'letalidad' ? (v) => Math.max(0.8, Number((v.min - 0.1).toFixed(2))) : 0,
          nameTextStyle: { color: tokens.crimson, fontSize: 11 },
          splitLine: { show: false },
          axisLabel: { color: tokens.crimson, fontSize: 11, fontFamily: 'JetBrains Mono' },
        },
      ],
      series: [
        {
          name: 'Siniestros Fatales',
          type: 'bar',
          barMaxWidth: 44,
          cursor: level !== 'dia_semana' ? 'pointer' : 'default',
          itemStyle: {
            color: tokens.steel,
            borderRadius: [5, 5, 0, 0],
          },
          emphasis: {
            itemStyle: { color: isDark ? '#7DD3FC' : '#1E6BB0' },
          },
          data: siniestros,
        },
        {
          name: lineMetric === 'fallecidos' ? 'Personas Fallecidas' : 'Letalidad (fall./sin.)',
          type: 'line',
          yAxisIndex: 1,
          smooth: 0.2,
          symbol: 'circle',
          symbolSize: 7,
          lineStyle: { width: 2.5, color: tokens.crimson },
          itemStyle: { color: tokens.crimson, borderColor: tokens.surface, borderWidth: 2 },
          data: secondary,
        },
      ],
    };
  }, [temporalRows, lineMetric, tokens, isDark, level]);

  const heatmapOption: EChartsOption = useMemo(() => {
    const xSlots =
      heatmapMode === 'hora'
        ? Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`)
        : ['00-05 Madrugada', '06-11 Mañana', '12-17 Tarde', '18-23 Noche'];

    const data: Array<[number, number, number]> = [];
    let maxVal = 1;
    heatmapRows.forEach((r) => {
      const yIdx = r.dia_num - 1;
      const xIdx = heatmapMode === 'hora' ? r.slot_num : r.slot_num - 1;
      if (yIdx >= 0 && yIdx < 7 && xIdx >= 0 && xIdx < xSlots.length) {
        const val = Number(r.fallecidos);
        if (val > maxVal) maxVal = val;
        data.push([xIdx, yIdx, val]);
      }
    });

    return {
      tooltip: {
        position: 'top',
        backgroundColor: tokens.tooltipBg,
        borderColor: tokens.tooltipBorder,
        textStyle: { color: tokens.textPrimary, fontSize: 12 },
        formatter: (p: unknown) => {
          const item = p as { value?: [number, number, number] };
          if (!item.value) return '';
          const [xi, yi, val] = item.value;
          const match = heatmapRows.find(
            (r) => r.dia_num - 1 === yi && (heatmapMode === 'hora' ? r.slot_num === xi : r.slot_num - 1 === xi)
          );
          return `
            <div style="font-weight:700;margin-bottom:4px;">${DAYS_ORDER[yi]} · ${xSlots[xi]}</div>
            <div style="font-family:'JetBrains Mono',monospace;font-size:11px;">
              Fallecidos: <strong style="color:${tokens.crimson};">${formatInt(val)}</strong><br/>
              Siniestros: <strong>${formatInt(match?.siniestros ?? 0)}</strong>
            </div>
          `;
        },
      },
      grid: {
        left: 78,
        right: 18,
        top: 12,
        bottom: heatmapMode === 'hora' ? 48 : 54,
      },
      xAxis: {
        type: 'category',
        data: xSlots,
        splitArea: { show: true },
        axisLabel: {
          color: tokens.textSecondary,
          fontSize: 10,
          fontFamily: 'JetBrains Mono',
          interval: heatmapMode === 'hora' ? 1 : 0,
        },
        axisLine: { lineStyle: { color: tokens.axisLine } },
      },
      yAxis: {
        type: 'category',
        data: DAYS_ORDER,
        inverse: true,
        splitArea: { show: true },
        axisLabel: { color: tokens.textSecondary, fontSize: 11, fontWeight: 500 },
        axisLine: { lineStyle: { color: tokens.axisLine } },
      },
      visualMap: {
        min: 0,
        max: maxVal,
        calculable: false,
        orient: 'horizontal',
        left: 'center',
        bottom: 0,
        itemHeight: 140,
        itemWidth: 10,
        text: ['Mayor riesgo', 'Menor'],
        textStyle: { color: tokens.textMuted, fontSize: 10 },
        inRange: {
          color: isDark
            ? ['#1E293B', '#1E3A5F', '#B45309', '#DC2626', '#F87171']
            : ['#F1F5F9', '#DBEAFE', '#FDE68A', '#EA580C', '#991B1B'],
        },
      },
      series: [
        {
          name: 'Fallecidos',
          type: 'heatmap',
          data,
          label: {
            show: heatmapMode === 'franja',
            color: tokens.textPrimary,
            fontSize: 11,
            fontFamily: 'JetBrains Mono',
            fontWeight: 600,
          },
          emphasis: {
            itemStyle: {
              shadowBlur: 8,
              shadowColor: 'rgba(15, 23, 42, 0.35)',
            },
          },
        },
      ],
    };
  }, [heatmapRows, heatmapMode, tokens, isDark]);

  const makeRankOption = (rows: RankRow[], barColor: string): EChartsOption => {
    const totalFall = rows.reduce((acc, r) => acc + Number(r.fallecidos), 0) || 1;
    const sorted = [...rows].reverse();
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: tokens.tooltipBg,
        borderColor: tokens.tooltipBorder,
        textStyle: { color: tokens.textPrimary, fontSize: 12 },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [];
          const idx = list[0]?.dataIndex ?? 0;
          const r = sorted[idx];
          if (!r) return '';
          const pct = (Number(r.fallecidos) / totalFall) * 100;
          return `
            <div style="font-weight:700;margin-bottom:4px;max-width:240px;white-space:normal;">${r.nombre}</div>
            <div style="font-family:'JetBrains Mono',monospace;font-size:11px;">
              Fallecidos: <strong style="color:${tokens.crimson};">${formatInt(r.fallecidos)}</strong> (${formatPct(pct)})<br/>
              Siniestros: <strong>${formatInt(r.siniestros)}</strong><br/>
              Letalidad: <strong>${formatDec(r.letalidad, 2)}</strong>
            </div>
          `;
        },
      },
      grid: { left: 175, right: 56, top: 8, bottom: 18 },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: tokens.gridLine } },
        axisLabel: { color: tokens.textMuted, fontSize: 10, fontFamily: 'JetBrains Mono' },
      },
      yAxis: {
        type: 'category',
        data: sorted.map((r) => (r.nombre.length > 26 ? `${r.nombre.slice(0, 25)}…` : r.nombre)),
        axisLabel: { color: tokens.textSecondary, fontSize: 11 },
        axisLine: { lineStyle: { color: tokens.axisLine } },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 20,
          itemStyle: { color: barColor, borderRadius: [0, 4, 4, 0] },
          label: {
            show: true,
            position: 'right',
            color: tokens.textSecondary,
            fontSize: 11,
            fontFamily: 'JetBrains Mono',
            formatter: (p: { value?: unknown }) => formatInt(Number(p.value ?? 0)),
          },
          data: sorted.map((r) => Number(r.fallecidos)),
        },
      ],
    };
  };

  const causasOption = useMemo(
    () => makeRankOption(causasRows, tokens.crimson),
    [causasRows, tokens]
  );
  const clasesOption = useMemo(
    () => makeRankOption(clasesRows, tokens.steel),
    [clasesRows, tokens]
  );

  return (
    <div className="space-y-5">
      {/* Row 1: Temporal Drill-Down / Roll-Up */}
      <div className="editorial-card p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#0F4C81] dark:text-sky-400" />
              <h2 className="editorial-section-title">
                Evolución y Drill-Down / Roll-Up Temporal
              </h2>
            </div>
            <p className="editorial-caption mt-0.5">
              Jerarquía OLAP interactiva: haz clic en cualquier barra para descender (Año → Trimestre → Mes → Día de Semana).
            </p>
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Granularity pills */}
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900">
              {LEVEL_ORDER.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => jumpToLevel(lvl)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    level === lvl
                      ? 'bg-[#0F4C81] dark:bg-sky-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {LEVEL_LABELS[lvl]}
                </button>
              ))}
            </div>

            {/* Line metric toggle */}
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setLineMetric('fallecidos')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  lineMetric === 'fallecidos'
                    ? 'bg-white dark:bg-slate-800 text-[#C81E1E] dark:text-red-400 shadow-sm font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Línea: Fallecidos
              </button>
              <button
                type="button"
                onClick={() => setLineMetric('letalidad')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  lineMetric === 'letalidad'
                    ? 'bg-white dark:bg-slate-800 text-[#C81E1E] dark:text-red-400 shadow-sm font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Línea: Letalidad
              </button>
            </div>
          </div>
        </div>

        {/* Breadcrumbs & Roll-Up */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 mb-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800">
          <nav aria-label="Ruta temporal" className="flex flex-wrap items-center gap-1.5 text-xs">
            <Layers className="w-3.5 h-3.5 text-slate-400 mr-0.5" />
            <button
              type="button"
              onClick={() => jumpToLevel('anio')}
              className={`font-semibold hover:underline ${
                level === 'anio'
                  ? 'text-[#0F4C81] dark:text-sky-400'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Todos los años
            </button>
            {drill.anio !== undefined && level !== 'anio' && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                <button
                  type="button"
                  onClick={() => {
                    setDrill({ anio: drill.anio });
                    setLevel('trimestre');
                  }}
                  className={`font-mono font-semibold hover:underline ${
                    level === 'trimestre'
                      ? 'text-[#0F4C81] dark:text-sky-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {drill.anio}
                </button>
              </>
            )}
            {drill.trimestreLabel && (level === 'mes' || level === 'dia_semana') && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                <button
                  type="button"
                  onClick={() => {
                    setDrill({
                      anio: drill.anio,
                      trimestre: drill.trimestre,
                      trimestreLabel: drill.trimestreLabel,
                    });
                    setLevel('mes');
                  }}
                  className={`font-mono font-semibold hover:underline ${
                    level === 'mes'
                      ? 'text-[#0F4C81] dark:text-sky-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {drill.trimestreLabel}
                </button>
              </>
            )}
            {drill.mesNombre && level === 'dia_semana' && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                <span className="font-semibold text-[#0F4C81] dark:text-sky-400">
                  {drill.mesNombre}
                </span>
              </>
            )}
            <span className="ml-2 px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400">
              Nivel: {LEVEL_LABELS[level]}
            </span>
          </nav>

          {level !== 'anio' && (
            <button
              type="button"
              onClick={handleRollUp}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#0F4C81] hover:text-[#0F4C81] dark:hover:text-sky-400 transition-colors"
            >
              <ArrowUpLeft className="w-3.5 h-3.5" />
              Subir nivel (Roll-Up)
            </button>
          )}
        </div>

        <EChart
          option={temporalOption}
          className="w-full h-[320px]"
          loading={loading}
          onChartClick={handleBarClick}
        />
      </div>

      {/* Row 2: Hourly Risk Heatmap */}
      <div className="editorial-card p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
          <div>
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#D97706] dark:text-amber-400" />
              <h2 className="editorial-section-title">
                Mapa de Calor Horario · Día de Semana × {heatmapMode === 'hora' ? 'Hora (00h–23h)' : 'Franja Horaria'}
              </h2>
            </div>
            <p className="editorial-caption mt-0.5">
              Concentración de fallecidos por franja temporal; evidencia picos de madrugada y fines de semana (excluye registros sin hora).
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900 shrink-0">
            <button
              type="button"
              onClick={() => setHeatmapMode('hora')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                heatmapMode === 'hora'
                  ? 'bg-[#0F4C81] dark:bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              24 Horas
            </button>
            <button
              type="button"
              onClick={() => setHeatmapMode('franja')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                heatmapMode === 'franja'
                  ? 'bg-[#0F4C81] dark:bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              4 Franjas
            </button>
          </div>
        </div>
        <EChart option={heatmapOption} className="w-full h-[300px]" loading={loading} />
      </div>

      {/* Row 3: Causes & Crash Classes */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="editorial-card p-5">
          <div className="flex items-center gap-2 mb-1">
            <Flame className="w-4 h-4 text-[#C81E1E] dark:text-red-400" />
            <h2 className="editorial-section-title">Ranking de Factores Principales</h2>
          </div>
          <p className="editorial-caption mb-3">
            Fallecidos acumulados por factor principal reportado en investigación UPIAT-PNP (`dim_causa`).
          </p>
          <EChart option={causasOption} className="w-full h-[300px]" loading={loading} />
        </div>

        <div className="editorial-card p-5">
          <div className="flex items-center gap-2 mb-1">
            <Layers className="w-4 h-4 text-[#0F4C81] dark:text-sky-400" />
            <h2 className="editorial-section-title">Ranking de Clases de Siniestro</h2>
          </div>
          <p className="editorial-caption mb-3">
            Distribución de fallecidos según tipología del siniestro vial (`dim_tipo_siniestro`).
          </p>
          <EChart option={clasesOption} className="w-full h-[300px]" loading={loading} />
        </div>
      </div>
    </div>
  );
}
