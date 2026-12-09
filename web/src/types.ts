export type TabId = 'overview' | 'geo' | 'pivot' | 'fleet' | 'sql';

export interface OlapFilters {
  include2025: boolean;
  anios: number[];
  macroregiones: string[];
  departamentos: string[];
  gruposSiniestro: string[];
  clasesSiniestro: string[];
  zonas: string[];
  redesViales: string[];
  categoriasVehiculo: string[];
}

export const DEFAULT_CONSOLIDATED_YEARS = [2021, 2022, 2023, 2024] as const;

export const DEFAULT_FILTERS: OlapFilters = {
  include2025: false,
  anios: [2021, 2022, 2023, 2024],
  macroregiones: [],
  departamentos: [],
  gruposSiniestro: [],
  clasesSiniestro: [],
  zonas: [],
  redesViales: [],
  categoriasVehiculo: [],
};

export interface FilterCatalog {
  anios: { anio: number; es_preliminar: boolean }[];
  macroregiones: string[];
  departamentos: { macroregion: string; departamento: string; departamento_geo: string }[];
  gruposSiniestro: string[];
  clasesSiniestro: { grupo: string; clase: string }[];
  zonas: string[];
  redesViales: string[];
  categoriasVehiculo: string[];
}

export interface KpiSummary {
  siniestros: number;
  totalNacionalSiniestros: number;
  fallecidos: number;
  totalNacionalFallecidos: number;
  lesionados: number;
  letalidad: number;
  vehiculosInvolucrados: number;
  departamentosActivos: number;
  promedioAnualFallecidos: number;
  aniosActivos: number;
}

export interface MetadataJson {
  proyecto: string;
  descripcion: string;
  fuente: string;
  generado_utc: string;
  periodo_consolidado: string;
  anio_preliminar: number;
  archivos_fuente: Record<
    string,
    {
      filas_raw?: number;
      columnas?: number;
      departamentos?: number;
      tamano_bytes: number;
      sha256: string;
    }
  >;
  resumen_2021_2024: {
    siniestros: number;
    fallecidos: number;
    lesionados: number;
    vehiculos: number;
    vehiculos_danados: number;
    personas: number;
    personas_fallecidas: number;
    personas_lesionadas: number;
    letalidad_por_siniestro: number;
    tasa_letalidad_personas_pct: number;
  };
  resumen_2025_preliminar: {
    siniestros: number;
    fallecidos: number;
    lesionados: number;
    vehiculos: number;
    vehiculos_danados: number;
    personas: number;
    personas_fallecidas: number;
    personas_lesionadas: number;
    letalidad_por_siniestro: number;
    tasa_letalidad_personas_pct: number;
  };
  resumen_total: {
    siniestros: number;
    fallecidos: number;
    lesionados: number;
    vehiculos: number;
    vehiculos_danados: number;
    personas: number;
    personas_fallecidas: number;
    personas_lesionadas: number;
    letalidad_por_siniestro: number;
    tasa_letalidad_personas_pct: number;
  };
  resumen_por_anio: Array<{
    anio: number;
    es_preliminar: boolean;
    siniestros: number;
    fallecidos: number;
    lesionados: number;
    vehiculos: number;
    vehiculos_danados: number;
    personas: number;
    letalidad_por_siniestro: number;
  }>;
  calidad_datos: {
    duplicados_resueltos: {
      siniestros: number;
      vehiculos: number;
      personas: number;
      detalle_personas: Array<{
        codigo_persona_original: string;
        codigo_persona_asignado: string;
        codigo_siniestro: string;
        codigo_vehiculo: string;
        tipo_persona: string;
        gravedad: string;
        estrategia: string;
        motivo: string;
      }>;
    };
    coordenadas: {
      total_siniestros: number;
      coordenadas_validas: number;
      coordenadas_invalidas: number;
      cobertura_pct: number;
      normalizadas_simbolo_grado: number;
      bounding_box_peru: {
        lat_min: number;
        lat_max: number;
        lon_min: number;
        lon_max: number;
      };
    };
    conciliacion_fuente: {
      fallecidos_siniestros: number;
      fallecidos_personas: number;
      diferencia_fallecidos: number;
      lesionados_siniestros: number;
      lesionados_personas: number;
      diferencia_lesionados: number;
      vehiculos_danados_nulos_imputados_cero: number;
      nota_lesionados: string;
    };
  };
  tablas_parquet: Record<
    string,
    {
      filas: number;
      tamano_bytes: number;
      tamano_kb: number;
    }
  >;
  tamano_total_parquet_kb: number;
}

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  columns: string[];
  elapsedMs: number;
}
