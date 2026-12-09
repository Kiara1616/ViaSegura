import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Database,
  Download,
  FileCheck2,
  Play,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { runQuery, validateReadOnlySql } from '../db/duckdb';
import type { MetadataJson } from '../types';
import { exportRowsToCsv, formatBytes, formatDec, formatInt } from '../utils/format';

interface SqlPreset {
  id: string;
  tag: string;
  title: string;
  description: string;
  sql: string;
}

const SQL_PRESETS: SqlPreset[] = [
  {
    id: 'slice',
    tag: 'SLICE',
    title: 'Zona Rural por Año (2021–2024)',
    description: 'Corte (Slice) sobre una sola dimensión: Zona = RURAL en periodo consolidado.',
    sql: `SELECT
  dt.anio,
  COUNT(*) AS siniestros,
  SUM(fs.fallecidos) AS fallecidos,
  SUM(fs.lesionados) AS lesionados,
  ROUND(CAST(SUM(fs.fallecidos) AS DOUBLE) / COUNT(*), 3) AS letalidad
FROM fact_siniestros fs
JOIN dim_tiempo dt ON fs.fecha_key = dt.fecha_key
JOIN dim_via dv ON fs.via_key = dv.via_key
WHERE fs.es_preliminar = FALSE
  AND dv.zona = 'RURAL'
GROUP BY dt.anio
ORDER BY dt.anio;`,
  },
  {
    id: 'dice',
    tag: 'DICE',
    title: 'Atropellos Nocturnos · Lima vs Norte',
    description: 'Subcubo (Dice) filtrando 3 dimensiones simultáneas: Grupo, Periodo nocturno y Macroregiones.',
    sql: `SELECT
  dter.macroregion,
  dter.departamento,
  dh.franja_horaria,
  COUNT(*) AS siniestros,
  SUM(fs.fallecidos) AS fallecidos
FROM fact_siniestros fs
JOIN dim_territorio dter ON fs.territorio_key = dter.territorio_key
JOIN dim_tipo_siniestro dts ON fs.tipo_siniestro_key = dts.tipo_siniestro_key
JOIN dim_hora dh ON fs.hora_key = dh.hora_key
WHERE fs.es_preliminar = FALSE
  AND dts.grupo_siniestro = 'Atropello'
  AND dh.periodo_dia = 'Nocturno'
  AND dter.macroregion IN ('Lima y Callao', 'Norte')
GROUP BY 1, 2, 3
ORDER BY fallecidos DESC;`,
  },
  {
    id: 'rollup',
    tag: 'ROLLUP',
    title: 'Jerarquía Territorial con Subtotales',
    description: 'Agregación jerárquica SQL ROLLUP (Macroregión → Departamento → Total Nacional).',
    sql: `SELECT
  COALESCE(dter.macroregion, '══ TOTAL NACIONAL ══') AS macroregion,
  COALESCE(dter.departamento, '── Subtotal Macroregión ──') AS departamento,
  COUNT(*) AS siniestros,
  SUM(fs.fallecidos) AS fallecidos,
  ROUND(CAST(SUM(fs.fallecidos) AS DOUBLE) / COUNT(*), 2) AS letalidad
FROM fact_siniestros fs
JOIN dim_territorio dter ON fs.territorio_key = dter.territorio_key
WHERE fs.es_preliminar = FALSE
GROUP BY ROLLUP(dter.macroregion, dter.departamento)
ORDER BY GROUPING(dter.macroregion), dter.macroregion, GROUPING(dter.departamento), fallecidos DESC;`,
  },
  {
    id: 'cube',
    tag: 'CUBE',
    title: 'Cubo Año × Zona × Grupo',
    description: 'Todas las combinaciones marginales y totales mediante GROUP BY CUBE.',
    sql: `SELECT
  COALESCE(CAST(dt.anio AS VARCHAR), 'TODOS') AS anio,
  COALESCE(dv.zona, 'TODAS') AS zona,
  COALESCE(dts.grupo_siniestro, 'TODOS') AS grupo,
  COUNT(*) AS siniestros,
  SUM(fs.fallecidos) AS fallecidos
FROM fact_siniestros fs
JOIN dim_tiempo dt ON fs.fecha_key = dt.fecha_key
JOIN dim_via dv ON fs.via_key = dv.via_key
JOIN dim_tipo_siniestro dts ON fs.tipo_siniestro_key = dts.tipo_siniestro_key
WHERE fs.es_preliminar = FALSE
  AND dv.zona IN ('URBANA', 'RURAL')
GROUP BY CUBE(dt.anio, dv.zona, dts.grupo_siniestro)
ORDER BY GROUPING(dt.anio, dv.zona, dts.grupo_siniestro), fallecidos DESC
LIMIT 60;`,
  },
  {
    id: 'grouping_sets',
    tag: 'GROUPING SETS',
    title: 'Factor Principal + Red Vial',
    description: 'Múltiples niveles de agregación independientes en un único escaneo columnar.',
    sql: `SELECT
  CASE
    WHEN GROUPING(dc.factor_principal) = 0 AND GROUPING(dv.red_vial) = 1 THEN 'Por Factor Principal'
    WHEN GROUPING(dc.factor_principal) = 1 AND GROUPING(dv.red_vial) = 0 THEN 'Por Red Vial'
    ELSE 'Total General'
  END AS nivel_agregacion,
  COALESCE(dc.factor_principal, '—') AS factor_principal,
  COALESCE(dv.red_vial, '—') AS red_vial,
  COUNT(*) AS siniestros,
  SUM(fs.fallecidos) AS fallecidos
FROM fact_siniestros fs
JOIN dim_causa dc ON fs.causa_key = dc.causa_key
JOIN dim_via dv ON fs.via_key = dv.via_key
WHERE fs.es_preliminar = FALSE
GROUP BY GROUPING SETS ((dc.factor_principal), (dv.red_vial), ())
ORDER BY nivel_agregacion, fallecidos DESC;`,
  },
  {
    id: 'pivot',
    tag: 'PIVOT',
    title: 'Matriz Nativa DuckDB (Macroregión × Año)',
    description: 'Operador PIVOT nativo de DuckDB sobre el esquema estrella (2021–2024).',
    sql: `PIVOT (
  SELECT dter.macroregion, dt.anio, fs.fallecidos
  FROM fact_siniestros fs
  JOIN dim_territorio dter ON fs.territorio_key = dter.territorio_key
  JOIN dim_tiempo dt ON fs.fecha_key = dt.fecha_key
  WHERE fs.es_preliminar = FALSE
)
ON anio
USING SUM(fallecidos)
GROUP BY macroregion
ORDER BY macroregion;`,
  },
  {
    id: 'pareto',
    tag: 'PARETO 80/20',
    title: 'Concentración Departamental (Window SQL)',
    description: 'Funciones de ventana SUM() OVER para identificar los departamentos que concentran el 80% de fallecidos.',
    sql: `WITH dep AS (
  SELECT
    dter.departamento,
    dter.macroregion,
    COUNT(*) AS siniestros,
    SUM(fs.fallecidos) AS fallecidos
  FROM fact_siniestros fs
  JOIN dim_territorio dter ON fs.territorio_key = dter.territorio_key
  WHERE fs.es_preliminar = FALSE
  GROUP BY 1, 2
)
SELECT
  ROW_NUMBER() OVER (ORDER BY fallecidos DESC) AS ranking,
  departamento,
  macroregion,
  siniestros,
  fallecidos,
  ROUND(100.0 * fallecidos / SUM(fallecidos) OVER (), 2) AS pct_nacional,
  ROUND(100.0 * SUM(fallecidos) OVER (ORDER BY fallecidos DESC) / SUM(fallecidos) OVER (), 2) AS pct_acumulado
FROM dep
ORDER BY fallecidos DESC;`,
  },
  {
    id: 'antifantrap',
    tag: 'ANTI FAN-TRAP',
    title: 'Demo: JOIN Ingenuo vs Constelación',
    description: 'Evidencia cuantitativa de por qué unir fact_siniestros con fact_vehiculos infla artificialmente los fallecidos.',
    sql: `SELECT
  '1. Consulta correcta (fact_siniestros)' AS metodo,
  COUNT(*) AS filas_evaluadas,
  SUM(fallecidos) AS fallecidos_calculados,
  0 AS sobreestimacion
FROM fact_siniestros
WHERE es_preliminar = FALSE

UNION ALL

SELECT
  '2. JOIN ingenuo (fact_siniestros × fact_vehiculos) — FAN-TRAP!' AS metodo,
  COUNT(*) AS filas_evaluadas,
  SUM(fs.fallecidos) AS fallecidos_calculados,
  SUM(fs.fallecidos) - (SELECT SUM(fallecidos) FROM fact_siniestros WHERE es_preliminar = FALSE) AS sobreestimacion
FROM fact_siniestros fs
JOIN fact_vehiculos fv ON fs.codigo_siniestro = fv.codigo_siniestro
WHERE fs.es_preliminar = FALSE;`,
  },
  {
    id: 'victims',
    tag: 'CONSTELACIÓN',
    title: 'Víctimas por Rol y Grupo Etario',
    description: 'Consulta directa sobre fact_personas conciliada al 100% con fact_siniestros.',
    sql: `SELECT
  dpp.tipo_persona,
  dpp.grupo_etario,
  COUNT(*) AS personas_involucradas,
  SUM(fp.es_fallecido) AS fallecidos,
  SUM(fp.es_lesionado) AS lesionados,
  ROUND(100.0 * SUM(fp.es_fallecido) / COUNT(*), 1) AS tasa_letalidad_pct
FROM fact_personas fp
JOIN dim_persona_perfil dpp ON fp.persona_perfil_key = dpp.persona_perfil_key
WHERE fp.es_preliminar = FALSE
GROUP BY 1, 2
HAVING SUM(fp.es_fallecido) > 0
ORDER BY fallecidos DESC
LIMIT 25;`,
  },
];

