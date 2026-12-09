import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Car,
  Database,
  Map as MapIcon,
  RefreshCw,
  Table as TableIcon,
  Terminal,
} from 'lucide-react';
import { FilterBar } from './components/FilterBar';
import { KpiStrip } from './components/KpiStrip';
import { TopBar } from './components/TopBar';
import { initDuckDB, runQuery, subscribeLatency, type EngineStatus } from './db/duckdb';
import { buildSiniestrosWhere, buildVehiculosWhere, loadFilterCatalog } from './db/filters';
import { FleetVictimsTab } from './tabs/FleetVictimsTab';
import { GeoTab } from './tabs/GeoTab';
import { OverviewTab } from './tabs/OverviewTab';
import { PivotTab } from './tabs/PivotTab';
import { SqlAuditTab } from './tabs/SqlAuditTab';
import {
  DEFAULT_FILTERS,
  type FilterCatalog,
  type KpiSummary,
  type MetadataJson,
  type OlapFilters,
  type TabId,
} from './types';

const TABS: Array<{ id: TabId; label: string; shortLabel: string; icon: typeof BarChart3 }> = [
  { id: 'overview', label: 'Resumen & Drill-Down Temporal', shortLabel: 'Resumen Temporal', icon: BarChart3 },
  { id: 'geo', label: 'Exploración Geográfica', shortLabel: 'Mapa Perú', icon: MapIcon },
  { id: 'pivot', label: 'Cubo Pivot OLAP', shortLabel: 'Cubo Pivot', icon: TableIcon },
  { id: 'fleet', label: 'Flota & Víctimas', shortLabel: 'Flota & Víctimas', icon: Car },
  { id: 'sql', label: 'Consola SQL & Auditoría', shortLabel: 'SQL & Auditoría', icon: Terminal },
];

