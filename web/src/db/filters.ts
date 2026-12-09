import { DEFAULT_CONSOLIDATED_YEARS, type FilterCatalog, type OlapFilters } from '../types';
import { escapeSqlString } from '../utils/format';
import { runQuery } from './duckdb';

function inStringList(column: string, values: string[]): string | null {
  if (!values.length) return null;
  return `${column} IN (${values.map(escapeSqlString).join(', ')})`;
}

function inNumberList(column: string, values: number[]): string | null {
  if (!values.length) return null;
  return `${column} IN (${values.map((v) => Math.trunc(v)).join(', ')})`;
}

/**
 * Builds WHERE clause for queries rooted at `fact_siniestros fs`
 * expecting aliases: dt (dim_tiempo), dter (dim_territorio), dts (dim_tipo_siniestro), dv (dim_via).
 * Uses EXISTS on fact_vehiculos for categoria_vehiculo to prevent any fan-trap inflation.
 */
export function buildSiniestrosWhere(
  filters: OlapFilters,
  options?: { ignoreYears?: boolean; ignoreTerritory?: boolean }
): string {
  const clauses: string[] = [];

  if (!filters.include2025) {
    clauses.push('fs.es_preliminar = FALSE');
  }

  if (!options?.ignoreYears && filters.anios.length > 0) {
    const allowed = filters.include2025
      ? filters.anios
      : filters.anios.filter((a) => a !== 2025);
    if (allowed.length > 0) {
      const c = inNumberList('dt.anio', allowed);
      if (c) clauses.push(c);
    }
  }

  if (!options?.ignoreTerritory) {
    const cMacro = inStringList('dter.macroregion', filters.macroregiones);
    if (cMacro) clauses.push(cMacro);

    const cDep = inStringList('dter.departamento', filters.departamentos);
    if (cDep) clauses.push(cDep);
  }

  const cGrupo = inStringList('dts.grupo_siniestro', filters.gruposSiniestro);
  if (cGrupo) clauses.push(cGrupo);

  const cClase = inStringList('dts.clase_siniestro', filters.clasesSiniestro);
  if (cClase) clauses.push(cClase);

  const cZona = inStringList('dv.zona', filters.zonas);
  if (cZona) clauses.push(cZona);

  const cRed = inStringList('dv.red_vial', filters.redesViales);
  if (cRed) clauses.push(cRed);

  if (filters.categoriasVehiculo.length > 0) {
    const list = filters.categoriasVehiculo.map(escapeSqlString).join(', ');
    clauses.push(
      `EXISTS (SELECT 1 FROM fact_vehiculos fv_f JOIN dim_vehiculo dv_f ON fv_f.vehiculo_key = dv_f.vehiculo_key WHERE fv_f.codigo_siniestro = fs.codigo_siniestro AND dv_f.categoria_vehiculo IN (${list}))`
    );
  }

  return clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
}

/**
 * Builds WHERE clause for queries rooted at `fact_vehiculos fv`
 * expecting aliases: dt (dim_tiempo), dter (dim_territorio), dts (dim_tipo_siniestro), dv (dim_via), dveh (dim_vehiculo).
 */
export function buildVehiculosWhere(filters: OlapFilters): string {
  const clauses: string[] = [];

  if (!filters.include2025) {
    clauses.push('fv.es_preliminar = FALSE');
  }

  if (filters.anios.length > 0) {
    const allowed = filters.include2025
      ? filters.anios
      : filters.anios.filter((a) => a !== 2025);
    const c = inNumberList('dt.anio', allowed);
    if (c) clauses.push(c);
  }

  const cMacro = inStringList('dter.macroregion', filters.macroregiones);
  if (cMacro) clauses.push(cMacro);

  const cDep = inStringList('dter.departamento', filters.departamentos);
  if (cDep) clauses.push(cDep);

  const cGrupo = inStringList('dts.grupo_siniestro', filters.gruposSiniestro);
  if (cGrupo) clauses.push(cGrupo);

  const cClase = inStringList('dts.clase_siniestro', filters.clasesSiniestro);
  if (cClase) clauses.push(cClase);

  const cZona = inStringList('dv.zona', filters.zonas);
  if (cZona) clauses.push(cZona);

  const cRed = inStringList('dv.red_vial', filters.redesViales);
  if (cRed) clauses.push(cRed);

  const cCat = inStringList('dveh.categoria_vehiculo', filters.categoriasVehiculo);
  if (cCat) clauses.push(cCat);

  return clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
}

