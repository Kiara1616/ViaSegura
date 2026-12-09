import { useEffect, useMemo, useState } from 'react';
import * as echarts from 'echarts';
import type { EChartsOption } from 'echarts';
import {
  ArrowUpLeft,
  ChevronRight,
  Crosshair,
  Download,
  Map as MapIcon,
  MapPin,
  TrendingUp,
} from 'lucide-react';
import { EChart } from '../components/EChart';
import { runQuery } from '../db/duckdb';
import { buildSiniestrosWhere } from '../db/filters';
import type { OlapFilters } from '../types';
import {
  escapeSqlString,
  exportRowsToCsv,
  formatDec,
  formatInt,
  formatPct,
  getChartThemeTokens,
} from '../utils/format';

type GeoMetric = 'fallecidos' | 'siniestros' | 'letalidad';
type MapMode = 'choropleth' | 'hotspots';
type TerrLevel = 'macroregion' | 'departamento' | 'provincia' | 'distrito';

interface TerrDrill {
  macroregion?: string;
  departamento?: string;
  provincia?: string;
}

interface DeptoMapRow {
  departamento_geo: string;
  departamento: string;
  macroregion: string;
  siniestros: number;
  fallecidos: number;
  lesionados: number;
  letalidad: number;
}

interface TerrRankRow {
  nombre: string;
  padre: string;
  siniestros: number;
  fallecidos: number;
  lesionados: number;
  letalidad: number;
}

interface HotspotRow {
  lat: number;
  lon: number;
  fallecidos: number;
  lesionados: number;
  departamento: string;
  distrito: string;
  clase: string;
  anio: number;
}

interface GeoTabProps {
  filters: OlapFilters;
  isDark: boolean;
}

let peruMapLoadedPromise: Promise<void> | null = null;

async function ensurePeruMapRegistered(): Promise<void> {
  if (echarts.getMap('peru')) return;
  if (!peruMapLoadedPromise) {
    peruMapLoadedPromise = (async () => {
      const base = import.meta.env.BASE_URL || '/';
      const url = `${base.endsWith('/') ? base : `${base}/`}data/peru_departamentos.geojson`;
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`No se pudo cargar peru_departamentos.geojson (${resp.status})`);
      const raw = (await resp.json()) as {
        type: string;
        features: Array<{
          type: string;
          properties: Record<string, unknown>;
          geometry: unknown;
        }>;
      };
      // Normalize properties.name = properties.NOMBDEP so ECharts matches departamento_geo 100%
      const normalized = {
        ...raw,
        features: raw.features.map((f) => ({
          ...f,
          properties: {
            ...f.properties,
            name: String(f.properties.NOMBDEP ?? f.properties.name ?? ''),
          },
        })),
      };
      echarts.registerMap('peru', normalized as Parameters<typeof echarts.registerMap>[1]);
    })();
  }
  return peruMapLoadedPromise;
}

const TERR_LABELS: Record<TerrLevel, string> = {
  macroregion: 'Macroregión',
  departamento: 'Departamento',
  provincia: 'Provincia',
  distrito: 'Top Distritos',
};