interface SqlAuditTabProps {
  metadata: MetadataJson | null;
}

const PAGE_SIZE = 50;

export function SqlAuditTab({ metadata }: SqlAuditTabProps) {
  const [activePresetId, setActivePresetId] = useState<string>(SQL_PRESETS[0].id);
  const [sqlText, setSqlText] = useState<string>(SQL_PRESETS[0].sql);
  const [columns, setColumns] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [page, setPage] = useState(0);
  const [copied, setCopied] = useState(false);

  const executeSql = async (queryStr: string) => {
    const check = validateReadOnlySql(queryStr);
    if (!check.valid) {
      setErrorMsg(check.reason ?? 'Consulta no válida.');
      return;
    }

    setRunning(true);
    setErrorMsg(null);
    setPage(0);

    try {
      const res = await runQuery<Record<string, unknown>>(queryStr);
      setColumns(res.columns);
      setRows(res.rows);
      setElapsedMs(res.elapsedMs);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      setColumns([]);
      setRows([]);
      setElapsedMs(null);
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    void executeSql(SQL_PRESETS[0].sql);
  }, []);

  const handleSelectPreset = (preset: SqlPreset) => {
    setActivePresetId(preset.id);
    setSqlText(preset.sql);
    void executeSql(preset.sql);
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(sqlText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleExportCsv = () => {
    if (!columns.length || !rows.length) return;
    const matrix = rows.map((r) =>
      columns.map((c) => {
        const v = r[c];
        return v === null || v === undefined ? '' : (v as string | number | boolean);
      })
    );
    exportRowsToCsv(`viasegura_sql_${activePresetId}.csv`, columns, matrix);
  };

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const pagedRows = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  return (
    <div className="space-y-6">
      {/* Live SQL OLAP Console */}
      <section className="editorial-card p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-[#0F4C81] dark:text-sky-400" />
              <h2 className="editorial-section-title">
                Consola SQL OLAP en Vivo · DuckDB-WASM (100% Cliente)
              </h2>
            </div>
            <p className="editorial-caption mt-0.5">
              Ejecuta SQL analítico real sobre las 11 tablas Parquet cargadas en memoria del navegador. Presiona{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[10px]">
                Ctrl+Enter
              </kbd>{' '}
              para ejecutar.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopySql}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-slate-400 transition-colors"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copiado' : 'Copiar SQL'}
            </button>
            <button
              type="button"
              disabled={rows.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#0F4C81] disabled:opacity-40 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar CSV
            </button>
            <button
              type="button"
              disabled={running}
              onClick={() => void executeSql(sqlText)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-bold hover:bg-[#0c3e6b] dark:hover:bg-sky-500 disabled:opacity-50 transition-colors shadow-sm"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {running ? 'Ejecutando…' : 'Ejecutar SQL'}
            </button>
          </div>
        </div>

        {/* Preset Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 mb-4">
          {SQL_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset)}
                className={`text-left p-2.5 rounded-lg border transition-all ${
                  active
                    ? 'border-[#0F4C81] dark:border-sky-500 bg-[#0F4C81]/[0.06] dark:bg-sky-500/15 shadow-sm'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                      preset.id === 'antifantrap'
                        ? 'bg-red-100 dark:bg-red-950/60 text-[#C81E1E] dark:text-red-300'
                        : active
                        ? 'bg-[#0F4C81] dark:bg-sky-500 text-white'
                        : 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {preset.tag}
                  </span>
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                    {preset.title}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-1">
                  {preset.description}
                </p>
              </button>
            );
          })}
        </div>

        {/* Editor */}
        <div className="rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700 bg-slate-950">
          <div className="flex items-center justify-between px-3.5 py-1.5 bg-slate-900 border-b border-slate-800 text-[11px] font-mono text-slate-400">
            <span>duckdb-wasm://viasegura (solo lectura)</span>
            <span>
              Vistas: fact_siniestros · fact_vehiculos · fact_personas · dim_* (8)
            </span>
          </div>
          <textarea
            value={sqlText}
            onChange={(e) => setSqlText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                void executeSql(sqlText);
              }
            }}
            rows={10}
            spellCheck={false}
            aria-label="Editor de consultas SQL OLAP"
            className="w-full p-3.5 bg-slate-950 text-sky-100 font-mono text-xs leading-relaxed focus:outline-none resize-y"
          />
        </div>

        {/* Error banner */}
        {errorMsg && (
          <div className="mt-3 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-200 flex items-start gap-2 font-mono">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#C81E1E]" />
            <span className="whitespace-pre-wrap">{errorMsg}</span>
          </div>
        )}

        {/* Results Status & Paginated Table */}
        {!errorMsg && columns.length > 0 && (
          <div className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-xs">
              <div className="flex items-center gap-2 font-mono text-slate-600 dark:text-slate-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>
                  <strong>{formatInt(rows.length)}</strong> filas devueltas ·{' '}
                  <strong>{columns.length}</strong> columnas
                </span>
                {elapsedMs !== null && (
                  <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-semibold">
                    {elapsedMs.toFixed(1)} ms
                  </span>
                )}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center gap-1.5 font-mono text-[11px]">
                  <button
                    type="button"
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                    aria-label="Página anterior"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-slate-600 dark:text-slate-300">
                    Página {page + 1} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages - 1}
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                    className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                    aria-label="Página siguiente"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                    {columns.map((col) => (
                      <th
                        key={col}
                        className="py-2 px-3 text-left font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {pagedRows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      {columns.map((col) => {
                        const val = row[col];
                        const isNum = typeof val === 'number';
                        return (
                          <td
                            key={col}
                            className={`py-1.5 px-3 whitespace-nowrap ${
                              isNum
                                ? 'font-mono tabular-nums text-right text-slate-900 dark:text-slate-100'
                                : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {val === null || val === undefined
                              ? 'NULL'
                              : isNum
                              ? Number.isInteger(val)
                                ? formatInt(val)
                                : formatDec(val, 2)
                              : String(val)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Dataset Transparency & Audit Panel (from metadata.json) */}
      {metadata && (
        <section className="space-y-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#0F4C81] dark:text-sky-400" />
            <h2 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
              Transparencia, Linaje y Auditoría de Calidad del Dataset
            </h2>
          </div>

          {/* Provenance & Quality Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="editorial-card p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Fuente Oficial y Corte
              </div>
              <p className="text-sm font-bold text-slate-900 dark:text-white mt-1.5">
                {metadata.fuente}
              </p>
              <dl className="mt-3 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <dt className="text-slate-500">Periodo consolidado:</dt>
                  <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {metadata.periodo_consolidado}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Año preliminar (opcional):</dt>
                  <dd className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                    {metadata.anio_preliminar}* (excluido por defecto)
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">ETL generado (UTC):</dt>
                  <dd className="font-mono text-slate-700 dark:text-slate-300">
                    {metadata.generado_utc}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Peso total Parquet:</dt>
                  <dd className="font-mono font-bold text-[#0F4C81] dark:text-sky-400">
                    {metadata.tamano_total_parquet_kb} KB (11 tablas)
                  </dd>
                </div>
              </dl>
            </div>

            <div className="editorial-card p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Conciliación Multi-Hecho
              </div>
              <dl className="mt-2.5 space-y-2 text-xs">
                <div className="flex justify-between items-center">
                  <dt className="text-slate-500">Fallecidos (siniestros vs personas):</dt>
                  <dd className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {formatInt(metadata.calidad_datos.conciliacion_fuente.fallecidos_siniestros)} ={' '}
                    {formatInt(metadata.calidad_datos.conciliacion_fuente.fallecidos_personas)} (Δ 0)
                  </dd>
                </div>
                <div className="flex justify-between items-center">
                  <dt className="text-slate-500">Lesionados (cabecera vs nominal):</dt>
                  <dd className="font-mono text-amber-700 dark:text-amber-400">
                    {formatInt(metadata.calidad_datos.conciliacion_fuente.lesionados_siniestros)} vs{' '}
                    {formatInt(metadata.calidad_datos.conciliacion_fuente.lesionados_personas)} (Δ{' '}
                    {metadata.calidad_datos.conciliacion_fuente.diferencia_lesionados})
                  </dd>
                </div>
                <div className="flex justify-between items-center">
                  <dt className="text-slate-500">Cobertura GPS válida (Perú):</dt>
                  <dd className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {formatInt(metadata.calidad_datos.coordenadas.coordenadas_validas)} /{' '}
                    {formatInt(metadata.calidad_datos.coordenadas.total_siniestros)} (
                    {metadata.calidad_datos.coordenadas.cobertura_pct}%)
                  </dd>
                </div>
                <div className="flex justify-between items-center">
                  <dt className="text-slate-500">PK duplicada resuelta (personas):</dt>
                  <dd className="font-mono text-slate-800 dark:text-slate-200">
                    {metadata.calidad_datos.duplicados_resueltos.personas} caso desambiguado
                  </dd>
                </div>
              </dl>
            </div>

            <div className="editorial-card p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Hallazgos y Límites Metodológicos
              </div>
              <ul className="mt-2 space-y-1.5 text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed list-disc pl-4">
                <li>
                  <strong>Cobertura:</strong> Solo incluye siniestros con al menos un fallecido (no siniestros únicamente con daños materiales o heridos).
                </li>
                <li>
                  <strong>Nota lesionados:</strong> {metadata.calidad_datos.conciliacion_fuente.nota_lesionados}
                </li>
                <li>
                  <strong>Desambiguación PK:</strong> El código duplicado{' '}
                  <code className="font-mono text-[10.5px]">P-2023-04-103-1-2</code> fue preservado con sufijo{' '}
                  <code className="font-mono text-[10.5px]">#2</code> para garantizar unicidad sin perder un peatón fallecido.
                </li>
                <li>
                  <strong>Coordenadas:</strong> Se normalizó {metadata.calidad_datos.coordenadas.normalizadas_simbolo_grado} coordenada con símbolo de grado (°) dentro del bounding box de Perú.
                </li>
              </ul>
            </div>
          </div>

          {/* Parquet Inventory + SHA-256 Checksums */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <div className="editorial-card p-5">
              <div className="flex items-center gap-2 mb-3">
                <Database className="w-4 h-4 text-[#0F4C81] dark:text-sky-400" />
                <h3 className="editorial-section-title">Inventario del Esquema Constelación (Parquet)</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                      <th className="py-2 px-2 text-left">Tabla</th>
                      <th className="py-2 px-2 text-left">Rol</th>
                      <th className="py-2 px-2 text-right">Filas</th>
                      <th className="py-2 px-2 text-right">Tamaño</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {Object.entries(metadata.tablas_parquet).map(([name, info]) => {
                      const isFact = name.startsWith('fact_');
                      return (
                        <tr key={name}>
                          <td className="py-1.5 px-2 font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {name}
                          </td>
                          <td className="py-1.5 px-2">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                isFact
                                  ? 'bg-[#C81E1E]/10 text-[#C81E1E] dark:text-red-400'
                                  : 'bg-[#0F4C81]/10 text-[#0F4C81] dark:text-sky-400'
                              }`}
                            >
                              {isFact ? 'Hecho' : 'Dimensión'}
                            </span>
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                            {formatInt(info.filas)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-500">
                            {info.tamano_kb.toFixed(2)} KB
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="editorial-card p-5">
              <div className="flex items-center gap-2 mb-3">
                <FileCheck2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <h3 className="editorial-section-title">Integridad Criptográfica de Fuentes (SHA-256)</h3>
              </div>
              <div className="space-y-2.5">
                {Object.entries(metadata.archivos_fuente).map(([filename, meta]) => (
                  <div
                    key={filename}
                    className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                        {filename}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {meta.filas_raw !== undefined
                          ? `${formatInt(meta.filas_raw)} filas · ${meta.columnas} cols`
                          : `${meta.departamentos} departamentos`}{' '}
                        · {formatBytes(meta.tamano_bytes)}
                      </span>
                    </div>
                    <div className="mt-1.5 font-mono text-[10px] text-slate-500 dark:text-slate-400 break-all">
                      SHA-256: {meta.sha256}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
