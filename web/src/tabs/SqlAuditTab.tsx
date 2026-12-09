import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Code2,
  Copy,
  Database,
  Download,
  FileCheck2,
  Info,
  Play,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { runQuery, validateReadOnlySql } from '../db/duckdb';
import type { MetadataJson } from '../types';
import { exportRowsToCsv, formatBytes, formatDec, formatInt } from '../utils/format';

interface GuidedQuery {
  id: string;
  tag: string;
  question: string;
  summary: string;
  olapNote: string;
  sql: string;
}

const GUIDED_QUERIES: GuidedQuery[] = [
  {
    id: 'pareto',
    tag: 'Pareto 80/20',
    question: '¿Qué departamentos concentran el 80% de los fallecidos?',
    summary:
      'Ordena los 25 departamentos del Perú de mayor a menor letalidad acumulada y calcula el porcentaje acumulado para identificar dónde se concentra el 80% de las muertes viales (2021–2024).',
    olapNote: 'Funciones de ventana SQL (SUM() OVER) sobre el periodo consolidado.',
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
    id: 'pivot',
    tag: 'Pivot',
    question: '¿Cómo evolucionan los fallecidos por macroregión y año?',
    summary:
      'Cruza las cinco macroregiones del país frente a cada año consolidado (2021–2024) en una matriz directa para comparar tendencias regionales lado a lado.',
    olapNote: 'Operador PIVOT nativo de DuckDB.',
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
    id: 'slice',
    tag: 'Slice',
    question: '¿Qué ocurre en carreteras y zonas rurales por año?',
    summary:
      'Aísla únicamente los siniestros ocurridos en zona rural (2021–2024) y compara su volumen de siniestros, fallecidos, lesionados e índice de letalidad año tras año.',
    olapNote: 'Operación OLAP SLICE (corte sobre la dimensión Zona = RURAL).',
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
    tag: 'Dice',
    question: '¿Cómo se concentran los atropellos nocturnos en Lima vs Norte?',
    summary:
      'Recorta simultáneamente tres dimensiones (Atropellos + horario nocturno + macroregiones Lima y Callao vs Norte) para detectar focos de riesgo peatonal en horas de baja visibilidad.',
    olapNote: 'Operación OLAP DICE (subcubo multidimensional de 3 filtros combinados).',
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
    tag: 'Roll-Up',
    question: '¿Cuál es el desglose jerárquico con subtotales por territorio?',
    summary:
      'Presenta los siniestros y fallecidos por departamento junto con el subtotal automático de cada macroregión y el total nacional en una sola tabla jerárquica.',
    olapNote: 'Operación OLAP ROLLUP (Macroregión → Departamento → Total Nacional).',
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
    tag: 'Cube',
    question: '¿Qué combinaciones de zona y tipo de siniestro son más letales?',
    summary:
      'Calcula todas las combinaciones y totales marginales entre zona (urbana/rural) y tipo de siniestro, destacando qué escenarios producen más fallecidos por cada evento.',
    olapNote: 'Operación OLAP GROUP BY CUBE (combinaciones y márgenes automáticos).',
    sql: `SELECT
  COALESCE(dv.zona, 'TODAS LAS ZONAS') AS zona,
  COALESCE(dts.grupo_siniestro, 'TODOS LOS TIPOS') AS tipo_siniestro,
  COUNT(*) AS siniestros,
  SUM(fs.fallecidos) AS fallecidos,
  ROUND(CAST(SUM(fs.fallecidos) AS DOUBLE) / COUNT(*), 2) AS letalidad
FROM fact_siniestros fs
JOIN dim_via dv ON fs.via_key = dv.via_key
JOIN dim_tipo_siniestro dts ON fs.tipo_siniestro_key = dts.tipo_siniestro_key
WHERE fs.es_preliminar = FALSE
  AND dv.zona IN ('URBANA', 'RURAL')
GROUP BY CUBE(dv.zona, dts.grupo_siniestro)
ORDER BY GROUPING(dv.zona, dts.grupo_siniestro), letalidad DESC;`,
  },
  {
    id: 'victims',
    tag: 'Constelación',
    question: '¿Qué perfiles de víctimas (peatones, conductores, edades) sufren más?',
    summary:
      'Analiza el registro nominal de personas involucradas según su rol vial y grupo de edad, mostrando dónde se concentran tanto los fallecidos como la mayor tasa de letalidad.',
    olapNote: 'Consulta directa sobre fact_personas dentro del esquema constelación.',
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
  {
    id: 'antifantrap',
    tag: 'Anti Fan-Trap',
    question: '¿Por qué no debemos unir siniestros y vehículos directamente?',
    summary:
      'Demuestra en vivo que unir las tablas de siniestros y vehículos en un JOIN directo infla artificialmente los fallecidos en +4,047 casos porque repite el mismo siniestro por cada vehículo involucrado.',
    olapNote: 'Validación metodológica: esquema constelación vs JOIN ingenuo (fan-trap).',
    sql: `SELECT
  '1. Consulta correcta (tabla de siniestros)' AS metodo,
  COUNT(*) AS filas_evaluadas,
  SUM(fallecidos) AS fallecidos_calculados,
  0 AS sobreestimacion
FROM fact_siniestros
WHERE es_preliminar = FALSE

UNION ALL

SELECT
  '2. JOIN directo (siniestros × vehículos) — Error Fan-Trap' AS metodo,
  COUNT(*) AS filas_evaluadas,
  SUM(fs.fallecidos) AS fallecidos_calculados,
  SUM(fs.fallecidos) - (SELECT SUM(fallecidos) FROM fact_siniestros WHERE es_preliminar = FALSE) AS sobreestimacion
FROM fact_siniestros fs
JOIN fact_vehiculos fv ON fs.codigo_siniestro = fv.codigo_siniestro
WHERE fs.es_preliminar = FALSE;`,
  },
];

type SubSection = 'queries' | 'about';

interface SqlAuditTabProps {
  metadata: MetadataJson | null;
}

const PAGE_SIZE = 50;

export function SqlAuditTab({ metadata }: SqlAuditTabProps) {
  const [subSection, setSubSection] = useState<SubSection>('queries');
  const [selectedQuery, setSelectedQuery] = useState<GuidedQuery>(GUIDED_QUERIES[0]);
  const [sqlText, setSqlText] = useState<string>(GUIDED_QUERIES[0].sql);
  const [sqlOpen, setSqlOpen] = useState<boolean>(false);
  const [techOpen, setTechOpen] = useState<boolean>(false);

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
    void executeSql(GUIDED_QUERIES[0].sql);
  }, []);

  const handleSelectQuestion = (item: GuidedQuery) => {
    setSelectedQuery(item);
    setSqlText(item.sql);
    void executeSql(item.sql);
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
    exportRowsToCsv(`viasegura_${selectedQuery.id}.csv`, columns, matrix);
  };

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const pagedRows = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  return (
    <div className="space-y-5">
      {/* Segmented Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 p-1 bg-white dark:bg-[#111827] shadow-editorial">
          <button
            type="button"
            onClick={() => setSubSection('queries')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
              subSection === 'queries'
                ? 'bg-[#0F4C81] dark:bg-sky-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Search className="w-4 h-4" />
            Consultas Interactivas
          </button>
          <button
            type="button"
            onClick={() => setSubSection('about')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
              subSection === 'about'
                ? 'bg-[#0F4C81] dark:bg-sky-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            Sobre los Datos
          </button>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          {subSection === 'queries'
            ? 'Elige una pregunta para ver la tabla de resultados al instante o edita la consulta SQL.'
            : 'Origen oficial, cobertura temporal, límites de lectura y ficha técnica verificable.'}
        </p>
      </div>

      {/* SUB-SECTION 1: INTERACTIVE GUIDED QUERIES */}
      {subSection === 'queries' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Panel: Human-language Guided Questions */}
          <aside className="editorial-card p-3 lg:col-span-4 space-y-1.5">
            <div className="px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Preguntas guiadas ({GUIDED_QUERIES.length})
            </div>
            {GUIDED_QUERIES.map((item) => {
              const active = selectedQuery.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectQuestion(item)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border transition-all ${
                    active
                      ? 'border-[#0F4C81] dark:border-sky-500 bg-[#0F4C81]/[0.06] dark:bg-sky-500/15 shadow-sm'
                      : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`text-xs sm:text-[13px] leading-snug ${
                        active
                          ? 'font-bold text-[#0F4C81] dark:text-sky-300'
                          : 'font-medium text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {item.question}
                    </span>
                  </div>
                  <div className="mt-1.5">
                    <span
                      className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                        item.id === 'antifantrap'
                          ? 'bg-red-100/90 dark:bg-red-950/60 text-[#C81E1E] dark:text-red-300'
                          : active
                          ? 'bg-[#0F4C81] dark:bg-sky-500 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {item.tag}
                    </span>
                  </div>
                </button>
              );
            })}
          </aside>

          {/* Right Panel: Answer Table + Collapsible SQL Editor */}
          <div className="editorial-card p-5 lg:col-span-8 space-y-4">
            {/* Question Header & Summary */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                      selectedQuery.id === 'antifantrap'
                        ? 'bg-red-100 dark:bg-red-950/60 text-[#C81E1E] dark:text-red-300'
                        : 'bg-[#0F4C81]/10 dark:bg-sky-500/15 text-[#0F4C81] dark:text-sky-300'
                    }`}
                  >
                    {selectedQuery.tag}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {selectedQuery.olapNote}
                  </span>
                </div>
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                  {selectedQuery.question}
                </h2>
                <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  {selectedQuery.summary}
                </p>
              </div>
            </div>

            {/* Action Bar: Row Count, Latency, CSV Download, SQL Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                {running ? (
                  <span className="font-mono text-[#0F4C81] dark:text-sky-400">
                    Calculando resultados…
                  </span>
                ) : (
                  <>
                    <span>
                      <strong className="text-slate-800 dark:text-slate-100 font-mono">
                        {formatInt(rows.length)}
                      </strong>{' '}
                      {rows.length === 1 ? 'fila' : 'filas'}
                    </span>
                    {elapsedMs !== null && (
                      <span className="text-slate-400 font-mono text-[11px]">
                        · {elapsedMs.toFixed(1)} ms
                      </span>
                    )}
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSqlOpen((o) => !o)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                    sqlOpen
                      ? 'border-[#0F4C81] dark:border-sky-500 bg-[#0F4C81]/10 dark:bg-sky-500/15 text-[#0F4C81] dark:text-sky-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-400'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>{sqlOpen ? 'Ocultar consulta SQL' : 'Ver / Editar consulta SQL'}</span>
                  {sqlOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>

                <button
                  type="button"
                  disabled={rows.length === 0}
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-semibold hover:bg-[#0c3e6b] dark:hover:bg-sky-500 disabled:opacity-40 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  Descargar CSV
                </button>
              </div>
            </div>

            {/* Collapsible SQL Editor (Closed by default for general readers) */}
            {sqlOpen && (
              <div className="rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700 bg-slate-950">
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-slate-900 border-b border-slate-800">
                  <span className="text-[11px] font-mono text-slate-400">
                    Editor SQL (DuckDB-WASM · solo lectura · Ctrl+Enter para ejecutar)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopySql}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium transition-colors"
                    >
                      {copied ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {copied ? 'Copiado' : 'Copiar SQL'}
                    </button>
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => void executeSql(sqlText)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold disabled:opacity-50 transition-colors"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      {running ? 'Ejecutando…' : 'Ejecutar SQL'}
                    </button>
                  </div>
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
                  rows={9}
                  spellCheck={false}
                  aria-label="Editor de consulta SQL"
                  className="w-full p-3.5 bg-slate-950 text-sky-100 font-mono text-xs leading-relaxed focus:outline-none resize-y"
                />
              </div>
            )}

            {/* Error Notice */}
            {errorMsg && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-200 flex items-start gap-2 font-mono">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#C81E1E]" />
                <span className="whitespace-pre-wrap">{errorMsg}</span>
              </div>
            )}

            {/* Directly Visible Clean Results Table */}
            {!errorMsg && columns.length > 0 && (
              <div className="space-y-2.5">
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                        {columns.map((col) => (
                          <th
                            key={col}
                            className="py-2.5 px-3 text-left font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap"
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {pagedRows.map((row, idx) => (
                        <tr
                          key={idx}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          {columns.map((col) => {
                            const val = row[col];
                            const isNum = typeof val === 'number';
                            return (
                              <td
                                key={col}
                                className={`py-2 px-3 whitespace-nowrap ${
                                  isNum
                                    ? 'font-mono tabular-nums text-right text-slate-900 dark:text-slate-100'
                                    : 'text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {val === null || val === undefined
                                  ? '—'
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

                {totalPages > 1 && (
                  <div className="flex items-center justify-end gap-1.5 font-mono text-[11px]">
                    <button
                      type="button"
                      disabled={page === 0}
                      onClick={() => setPage((p) => Math.max(0, p - 1))}
                      className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                      aria-label="Página anterior"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-slate-600 dark:text-slate-300 px-1">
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
            )}
          </div>
        </div>
      )}

      {/* SUB-SECTION 2: ABOUT THE DATA (EDITORIAL + COLLAPSIBLE TECHNICAL SHEET) */}
      {subSection === 'about' && (
        <div className="space-y-5">
          {/* Reader-friendly editorial overview */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <article className="editorial-card p-6 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#0F4C81] dark:text-sky-400" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Fuente oficial y cobertura temporal
                </h2>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Todos los indicadores de <strong>VíaSegura</strong> provienen de los registros abiertos del{' '}
                <strong>Observatorio Nacional de Seguridad Vial (ONSV)</strong> del Ministerio de Transportes y Comunicaciones (MTC) del Perú, elaborados con información policial de la <strong>UPIAT-PNP</strong>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#0F4C81] dark:text-sky-400">
                    Serie consolidada (por defecto)
                  </div>
                  <div className="text-lg font-mono font-bold text-slate-900 dark:text-white mt-1">
                    2021–2024
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {metadata
                      ? `${formatInt(metadata.resumen_2021_2024.siniestros)} siniestros fatales y ${formatInt(metadata.resumen_2021_2024.fallecidos)} personas fallecidas en 4 años completos.`
                      : '4 años completos cerrados y comparables entre sí.'}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/60">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                    Corte preliminar (opcional)
                  </div>
                  <div className="text-lg font-mono font-bold text-amber-900 dark:text-amber-200 mt-1">
                    2025*
                  </div>
                  <p className="text-xs text-amber-900/80 dark:text-amber-200/80 mt-1">
                    {metadata
                      ? `${formatInt(metadata.resumen_2025_preliminar.siniestros)} siniestros y ${formatInt(metadata.resumen_2025_preliminar.fallecidos)} fallecidos registrados hasta la fecha de corte; año aún incompleto.`
                      : 'Corte parcial; activable desde el selector de periodo.'}
                  </p>
                </div>
              </div>
            </article>

            <article className="editorial-card p-6 space-y-3">
              <div className="flex items-center gap-2">
                <Info className="w-5 h-5 text-[#D97706] dark:text-amber-400" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Cómo leer estos datos (límites de interpretación)
                </h2>
              </div>
              <ul className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed list-disc pl-5">
                <li>
                  <strong>Solo siniestros fatales:</strong> la base registra únicamente eventos con al menos una persona fallecida. No refleja siniestros leves, daños materiales ni accidentes donde solo hubo heridos.
                </li>
                <li>
                  <strong>Por qué 2025* se muestra separado:</strong> al ser un corte parcial del año en curso, su volumen total no debe compararse directamente con los años completos 2021–2024 como si fuera una caída real.
                </li>
                <li>
                  <strong>Causas en investigación:</strong> una proporción de casos mantiene el factor principal como <em>&ldquo;En proceso de investigación&rdquo;</em> mientras concluye el peritaje policial.
                </li>
                <li>
                  <strong>Sin doble conteo:</strong> cuando en un mismo siniestro participan dos o más vehículos, los fallecidos se contabilizan una sola vez a nivel de evento.
                </li>
              </ul>
            </article>
          </div>

          {/* Collapsible Technical Audit Accordion */}
          {metadata && (
            <div className="editorial-card overflow-hidden">
              <button
                type="button"
                onClick={() => setTechOpen((o) => !o)}
                className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div className="flex items-center gap-2.5">
                  <Database className="w-4 h-4 text-[#0F4C81] dark:text-sky-400 shrink-0" />
                  <div>
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      Detalles técnicos: DuckDB-WASM, Parquet y trazabilidad SHA-256
                    </span>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Arquitectura 100% cliente · 11 tablas Parquet ({metadata.tamano_total_parquet_kb} KB) · Conciliación de fallecidos Δ = 0 · Cobertura GPS {metadata.calidad_datos.coordenadas.cobertura_pct}%
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F4C81] dark:text-sky-400 shrink-0">
                  {techOpen ? 'Ocultar' : 'Desplegar'}
                  {techOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </span>
              </button>

              {techOpen && (
                <div className="px-5 pb-5 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-5">
                  {/* Quality Summary Strip */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
                      <div className="text-[11px] font-bold uppercase text-slate-400">
                        Conciliación Fallecidos
                      </div>
                      <div className="mt-1 font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {formatInt(metadata.calidad_datos.conciliacion_fuente.fallecidos_siniestros)} siniestros ={' '}
                        {formatInt(metadata.calidad_datos.conciliacion_fuente.fallecidos_personas)} personas (Δ 0)
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Lesionados: Δ {metadata.calidad_datos.conciliacion_fuente.diferencia_lesionados} en fuente ONSV (cabecera vs nominal).
                      </p>
                    </div>
                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
                      <div className="text-[11px] font-bold uppercase text-slate-400">
                        Validación Geográfica (GPS)
                      </div>
                      <div className="mt-1 font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {formatInt(metadata.calidad_datos.coordenadas.coordenadas_validas)} /{' '}
                        {formatInt(metadata.calidad_datos.coordenadas.total_siniestros)} ({metadata.calidad_datos.coordenadas.cobertura_pct}%)
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        1 coordenada con símbolo ° normalizada dentro del bounding box de Perú.
                      </p>
                    </div>
                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
                      <div className="text-[11px] font-bold uppercase text-slate-400">
                        Integridad de Claves (ETL)
                      </div>
                      <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                        1 PK duplicada desambiguada
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        <code className="font-mono">P-2023-04-103-1-2#2</code> preservado para mantener 100% de fallecidos. Corte UTC: {metadata.generado_utc}.
                      </p>
                    </div>
                  </div>

                  {/* Parquet Inventory + SHA-256 */}
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5 flex items-center gap-1.5">
                        <Database className="w-3.5 h-3.5 text-[#0F4C81] dark:text-sky-400" />
                        Esquema Constelación Parquet ({metadata.tamano_total_parquet_kb} KB)
                      </h3>
                      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                        <table className="w-full text-xs border-collapse">
                          <thead>
                            <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
                              <th className="py-2 px-3 text-left">Tabla</th>
                              <th className="py-2 px-3 text-left">Tipo</th>
                              <th className="py-2 px-3 text-right">Filas</th>
                              <th className="py-2 px-3 text-right">Tamaño</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                            {Object.entries(metadata.tablas_parquet).map(([name, info]) => {
                              const isFact = name.startsWith('fact_');
                              return (
                                <tr key={name}>
                                  <td className="py-1.5 px-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                                    {name}
                                  </td>
                                  <td className="py-1.5 px-3">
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
                                  <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                                    {formatInt(info.filas)}
                                  </td>
                                  <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-500">
                                    {info.tamano_kb.toFixed(2)} KB
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5 flex items-center gap-1.5">
                        <FileCheck2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        Trazabilidad Criptográfica de Fuentes (SHA-256)
                      </h3>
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
                                  : `${meta.departamentos} deptos`}{' '}
                                · {formatBytes(meta.tamano_bytes)}
                              </span>
                            </div>
                            <div className="mt-1 font-mono text-[10px] text-slate-500 dark:text-slate-400 break-all">
                              SHA-256: {meta.sha256}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
