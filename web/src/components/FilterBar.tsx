import { useState } from 'react';
import { ChevronDown, ChevronUp, Clock, Filter, RotateCcw, X } from 'lucide-react';
import type { FilterCatalog, OlapFilters } from '../types';
import { countActiveFilters } from '../db/filters';
import { MultiSelect } from './MultiSelect';

interface FilterBarProps {
  catalog: FilterCatalog;
  filters: OlapFilters;
  onChange: (next: OlapFilters) => void;
  lastQueryMs: number | null;
}

export function FilterBar({ catalog, filters, onChange, lastQueryMs }: FilterBarProps) {
  const [collapsed, setCollapsed] = useState(false);

  const visibleYears = catalog.anios.filter((a) => filters.include2025 || !a.es_preliminar);

  // Cascading departamentos based on selected macroregiones
  const availableDeptos = (
    filters.macroregiones.length > 0
      ? catalog.departamentos.filter((d) => filters.macroregiones.includes(d.macroregion))
      : catalog.departamentos
  ).map((d) => d.departamento);

  // Cascading clases based on selected grupos
  const availableClases = (
    filters.gruposSiniestro.length > 0
      ? catalog.clasesSiniestro.filter((c) => filters.gruposSiniestro.includes(c.grupo))
      : catalog.clasesSiniestro
  ).map((c) => c.clase);

  const activeCount = countActiveFilters(filters);

  const toggleYear = (anio: number) => {
    const exists = filters.anios.includes(anio);
    const nextAnios = exists ? filters.anios.filter((a) => a !== anio) : [...filters.anios, anio].sort();
    onChange({ ...filters, anios: nextAnios });
  };

  const handleMacroChange = (nextMacros: string[]) => {
    const validDeptos =
      nextMacros.length > 0
        ? catalog.departamentos
            .filter((d) => nextMacros.includes(d.macroregion))
            .map((d) => d.departamento)
        : catalog.departamentos.map((d) => d.departamento);
    const prunedDeptos = filters.departamentos.filter((dep) => validDeptos.includes(dep));
    onChange({ ...filters, macroregiones: nextMacros, departamentos: prunedDeptos });
  };

  const handleGrupoChange = (nextGrupos: string[]) => {
    const validClases =
      nextGrupos.length > 0
        ? catalog.clasesSiniestro.filter((c) => nextGrupos.includes(c.grupo)).map((c) => c.clase)
        : catalog.clasesSiniestro.map((c) => c.clase);
    const prunedClases = filters.clasesSiniestro.filter((c) => validClases.includes(c));
    onChange({ ...filters, gruposSiniestro: nextGrupos, clasesSiniestro: prunedClases });
  };

  const resetAll = () => {
    onChange({
      include2025: filters.include2025,
      anios: [],
      macroregiones: [],
      departamentos: [],
      gruposSiniestro: [],
      clasesSiniestro: [],
      zonas: [],
      redesViales: [],
      categoriasVehiculo: [],
    });
  };

  // Build active filter chips
  const chips: Array<{ key: string; label: string; onRemove: () => void }> = [];
  filters.anios.forEach((a) =>
    chips.push({
      key: `anio-${a}`,
      label: `Año: ${a}`,
      onRemove: () => onChange({ ...filters, anios: filters.anios.filter((x) => x !== a) }),
    })
  );
  filters.macroregiones.forEach((m) =>
    chips.push({
      key: `macro-${m}`,
      label: `Macro: ${m}`,
      onRemove: () => handleMacroChange(filters.macroregiones.filter((x) => x !== m)),
    })
  );
  filters.departamentos.forEach((d) =>
    chips.push({
      key: `dep-${d}`,
      label: `Depto: ${d}`,
      onRemove: () =>
        onChange({ ...filters, departamentos: filters.departamentos.filter((x) => x !== d) }),
    })
  );
  filters.gruposSiniestro.forEach((g) =>
    chips.push({
      key: `grp-${g}`,
      label: `Grupo: ${g}`,
      onRemove: () => handleGrupoChange(filters.gruposSiniestro.filter((x) => x !== g)),
    })
  );
  filters.clasesSiniestro.forEach((c) =>
    chips.push({
      key: `cls-${c}`,
      label: `Clase: ${c}`,
      onRemove: () =>
        onChange({ ...filters, clasesSiniestro: filters.clasesSiniestro.filter((x) => x !== c) }),
    })
  );
  filters.zonas.forEach((z) =>
    chips.push({
      key: `zona-${z}`,
      label: `Zona: ${z}`,
      onRemove: () => onChange({ ...filters, zonas: filters.zonas.filter((x) => x !== z) }),
    })
  );
  filters.redesViales.forEach((r) =>
    chips.push({
      key: `red-${r}`,
      label: `Red: ${r}`,
      onRemove: () =>
        onChange({ ...filters, redesViales: filters.redesViales.filter((x) => x !== r) }),
    })
  );
  filters.categoriasVehiculo.forEach((v) =>
    chips.push({
      key: `veh-${v}`,
      label: `Vehículo: ${v}`,
      onRemove: () =>
        onChange({
          ...filters,
          categoriasVehiculo: filters.categoriasVehiculo.filter((x) => x !== v),
        }),
    })
  );

  return (
    <section
      aria-label="Panel de control OLAP"
      className="editorial-card px-4 py-3 transition-all"
    >
      {/* Top strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 hover:text-[#0F4C81] dark:hover:text-sky-400 transition-colors"
          >
            <Filter className="w-3.5 h-3.5 text-[#0F4C81] dark:text-sky-400" />
            <span>Slice &amp; Dice OLAP</span>
            {activeCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#0F4C81] dark:bg-sky-500 text-white text-[10px] font-mono">
                {activeCount}
              </span>
            )}
            {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>

          {/* Year Quick Pills always visible */}
          <div className="hidden md:flex items-center gap-1 pl-2 border-l border-slate-200 dark:border-slate-700">
            <span className="text-[11px] font-medium text-slate-400 mr-1">Años:</span>
            {visibleYears.map(({ anio, es_preliminar }) => {
              const active = filters.anios.includes(anio);
              return (
                <button
                  key={anio}
                  type="button"
                  onClick={() => toggleYear(anio)}
                  className={`px-2 py-0.5 rounded-md text-xs font-mono font-medium transition-colors border ${
                    active
                      ? 'bg-[#0F4C81] dark:bg-sky-600 text-white border-[#0F4C81] dark:border-sky-600'
                      : es_preliminar
                      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-300/80 dark:border-amber-700 hover:bg-amber-100'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                  }`}
                >
                  {anio}
                  {es_preliminar ? '*' : ''}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {lastQueryMs !== null && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800/90 text-[11px] font-mono text-slate-600 dark:text-slate-300 tabular-nums">
              <Clock className="w-3 h-3 text-[#0F4C81] dark:text-sky-400" />
              Query time: <strong className="text-slate-900 dark:text-white">{lastQueryMs.toFixed(1)} ms</strong>
            </span>
          )}
          {activeCount > 0 && (
            <button
              type="button"
              onClick={resetAll}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold text-[#C81E1E] dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Limpiar filtros
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Filter Controls */}
      {!collapsed && (
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          {/* Mobile Year Pills */}
          <div className="flex md:hidden flex-wrap items-center gap-1.5 mb-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mr-1">
              Años:
            </span>
            {visibleYears.map(({ anio, es_preliminar }) => {
              const active = filters.anios.includes(anio);
              return (
                <button
                  key={anio}
                  type="button"
                  onClick={() => toggleYear(anio)}
                  className={`px-2 py-0.5 rounded-md text-xs font-mono font-medium border ${
                    active
                      ? 'bg-[#0F4C81] dark:bg-sky-600 text-white border-[#0F4C81]'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {anio}
                  {es_preliminar ? '*' : ''}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
            <MultiSelect
              label="Macroregión"
              options={catalog.macroregiones}
              selected={filters.macroregiones}
              onChange={handleMacroChange}
            />
            <MultiSelect
              label="Departamento"
              options={availableDeptos}
              selected={filters.departamentos}
              onChange={(next) => onChange({ ...filters, departamentos: next })}
              searchable
            />
            <MultiSelect
              label="Grupo Siniestro"
              options={catalog.gruposSiniestro}
              selected={filters.gruposSiniestro}
              onChange={handleGrupoChange}
            />
            <MultiSelect
              label="Clase Siniestro"
              options={availableClases}
              selected={filters.clasesSiniestro}
              onChange={(next) => onChange({ ...filters, clasesSiniestro: next })}
              searchable
            />
            <MultiSelect
              label="Zona"
              options={catalog.zonas}
              selected={filters.zonas}
              onChange={(next) => onChange({ ...filters, zonas: next })}
            />
            <MultiSelect
              label="Red Vial"
              options={catalog.redesViales}
              selected={filters.redesViales}
              onChange={(next) => onChange({ ...filters, redesViales: next })}
            />
            <MultiSelect
              label="Categoría Vehículo"
              options={catalog.categoriasVehiculo}
              selected={filters.categoriasVehiculo}
              onChange={(next) => onChange({ ...filters, categoriasVehiculo: next })}
              tooltip="Regla Anti-Fan-Trap: Al filtrar por categoría de vehículo sobre siniestros/fallecidos, DuckDB ejecuta un predicado EXISTS sobre fact_vehiculos para evitar duplicar fallecidos cuando participan varios vehículos en el mismo siniestro."
            />
          </div>
        </div>
      )}

      {/* Active Filter Chips */}
      {chips.length > 0 && (
        <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-400 mr-1">Activos:</span>
          {chips.map((chip) => (
            <span
              key={chip.key}
              className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 rounded-full text-[11px] font-medium bg-[#0F4C81]/10 dark:bg-sky-500/15 text-[#0F4C81] dark:text-sky-300 border border-[#0F4C81]/20 dark:border-sky-500/30"
            >
              {chip.label}
              <button
                type="button"
                onClick={chip.onRemove}
                aria-label={`Quitar filtro ${chip.label}`}
                className="p-0.5 rounded-full hover:bg-[#0F4C81]/15 dark:hover:bg-sky-500/30"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
