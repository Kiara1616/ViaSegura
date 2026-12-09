import { useEffect, useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { Car, Layers, ShieldAlert, Users } from 'lucide-react';
import { EChart } from '../components/EChart';
import { runQuery } from '../db/duckdb';
import { buildPersonasWhere, buildVehiculosWhere } from '../db/filters';
import type { OlapFilters } from '../types';
import { formatInt, formatPct, getChartThemeTokens } from '../utils/format';

interface CountRow {
  nombre: string;
  total: number;
}

interface RoleRow {
  tipo_persona: string;
  fallecidos: number;
  lesionados: number;
  ilesos: number;
  otros: number;
  total: number;
}

interface PyramidRow {
  grupo_etario: string;
  sexo: string;
  fallecidos: number;
  lesionados: number;
  total: number;
}

interface FleetVictimsTabProps {
  filters: OlapFilters;
  isDark: boolean;
}

const AGE_GROUPS = [
  '0-17 Menores',
  '18-29 Jóvenes',
  '30-44 Adultos',
  '45-59 Adultos Medios',
  '60+ Adultos Mayores',
  'Sin registro',
];

export function FleetVictimsTab({ filters, isDark }: FleetVictimsTabProps) {
  const [vehGranularity, setVehGranularity] = useState<'categoria' | 'tipo'>('categoria');
  const [pyramidMetric, setPyramidMetric] = useState<'fallecidos' | 'lesionados' | 'total'>('fallecidos');

  const [vehRank, setVehRank] = useState<CountRow[]>([]);
  const [modRank, setModRank] = useState<CountRow[]>([]);
  const [sitRows, setSitRows] = useState<CountRow[]>([]);
  const [roleRows, setRoleRows] = useState<RoleRow[]>([]);
  const [pyramidRows, setPyramidRows] = useState<PyramidRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    const vehWhere = buildVehiculosWhere(filters);
    const persWhere = buildPersonasWhere(filters);

    const vehCol =
      vehGranularity === 'categoria' ? 'dveh.categoria_vehiculo' : 'dveh.tipo_vehiculo';

    const vehSql = `
      SELECT ${vehCol} AS nombre, COUNT(*) AS total
      FROM fact_vehiculos fv
      JOIN dim_tiempo dt ON fv.fecha_key = dt.fecha_key
      JOIN dim_territorio dter ON fv.territorio_key = dter.territorio_key
      JOIN dim_tipo_siniestro dts ON fv.tipo_siniestro_key = dts.tipo_siniestro_key
      JOIN dim_via dv ON fv.via_key = dv.via_key
      JOIN dim_vehiculo dveh ON fv.vehiculo_key = dveh.vehiculo_key
      ${vehWhere}
      GROUP BY 1
      ORDER BY total DESC
      LIMIT 12
    `;

    const modSql = `
      SELECT dveh.modalidad_transporte AS nombre, COUNT(*) AS total
      FROM fact_vehiculos fv
      JOIN dim_tiempo dt ON fv.fecha_key = dt.fecha_key
      JOIN dim_territorio dter ON fv.territorio_key = dter.territorio_key
      JOIN dim_tipo_siniestro dts ON fv.tipo_siniestro_key = dts.tipo_siniestro_key
      JOIN dim_via dv ON fv.via_key = dv.via_key
      JOIN dim_vehiculo dveh ON fv.vehiculo_key = dveh.vehiculo_key
      ${vehWhere}
      GROUP BY 1
      ORDER BY total DESC
      LIMIT 10
    `;

    const sitSql = `
      SELECT dveh.situacion_vehiculo AS nombre, COUNT(*) AS total
      FROM fact_vehiculos fv
      JOIN dim_tiempo dt ON fv.fecha_key = dt.fecha_key
      JOIN dim_territorio dter ON fv.territorio_key = dter.territorio_key
      JOIN dim_tipo_siniestro dts ON fv.tipo_siniestro_key = dts.tipo_siniestro_key
      JOIN dim_via dv ON fv.via_key = dv.via_key
      JOIN dim_vehiculo dveh ON fv.vehiculo_key = dveh.vehiculo_key
      ${vehWhere}
      GROUP BY 1
      ORDER BY total DESC
    `;

    const roleSql = `
      SELECT
        dpp.tipo_persona,
        SUM(fp.es_fallecido) AS fallecidos,
        SUM(fp.es_lesionado) AS lesionados,
        SUM(CASE WHEN dpp.gravedad = 'ILESO' THEN 1 ELSE 0 END) AS ilesos,
        SUM(CASE WHEN fp.es_fallecido = 0 AND fp.es_lesionado = 0 AND dpp.gravedad <> 'ILESO' THEN 1 ELSE 0 END) AS otros,
        COUNT(*) AS total
      FROM fact_personas fp
      JOIN dim_tiempo dt ON fp.fecha_key = dt.fecha_key
      JOIN dim_territorio dter ON fp.territorio_key = dter.territorio_key
      JOIN dim_tipo_siniestro dts ON fp.tipo_siniestro_key = dts.tipo_siniestro_key
      JOIN dim_vehiculo dveh ON fp.vehiculo_key = dveh.vehiculo_key
      JOIN dim_persona_perfil dpp ON fp.persona_perfil_key = dpp.persona_perfil_key
      JOIN fact_siniestros fs ON fp.codigo_siniestro = fs.codigo_siniestro
      JOIN dim_via dv ON fs.via_key = dv.via_key
      ${persWhere}
      GROUP BY 1
      ORDER BY fallecidos DESC
    `;

    const pyramidSql = `
      SELECT
        dpp.grupo_etario,
        dpp.sexo,
        SUM(fp.es_fallecido) AS fallecidos,
        SUM(fp.es_lesionado) AS lesionados,
        COUNT(*) AS total
      FROM fact_personas fp
      JOIN dim_tiempo dt ON fp.fecha_key = dt.fecha_key
      JOIN dim_territorio dter ON fp.territorio_key = dter.territorio_key
      JOIN dim_tipo_siniestro dts ON fp.tipo_siniestro_key = dts.tipo_siniestro_key
      JOIN dim_vehiculo dveh ON fp.vehiculo_key = dveh.vehiculo_key
      JOIN dim_persona_perfil dpp ON fp.persona_perfil_key = dpp.persona_perfil_key
      JOIN fact_siniestros fs ON fp.codigo_siniestro = fs.codigo_siniestro
      JOIN dim_via dv ON fs.via_key = dv.via_key
      ${persWhere}
      GROUP BY 1, 2
    `;

    Promise.all([
      runQuery<CountRow>(vehSql),
      runQuery<CountRow>(modSql),
      runQuery<CountRow>(sitSql),
      runQuery<RoleRow>(roleSql),
      runQuery<PyramidRow>(pyramidSql),
    ])
      .then(([vRes, mRes, sRes, rRes, pRes]) => {
        if (cancelled) return;
        setVehRank(vRes.rows);
        setModRank(mRes.rows);
        setSitRows(sRes.rows);
        setRoleRows(rRes.rows);
        setPyramidRows(pRes.rows);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [filters, vehGranularity]);

  const tokens = getChartThemeTokens(isDark);

  const summaryStats = useMemo(() => {
    const totalVeh = sitRows.reduce((acc, s) => acc + Number(s.total), 0);
    const fugados = sitRows.find((s) => s.nombre === 'FUGADO')?.total ?? 0;
    const totalPers = roleRows.reduce((acc, r) => acc + Number(r.total), 0);
    const totalFall = roleRows.reduce((acc, r) => acc + Number(r.fallecidos), 0);
    const peatonesFall = roleRows.find((r) => r.tipo_persona === 'PEATÓN')?.fallecidos ?? 0;
    return {
      totalVeh,
      fugados: Number(fugados),
      fugaPct: totalVeh > 0 ? (Number(fugados) / totalVeh) * 100 : 0,
      totalPers,
      totalFall,
      tasaMortalidadPers: totalPers > 0 ? (totalFall / totalPers) * 100 : 0,
      peatonSharePct: totalFall > 0 ? (Number(peatonesFall) / totalFall) * 100 : 0,
    };
  }, [sitRows, roleRows]);

  const makeHorizontalBar = (
    rows: CountRow[],
    color: string,
    maxLabelChars = 20,
    leftMargin = 148
  ): EChartsOption => {
    const total = rows.reduce((a, r) => a + Number(r.total), 0) || 1;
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
          return `
            <div style="font-weight:700;margin-bottom:3px;max-width:240px;white-space:normal;">${r.nombre}</div>
            <div style="font-family:'JetBrains Mono',monospace;font-size:11px;">
              Unidades: <strong>${formatInt(r.total)}</strong> (${formatPct((Number(r.total) / total) * 100)})
            </div>
          `;
        },
      },
      grid: { left: leftMargin, right: 50, top: 8, bottom: 24 },
      xAxis: {
        type: 'value',
        splitNumber: 3,
        splitLine: { lineStyle: { color: tokens.gridLine } },
        axisLabel: {
          color: tokens.textMuted,
          fontSize: 10,
          fontFamily: 'JetBrains Mono',
          hideOverlap: true,
          formatter: (v: number) =>
            v >= 1000 ? `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : String(v),
        },
      },
      yAxis: {
        type: 'category',
        data: sorted.map((r) =>
          r.nombre.length > maxLabelChars ? `${r.nombre.slice(0, maxLabelChars - 1)}…` : r.nombre
        ),
        axisLabel: { color: tokens.textSecondary, fontSize: 10.5, interval: 0 },
        axisLine: { lineStyle: { color: tokens.axisLine } },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 18,
          itemStyle: { color, borderRadius: [0, 4, 4, 0] },
          label: {
            show: true,
            position: 'right',
            distance: 5,
            color: tokens.textSecondary,
            fontSize: 10.5,
            fontFamily: 'JetBrains Mono',
            formatter: (p: { value?: unknown }) => formatInt(Number(p.value ?? 0)),
          },
          data: sorted.map((r) => Number(r.total)),
        },
      ],
    };
  };

  const vehOption = useMemo(
    () => makeHorizontalBar(vehRank, tokens.steel, 21, 152),
    [vehRank, tokens]
  );

  const modOption = useMemo(
    () => makeHorizontalBar(modRank, tokens.teal, 17, 134),
    [modRank, tokens]
  );

  const sitOption: EChartsOption = useMemo(() => {
    const colorMap: Record<string, string> = {
      IDENTIFICADO: tokens.steel,
      FUGADO: tokens.crimson,
      ESTACIONADO: tokens.amber,
    };
    return {
      tooltip: {
        trigger: 'item',
        backgroundColor: tokens.tooltipBg,
        borderColor: tokens.tooltipBorder,
        textStyle: { color: tokens.textPrimary, fontSize: 12 },
        formatter: (p: unknown) => {
          const item = p as { name?: string; value?: number; percent?: number };
          return `
            <div style="font-weight:700;margin-bottom:3px;">${item.name}</div>
            <div style="font-family:'JetBrains Mono',monospace;font-size:11px;">
              Vehículos: <strong>${formatInt(item.value ?? 0)}</strong> (${formatPct(item.percent ?? 0)})
            </div>
          `;
        },
      },
      legend: {
        bottom: 4,
        textStyle: { color: tokens.textSecondary, fontSize: 11 },
      },
      series: [
        {
          name: 'Situación',
          type: 'pie',
          radius: ['50%', '74%'],
          center: ['50%', '44%'],
          avoidLabelOverlap: true,
          itemStyle: {
            borderColor: tokens.surface,
            borderWidth: 2,
          },
          label: {
            show: true,
            color: tokens.textSecondary,
            fontSize: 11,
            fontFamily: 'JetBrains Mono',
            formatter: '{d}%',
          },
          data: sitRows.map((s) => ({
            name: s.nombre,
            value: Number(s.total),
            itemStyle: { color: colorMap[s.nombre] ?? tokens.slate },
          })),
        },
      ],
    };
  }, [sitRows, tokens]);

  const roleOption: EChartsOption = useMemo(() => {
    const ordered = [...roleRows].reverse();
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: tokens.tooltipBg,
        borderColor: tokens.tooltipBorder,
        textStyle: { color: tokens.textPrimary, fontSize: 12 },
      },
      legend: {
        top: 0,
        right: 0,
        textStyle: { color: tokens.textSecondary, fontSize: 11 },
      },
      grid: { left: 135, right: 24, top: 32, bottom: 20 },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: tokens.gridLine } },
        axisLabel: { color: tokens.textMuted, fontSize: 10, fontFamily: 'JetBrains Mono' },
      },
      yAxis: {
        type: 'category',
        data: ordered.map((r) => r.tipo_persona),
        axisLabel: { color: tokens.textSecondary, fontSize: 11, fontWeight: 500 },
        axisLine: { lineStyle: { color: tokens.axisLine } },
      },
      series: [
        {
          name: 'Fallecido',
          type: 'bar',
          stack: 'total',
          barMaxWidth: 24,
          itemStyle: { color: tokens.crimson },
          data: ordered.map((r) => Number(r.fallecidos)),
        },
        {
          name: 'Lesionado',
          type: 'bar',
          stack: 'total',
          itemStyle: { color: tokens.amber },
          data: ordered.map((r) => Number(r.lesionados)),
        },
        {
          name: 'Ileso',
          type: 'bar',
          stack: 'total',
          itemStyle: { color: tokens.teal },
          data: ordered.map((r) => Number(r.ilesos)),
        },
        {
          name: 'No se conoce',
          type: 'bar',
          stack: 'total',
          itemStyle: { color: tokens.steelMuted },
          data: ordered.map((r) => Number(r.otros)),
        },
      ],
    };
  }, [roleRows, tokens]);

  const pyramidOption: EChartsOption = useMemo(() => {
    const maleVals = AGE_GROUPS.map((g) => {
      const match = pyramidRows.find((r) => r.grupo_etario === g && r.sexo === 'MASCULINO');
      return match ? -Number(match[pyramidMetric]) : 0;
    });
    const femaleVals = AGE_GROUPS.map((g) => {
      const match = pyramidRows.find((r) => r.grupo_etario === g && r.sexo === 'FEMENINO');
      return match ? Number(match[pyramidMetric]) : 0;
    });
    const maxAbs = Math.max(
      10,
      ...maleVals.map((v) => Math.abs(v)),
      ...femaleVals.map((v) => Math.abs(v))
    );
    const bound = Math.ceil(maxAbs * 1.38);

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
          const group = AGE_GROUPS[idx];
          const m = Math.abs(maleVals[idx] ?? 0);
          const f = femaleVals[idx] ?? 0;
          const sum = m + f || 1;
          return `
            <div style="font-weight:700;margin-bottom:4px;">${group}</div>
            <div style="font-family:'JetBrains Mono',monospace;font-size:11px;">
              Masculino: <strong style="color:${tokens.steel};">${formatInt(m)}</strong> (${formatPct((m / sum) * 100)})<br/>
              Femenino: <strong style="color:${tokens.crimson};">${formatInt(f)}</strong> (${formatPct((f / sum) * 100)})<br/>
              Total (M+F): <strong>${formatInt(m + f)}</strong>
            </div>
          `;
        },
      },
      legend: {
        top: 0,
        left: 'center',
        itemGap: 20,
        textStyle: { color: tokens.textSecondary, fontSize: 11 },
      },
      grid: { left: 142, right: 32, top: 38, bottom: 26 },
      xAxis: {
        type: 'value',
        min: -bound,
        max: bound,
        splitNumber: 4,
        splitLine: { lineStyle: { color: tokens.gridLine } },
        axisLabel: {
          color: tokens.textMuted,
          fontSize: 10,
          fontFamily: 'JetBrains Mono',
          hideOverlap: true,
          formatter: (val: number) => {
            const abs = Math.abs(val);
            return abs >= 1000 ? `${(abs / 1000).toFixed(abs % 1000 === 0 ? 0 : 1)}k` : formatInt(abs);
          },
        },
      },
      yAxis: {
        type: 'category',
        data: AGE_GROUPS,
        axisLabel: { color: tokens.textSecondary, fontSize: 11, margin: 12 },
        axisLine: { lineStyle: { color: tokens.axisLine } },
      },
      series: [
        {
          name: 'Masculino',
          type: 'bar',
          stack: 'piramide',
          barMaxWidth: 22,
          itemStyle: { color: tokens.steel, borderRadius: [4, 0, 0, 4] },
          label: {
            show: true,
            position: 'left',
            distance: 6,
            color: tokens.textSecondary,
            fontSize: 10,
            fontFamily: 'JetBrains Mono',
            formatter: (p: { value?: unknown }) => {
              const v = Math.abs(Number(p.value ?? 0));
              return v > 0 ? formatInt(v) : '';
            },
          },
          data: maleVals,
        },
        {
          name: 'Femenino',
          type: 'bar',
          stack: 'piramide',
          barMaxWidth: 22,
          itemStyle: { color: tokens.crimson, borderRadius: [0, 4, 4, 0] },
          label: {
            show: true,
            position: 'right',
            distance: 6,
            color: tokens.textSecondary,
            fontSize: 10,
            fontFamily: 'JetBrains Mono',
            formatter: (p: { value?: unknown }) => {
              const v = Number(p.value ?? 0);
              return v > 0 ? formatInt(v) : '';
            },
          },
          data: femaleVals,
        },
      ],
    };
  }, [pyramidRows, pyramidMetric, tokens]);

  return (
    <div className="space-y-5">
      {/* Constellation Anti-Fan-Trap Architectural Banner */}
      <div className="editorial-card p-4 bg-gradient-to-r from-[#0F4C81]/[0.05] via-white to-white dark:from-sky-950/40 dark:via-[#111827] dark:to-[#111827] border-l-4 border-l-[#0F4C81] dark:border-l-sky-500">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Layers className="w-5 h-5 text-[#0F4C81] dark:text-sky-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Esquema Constelación Multi-Hecho (Prevención de Fan-Trap)
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                Cada siniestro puede involucrar múltiples vehículos y múltiples personas. Por ello, los análisis de flota consultan directamente{' '}
                <code className="font-mono font-semibold text-[#0F4C81] dark:text-sky-300">fact_vehiculos</code> y los análisis demográficos consultan{' '}
                <code className="font-mono font-semibold text-[#0F4C81] dark:text-sky-300">fact_personas</code>, compartiendo las dimensiones conformadas sin jamás duplicar el conteo de fallecidos.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 font-mono text-xs">
            <div className="px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-center">
              <div className="text-[10px] text-slate-400 uppercase">Tasa Fuga Veh.</div>
              <div className="text-sm font-bold text-[#C81E1E] dark:text-red-400 tabular-nums">
                {formatPct(summaryStats.fugaPct)}
              </div>
            </div>
            <div className="px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-center">
              <div className="text-[10px] text-slate-400 uppercase">Peatones / Fall.</div>
              <div className="text-sm font-bold text-[#D97706] dark:text-amber-400 tabular-nums">
                {formatPct(summaryStats.peatonSharePct)}
              </div>
            </div>
            <div className="px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-center">
              <div className="text-[10px] text-slate-400 uppercase">Mortalidad Pers.</div>
              <div className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                {formatPct(summaryStats.tasaMortalidadPers)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Section A: Fleet (fact_vehiculos) */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <Car className="w-4 h-4 text-[#0F4C81] dark:text-sky-400" />
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Flota Vehicular Involucrada · <span className="font-mono">fact_vehiculos</span> ({formatInt(summaryStats.totalVeh)} unidades)
          </h3>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Categories / Types */}
          <div className="editorial-card p-5 xl:col-span-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div>
                <h4 className="editorial-section-title">
                  {vehGranularity === 'categoria' ? 'Categorías de Vehículo' : 'Top 12 Tipos de Vehículo'}
                </h4>
                <p className="editorial-caption">Conteo exacto de unidades involucradas.</p>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setVehGranularity('categoria')}
                  className={`px-2 py-1 rounded text-[11px] font-semibold ${
                    vehGranularity === 'categoria'
                      ? 'bg-[#0F4C81] dark:bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Categoría
                </button>
                <button
                  type="button"
                  onClick={() => setVehGranularity('tipo')}
                  className={`px-2 py-1 rounded text-[11px] font-semibold ${
                    vehGranularity === 'tipo'
                      ? 'bg-[#0F4C81] dark:bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Tipo
                </button>
              </div>
            </div>
            <EChart option={vehOption} className="w-full h-[300px]" loading={loading} />
          </div>

          {/* Transport Modality */}
          <div className="editorial-card p-5 xl:col-span-4">
            <h4 className="editorial-section-title mb-0.5">Modalidad de Transporte</h4>
            <p className="editorial-caption mb-3">Top 10 modalidades registradas en siniestros fatales.</p>
            <EChart option={modOption} className="w-full h-[300px]" loading={loading} />
          </div>

          {/* Vehicle Situation */}
          <div className="editorial-card p-5 xl:col-span-3 flex flex-col">
            <div className="flex items-center gap-1.5 mb-0.5">
              <ShieldAlert className="w-4 h-4 text-[#C81E1E] dark:text-red-400" />
              <h4 className="editorial-section-title">Situación del Vehículo</h4>
            </div>
            <p className="editorial-caption mb-2">
              Identificado vs Fugado ({formatInt(summaryStats.fugados)} fugas).
            </p>
            <EChart option={sitOption} className="w-full h-[300px]" loading={loading} />
          </div>
        </div>
      </div>

      {/* Section B: Victims (fact_personas) */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <Users className="w-4 h-4 text-[#C81E1E] dark:text-red-400" />
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Perfil Demográfico de Víctimas · <span className="font-mono">fact_personas</span> ({formatInt(summaryStats.totalPers)} personas · {formatInt(summaryStats.totalFall)} fallecidos)
          </h3>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {/* Victim Role x Severity */}
          <div className="editorial-card p-5">
            <h4 className="editorial-section-title mb-0.5">
              Tipo de Persona × Gravedad
            </h4>
            <p className="editorial-caption mb-3">
              Distribución apilada de fallecidos, lesionados e ilesos según rol vial (`dim_persona_perfil`).
            </p>
            <EChart option={roleOption} className="w-full h-[320px]" loading={loading} />
          </div>

          {/* Demographic Pyramid */}
          <div className="editorial-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h4 className="editorial-section-title">Pirámide Etaria × Sexo</h4>
                <p className="editorial-caption">
                  Comparativa Masculino (izquierda) vs Femenino (derecha).
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900">
                {(['fallecidos', 'lesionados', 'total'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPyramidMetric(m)}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                      pyramidMetric === m
                        ? 'bg-[#C81E1E] text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {m === 'fallecidos' ? 'Fallecidos' : m === 'lesionados' ? 'Lesionados' : 'Total'}
                  </button>
                ))}
              </div>
            </div>
            <EChart option={pyramidOption} className="w-full h-[320px]" loading={loading} />
          </div>
        </div>
      </div>
    </div>
  );
}