export function GeoTab({ filters, isDark }: GeoTabProps) {
  const [mapReady, setMapReady] = useState(Boolean(echarts.getMap('peru')));
  const [mapError, setMapError] = useState<string | null>(null);
  const [mapMode, setMapMode] = useState<MapMode>('choropleth');
  const [metric, setMetric] = useState<GeoMetric>('fallecidos');

  const [terrLevel, setTerrLevel] = useState<TerrLevel>('macroregion');
  const [terrDrill, setTerrDrill] = useState<TerrDrill>({});

  const [deptoRows, setDeptoRows] = useState<DeptoMapRow[]>([]);
  const [terrRows, setTerrRows] = useState<TerrRankRow[]>([]);
  const [hotspots, setHotspots] = useState<HotspotRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    ensurePeruMapRegistered()
      .then(() => setMapReady(true))
      .catch((e: unknown) => setMapError(e instanceof Error ? e.message : String(e)));
  }, []);

  // Load departmental map + Pareto + hotspots
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const whereSql = buildSiniestrosWhere(filters);

    const deptoSql = `
      SELECT
        dter.departamento_geo,
        dter.departamento,
        dter.macroregion,
        COUNT(*) AS siniestros,
        SUM(fs.fallecidos) AS fallecidos,
        SUM(fs.lesionados) AS lesionados,
        ROUND(CAST(SUM(fs.fallecidos) AS DOUBLE) / NULLIF(COUNT(*), 0), 3) AS letalidad
      FROM fact_siniestros fs
      JOIN dim_tiempo dt ON fs.fecha_key = dt.fecha_key
      JOIN dim_territorio dter ON fs.territorio_key = dter.territorio_key
      JOIN dim_tipo_siniestro dts ON fs.tipo_siniestro_key = dts.tipo_siniestro_key
      JOIN dim_via dv ON fs.via_key = dv.via_key
      ${whereSql}
      GROUP BY 1, 2, 3
      ORDER BY fallecidos DESC
    `;

    // For hotspots, load coordinates prioritizing multi-fatal events and keeping up to 3500 points for crisp WebGL/canvas fps
    const hotspotSql = `
      SELECT
        fs.lat,
        fs.lon,
        fs.fallecidos,
        fs.lesionados,
        dter.departamento,
        dter.distrito,
        dts.clase_siniestro AS clase,
        dt.anio
      FROM fact_siniestros fs
      JOIN dim_tiempo dt ON fs.fecha_key = dt.fecha_key
      JOIN dim_territorio dter ON fs.territorio_key = dter.territorio_key
      JOIN dim_tipo_siniestro dts ON fs.tipo_siniestro_key = dts.tipo_siniestro_key
      JOIN dim_via dv ON fs.via_key = dv.via_key
      ${whereSql ? `${whereSql} AND fs.coord_valida = TRUE` : 'WHERE fs.coord_valida = TRUE'}
      ORDER BY fs.fallecidos DESC, dt.anio DESC
      LIMIT 3500
    `;

    Promise.all([
      runQuery<DeptoMapRow>(deptoSql),
      mapMode === 'hotspots' ? runQuery<HotspotRow>(hotspotSql) : Promise.resolve({ rows: [] as HotspotRow[], columns: [], elapsedMs: 0 }),
    ])
      .then(([dRes, hRes]) => {
        if (cancelled) return;
        setDeptoRows(dRes.rows);
        if (mapMode === 'hotspots') {
          setHotspots(hRes.rows);
        }
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [filters, mapMode]);

  // Load territorial drill-down level
  useEffect(() => {
    let cancelled = false;
    const baseWhere = buildSiniestrosWhere(filters).replace(/^WHERE\s+/i, '');
    const extra: string[] = [];

    if (terrDrill.macroregion && terrLevel !== 'macroregion') {
      extra.push(`dter.macroregion = ${escapeSqlString(terrDrill.macroregion)}`);
    }
    if (terrDrill.departamento && (terrLevel === 'provincia' || terrLevel === 'distrito')) {
      extra.push(`dter.departamento = ${escapeSqlString(terrDrill.departamento)}`);
    }
    if (terrDrill.provincia && terrLevel === 'distrito') {
      extra.push(`dter.provincia = ${escapeSqlString(terrDrill.provincia)}`);
    }

    const fullWhere = [baseWhere, ...extra].filter(Boolean).join(' AND ');
    const whereClause = fullWhere ? `WHERE ${fullWhere}` : '';

    let colExpr = 'dter.macroregion';
    let parentExpr = `'Perú'`;
    let limitClause = '';
    if (terrLevel === 'departamento') {
      colExpr = 'dter.departamento';
      parentExpr = 'dter.macroregion';
    } else if (terrLevel === 'provincia') {
      colExpr = 'dter.provincia';
      parentExpr = 'dter.departamento';
      limitClause = 'LIMIT 20';
    } else if (terrLevel === 'distrito') {
      colExpr = 'dter.distrito';
      parentExpr = 'dter.provincia';
      limitClause = 'LIMIT 20';
    }

    const sql = `
      SELECT
        ${colExpr} AS nombre,
        ${parentExpr} AS padre,
        COUNT(*) AS siniestros,
        SUM(fs.fallecidos) AS fallecidos,
        SUM(fs.lesionados) AS lesionados,
        ROUND(CAST(SUM(fs.fallecidos) AS DOUBLE) / NULLIF(COUNT(*), 0), 2) AS letalidad
      FROM fact_siniestros fs
      JOIN dim_tiempo dt ON fs.fecha_key = dt.fecha_key
      JOIN dim_territorio dter ON fs.territorio_key = dter.territorio_key
      JOIN dim_tipo_siniestro dts ON fs.tipo_siniestro_key = dts.tipo_siniestro_key
      JOIN dim_via dv ON fs.via_key = dv.via_key
      ${whereClause}
      GROUP BY 1, 2
      ORDER BY fallecidos DESC
      ${limitClause}
    `;

    runQuery<TerrRankRow>(sql)
      .then((res) => {
        if (!cancelled) setTerrRows(res.rows);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [filters, terrLevel, terrDrill]);

  const handleMapClick = (params: { name: string }) => {
    if (mapMode !== 'choropleth' || !params.name) return;
    const match = deptoRows.find((d) => d.departamento_geo === params.name);
    if (match) {
      setTerrDrill({ macroregion: match.macroregion, departamento: match.departamento });
      setTerrLevel('provincia');
    }
  };

  const handleTerrItemDrill = (row: TerrRankRow) => {
    if (terrLevel === 'macroregion') {
      setTerrDrill({ macroregion: row.nombre });
      setTerrLevel('departamento');
    } else if (terrLevel === 'departamento') {
      setTerrDrill({ macroregion: row.padre, departamento: row.nombre });
      setTerrLevel('provincia');
    } else if (terrLevel === 'provincia') {
      setTerrDrill((prev) => ({ ...prev, departamento: row.padre, provincia: row.nombre }));
      setTerrLevel('distrito');
    }
  };

  const handleTerrRollUp = () => {
    if (terrLevel === 'distrito') {
      setTerrDrill((prev) => ({ macroregion: prev.macroregion, departamento: prev.departamento }));
      setTerrLevel('provincia');
    } else if (terrLevel === 'provincia') {
      setTerrDrill((prev) => ({ macroregion: prev.macroregion }));
      setTerrLevel('departamento');
    } else if (terrLevel === 'departamento') {
      setTerrDrill({});
      setTerrLevel('macroregion');
    }
  };

  const tokens = getChartThemeTokens(isDark);

  const mapOption: EChartsOption = useMemo(() => {
    if (!mapReady) return {};

    if (mapMode === 'choropleth') {
      const seriesData = deptoRows.map((d) => ({
        name: d.departamento_geo,
        value: Number(d[metric]),
        departamento: d.departamento,
        macroregion: d.macroregion,
        siniestros: Number(d.siniestros),
        fallecidos: Number(d.fallecidos),
        lesionados: Number(d.lesionados),
        letalidad: Number(d.letalidad),
      }));

      const values = seriesData.map((s) => s.value);
      const minVal = values.length ? Math.min(...values) : 0;
      const maxVal = values.length ? Math.max(...values) : 100;

      return {
        tooltip: {
          trigger: 'item',
          backgroundColor: tokens.tooltipBg,
          borderColor: tokens.tooltipBorder,
          textStyle: { color: tokens.textPrimary, fontSize: 12 },
          formatter: (p: unknown) => {
            const item = p as {
              name?: string;
              data?: {
                departamento?: string;
                macroregion?: string;
                siniestros?: number;
                fallecidos?: number;
                lesionados?: number;
                letalidad?: number;
              };
            };
            const d = item.data;
            if (!d || d.siniestros === undefined) {
              return `<div style="font-weight:700;">${item.name}</div><div style="font-size:11px;color:${tokens.textMuted};">Sin registros con los filtros actuales</div>`;
            }
            return `
              <div style="font-weight:700;margin-bottom:2px;">${d.departamento}</div>
              <div style="font-size:10px;color:${tokens.textMuted};margin-bottom:6px;">Macroregión ${d.macroregion}</div>
              <div style="font-family:'JetBrains Mono',monospace;font-size:11px;line-height:1.5;">
                Fallecidos: <strong style="color:${tokens.crimson};">${formatInt(d.fallecidos)}</strong><br/>
                Siniestros: <strong>${formatInt(d.siniestros)}</strong><br/>
                Lesionados: <strong>${formatInt(d.lesionados)}</strong><br/>
                Letalidad: <strong>${formatDec(d.letalidad, 2)}</strong>
              </div>
              <div style="margin-top:6px;font-size:10px;color:${tokens.steel};">Clic para ver provincias →</div>
            `;
          },
        },
        visualMap: {
          left: 12,
          bottom: 12,
          min: minVal === maxVal ? 0 : minVal,
          max: maxVal || 1,
          calculable: true,
          precision: metric === 'letalidad' ? 2 : 0,
          text: [
            metric === 'fallecidos' ? 'Más fallecidos' : metric === 'siniestros' ? 'Más siniestros' : 'Mayor letalidad',
            'Menor',
          ],
          textStyle: { color: tokens.textSecondary, fontSize: 10 },
          inRange: {
            color:
              metric === 'siniestros'
                ? isDark
                  ? ['#1E293B', '#1E3A5F', '#0284C7', '#38BDF8', '#BAE6FD']
                  : ['#EFF6FF', '#BFDBFE', '#60A5FA', '#1D4ED8', '#0F4C81']
                : isDark
                ? ['#1E293B', '#451A03', '#B45309', '#DC2626', '#FCA5A5']
                : ['#FEF2F2', '#FECACA', '#F87171', '#C81E1E', '#7F1D1D'],
          },
        },
        series: [
          {
            name: 'Perú',
            type: 'map',
            map: 'peru',
            roam: true,
            zoom: 1.15,
            selectedMode: false,
            itemStyle: {
              borderColor: tokens.mapBorder,
              borderWidth: 0.9,
              areaColor: tokens.mapAreaEmpty,
            },
            emphasis: {
              label: {
                show: true,
                color: isDark ? '#FFFFFF' : '#0F172A',
                fontSize: 10,
                fontWeight: 700,
              },
              itemStyle: {
                areaColor: tokens.amber,
                borderColor: tokens.textPrimary,
                borderWidth: 1.3,
              },
            },
            data: seriesData,
          },
        ],
      };
    }

    // Hotspots scatter mode
    const multiFatal = hotspots
      .filter((h) => Number(h.fallecidos) >= 3)
      .map((h) => ({
        name: `${h.departamento} · ${h.distrito}`,
        value: [Number(h.lon), Number(h.lat), Number(h.fallecidos)],
        meta: h,
      }));

    const regularFatal = hotspots
      .filter((h) => Number(h.fallecidos) < 3)
      .map((h) => ({
        name: `${h.departamento} · ${h.distrito}`,
        value: [Number(h.lon), Number(h.lat), Number(h.fallecidos)],
        meta: h,
      }));

    return {
      tooltip: {
        trigger: 'item',
        backgroundColor: tokens.tooltipBg,
        borderColor: tokens.tooltipBorder,
        textStyle: { color: tokens.textPrimary, fontSize: 12 },
        formatter: (p: unknown) => {
          const item = p as { data?: { meta?: HotspotRow } };
          const h = item.data?.meta;
          if (!h) return '';
          return `
            <div style="font-weight:700;margin-bottom:3px;">${h.departamento} · ${h.distrito}</div>
            <div style="font-family:'JetBrains Mono',monospace;font-size:11px;">
              Año: <strong>${h.anio}</strong> · ${h.clase}<br/>
              Fallecidos: <strong style="color:${tokens.crimson};">${h.fallecidos}</strong> · Lesionados: <strong>${h.lesionados}</strong><br/>
              GPS: ${Number(h.lat).toFixed(4)}, ${Number(h.lon).toFixed(4)}
            </div>
          `;
        },
      },
      legend: {
        left: 12,
        bottom: 12,
        textStyle: { color: tokens.textSecondary, fontSize: 11 },
      },
      geo: {
        map: 'peru',
        roam: true,
        zoom: 1.15,
        itemStyle: {
          areaColor: isDark ? '#162032' : '#F1F5F9',
          borderColor: isDark ? '#334155' : '#CBD5E1',
          borderWidth: 0.9,
        },
        emphasis: {
          itemStyle: { areaColor: isDark ? '#1E293B' : '#E2E8F0' },
          label: { show: false },
        },
      },
      series: [
        {
          name: 'Siniestro fatal (1–2 fall.)',
          type: 'scatter',
          coordinateSystem: 'geo',
          symbolSize: 4.5,
          large: true,
          itemStyle: {
            color: isDark ? 'rgba(56, 189, 248, 0.55)' : 'rgba(15, 76, 129, 0.45)',
          },
          data: regularFatal,
        },
        {
          name: 'Evento multifatal (≥3 fall.)',
          type: 'scatter',
          coordinateSystem: 'geo',
          symbolSize: (val: number[]) => Math.min(18, 6 + (val[2] ?? 3) * 0.9),
          itemStyle: {
            color: tokens.crimson,
            borderColor: '#FFFFFF',
            borderWidth: 0.8,
            opacity: 0.88,
          },
          data: multiFatal,
        },
      ],
    };
  }, [mapReady, mapMode, deptoRows, hotspots, metric, tokens, isDark]);

  // Territorial drill-down bar chart
  const terrBarOption: EChartsOption = useMemo(() => {
    const top12 = [...terrRows.slice(0, 12)].reverse();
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
          const r = top12[idx];
          if (!r) return '';
          return `
            <div style="font-weight:700;margin-bottom:4px;">${r.nombre}</div>
            <div style="font-family:'JetBrains Mono',monospace;font-size:11px;">
              Fallecidos: <strong style="color:${tokens.crimson};">${formatInt(r.fallecidos)}</strong><br/>
              Siniestros: <strong>${formatInt(r.siniestros)}</strong> · Lesionados: <strong>${formatInt(r.lesionados)}</strong><br/>
              Letalidad: <strong>${formatDec(r.letalidad, 2)}</strong>
            </div>
          `;
        },
      },
      grid: { left: 130, right: 50, top: 8, bottom: 18 },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: tokens.gridLine } },
        axisLabel: { color: tokens.textMuted, fontSize: 10, fontFamily: 'JetBrains Mono' },
      },
      yAxis: {
        type: 'category',
        data: top12.map((r) => (r.nombre.length > 18 ? `${r.nombre.slice(0, 17)}…` : r.nombre)),
        axisLabel: { color: tokens.textSecondary, fontSize: 11 },
        axisLine: { lineStyle: { color: tokens.axisLine } },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 22,
          cursor: terrLevel !== 'distrito' ? 'pointer' : 'default',
          itemStyle: { color: tokens.steel, borderRadius: [0, 4, 4, 0] },
          label: {
            show: true,
            position: 'right',
            color: tokens.textSecondary,
            fontSize: 11,
            fontFamily: 'JetBrains Mono',
            formatter: (p: { value?: unknown }) => formatInt(Number(p.value ?? 0)),
          },
          data: top12.map((r) => Number(r.fallecidos)),
        },
      ],
    };
  }, [terrRows, terrLevel, tokens]);

  // Pareto 80/20 computation across departments
  const paretoData = useMemo(() => {
    const totalFall = deptoRows.reduce((acc, d) => acc + Number(d.fallecidos), 0) || 1;
    let running = 0;
    let count80 = 0;
    const rows = deptoRows.map((d, idx) => {
      const f = Number(d.fallecidos);
      running += f;
      const share = (f / totalFall) * 100;
      const cumPct = (running / totalFall) * 100;
      if (count80 === 0 && cumPct >= 80) {
        count80 = idx + 1;
      }
      return { ...d, share, cumPct };
    });
    return { rows, count80: count80 || rows.length, totalFall };
  }, [deptoRows]);

  const paretoOption: EChartsOption = useMemo(() => {
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross' },
        backgroundColor: tokens.tooltipBg,
        borderColor: tokens.tooltipBorder,
        textStyle: { color: tokens.textPrimary, fontSize: 12 },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [];
          const idx = list[0]?.dataIndex ?? 0;
          const r = paretoData.rows[idx];
          if (!r) return '';
          return `
            <div style="font-weight:700;margin-bottom:4px;">${r.departamento} (${r.macroregion})</div>
            <div style="font-family:'JetBrains Mono',monospace;font-size:11px;">
              Fallecidos: <strong style="color:${tokens.crimson};">${formatInt(r.fallecidos)}</strong> (${formatPct(r.share)})<br/>
              Acumulado: <strong style="color:${tokens.amber};">${formatPct(r.cumPct)}</strong><br/>
              Siniestros: <strong>${formatInt(r.siniestros)}</strong>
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
      grid: { left: 56, right: 56, top: 54, bottom: 68 },
      xAxis: {
        type: 'category',
        data: paretoData.rows.map((r) => r.departamento),
        axisLabel: { color: tokens.textSecondary, fontSize: 10, rotate: 40, interval: 0 },
        axisLine: { lineStyle: { color: tokens.axisLine } },
      },
      yAxis: [
        {
          type: 'value',
          name: 'Fallecidos',
          nameGap: 14,
          nameTextStyle: { color: tokens.textMuted, fontSize: 11 },
          splitLine: { lineStyle: { color: tokens.gridLine } },
          axisLabel: { color: tokens.textSecondary, fontSize: 10, fontFamily: 'JetBrains Mono' },
        },
        {
          type: 'value',
          name: '% Acum.',
          nameGap: 14,
          min: 0,
          max: 100,
          nameTextStyle: { color: tokens.amber, fontSize: 11 },
          splitLine: { show: false },
          axisLabel: {
            color: tokens.amber,
            fontSize: 10,
            fontFamily: 'JetBrains Mono',
            formatter: '{value}%',
          },
        },
      ],
      series: [
        {
          name: 'Fallecidos',
          type: 'bar',
          barMaxWidth: 24,
          itemStyle: {
            color: (params: { dataIndex: number }) =>
              params.dataIndex < paretoData.count80 ? tokens.steel : tokens.steelMuted,
            borderRadius: [4, 4, 0, 0],
          },
          data: paretoData.rows.map((r) => Number(r.fallecidos)),
        },
        {
          name: '% Acumulado',
          type: 'line',
          yAxisIndex: 1,
          smooth: 0.25,
          symbolSize: 5,
          lineStyle: { width: 2.2, color: tokens.amber },
          itemStyle: { color: tokens.amber },
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { type: 'dashed', color: tokens.crimson, width: 1.5 },
            label: {
              formatter: 'Umbral 80%',
              color: tokens.crimson,
              fontSize: 10,
              fontWeight: 700,
              position: 'insideEndTop',
            },
            data: [{ yAxis: 80 }],
          },
          data: paretoData.rows.map((r) => Number(r.cumPct.toFixed(1))),
        },
      ],
    };
  }, [paretoData, tokens]);

  const handleExportTerrCsv = () => {
    const totalFall = terrRows.reduce((s, r) => s + Number(r.fallecidos), 0) || 1;
    let acc = 0;
    const headers = [
      TERR_LABELS[terrLevel],
      'Ámbito Padre',
      'Siniestros Fatales',
      'Fallecidos',
      'Lesionados',
      'Letalidad',
      '% Participación',
      '% Acumulado',
    ];
    const rows = terrRows.map((r) => {
      const f = Number(r.fallecidos);
      acc += f;
      return [
        r.nombre,
        r.padre,
        Number(r.siniestros),
        f,
        Number(r.lesionados),
        Number(r.letalidad),
        Number(((f / totalFall) * 100).toFixed(2)),
        Number(((acc / totalFall) * 100).toFixed(2)),
      ];
    });
    exportRowsToCsv(`viasegura_territorio_${terrLevel}.csv`, headers, rows);
  };

  const terrTotalFall = terrRows.reduce((s, r) => s + Number(r.fallecidos), 0) || 1;

  return (
    <div className="space-y-5">
      {/* Row 1: Peru Map + Territorial Drill-Down */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Map Card */}
        <div className="editorial-card p-5 xl:col-span-7 flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
            <div>
              <div className="flex items-center gap-2">
                <MapIcon className="w-4 h-4 text-[#0F4C81] dark:text-sky-400" />
                <h2 className="editorial-section-title">
                  Mapa Interactivo del Perú ({mapMode === 'choropleth' ? '25 Departamentos' : 'Puntos Críticos GPS'})
                </h2>
              </div>
              <p className="editorial-caption mt-0.5">
                {mapMode === 'choropleth'
                  ? 'Haz clic en cualquier departamento para activar el Drill-Down a provincias y distritos.'
                  : `Coordenadas GPS validadas (${formatInt(hotspots.length)} eventos graficados; rojo = eventos multifatales ≥3 fallecidos).`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100/80 dark:bg-slate-900">
                <button
                  type="button"
                  aria-pressed={mapMode === 'choropleth'}
                  onClick={() => setMapMode('choropleth')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
                    mapMode === 'choropleth'
                      ? 'bg-[#0F4C81] dark:bg-sky-600 text-white shadow-sm'
                      : 'bg-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" />
                  Coroplético
                </button>
                <button
                  type="button"
                  aria-pressed={mapMode === 'hotspots'}
                  onClick={() => setMapMode('hotspots')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
                    mapMode === 'hotspots'
                      ? 'bg-[#C81E1E] dark:bg-red-600 text-white shadow-sm'
                      : 'bg-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  Puntos Críticos
                </button>
              </div>

              {mapMode === 'choropleth' && (
                <select
                  aria-label="Métrica del mapa"
                  value={metric}
                  onChange={(e) => setMetric(e.target.value as GeoMetric)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#0F4C81]"
                >
                  <option value="fallecidos">Métrica: Fallecidos</option>
                  <option value="siniestros">Métrica: Siniestros</option>
                  <option value="letalidad">Métrica: Letalidad</option>
                </select>
              )}
            </div>
          </div>

          {mapError ? (
            <div className="h-[460px] flex items-center justify-center text-sm text-red-600">
              {mapError}
            </div>
          ) : (
            <EChart
              key={mapMode}
              option={mapOption}
              className="w-full h-[460px]"
              loading={loading || !mapReady}
              onChartClick={handleMapClick}
            />
          )}
        </div>

        {/* Territorial Drill-Down Panel */}
        <div className="editorial-card p-5 xl:col-span-5 flex flex-col">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <h2 className="editorial-section-title">Drill-Down Territorial</h2>
              <p className="editorial-caption mt-0.5">
                Macroregión → Departamento → Provincia → Top Distritos
              </p>
            </div>
            {terrLevel !== 'macroregion' && (
              <button
                type="button"
                onClick={handleTerrRollUp}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-[#0F4C81] dark:hover:text-sky-400 transition-colors shrink-0"
              >
                <ArrowUpLeft className="w-3.5 h-3.5" />
                Roll-Up
              </button>
            )}
          </div>

          {/* Breadcrumb Trail */}
          <div className="flex flex-wrap items-center gap-1 px-3 py-2 mb-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => {
                setTerrDrill({});
                setTerrLevel('macroregion');
              }}
              className={`font-semibold hover:underline ${
                terrLevel === 'macroregion'
                  ? 'text-[#0F4C81] dark:text-sky-400'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Perú
            </button>
            {terrDrill.macroregion && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                <button
                  type="button"
                  onClick={() => {
                    setTerrDrill({ macroregion: terrDrill.macroregion });
                    setTerrLevel('departamento');
                  }}
                  className={`font-semibold hover:underline ${
                    terrLevel === 'departamento'
                      ? 'text-[#0F4C81] dark:text-sky-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {terrDrill.macroregion}
                </button>
              </>
            )}
            {terrDrill.departamento && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                <button
                  type="button"
                  onClick={() => {
                    setTerrDrill({
                      macroregion: terrDrill.macroregion,
                      departamento: terrDrill.departamento,
                    });
                    setTerrLevel('provincia');
                  }}
                  className={`font-semibold hover:underline ${
                    terrLevel === 'provincia'
                      ? 'text-[#0F4C81] dark:text-sky-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {terrDrill.departamento}
                </button>
              </>
            )}
            {terrDrill.provincia && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                <span className="font-semibold text-[#0F4C81] dark:text-sky-400">
                  {terrDrill.provincia}
                </span>
              </>
            )}
          </div>

          <EChart
            option={terrBarOption}
            className="w-full h-[360px]"
            onChartClick={(p) => {
              const reversed = [...terrRows.slice(0, 12)].reverse();
              const row = p.dataIndex !== undefined ? reversed[p.dataIndex] : undefined;
              if (row && terrLevel !== 'distrito') {
                handleTerrItemDrill(row);
              }
            }}
          />

          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            {terrLevel !== 'distrito'
              ? `Mostrando nivel: ${TERR_LABELS[terrLevel]}. Haz clic en una barra o fila inferior para bajar de nivel.`
              : `Nivel más detallado alcanzado: ${TERR_LABELS[terrLevel]}.`}
          </p>
        </div>
      </div>

      {/* Row 2: Pareto 80/20 */}
      <div className="editorial-card p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#D97706] dark:text-amber-400" />
              <h2 className="editorial-section-title">
                Concentración Pareto 80/20 por Departamento
              </h2>
            </div>
            <p className="editorial-caption mt-0.5">
              Solo <strong className="text-slate-900 dark:text-white">{paretoData.count80}</strong> de los {paretoData.rows.length} departamentos activos concentran al menos el 80% de los fallecidos ({formatInt(paretoData.totalFall)} total filtrado).
            </p>
          </div>
          <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-mono font-semibold text-amber-800 dark:text-amber-300">
            Top {paretoData.count80} deptos ≥ 80%
          </span>
        </div>
        <EChart option={paretoOption} className="w-full h-[310px]" loading={loading} />
      </div>

      {/* Row 3: Exportable Territorial Ranking Table */}
      <div className="editorial-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="editorial-section-title">
              Ranking Territorial — {TERR_LABELS[terrLevel]}
            </h2>
            <p className="editorial-caption">
              {terrRows.length} unidades territoriales ordenadas por personas fallecidas.
              {terrLevel !== 'distrito' && ' Haz clic en una fila para hacer Drill-Down.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportTerrCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#0F4C81] hover:text-[#0F4C81] dark:hover:text-sky-400 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar CSV
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3 font-semibold">#</th>
                <th className="py-2.5 px-3 font-semibold">{TERR_LABELS[terrLevel]}</th>
                <th className="py-2.5 px-3 font-semibold">Ámbito</th>
                <th className="py-2.5 px-3 font-semibold text-right">Siniestros</th>
                <th className="py-2.5 px-3 font-semibold text-right">Fallecidos</th>
                <th className="py-2.5 px-3 font-semibold text-right">Lesionados</th>
                <th className="py-2.5 px-3 font-semibold text-right">Letalidad</th>
                <th className="py-2.5 px-3 font-semibold text-right">% Part.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {terrRows.map((r, i) => {
                const pct = (Number(r.fallecidos) / terrTotalFall) * 100;
                const clickable = terrLevel !== 'distrito';
                return (
                  <tr
                    key={`${r.padre}-${r.nombre}`}
                    onClick={() => clickable && handleTerrItemDrill(r)}
                    className={`transition-colors ${
                      clickable
                        ? 'cursor-pointer hover:bg-[#0F4C81]/[0.05] dark:hover:bg-sky-500/10'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <td className="py-2 px-3 font-mono text-slate-400">{i + 1}</td>
                    <td className="py-2 px-3 font-semibold text-slate-900 dark:text-slate-100">
                      {r.nombre}
                    </td>
                    <td className="py-2 px-3 text-slate-500 dark:text-slate-400">{r.padre}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {formatInt(r.siniestros)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-[#C81E1E] dark:text-red-400">
                      {formatInt(r.fallecidos)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {formatInt(r.lesionados)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {formatDec(r.letalidad, 2)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {formatPct(pct)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
