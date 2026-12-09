import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Code2, Download, Grid, Info, Table as TableIcon } from 'lucide-react';
import { runQuery } from '../db/duckdb';
import { buildSiniestrosWhere } from '../db/filters';
import type { OlapFilters } from '../types';
import { exportRowsToCsv, formatDec, formatInt } from '../utils/format';

type RowDimKey =
  | 'macroregion'
  | 'departamento'
  | 'grupo_siniestro'
  | 'clase_siniestro'
  | 'zona'
  | 'tipo_via'
  | 'red_vial'
  | 'factor_principal'
  | 'categoria_vehiculo'
  | 'franja_horaria';

type ColDimKey =
  | 'anio'
  | 'trimestre'
  | 'zona'
  | 'grupo_siniestro'
  | 'franja_horaria'
  | 'macroregion';

type PivotMetric = 'fallecidos' | 'siniestros' | 'lesionados' | 'letalidad';

interface DimMeta {
  label: string;
  expr: string;
  orderExpr?: string;
}

const ROW_DIMS: Record<RowDimKey, DimMeta> = {
  macroregion: { label: 'Macroregión', expr: 'dter.macroregion' },
  departamento: { label: 'Departamento', expr: 'dter.departamento' },
  grupo_siniestro: { label: 'Grupo de Siniestro', expr: 'dts.grupo_siniestro' },
  clase_siniestro: { label: 'Clase de Siniestro', expr: 'dts.clase_siniestro' },
  zona: { label: 'Zona (Urbana / Rural)', expr: 'dv.zona' },
  tipo_via: { label: 'Tipo de Vía', expr: 'dv.tipo_via' },
  red_vial: { label: 'Red Vial', expr: 'dv.red_vial' },
  factor_principal: { label: 'Factor Principal', expr: 'dc.factor_principal' },
  categoria_vehiculo: {
    label: 'Categoría Vehículo (principal)',
    expr: 'dveh_p.categoria_vehiculo',
  },
  franja_horaria: { label: 'Franja Horaria', expr: 'dh.franja_horaria' },
};

const COL_DIMS: Record<ColDimKey, DimMeta> = {
  anio: { label: 'Año', expr: 'CAST(dt.anio AS VARCHAR)' },
  trimestre: { label: 'Trimestre', expr: 'dt.trimestre_label' },
  zona: { label: 'Zona', expr: 'dv.zona' },
  grupo_siniestro: { label: 'Grupo de Siniestro', expr: 'dts.grupo_siniestro' },
  franja_horaria: { label: 'Franja Horaria', expr: 'dh.franja_horaria' },
  macroregion: { label: 'Macroregión', expr: 'dter.macroregion' },
};

const METRIC_LABELS: Record<PivotMetric, string> = {
  fallecidos: 'Personas Fallecidas',
  siniestros: 'Siniestros Fatales',
  lesionados: 'Personas Lesionadas',
  letalidad: 'Letalidad (Fall./Sin.)',
};

interface CubeRow {
  row_val: string | null;
  col_val: string | null;
  is_row_total: number;
  is_col_total: number;
  metric_val: number;
}

interface PivotTabProps {
  filters: OlapFilters;
  isDark: boolean;
}