/**
 * Builds WHERE clause for queries rooted at `fact_personas fp`
 * expecting aliases: dt (dim_tiempo), dter (dim_territorio), dts (dim_tipo_siniestro), dveh (dim_vehiculo),
 * and fs (fact_siniestros) + dv (dim_via) for zona/red_vial filters (1:1 join on codigo_siniestro).
 */
export function buildPersonasWhere(filters: OlapFilters): string {
  const clauses: string[] = [];

  if (!filters.include2025) {
    clauses.push('fp.es_preliminar = FALSE');
  }

  if (filters.anios.length > 0) {
    const allowed = filters.include2025
      ? filters.anios
      : filters.anios.filter((a) => a !== 2025);
    const c = inNumberList('dt.anio', allowed);
    if (c) clauses.push(c);
  }

  const cMacro = inStringList('dter.macroregion', filters.macroregiones);
  if (cMacro) clauses.push(cMacro);

  const cDep = inStringList('dter.departamento', filters.departamentos);
  if (cDep) clauses.push(cDep);

  const cGrupo = inStringList('dts.grupo_siniestro', filters.gruposSiniestro);
  if (cGrupo) clauses.push(cGrupo);

  const cClase = inStringList('dts.clase_siniestro', filters.clasesSiniestro);
  if (cClase) clauses.push(cClase);

  const cZona = inStringList('dv.zona', filters.zonas);
  if (cZona) clauses.push(cZona);

  const cRed = inStringList('dv.red_vial', filters.redesViales);
  if (cRed) clauses.push(cRed);

  const cCat = inStringList('dveh.categoria_vehiculo', filters.categoriasVehiculo);
  if (cCat) clauses.push(cCat);

  return clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
}

export function isDefaultYears(anios: number[]): boolean {
  if (anios.length !== DEFAULT_CONSOLIDATED_YEARS.length) return false;
  const sorted = [...anios].sort((a, b) => a - b);
  return DEFAULT_CONSOLIDATED_YEARS.every((y, i) => sorted[i] === y);
}

export function countActiveFilters(filters: OlapFilters): number {
  const yearChanged = isDefaultYears(filters.anios) ? 0 : 1;
  return (
    yearChanged +
    filters.macroregiones.length +
    filters.departamentos.length +
    filters.gruposSiniestro.length +
    filters.clasesSiniestro.length +
    filters.zonas.length +
    filters.redesViales.length +
    filters.categoriasVehiculo.length
  );
}

export async function loadFilterCatalog(): Promise<FilterCatalog> {
  const [aniosRes, terrRes, tipoRes, zonaRes, redRes, vehRes] = await Promise.all([
    runQuery<{ anio: number; es_preliminar: boolean }>(
      `SELECT DISTINCT anio, es_preliminar FROM dim_tiempo ORDER BY anio`
    ),
    runQuery<{ macroregion: string; departamento: string; departamento_geo: string }>(
      `SELECT DISTINCT macroregion, departamento, departamento_geo FROM dim_territorio ORDER BY macroregion, departamento`
    ),
    runQuery<{ grupo_siniestro: string; clase_siniestro: string }>(
      `SELECT DISTINCT grupo_siniestro, clase_siniestro FROM dim_tipo_siniestro ORDER BY grupo_siniestro, clase_siniestro`
    ),
    runQuery<{ zona: string }>(`SELECT DISTINCT zona FROM dim_via ORDER BY zona`),
    runQuery<{ red_vial: string }>(`SELECT DISTINCT red_vial FROM dim_via ORDER BY red_vial`),
    runQuery<{ categoria_vehiculo: string }>(
      `SELECT DISTINCT categoria_vehiculo FROM dim_vehiculo ORDER BY categoria_vehiculo`
    ),
  ]);

  const macroregiones = Array.from(new Set(terrRes.rows.map((r) => r.macroregion)));
  const gruposSiniestro = Array.from(new Set(tipoRes.rows.map((r) => r.grupo_siniestro)));

  return {
    anios: aniosRes.rows,
    macroregiones,
    departamentos: terrRes.rows,
    gruposSiniestro,
    clasesSiniestro: tipoRes.rows.map((r) => ({
      grupo: r.grupo_siniestro,
      clase: r.clase_siniestro,
    })),
    zonas: zonaRes.rows.map((r) => r.zona),
    redesViales: redRes.rows.map((r) => r.red_vial),
    categoriasVehiculo: vehRes.rows.map((r) => r.categoria_vehiculo),
  };
}