export function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return document.documentElement.classList.contains('dark');
    } catch {
      return false;
    }
  });

  const [engineStatus, setEngineStatus] = useState<EngineStatus>({
    ready: false,
    initMs: 0,
    tablesLoaded: 0,
    totalTables: 11,
    bundleType: 'unknown',
  });
  const [bootStage, setBootStage] = useState('Preparando motor analítico…');
  const [bootProgress, setBootProgress] = useState({ loaded: 0, total: 11 });
  const [bootError, setBootError] = useState<string | null>(null);

  const [catalog, setCatalog] = useState<FilterCatalog | null>(null);
  const [metadata, setMetadata] = useState<MetadataJson | null>(null);
  const [filters, setFilters] = useState<OlapFilters>(DEFAULT_FILTERS);
  const [activeTab, setActiveTab] = useState<TabId>('overview');

  const [kpi, setKpi] = useState<KpiSummary | null>(null);
  const [kpiLoading, setKpiLoading] = useState(false);
  const [lastQueryMs, setLastQueryMs] = useState<number | null>(null);

  // Theme sync
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('viasegura-theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  // Latency listener
  useEffect(() => {
    return subscribeLatency((ms) => setLastQueryMs(ms));
  }, []);

  // Boot DuckDB-WASM + Parquet + metadata.json
  useEffect(() => {
    let cancelled = false;

    const boot = async () => {
      try {
        const base = import.meta.env.BASE_URL || '/';
        const metaUrl = `${base.endsWith('/') ? base : `${base}/`}data/metadata.json`;

        const [status, metaResp] = await Promise.all([
          initDuckDB((loaded, total, stage) => {
            if (!cancelled) {
              setBootProgress({ loaded, total });
              setBootStage(stage);
            }
          }),
          fetch(metaUrl).then((r) => (r.ok ? (r.json() as Promise<MetadataJson>) : null)),
        ]);

        if (cancelled) return;
        setEngineStatus(status);
        if (metaResp) setMetadata(metaResp);

        const cat = await loadFilterCatalog();
        if (cancelled) return;
        setCatalog(cat);
      } catch (err: unknown) {
        if (!cancelled) {
          setBootError(err instanceof Error ? err.message : String(err));
        }
      }
    };

    void boot();
    return () => {
      cancelled = true;
    };
  }, []);

  // Compute Executive KPIs whenever filters change
  useEffect(() => {
    if (!engineStatus.ready) return;
    let cancelled = false;
    setKpiLoading(true);

    const sinWhere = buildSiniestrosWhere(filters);
    const vehWhere = buildVehiculosWhere(filters);
    const natWhere = filters.include2025 ? '' : 'WHERE fs.es_preliminar = FALSE';

    const sinSql = `
      SELECT
        COUNT(*) AS siniestros,
        COALESCE(SUM(fs.fallecidos), 0) AS fallecidos,
        COALESCE(SUM(fs.lesionados), 0) AS lesionados,
        COUNT(DISTINCT dter.departamento) AS departamentos_activos,
        COUNT(DISTINCT dt.anio) AS anios_activos
      FROM fact_siniestros fs
      JOIN dim_tiempo dt ON fs.fecha_key = dt.fecha_key
      JOIN dim_territorio dter ON fs.territorio_key = dter.territorio_key
      JOIN dim_tipo_siniestro dts ON fs.tipo_siniestro_key = dts.tipo_siniestro_key
      JOIN dim_via dv ON fs.via_key = dv.via_key
      ${sinWhere}
    `;

    const natSql = `
      SELECT
        COUNT(*) AS total_siniestros,
        COALESCE(SUM(fs.fallecidos), 0) AS total_fallecidos
      FROM fact_siniestros fs
      ${natWhere}
    `;

    const vehSql = `
      SELECT COUNT(*) AS vehiculos_involucrados
      FROM fact_vehiculos fv
      JOIN dim_tiempo dt ON fv.fecha_key = dt.fecha_key
      JOIN dim_territorio dter ON fv.territorio_key = dter.territorio_key
      JOIN dim_tipo_siniestro dts ON fv.tipo_siniestro_key = dts.tipo_siniestro_key
      JOIN dim_via dv ON fv.via_key = dv.via_key
      JOIN dim_vehiculo dveh ON fv.vehiculo_key = dveh.vehiculo_key
      ${vehWhere}
    `;

    Promise.all([
      runQuery<{
        siniestros: number;
        fallecidos: number;
        lesionados: number;
        departamentos_activos: number;
        anios_activos: number;
      }>(sinSql),
      runQuery<{ total_siniestros: number; total_fallecidos: number }>(natSql),
      runQuery<{ vehiculos_involucrados: number }>(vehSql),
    ])
      .then(([sRes, nRes, vRes]) => {
        if (cancelled) return;
        const s = sRes.rows[0];
        const n = nRes.rows[0];
        const v = vRes.rows[0];

        const siniestros = Number(s?.siniestros ?? 0);
        const fallecidos = Number(s?.fallecidos ?? 0);
        const lesionados = Number(s?.lesionados ?? 0);
        const aniosActivos = Number(s?.anios_activos ?? 0);

        setKpi({
          siniestros,
          totalNacionalSiniestros: Number(n?.total_siniestros ?? 0),
          fallecidos,
          totalNacionalFallecidos: Number(n?.total_fallecidos ?? 0),
          lesionados,
          letalidad: siniestros > 0 ? fallecidos / siniestros : 0,
          vehiculosInvolucrados: Number(v?.vehiculos_involucrados ?? 0),
          departamentosActivos: Number(s?.departamentos_activos ?? 0),
          promedioAnualFallecidos: aniosActivos > 0 ? fallecidos / aniosActivos : 0,
          aniosActivos,
        });
        setKpiLoading(false);
      })
      .catch(() => {
        if (!cancelled) setKpiLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [engineStatus.ready, filters]);

  const handleToggle2025 = (next: boolean) => {
    setFilters((prev) => ({
      ...prev,
      include2025: next,
      anios: next ? prev.anios : prev.anios.filter((a) => a !== 2025),
    }));
  };

  // Boot Error Screen
  if (bootError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#F8FAFC] dark:bg-[#0B1120]">
        <div className="editorial-card max-w-lg w-full p-6 text-center">
          <AlertTriangle className="w-10 h-10 text-[#C81E1E] mx-auto mb-3" />
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            Error al inicializar DuckDB-WASM
          </h1>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300 font-mono bg-slate-100 dark:bg-slate-900 p-3 rounded-lg text-left break-words">
            {bootError}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F4C81] text-white text-xs font-semibold hover:bg-[#0c3e6b]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reintentar carga
          </button>
        </div>
      </div>
    );
  }

  // Boot Loading Screen
  if (!engineStatus.ready || !catalog) {
    const pct = Math.round((bootProgress.loaded / bootProgress.total) * 100);
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#F8FAFC] dark:bg-[#0B1120]">
        <div className="editorial-card max-w-md w-full p-7">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-lg bg-[#0F4C81] flex items-center justify-center shadow-sm">
              <Database className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
                VíaSegura
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Observatorio OLAP de Siniestros Fatales · Perú
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-slate-600 dark:text-slate-300">{bootStage}</span>
              <span className="font-bold text-[#0F4C81] dark:text-sky-400">
                {bootProgress.loaded}/{bootProgress.total}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#0F4C81] dark:bg-sky-500 transition-all duration-300"
                style={{ width: `${Math.max(12, pct)}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-400 pt-1">
              Motor analítico 100% cliente · 11 tablas Parquet (703 KB) + GeoJSON departamental
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-[#0B1120] text-[#0F172A] dark:text-[#F8FAFC]">
      <TopBar
        engineStatus={engineStatus}
        lastQueryMs={lastQueryMs}
        include2025={filters.include2025}
        onToggle2025={handleToggle2025}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
        {/* Global OLAP Slice & Dice Control Bar */}
        <FilterBar
          catalog={catalog}
          filters={filters}
          onChange={setFilters}
          lastQueryMs={lastQueryMs}
        />

        {/* Executive KPI Strip */}
        <KpiStrip kpi={kpi} loading={kpiLoading} filters={filters} />

        {/* Analytical Tabs Navigation */}
        <nav
          aria-label="Vistas analíticas OLAP"
          className="border-b border-slate-200 dark:border-slate-800 overflow-x-auto"
        >
          <div className="flex items-center gap-1 min-w-max">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative inline-flex items-center gap-2 px-4 py-3 text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'text-[#0F4C81] dark:text-sky-400'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="hidden md:inline">{tab.label}</span>
                  <span className="md:hidden">{tab.shortLabel}</span>
                  {active && (
                    <span className="absolute bottom-0 left-2 right-2 h-[2.5px] rounded-t-full bg-[#0F4C81] dark:bg-sky-400" />
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Active Analytical View */}
        <div className="pb-6">
          {activeTab === 'overview' && <OverviewTab filters={filters} isDark={isDark} />}
          {activeTab === 'geo' && <GeoTab filters={filters} isDark={isDark} />}
          {activeTab === 'pivot' && <PivotTab filters={filters} isDark={isDark} />}
          {activeTab === 'fleet' && <FleetVictimsTab filters={filters} isDark={isDark} />}
          {activeTab === 'sql' && <SqlAuditTab metadata={metadata} />}
        </div>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-[#0B1120]/90">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <div>
            <strong className="text-slate-700 dark:text-slate-200">VíaSegura</strong> · Datos abiertos del Observatorio Nacional de Seguridad Vial (ONSV – MTC / UPIAT-PNP).
          </div>
          <div className="font-mono">
            DuckDB-WASM ({engineStatus.bundleType.toUpperCase()}) · 100% Client-Side OLAP · Esquema Constelación Parquet
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;
