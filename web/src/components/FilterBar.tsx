import { useState } from 'react';
import { Calendar, Info, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { DEFAULT_FILTERS, type FilterCatalog, type OlapFilters } from '../types';
import { countActiveFilters, isDefaultYears } from '../db/filters';
import { MultiSelect } from './MultiSelect';

interface FilterBarProps {
  catalog: FilterCatalog;
  filters: OlapFilters;
  onChange: (next: OlapFilters) => void;
}

const CONSOLIDATED_YEARS = [2021, 2022, 2023, 2024];
const ALL_YEARS = [2021, 2022, 2023, 2024, 2025];

export function FilterBar({ catalog, filters, onChange }: FilterBarProps) {
  const [showMore, setShowMore] = useState(false);

  // Cascading departamentos based on selected macroregiones
  const availableDeptos = (
    filters.macroregiones.length > 0
      ? catalog.departamentos.filter((d) => filters.macroregiones.includes(d.macroregion))
      : catalog.departamentos
  ).map((d) => d.departamento);

  const activeCount = countActiveFilters(filters);
  const advancedCount = filters.redesViales.length + filters.categoriasVehiculo.length;

  const isConsolidatedPreset = isDefaultYears(filters.anios);
  const isAllPreset =
    filters.anios.length === ALL_YEARS.length &&
    ALL_YEARS.every((y) => filters.anios.includes(y));

  const updateYears = (nextAnios: number[]) => {
    const sorted = Array.from(new Set(nextAnios)).sort((a, b) => a - b);
    if (sorted.length === 0) return; // keep at least 1 year active
    onChange({
      ...filters,
      anios: sorted,
      include2025: sorted.includes(2025),
    });
  };

  const toggleYear = (anio: number) => {
    const exists = filters.anios.includes(anio);
    if (exists) {
      // Prevent deselecting the last remaining year
      if (filters.anios.length === 1) return;
      updateYears(filters.anios.filter((a) => a !== anio));
    } else {
      updateYears([...filters.anios, anio]);
    }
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

  const resetAll = () => {
    onChange({ ...DEFAULT_FILTERS, anios: [...DEFAULT_FILTERS.anios] });
  };

  // Active chips for non-year filters
  const chips: Array<{ key: string; label: string; onRemove: () => void }> = [];
  filters.macroregiones.forEach((m) =>
    chips.push({
      key: `macro-${m}`,
      label: `Macroregión: ${m}`,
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
      label: `Tipo: ${g}`,
      onRemove: () =>
        onChange({
          ...filters,
          gruposSiniestro: filters.gruposSiniestro.filter((x) => x !== g),
        }),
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
      label: `Red Vial: ${r}`,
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
    <section aria-label="Filtros del observatorio" className="editorial-card p-4 sm:p-5 space-y-4">
      {/* Row 1: Period / Years Selector */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mr-1">
              <Calendar className="w-3.5 h-3.5 text-[#0F4C81] dark:text-sky-400" />
              <span>Periodo:</span>
            </div>

            {/* Individual Year Buttons */}
            <div className="inline-flex flex-wrap items-center gap-1.5">
              {catalog.anios.map(({ anio, es_preliminar }) => {
                const active = filters.anios.includes(anio);
                return (
                  <button
                    key={anio}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleYear(anio)}
                    title={
                      es_preliminar
                        ? '2025 corresponde a un corte preliminar del ONSV (año incompleto)'
                        : `Filtrar año ${anio}`
                    }
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition-all border ${
                      active
                        ? es_preliminar
                          ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                          : 'bg-[#0F4C81] dark:bg-sky-600 text-white border-[#0F4C81] dark:border-sky-600 shadow-sm'
                        : es_preliminar
                        ? 'bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border-amber-300/80 dark:border-amber-700/80 hover:bg-amber-100/80 dark:hover:bg-amber-950/50'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500'
                    }`}
                  >
                    <span>
                      {anio}
                      {es_preliminar ? '*' : ''}
                    </span>
                    {es_preliminar && (
                      <span
                        className={`text-[9.5px] font-sans font-medium px-1 py-0 rounded ${
                          active
                            ? 'bg-white/20 text-white'
                            : 'bg-amber-200/70 dark:bg-amber-900/70 text-amber-900 dark:text-amber-200'
                        }`}
                      >
                        prelim.
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Quick Presets */}
            <div className="hidden sm:block h-5 w-px bg-slate-200 dark:bg-slate-700 mx-1" />
            <div className="inline-flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => updateYears(CONSOLIDATED_YEARS)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                  isConsolidatedPreset
                    ? 'bg-slate-100 dark:bg-slate-800 text-[#0F4C81] dark:text-sky-300 border-[#0F4C81]/30 dark:border-sky-500/40 font-semibold'
                    : 'bg-transparent text-slate-500 dark:text-slate-400 border-transparent hover:bg-slate-100/80 dark:hover:bg-slate-800/70 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                2021–2024 (Consolidado)
              </button>
              <button
                type="button"
                onClick={() => updateYears(ALL_YEARS)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                  isAllPreset
                    ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border-amber-300/80 dark:border-amber-700/70 font-semibold'
                    : 'bg-transparent text-slate-500 dark:text-slate-400 border-transparent hover:bg-slate-100/80 dark:hover:bg-slate-800/70 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Todos (2021–2025*)
              </button>
            </div>
          </div>

          {/* Reset button when non-default */}
          {activeCount > 0 && (
            <button
              type="button"
              onClick={resetAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#C81E1E] dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restablecer filtros
            </button>
          )}
        </div>

        {/* Subtle single-line preliminary note when 2025 is selected */}
        {filters.include2025 && (
          <p className="flex items-center gap-1.5 text-xs text-amber-800 dark:text-amber-300/90 pl-0.5">
            <Info className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>Nota: 2025 corresponde a un corte preliminar del ONSV (año incompleto).</span>
          </p>
        )}
      </div>

      {/* Row 2: 4 Spacious Primary Filters + "+ Más filtros" */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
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
            label="Tipo de Siniestro"
            options={catalog.gruposSiniestro}
            selected={filters.gruposSiniestro}
            onChange={(next) => onChange({ ...filters, gruposSiniestro: next })}
          />
          <MultiSelect
            label="Zona"
            options={catalog.zonas}
            selected={filters.zonas}
            onChange={(next) => onChange({ ...filters, zonas: next })}
          />
        </div>

        {/* Toggle for Advanced Filters + Active Chips */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => setShowMore((s) => !s)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-[#0F4C81] dark:hover:text-sky-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors"
          >
            {showMore ? <Minus className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{showMore ? 'Ocultar filtros avanzados' : 'Más filtros'}</span>
            {advancedCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#0F4C81] dark:bg-sky-500 text-white text-[10px] font-mono">
                {advancedCount}
              </span>
            )}
          </button>

          {chips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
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
        </div>

        {/* Collapsible Advanced Filters Row */}
        {showMore && (
          <div className="pt-3 border-t border-dashed border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <MultiSelect
              label="Red Vial"
              options={catalog.redesViales}
              selected={filters.redesViales}
              onChange={(next) => onChange({ ...filters, redesViales: next })}
            />
            <MultiSelect
              label="Categoría de Vehículo"
              options={catalog.categoriasVehiculo}
              selected={filters.categoriasVehiculo}
              onChange={(next) => onChange({ ...filters, categoriasVehiculo: next })}
              tooltip="Filtra siniestros donde participó al menos un vehículo de la categoría elegida (sin duplicar el conteo de fallecidos cuando intervienen varios vehículos)."
            />
          </div>
        )}
      </div>
    </section>
  );
}