export function PivotTab({ filters, isDark }: PivotTabProps) {
  const [rowDim, setRowDim] = useState<RowDimKey>('macroregion');
  const [colDim, setColDim] = useState<ColDimKey>('anio');
  const [metric, setMetric] = useState<PivotMetric>('fallecidos');
  const [heatmapOn, setHeatmapOn] = useState(true);
  const [showSql, setShowSql] = useState(false);

  const [cubeRows, setCubeRows] = useState<CubeRow[]>([]);
  const [generatedSql, setGeneratedSql] = useState('');
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const effectiveColDim: ColDimKey =
    (rowDim as string) === (colDim as string)
      ? colDim === 'anio'
        ? 'zona'
        : 'anio'
      : colDim;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    const whereSql = buildSiniestrosWhere(filters);
    const rExpr = ROW_DIMS[rowDim].expr;
    const cExpr = COL_DIMS[effectiveColDim].expr;

    let metricExpr = 'SUM(fs.fallecidos)';
    if (metric === 'siniestros') metricExpr = 'COUNT(*)';
    else if (metric === 'lesionados') metricExpr = 'SUM(fs.lesionados)';
    else if (metric === 'letalidad')
      metricExpr = 'ROUND(CAST(SUM(fs.fallecidos) AS DOUBLE) / NULLIF(COUNT(*), 0), 2)';

    const sql = `SELECT
  ${rExpr} AS row_val,
  ${cExpr} AS col_val,
  GROUPING(${rExpr}) AS is_row_total,
  GROUPING(${cExpr}) AS is_col_total,
  ${metricExpr} AS metric_val
FROM fact_siniestros fs
JOIN dim_tiempo dt ON fs.fecha_key = dt.fecha_key
JOIN dim_hora dh ON fs.hora_key = dh.hora_key
JOIN dim_territorio dter ON fs.territorio_key = dter.territorio_key
JOIN dim_tipo_siniestro dts ON fs.tipo_siniestro_key = dts.tipo_siniestro_key
JOIN dim_via dv ON fs.via_key = dv.via_key
JOIN dim_causa dc ON fs.causa_key = dc.causa_key
JOIN dim_vehiculo dveh_p ON fs.vehiculo_principal_key = dveh_p.vehiculo_key
${whereSql}
GROUP BY CUBE(${rExpr}, ${cExpr})`;

    setGeneratedSql(sql);

    runQuery<CubeRow>(sql)
      .then((res) => {
        if (cancelled) return;
        setCubeRows(res.rows);
        setElapsedMs(res.elapsedMs);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [filters, rowDim, effectiveColDim, metric]);

  const pivotModel = useMemo(() => {
    const cellMap = new Map<string, number>();
    const rowTotals = new Map<string, number>();
    const colTotals = new Map<string, number>();
    let grandTotal = 0;

    const rowKeysSet = new Set<string>();
    const colKeysSet = new Set<string>();

    for (const r of cubeRows) {
      const val = Number(r.metric_val ?? 0);
      const isRowT = Number(r.is_row_total) === 1;
      const isColT = Number(r.is_col_total) === 1;

      if (isRowT && isColT) {
        grandTotal = val;
      } else if (!isRowT && isColT) {
        const rk = String(r.row_val ?? 'Sin dato');
        rowTotals.set(rk, val);
        rowKeysSet.add(rk);
      } else if (isRowT && !isColT) {
        const ck = String(r.col_val ?? 'Sin dato');
        colTotals.set(ck, val);
        colKeysSet.add(ck);
      } else {
        const rk = String(r.row_val ?? 'Sin dato');
        const ck = String(r.col_val ?? 'Sin dato');
        cellMap.set(`${rk}|||${ck}`, val);
        rowKeysSet.add(rk);
        colKeysSet.add(ck);
      }
    }

    // Sort rows descending by row subtotal
    const rowKeys = Array.from(rowKeysSet).sort(
      (a, b) => (rowTotals.get(b) ?? 0) - (rowTotals.get(a) ?? 0)
    );

    // Sort columns naturally for time dimensions, else descending by col total
    const colKeys = Array.from(colKeysSet).sort((a, b) => {
      if (effectiveColDim === 'anio' || effectiveColDim === 'trimestre' || effectiveColDim === 'franja_horaria') {
        return a.localeCompare(b, 'es');
      }
      return (colTotals.get(b) ?? 0) - (colTotals.get(a) ?? 0);
    });

    let maxCell = 0;
    let minCell = Infinity;
    cellMap.forEach((v) => {
      if (v > maxCell) maxCell = v;
      if (v < minCell) minCell = v;
    });
    if (!Number.isFinite(minCell)) minCell = 0;

    return { rowKeys, colKeys, cellMap, rowTotals, colTotals, grandTotal, maxCell, minCell };
  }, [cubeRows, effectiveColDim]);

  const formatMetric = (v: number | undefined) => {
    if (v === undefined) return '—';
    return metric === 'letalidad' ? formatDec(v, 2) : formatInt(v);
  };

  const getCellBg = (val: number | undefined): React.CSSProperties | undefined => {
    if (!heatmapOn || val === undefined || pivotModel.maxCell <= 0) return undefined;
    const range = pivotModel.maxCell - (metric === 'letalidad' ? pivotModel.minCell : 0);
    const ratio =
      range > 0
        ? Math.max(0, Math.min(1, (val - (metric === 'letalidad' ? pivotModel.minCell : 0)) / range))
        : 0;
    if (ratio === 0) return undefined;
    const alpha = (0.07 + ratio * 0.42).toFixed(3);
    if (metric === 'fallecidos' || metric === 'letalidad') {
      return {
        backgroundColor: isDark ? `rgba(239, 68, 68, ${alpha})` : `rgba(200, 30, 30, ${alpha})`,
      };
    }
    return {
      backgroundColor: isDark ? `rgba(56, 189, 248, ${alpha})` : `rgba(15, 76, 129, ${alpha})`,
    };
  };

  const handleExportCsv = () => {
    const headers = [
      ROW_DIMS[rowDim].label,
      ...pivotModel.colKeys,
      metric === 'letalidad' ? 'Total (Letalidad)' : 'Total Fila',
    ];
    const rows: Array<Array<string | number>> = pivotModel.rowKeys.map((rk) => [
      rk,
      ...pivotModel.colKeys.map((ck) => pivotModel.cellMap.get(`${rk}|||${ck}`) ?? 0),
      pivotModel.rowTotals.get(rk) ?? 0,
    ]);
    rows.push([
      'GRAN TOTAL',
      ...pivotModel.colKeys.map((ck) => pivotModel.colTotals.get(ck) ?? 0),
      pivotModel.grandTotal,
    ]);
    exportRowsToCsv(`viasegura_pivot_${rowDim}_x_${effectiveColDim}_${metric}.csv`, headers, rows);
  };

  const canSwap = (rowDim as string) in COL_DIMS && (effectiveColDim as string) in ROW_DIMS;

  const handleSwap = () => {
    if (!canSwap) return;
    const prevRow = rowDim;
    const prevCol = effectiveColDim;
    setRowDim(prevCol as RowDimKey);
    setColDim(prevRow as ColDimKey);
  };

  return (
    <div className="space-y-4">
      {/* Builder Toolbar */}
      <div className="editorial-card p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <TableIcon className="w-4 h-4 text-[#0F4C81] dark:text-sky-400" />
              <h2 className="editorial-section-title">
                Cubo Pivot OLAP Multidimensional (DuckDB <code className="font-mono text-xs">GROUP BY CUBE</code>)
              </h2>
            </div>
            <p className="editorial-caption mt-0.5">
              Cruza cualquier par de dimensiones en vivo con subtotales por fila, totales por columna y Gran Total calculados directamente en SQL.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setHeatmapOn((h) => !h)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                heatmapOn
                  ? 'border-[#0F4C81]/50 bg-[#0F4C81]/10 text-[#0F4C81] dark:border-sky-500/50 dark:bg-sky-500/15 dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Grid className="w-3.5 h-3.5" />
              Mapa de calor: {heatmapOn ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() => setShowSql((s) => !s)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#0F4C81] transition-colors"
            >
              <Code2 className="w-3.5 h-3.5" />
              {showSql ? 'Ocultar SQL' : 'Ver SQL'}
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-semibold hover:bg-[#0c3e6b] dark:hover:bg-sky-500 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar CSV
            </button>
          </div>
        </div>

        {/* Dimension & Metric Selectors */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Dimensión de Filas
            </label>
            <select
              value={rowDim}
              onChange={(e) => setRowDim(e.target.value as RowDimKey)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0F4C81]"
            >
              {Object.entries(ROW_DIMS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-1 flex justify-center">
            <button
              type="button"
              disabled={!canSwap}
              onClick={handleSwap}
              title={canSwap ? 'Intercambiar filas y columnas' : 'La dimensión de filas seleccionada no es intercambiable'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-[#0F4C81] hover:text-[#0F4C81] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ArrowLeftRight className="w-4 h-4" />
            </button>
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Dimensión de Columnas
            </label>
            <select
              value={effectiveColDim}
              onChange={(e) => setColDim(e.target.value as ColDimKey)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0F4C81]"
            >
              {Object.entries(COL_DIMS).map(([k, v]) => (
                <option key={k} value={k} disabled={k === rowDim}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Métrica Agregada
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
              {(['fallecidos', 'siniestros', 'lesionados', 'letalidad'] as PivotMetric[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMetric(m)}
                  className={`px-2 py-1.5 rounded-md text-[11px] font-semibold transition-colors ${
                    metric === m
                      ? m === 'fallecidos' || m === 'letalidad'
                        ? 'bg-[#C81E1E] text-white'
                        : 'bg-[#0F4C81] dark:bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {m === 'fallecidos'
                    ? 'Fallecidos'
                    : m === 'siniestros'
                    ? 'Siniestros'
                    : m === 'lesionados'
                    ? 'Lesionados'
                    : 'Letalidad'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {rowDim === 'categoria_vehiculo' && (
          <div className="mt-3 flex items-center gap-2 px-3 py-2 rounded-lg bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60 text-xs text-sky-900 dark:text-sky-200">
            <Info className="w-4 h-4 shrink-0 text-[#0F4C81] dark:text-sky-400" />
            <span>
              Se utiliza <code className="font-mono font-semibold">vehiculo_principal_key</code> (relación 1:1 con{' '}
              <code className="font-mono">fact_siniestros</code>) para clasificar cada siniestro sin duplicar fallecidos. Para el conteo total de unidades involucradas, consulta la pestaña <strong>Flota &amp; Víctimas</strong>.
            </span>
          </div>
        )}

        {showSql && (
          <pre className="mt-3 p-3.5 rounded-lg bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto border border-slate-800 leading-relaxed">
            {generatedSql}
          </pre>
        )}
      </div>

      {/* Pivot Matrix Table */}
      <div className="editorial-card overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-900/50">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            {ROW_DIMS[rowDim].label} <span className="text-slate-400 mx-1">×</span>{' '}
            {COL_DIMS[effectiveColDim].label}
            <span className="text-slate-400 mx-2">·</span>
            <span className="text-[#0F4C81] dark:text-sky-400">{METRIC_LABELS[metric]}</span>
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {pivotModel.rowKeys.length} filas × {pivotModel.colKeys.length} columnas
            {elapsedMs !== null && ` · DuckDB: ${elapsedMs.toFixed(1)} ms`}
          </div>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <div className="py-16 text-center text-xs text-slate-500 font-mono">
              Calculando cubo OLAP en DuckDB-WASM…
            </div>
          ) : pivotModel.rowKeys.length === 0 ? (
            <div className="py-16 text-center text-xs text-slate-500">
              No hay registros para la combinación de filtros actual.
            </div>
          ) : (
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80">
                  <th className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-900 py-2.5 px-4 text-left text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 border-r border-slate-200 dark:border-slate-800 min-w-[200px]">
                    {ROW_DIMS[rowDim].label}
                  </th>
                  {pivotModel.colKeys.map((ck) => (
                    <th
                      key={ck}
                      className="py-2.5 px-3 text-right text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 whitespace-nowrap"
                    >
                      {ck}
                    </th>
                  ))}
                  <th className="py-2.5 px-4 text-right text-[11px] font-extrabold uppercase tracking-wider text-[#0F4C81] dark:text-sky-400 border-l border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-800/70 whitespace-nowrap">
                    {metric === 'letalidad' ? 'Global' : 'Total Fila'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {pivotModel.rowKeys.map((rk) => (
                  <tr key={rk} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="sticky left-0 z-10 bg-white dark:bg-[#111827] py-2 px-4 font-semibold text-slate-800 dark:text-slate-200 border-r border-slate-200 dark:border-slate-800">
                      {rk}
                    </td>
                    {pivotModel.colKeys.map((ck) => {
                      const val = pivotModel.cellMap.get(`${rk}|||${ck}`);
                      return (
                        <td
                          key={ck}
                          style={getCellBg(val)}
                          className="py-2 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-100 transition-colors"
                        >
                          {formatMetric(val)}
                        </td>
                      );
                    })}
                    <td className="py-2 px-4 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white border-l border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60">
                      {formatMetric(pivotModel.rowTotals.get(rk))}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 dark:border-slate-700 bg-slate-100/90 dark:bg-slate-800/90 font-bold">
                  <td className="sticky left-0 z-10 bg-slate-100 dark:bg-slate-800 py-2.5 px-4 text-[11px] uppercase tracking-wider text-slate-900 dark:text-white border-r border-slate-200 dark:border-slate-700">
                    {metric === 'letalidad' ? 'Letalidad Global' : 'Total Columna'}
                  </td>
                  {pivotModel.colKeys.map((ck) => (
                    <td
                      key={ck}
                      className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white"
                    >
                      {formatMetric(pivotModel.colTotals.get(ck))}
                    </td>
                  ))}
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-sm font-extrabold text-[#C81E1E] dark:text-red-400 border-l border-slate-300 dark:border-slate-700">
                    {formatMetric(pivotModel.grandTotal)}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
