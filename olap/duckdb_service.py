"""Servicio OLAP sobre DuckDB para la aplicación Streamlit de VíaSegura.

Consulta directamente los 11 archivos Parquet del Esquema Estrella/Constelación
versionados en ``data/warehouse/parquet/`` garantizando consistencia 100% con
las pruebas automatizadas y prevención estricta de fan-trap.
"""

from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import duckdb
import pandas as pd

ROOT_DIR = Path(__file__).resolve().parents[1]
PARQUET_DIR = ROOT_DIR / "data" / "warehouse" / "parquet"
GEOJSON_PATH = ROOT_DIR / "data" / "geo" / "peru_departamentos.geojson"
METADATA_PATH = ROOT_DIR / "data" / "warehouse" / "metadata.json"

TABLES = (
    "dim_tiempo",
    "dim_hora",
    "dim_territorio",
    "dim_tipo_siniestro",
    "dim_via",
    "dim_causa",
    "dim_vehiculo",
    "dim_persona_perfil",
    "fact_siniestros",
    "fact_vehiculos",
    "fact_personas",
)

FORBIDDEN_SQL = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|ATTACH|DETACH|COPY|EXPORT|IMPORT|PRAGMA|CALL|INSTALL|LOAD|SET)\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class OlapFilter:
    anios: tuple[int, ...] = (2021, 2022, 2023, 2024)
    macroregiones: tuple[str, ...] = ()
    departamentos: tuple[str, ...] = ()
    grupos_siniestro: tuple[str, ...] = ()
    zonas: tuple[str, ...] = ()
    redes_viales: tuple[str, ...] = ()
    categorias_vehiculo: tuple[str, ...] = ()

    @property
    def incluye_preliminar(self) -> bool:
        return 2025 in self.anios

    def is_default(self) -> bool:
        return (
            tuple(sorted(self.anios)) == (2021, 2022, 2023, 2024)
            and not self.macroregiones
            and not self.departamentos
            and not self.grupos_siniestro
            and not self.zonas
            and not self.redes_viales
            and not self.categorias_vehiculo
        )


def create_connection(parquet_dir: Path = PARQUET_DIR) -> duckdb.DuckDBPyConnection:
    """Crea una conexión DuckDB en memoria con vistas sobre los 11 Parquet."""
    con = duckdb.connect(":memory:")
    for table in TABLES:
        path = (parquet_dir / f"{table}.parquet").resolve()
        if not path.exists():
            raise FileNotFoundError(f"No se encontró el archivo Parquet requerido: {path}")
        escaped = path.as_posix().replace("'", "''")
        con.execute(f"CREATE OR REPLACE VIEW {table} AS SELECT * FROM read_parquet('{escaped}')")
    return con


def load_metadata(path: Path = METADATA_PATH) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def load_peru_geojson(path: Path = GEOJSON_PATH) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def _sql_in_str(values: tuple[str, ...]) -> str:
    escaped = ["'" + v.replace("'", "''") + "'" for v in values]
    return ", ".join(escaped)


def build_fact_siniestros_where(f: OlapFilter) -> str:
    """Construye cláusula WHERE para fact_siniestros evitando fan-trap con EXISTS."""
    clauses: list[str] = []
    if f.anios:
        years_sql = ", ".join(str(int(y)) for y in f.anios)
        clauses.append(f"dt.anio IN ({years_sql})")
    else:
        clauses.append("1 = 0")

    if f.macroregiones:
        clauses.append(f"dter.macroregion IN ({_sql_in_str(f.macroregiones)})")
    if f.departamentos:
        clauses.append(f"dter.departamento IN ({_sql_in_str(f.departamentos)})")
    if f.grupos_siniestro:
        clauses.append(f"dts.grupo_siniestro IN ({_sql_in_str(f.grupos_siniestro)})")
    if f.zonas:
        clauses.append(f"dv.zona IN ({_sql_in_str(f.zonas)})")
    if f.redes_viales:
        clauses.append(f"dv.red_vial IN ({_sql_in_str(f.redes_viales)})")
    if f.categorias_vehiculo:
        cats = _sql_in_str(f.categorias_vehiculo)
        clauses.append(
            "EXISTS ("
            "SELECT 1 FROM fact_vehiculos fv_f "
            "JOIN dim_vehiculo dveh_f ON dveh_f.vehiculo_key = fv_f.vehiculo_key "
            f"WHERE fv_f.codigo_siniestro = fs.codigo_siniestro AND dveh_f.categoria_vehiculo IN ({cats})"
            ")"
        )
    return " AND ".join(clauses) if clauses else "1 = 1"


def build_fact_vehiculos_where(f: OlapFilter) -> str:
    """Construye cláusula WHERE directa sobre fact_vehiculos."""
    clauses: list[str] = []
    if f.anios:
        years_sql = ", ".join(str(int(y)) for y in f.anios)
        clauses.append(f"dt.anio IN ({years_sql})")
    else:
        clauses.append("1 = 0")

    if f.macroregiones:
        clauses.append(f"dter.macroregion IN ({_sql_in_str(f.macroregiones)})")
    if f.departamentos:
        clauses.append(f"dter.departamento IN ({_sql_in_str(f.departamentos)})")
    if f.grupos_siniestro:
        clauses.append(f"dts.grupo_siniestro IN ({_sql_in_str(f.grupos_siniestro)})")
    if f.zonas:
        clauses.append(f"dv.zona IN ({_sql_in_str(f.zonas)})")
    if f.redes_viales:
        clauses.append(f"dv.red_vial IN ({_sql_in_str(f.redes_viales)})")
    if f.categorias_vehiculo:
        clauses.append(f"dveh.categoria_vehiculo IN ({_sql_in_str(f.categorias_vehiculo)})")
    return " AND ".join(clauses) if clauses else "1 = 1"


def build_fact_personas_where(f: OlapFilter) -> str:
    """Construye cláusula WHERE directa sobre fact_personas."""
    clauses: list[str] = []
    if f.anios:
        years_sql = ", ".join(str(int(y)) for y in f.anios)
        clauses.append(f"dt.anio IN ({years_sql})")
    else:
        clauses.append("1 = 0")

    if f.macroregiones:
        clauses.append(f"dter.macroregion IN ({_sql_in_str(f.macroregiones)})")
    if f.departamentos:
        clauses.append(f"dter.departamento IN ({_sql_in_str(f.departamentos)})")
    if f.grupos_siniestro:
        clauses.append(f"dts.grupo_siniestro IN ({_sql_in_str(f.grupos_siniestro)})")
    if f.zonas or f.redes_viales:
        sub: list[str] = []
        if f.zonas:
            sub.append(f"dv_s.zona IN ({_sql_in_str(f.zonas)})")
        if f.redes_viales:
            sub.append(f"dv_s.red_vial IN ({_sql_in_str(f.redes_viales)})")
        clauses.append(
            "EXISTS ("
            "SELECT 1 FROM fact_siniestros fs_p "
            "JOIN dim_via dv_s ON dv_s.via_key = fs_p.via_key "
            f"WHERE fs_p.codigo_siniestro = fp.codigo_siniestro AND {' AND '.join(sub)}"
            ")"
        )
    if f.categorias_vehiculo:
        clauses.append(f"dveh.categoria_vehiculo IN ({_sql_in_str(f.categorias_vehiculo)})")
    return " AND ".join(clauses) if clauses else "1 = 1"


def get_filter_options(con: duckdb.DuckDBPyConnection) -> dict[str, Any]:
    """Obtiene los dominios reales para los controles de filtros."""
    macro_depto = con.execute(
        """
        SELECT DISTINCT macroregion, departamento
        FROM dim_territorio
        ORDER BY macroregion, departamento
        """
    ).df()
    grupos = con.execute(
        "SELECT DISTINCT grupo_siniestro FROM dim_tipo_siniestro ORDER BY grupo_siniestro"
    ).df()["grupo_siniestro"].tolist()
    zonas = con.execute(
        "SELECT DISTINCT zona FROM dim_via WHERE zona <> 'NO REGISTRA' ORDER BY zona"
    ).df()["zona"].tolist()
    redes = con.execute(
        "SELECT DISTINCT red_vial FROM dim_via ORDER BY red_vial"
    ).df()["red_vial"].tolist()
    categorias = con.execute(
        "SELECT DISTINCT categoria_vehiculo FROM dim_vehiculo ORDER BY categoria_vehiculo"
    ).df()["categoria_vehiculo"].tolist()

    return {
        "macroregiones": sorted(macro_depto["macroregion"].unique().tolist()),
        "departamentos": sorted(macro_depto["departamento"].unique().tolist()),
        "macro_to_deptos": (
            macro_depto.groupby("macroregion")["departamento"].apply(list).to_dict()
        ),
        "grupos_siniestro": grupos,
        "zonas": zonas,
        "redes_viales": redes,
        "categorias_vehiculo": categorias,
    }


def query_kpis(con: duckdb.DuckDBPyConnection, f: OlapFilter) -> dict[str, float]:
    """Calcula los 4 KPIs ejecutivos consultando fact_siniestros y fact_vehiculos por separado."""
    where_s = build_fact_siniestros_where(f)
    where_v = build_fact_vehiculos_where(f)

    period_years = ", ".join(str(int(y)) for y in f.anios) if f.anios else "-1"

    row_s = con.execute(
        f"""
        SELECT
            COUNT(*)::BIGINT AS siniestros,
            COALESCE(SUM(fs.fallecidos), 0)::BIGINT AS fallecidos,
            COALESCE(SUM(fs.lesionados), 0)::BIGINT AS lesionados
        FROM fact_siniestros fs
        JOIN dim_tiempo dt ON dt.fecha_key = fs.fecha_key
        JOIN dim_territorio dter ON dter.territorio_key = fs.territorio_key
        JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fs.tipo_siniestro_key
        JOIN dim_via dv ON dv.via_key = fs.via_key
        WHERE {where_s}
        """
    ).fetchone()

    row_total = con.execute(
        f"""
        SELECT COUNT(*)::BIGINT
        FROM fact_siniestros fs
        JOIN dim_tiempo dt ON dt.fecha_key = fs.fecha_key
        WHERE dt.anio IN ({period_years})
        """
    ).fetchone()

    row_v = con.execute(
        f"""
        SELECT COUNT(*)::BIGINT AS vehiculos
        FROM fact_vehiculos fv
        JOIN dim_tiempo dt ON dt.fecha_key = fv.fecha_key
        JOIN dim_territorio dter ON dter.territorio_key = fv.territorio_key
        JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fv.tipo_siniestro_key
        JOIN dim_via dv ON dv.via_key = fv.via_key
        JOIN dim_vehiculo dveh ON dveh.vehiculo_key = fv.vehiculo_key
        WHERE {where_v}
        """
    ).fetchone()

    siniestros = int(row_s[0] or 0)
    fallecidos = int(row_s[1] or 0)
    lesionados = int(row_s[2] or 0)
    total_periodo = int(row_total[0] or 0)
    vehiculos = int(row_v[0] or 0)

    return {
        "siniestros": siniestros,
        "fallecidos": fallecidos,
        "lesionados": lesionados,
        "vehiculos": vehiculos,
        "pct_periodo": (siniestros / total_periodo * 100.0) if total_periodo > 0 else 0.0,
        "letalidad": (fallecidos / siniestros) if siniestros > 0 else 0.0,
        "lesionados_por_siniestro": (lesionados / siniestros) if siniestros > 0 else 0.0,
        "vehiculos_por_siniestro": (vehiculos / siniestros) if siniestros > 0 else 0.0,
    }


def query_temporal_drilldown(
    con: duckdb.DuckDBPyConnection,
    f: OlapFilter,
    level: str = "anio",
    selected_year: int | None = None,
    selected_quarter: str | None = None,
) -> pd.DataFrame:
    """Drill-Down / Roll-Up temporal: anio -> trimestre -> mes -> dia_semana."""
    where_s = build_fact_siniestros_where(f)
    extra = []
    if selected_year is not None and level in ("trimestre", "mes", "dia_semana"):
        extra.append(f"dt.anio = {int(selected_year)}")
    if selected_quarter is not None and level in ("mes", "dia_semana"):
        q_clean = selected_quarter.replace("'", "''")
        extra.append(f"dt.trimestre_label = '{q_clean}'")
    full_where = " AND ".join([where_s, *extra])

    if level == "anio":
        select_dim = "CAST(dt.anio AS VARCHAR) AS periodo, dt.anio AS orden"
        group_by = "dt.anio"
    elif level == "trimestre":
        select_dim = "CAST(dt.anio AS VARCHAR) || ' ' || dt.trimestre_label AS periodo, dt.anio * 10 + dt.trimestre AS orden"
        group_by = "dt.anio, dt.trimestre, dt.trimestre_label"
    elif level == "mes":
        select_dim = "dt.mes_corto || ' ' || CAST(dt.anio AS VARCHAR) AS periodo, dt.anio * 100 + dt.mes AS orden"
        group_by = "dt.anio, dt.mes, dt.mes_corto"
    else:
        select_dim = "dt.dia_semana AS periodo, dt.dia_semana_num AS orden"
        group_by = "dt.dia_semana, dt.dia_semana_num"

    return con.execute(
        f"""
        SELECT
            {select_dim},
            COUNT(*)::BIGINT AS siniestros,
            SUM(fs.fallecidos)::BIGINT AS fallecidos,
            SUM(fs.lesionados)::BIGINT AS lesionados,
            ROUND(SUM(fs.fallecidos)::DOUBLE / NULLIF(COUNT(*), 0), 2) AS letalidad
        FROM fact_siniestros fs
        JOIN dim_tiempo dt ON dt.fecha_key = fs.fecha_key
        JOIN dim_territorio dter ON dter.territorio_key = fs.territorio_key
        JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fs.tipo_siniestro_key
        JOIN dim_via dv ON dv.via_key = fs.via_key
        WHERE {full_where}
        GROUP BY {group_by}
        ORDER BY orden
        """
    ).df()


def query_heatmap_horario(
    con: duckdb.DuckDBPyConnection, f: OlapFilter, granularity: str = "franja"
) -> pd.DataFrame:
    where_s = build_fact_siniestros_where(f)
    if granularity == "hora":
        col_x = "dh.hora_label AS eje_x, dh.hora_key AS orden_x"
        group_x = "dh.hora_label, dh.hora_key"
        extra_h = "AND dh.hora_key >= 0"
    else:
        col_x = "dh.franja_horaria AS eje_x, dh.orden_franja AS orden_x"
        group_x = "dh.franja_horaria, dh.orden_franja"
        extra_h = "AND dh.orden_franja <= 4"

    return con.execute(
        f"""
        SELECT
            dt.dia_semana,
            dt.dia_semana_num,
            {col_x},
            SUM(fs.fallecidos)::BIGINT AS fallecidos,
            COUNT(*)::BIGINT AS siniestros
        FROM fact_siniestros fs
        JOIN dim_tiempo dt ON dt.fecha_key = fs.fecha_key
        JOIN dim_hora dh ON dh.hora_key = fs.hora_key
        JOIN dim_territorio dter ON dter.territorio_key = fs.territorio_key
        JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fs.tipo_siniestro_key
        JOIN dim_via dv ON dv.via_key = fs.via_key
        WHERE {where_s} {extra_h}
        GROUP BY dt.dia_semana, dt.dia_semana_num, {group_x}
        ORDER BY dt.dia_semana_num, orden_x
        """
    ).df()


def query_causas_y_clases(
    con: duckdb.DuckDBPyConnection, f: OlapFilter
) -> tuple[pd.DataFrame, pd.DataFrame]:
    where_s = build_fact_siniestros_where(f)
    df_causas = con.execute(
        f"""
        SELECT
            dc.factor_principal,
            COUNT(*)::BIGINT AS siniestros,
            SUM(fs.fallecidos)::BIGINT AS fallecidos
        FROM fact_siniestros fs
        JOIN dim_tiempo dt ON dt.fecha_key = fs.fecha_key
        JOIN dim_territorio dter ON dter.territorio_key = fs.territorio_key
        JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fs.tipo_siniestro_key
        JOIN dim_via dv ON dv.via_key = fs.via_key
        JOIN dim_causa dc ON dc.causa_key = fs.causa_key
        WHERE {where_s}
        GROUP BY dc.factor_principal
        ORDER BY fallecidos DESC
        LIMIT 8
        """
    ).df()

    df_clases = con.execute(
        f"""
        SELECT
            dts.clase_siniestro,
            COUNT(*)::BIGINT AS siniestros,
            SUM(fs.fallecidos)::BIGINT AS fallecidos
        FROM fact_siniestros fs
        JOIN dim_tiempo dt ON dt.fecha_key = fs.fecha_key
        JOIN dim_territorio dter ON dter.territorio_key = fs.territorio_key
        JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fs.tipo_siniestro_key
        JOIN dim_via dv ON dv.via_key = fs.via_key
        WHERE {where_s}
        GROUP BY dts.clase_siniestro
        ORDER BY fallecidos DESC
        LIMIT 8
        """
    ).df()
    return df_causas, df_clases


def query_geo_departamentos(con: duckdb.DuckDBPyConnection, f: OlapFilter) -> pd.DataFrame:
    """Devuelve SIEMPRE los 25 departamentos del Perú (con 0 cuando el filtro no tiene registros)
    para que el mapa coroplético nunca pierda polígonos ni quede incompleto."""
    where_s = build_fact_siniestros_where(f)
    return con.execute(
        f"""
        WITH all_deps AS (
            SELECT DISTINCT
                departamento,
                departamento_geo,
                macroregion
            FROM dim_territorio
        ),
        agg AS (
            SELECT
                dter.departamento_geo,
                COUNT(*)::BIGINT AS siniestros,
                SUM(fs.fallecidos)::BIGINT AS fallecidos,
                SUM(fs.lesionados)::BIGINT AS lesionados
            FROM fact_siniestros fs
            JOIN dim_tiempo dt ON dt.fecha_key = fs.fecha_key
            JOIN dim_territorio dter ON dter.territorio_key = fs.territorio_key
            JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fs.tipo_siniestro_key
            JOIN dim_via dv ON dv.via_key = fs.via_key
            WHERE {where_s}
            GROUP BY dter.departamento_geo
        ),
        base AS (
            SELECT
                ad.departamento,
                ad.departamento_geo,
                ad.macroregion,
                COALESCE(a.siniestros, 0)::BIGINT AS siniestros,
                COALESCE(a.fallecidos, 0)::BIGINT AS fallecidos,
                COALESCE(a.lesionados, 0)::BIGINT AS lesionados,
                COALESCE(ROUND(a.fallecidos::DOUBLE / NULLIF(a.siniestros, 0), 2), 0.0) AS letalidad
            FROM all_deps ad
            LEFT JOIN agg a ON a.departamento_geo = ad.departamento_geo
        )
        SELECT
            *,
            COALESCE(ROUND(fallecidos * 100.0 / NULLIF(SUM(fallecidos) OVER (), 0), 2), 0.0) AS pct_fallecidos,
            COALESCE(
                ROUND(
                    SUM(fallecidos) OVER (ORDER BY fallecidos DESC, departamento) * 100.0
                    / NULLIF(SUM(fallecidos) OVER (), 0),
                    2
                ),
                0.0
            ) AS pct_acumulado
        FROM base
        ORDER BY fallecidos DESC, departamento
        """
    ).df()


def query_geo_drilldown(
    con: duckdb.DuckDBPyConnection,
    f: OlapFilter,
    macroregion: str | None = None,
    departamento: str | None = None,
    provincia: str | None = None,
) -> tuple[str, pd.DataFrame]:
    where_s = build_fact_siniestros_where(f)
    extra = []
    if macroregion:
        extra.append(f"dter.macroregion = '{macroregion.replace(chr(39), chr(39)*2)}'")
    if departamento:
        extra.append(f"dter.departamento = '{departamento.replace(chr(39), chr(39)*2)}'")
    if provincia:
        extra.append(f"dter.provincia = '{provincia.replace(chr(39), chr(39)*2)}'")

    if provincia:
        col = "dter.distrito"
        level_label = "Distrito"
    elif departamento:
        col = "dter.provincia"
        level_label = "Provincia"
    elif macroregion:
        col = "dter.departamento"
        level_label = "Departamento"
    else:
        col = "dter.macroregion"
        level_label = "Macroregión"

    full_where = " AND ".join([where_s, *extra])
    df = con.execute(
        f"""
        SELECT
            {col} AS territorio,
            COUNT(*)::BIGINT AS siniestros,
            SUM(fs.fallecidos)::BIGINT AS fallecidos,
            SUM(fs.lesionados)::BIGINT AS lesionados,
            ROUND(SUM(fs.fallecidos)::DOUBLE / NULLIF(COUNT(*), 0), 2) AS letalidad
        FROM fact_siniestros fs
        JOIN dim_tiempo dt ON dt.fecha_key = fs.fecha_key
        JOIN dim_territorio dter ON dter.territorio_key = fs.territorio_key
        JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fs.tipo_siniestro_key
        JOIN dim_via dv ON dv.via_key = fs.via_key
        WHERE {full_where}
        GROUP BY {col}
        ORDER BY fallecidos DESC
        LIMIT 25
        """
    ).df()
    return level_label, df


def query_gps_points(
    con: duckdb.DuckDBPyConnection, f: OlapFilter, limit: int = 3500
) -> pd.DataFrame:
    where_s = build_fact_siniestros_where(f)
    return con.execute(
        f"""
        SELECT
            fs.codigo_siniestro,
            fs.lat,
            fs.lon,
            fs.fallecidos,
            fs.lesionados,
            dter.departamento,
            dter.provincia,
            dter.distrito,
            dts.clase_siniestro,
            dt.anio,
            CASE WHEN fs.fallecidos >= 3 THEN 'Multifatal (3+ fallecidos)' ELSE 'Siniestro fatal (1-2)' END AS severidad
        FROM fact_siniestros fs
        JOIN dim_tiempo dt ON dt.fecha_key = fs.fecha_key
        JOIN dim_territorio dter ON dter.territorio_key = fs.territorio_key
        JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fs.tipo_siniestro_key
        JOIN dim_via dv ON dv.via_key = fs.via_key
        WHERE {where_s} AND fs.coord_valida = TRUE
        ORDER BY fs.fallecidos DESC, fs.fecha_key DESC
        LIMIT {int(limit)}
        """
    ).df()


PIVOT_ROW_DIMS: dict[str, tuple[str, str]] = {
    "Macroregión": ("dter.macroregion", ""),
    "Departamento": ("dter.departamento", ""),
    "Grupo de Siniestro": ("dts.grupo_siniestro", ""),
    "Clase de Siniestro": ("dts.clase_siniestro", ""),
    "Zona (Urbana / Rural)": ("dv.zona", ""),
    "Red Vial": ("dv.red_vial", ""),
    "Tipo de Vía": ("dv.tipo_via", ""),
    "Factor Principal": ("dc.factor_principal", "JOIN dim_causa dc ON dc.causa_key = fs.causa_key"),
    "Franja Horaria": ("dh.franja_horaria", "JOIN dim_hora dh ON dh.hora_key = fs.hora_key"),
    "Categoría de Vehículo (Principal)": (
        "dveh_p.categoria_vehiculo",
        "JOIN dim_vehiculo dveh_p ON dveh_p.vehiculo_key = fs.vehiculo_principal_key",
    ),
}

PIVOT_COL_DIMS: dict[str, tuple[str, str]] = {
    "Año": ("CAST(dt.anio AS VARCHAR)", ""),
    "Trimestre": ("dt.trimestre_label", ""),
    "Zona": ("dv.zona", ""),
    "Grupo de Siniestro": ("dts.grupo_siniestro", ""),
    "Franja Horaria": ("dh.franja_horaria", "JOIN dim_hora dh ON dh.hora_key = fs.hora_key"),
    "Macroregión": ("dter.macroregion", ""),
}

PIVOT_METRICS: dict[str, str] = {
    "Fallecidos": "SUM(fs.fallecidos)::DOUBLE",
    "Siniestros Fatales": "COUNT(*)::DOUBLE",
    "Lesionados": "SUM(fs.lesionados)::DOUBLE",
    "Letalidad (Fall./Sin.)": "ROUND(SUM(fs.fallecidos)::DOUBLE / NULLIF(COUNT(*), 0), 2)",
}


def query_pivot_cube(
    con: duckdb.DuckDBPyConnection,
    f: OlapFilter,
    row_dim_label: str,
    col_dim_label: str,
    metric_label: str,
) -> tuple[pd.DataFrame, str]:
    """Ejecuta un cubo OLAP real usando GROUP BY CUBE en DuckDB y arma la tabla pivote con totales."""
    row_expr, row_join = PIVOT_ROW_DIMS[row_dim_label]
    col_expr, col_join = PIVOT_COL_DIMS[col_dim_label]
    metric_expr = PIVOT_METRICS[metric_label]
    where_s = build_fact_siniestros_where(f)

    extra_joins = []
    for j in (row_join, col_join):
        if j and j not in extra_joins:
            extra_joins.append(j)
    joins_sql = "\n".join(extra_joins)

    sql = f"""
SELECT
    CASE WHEN GROUPING(fila) = 1 THEN 'TOTAL GENERAL' ELSE fila END AS fila,
    CASE WHEN GROUPING(columna) = 1 THEN 'Total' ELSE columna END AS columna,
    {metric_expr} AS valor
FROM (
    SELECT
        fs.fallecidos,
        fs.lesionados,
        {row_expr} AS fila,
        {col_expr} AS columna
    FROM fact_siniestros fs
    JOIN dim_tiempo dt ON dt.fecha_key = fs.fecha_key
    JOIN dim_territorio dter ON dter.territorio_key = fs.territorio_key
    JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fs.tipo_siniestro_key
    JOIN dim_via dv ON dv.via_key = fs.via_key
    {joins_sql}
    WHERE {where_s}
) fs
GROUP BY CUBE (fila, columna)
""".strip()

    raw = con.execute(sql).df()
    if raw.empty:
        return pd.DataFrame(), sql

    pivot = raw.pivot(index="fila", columns="columna", values="valor").fillna(0)
    col_order = [c for c in sorted(pivot.columns) if c != "Total"]
    if "Total" in pivot.columns:
        col_order.append("Total")
    pivot = pivot[col_order]

    body_rows = [idx for idx in pivot.index if idx != "TOTAL GENERAL"]
    if "Total" in pivot.columns:
        body_rows = sorted(body_rows, key=lambda r: float(pivot.loc[r, "Total"]), reverse=True)
    if "TOTAL GENERAL" in pivot.index:
        body_rows.append("TOTAL GENERAL")
    pivot = pivot.loc[body_rows]
    pivot.index.name = row_dim_label
    return pivot, sql


def query_flota_y_victimas(
    con: duckdb.DuckDBPyConnection, f: OlapFilter
) -> dict[str, pd.DataFrame]:
    """Consultas sobre fact_vehiculos y fact_personas (constelación Kimball sin fan-trap)."""
    where_v = build_fact_vehiculos_where(f)
    where_p = build_fact_personas_where(f)

    veh_cat = con.execute(
        f"""
        SELECT
            dveh.categoria_vehiculo,
            COUNT(*)::BIGINT AS vehiculos,
            COUNT(DISTINCT fv.codigo_siniestro)::BIGINT AS siniestros_unicos
        FROM fact_vehiculos fv
        JOIN dim_tiempo dt ON dt.fecha_key = fv.fecha_key
        JOIN dim_territorio dter ON dter.territorio_key = fv.territorio_key
        JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fv.tipo_siniestro_key
        JOIN dim_via dv ON dv.via_key = fv.via_key
        JOIN dim_vehiculo dveh ON dveh.vehiculo_key = fv.vehiculo_key
        WHERE {where_v}
        GROUP BY dveh.categoria_vehiculo
        ORDER BY vehiculos DESC
        """
    ).df()

    veh_tipo = con.execute(
        f"""
        SELECT
            dveh.tipo_vehiculo,
            COUNT(*)::BIGINT AS vehiculos
        FROM fact_vehiculos fv
        JOIN dim_tiempo dt ON dt.fecha_key = fv.fecha_key
        JOIN dim_territorio dter ON dter.territorio_key = fv.territorio_key
        JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fv.tipo_siniestro_key
        JOIN dim_via dv ON dv.via_key = fv.via_key
        JOIN dim_vehiculo dveh ON dveh.vehiculo_key = fv.vehiculo_key
        WHERE {where_v}
        GROUP BY dveh.tipo_vehiculo
        ORDER BY vehiculos DESC
        LIMIT 10
        """
    ).df()

    veh_modalidad = con.execute(
        f"""
        SELECT
            dveh.modalidad_transporte,
            COUNT(*)::BIGINT AS vehiculos
        FROM fact_vehiculos fv
        JOIN dim_tiempo dt ON dt.fecha_key = fv.fecha_key
        JOIN dim_territorio dter ON dter.territorio_key = fv.territorio_key
        JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fv.tipo_siniestro_key
        JOIN dim_via dv ON dv.via_key = fv.via_key
        JOIN dim_vehiculo dveh ON dveh.vehiculo_key = fv.vehiculo_key
        WHERE {where_v}
        GROUP BY dveh.modalidad_transporte
        ORDER BY vehiculos DESC
        LIMIT 8
        """
    ).df()

    veh_situacion = con.execute(
        f"""
        SELECT
            dveh.situacion_vehiculo,
            COUNT(*)::BIGINT AS vehiculos
        FROM fact_vehiculos fv
        JOIN dim_tiempo dt ON dt.fecha_key = fv.fecha_key
        JOIN dim_territorio dter ON dter.territorio_key = fv.territorio_key
        JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fv.tipo_siniestro_key
        JOIN dim_via dv ON dv.via_key = fv.via_key
        JOIN dim_vehiculo dveh ON dveh.vehiculo_key = fv.vehiculo_key
        WHERE {where_v}
        GROUP BY dveh.situacion_vehiculo
        ORDER BY vehiculos DESC
        """
    ).df()

    pers_rol = con.execute(
        f"""
        SELECT
            dp.tipo_persona,
            SUM(fp.es_fallecido)::BIGINT AS fallecidos,
            SUM(fp.es_lesionado)::BIGINT AS lesionados,
            COUNT(*)::BIGINT AS total_personas,
            ROUND(SUM(fp.es_fallecido) * 100.0 / NULLIF(COUNT(*), 0), 1) AS tasa_letalidad_pct
        FROM fact_personas fp
        JOIN dim_tiempo dt ON dt.fecha_key = fp.fecha_key
        JOIN dim_territorio dter ON dter.territorio_key = fp.territorio_key
        JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fp.tipo_siniestro_key
        JOIN dim_vehiculo dveh ON dveh.vehiculo_key = fp.vehiculo_key
        JOIN dim_persona_perfil dp ON dp.persona_perfil_key = fp.persona_perfil_key
        WHERE {where_p}
        GROUP BY dp.tipo_persona
        ORDER BY fallecidos DESC
        LIMIT 6
        """
    ).df()

    pers_piramide = con.execute(
        f"""
        SELECT
            dp.grupo_etario,
            dp.sexo,
            SUM(fp.es_fallecido)::BIGINT AS fallecidos
        FROM fact_personas fp
        JOIN dim_tiempo dt ON dt.fecha_key = fp.fecha_key
        JOIN dim_territorio dter ON dter.territorio_key = fp.territorio_key
        JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fp.tipo_siniestro_key
        JOIN dim_vehiculo dveh ON dveh.vehiculo_key = fp.vehiculo_key
        JOIN dim_persona_perfil dp ON dp.persona_perfil_key = fp.persona_perfil_key
        WHERE {where_p} AND dp.sexo IN ('MASCULINO', 'FEMENINO')
        GROUP BY dp.grupo_etario, dp.sexo
        ORDER BY dp.grupo_etario
        """
    ).df()

    return {
        "veh_cat": veh_cat,
        "veh_tipo": veh_tipo,
        "veh_modalidad": veh_modalidad,
        "veh_situacion": veh_situacion,
        "pers_rol": pers_rol,
        "pers_piramide": pers_piramide,
    }


GUIDED_QUERIES: list[dict[str, str]] = [
    {
        "id": "pareto",
        "tag": "Pareto 80/20",
        "question": "¿Qué departamentos concentran el 80% de los fallecidos?",
        "explanation": "Ordena los 25 departamentos del Perú por número de fallecidos (2021–2024) y calcula el porcentaje acumulado usando funciones de ventana SQL.",
        "sql": """WITH dep AS (
    SELECT
        dter.departamento,
        dter.macroregion,
        COUNT(*)::BIGINT AS siniestros,
        SUM(fs.fallecidos)::BIGINT AS fallecidos
    FROM fact_siniestros fs
    JOIN dim_territorio dter ON dter.territorio_key = fs.territorio_key
    WHERE NOT fs.es_preliminar
    GROUP BY dter.departamento, dter.macroregion
)
SELECT
    RANK() OVER (ORDER BY fallecidos DESC) AS ranking,
    departamento,
    macroregion,
    siniestros,
    fallecidos,
    ROUND(fallecidos * 100.0 / SUM(fallecidos) OVER (), 2) AS pct_nacional,
    ROUND(
        SUM(fallecidos) OVER (ORDER BY fallecidos DESC, departamento) * 100.0
        / SUM(fallecidos) OVER (),
        2
    ) AS pct_acumulado
FROM dep
ORDER BY fallecidos DESC, departamento;""",
    },
    {
        "id": "pivot",
        "tag": "Pivot",
        "question": "¿Cómo evolucionan los fallecidos por macroregión y año?",
        "explanation": "Usa el operador PIVOT nativo de DuckDB para comparar los fallecidos de cada macroregión entre 2021 y 2024 en una sola tabla cruzada.",
        "sql": """WITH base AS (
    SELECT
        dter.macroregion,
        dt.anio,
        fs.fallecidos
    FROM fact_siniestros fs
    JOIN dim_tiempo dt ON dt.fecha_key = fs.fecha_key
    JOIN dim_territorio dter ON dter.territorio_key = fs.territorio_key
    WHERE NOT fs.es_preliminar
)
SELECT
    macroregion,
    "2021", "2022", "2023", "2024",
    ("2021" + "2022" + "2023" + "2024") AS total_2021_2024
FROM (
    PIVOT base
    ON anio
    USING SUM(fallecidos)
    GROUP BY macroregion
)
ORDER BY total_2021_2024 DESC;""",
    },
    {
        "id": "slice",
        "tag": "Slice",
        "question": "¿Qué ocurre en carreteras y zonas rurales por año?",
        "explanation": "Operación SLICE sobre la dimensión Zona = RURAL para evaluar cómo cambia la siniestralidad y la letalidad en vías rurales.",
        "sql": """SELECT
    dt.anio,
    COUNT(*)::BIGINT AS siniestros_rurales,
    SUM(fs.fallecidos)::BIGINT AS fallecidos_rurales,
    SUM(fs.lesionados)::BIGINT AS lesionados_rurales,
    ROUND(SUM(fs.fallecidos)::DOUBLE / NULLIF(COUNT(*), 0), 2) AS letalidad
FROM fact_siniestros fs
JOIN dim_tiempo dt ON dt.fecha_key = fs.fecha_key
JOIN dim_via dv ON dv.via_key = fs.via_key
WHERE NOT fs.es_preliminar AND dv.zona = 'RURAL'
GROUP BY dt.anio
ORDER BY dt.anio;""",
    },
    {
        "id": "dice",
        "tag": "Dice",
        "question": "¿Cómo se concentran los atropellos nocturnos en Lima vs Norte?",
        "explanation": "Operación DICE combinando 3 dimensiones simultáneas: grupo Atropello, horario nocturno (18:00–05:59) y macroregiones Lima y Callao vs Norte.",
        "sql": """SELECT
    dter.macroregion,
    dh.franja_horaria,
    COUNT(*)::BIGINT AS siniestros,
    SUM(fs.fallecidos)::BIGINT AS fallecidos,
    ROUND(SUM(fs.fallecidos)::DOUBLE / NULLIF(COUNT(*), 0), 2) AS letalidad
FROM fact_siniestros fs
JOIN dim_territorio dter ON dter.territorio_key = fs.territorio_key
JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fs.tipo_siniestro_key
JOIN dim_hora dh ON dh.hora_key = fs.hora_key
WHERE NOT fs.es_preliminar
  AND dts.grupo_siniestro = 'Atropello'
  AND dh.franja_horaria IN ('18-23 Noche', '00-05 Madrugada')
  AND dter.macroregion IN ('Lima y Callao', 'Norte')
GROUP BY dter.macroregion, dh.franja_horaria
ORDER BY fallecidos DESC;""",
    },
    {
        "id": "rollup",
        "tag": "Roll-Up",
        "question": "¿Cuál es el desglose jerárquico con subtotales por territorio?",
        "explanation": "Operación ROLLUP en DuckDB que genera en un solo escaneo el detalle por departamento, los subtotales por macroregión y el total nacional.",
        "sql": """SELECT
    CASE WHEN GROUPING(dter.macroregion) = 1 THEN 'TOTAL NACIONAL' ELSE dter.macroregion END AS macroregion,
    CASE WHEN GROUPING(dter.departamento) = 1 THEN 'Subtotal' ELSE dter.departamento END AS departamento,
    COUNT(*)::BIGINT AS siniestros,
    SUM(fs.fallecidos)::BIGINT AS fallecidos
FROM fact_siniestros fs
JOIN dim_territorio dter ON dter.territorio_key = fs.territorio_key
WHERE NOT fs.es_preliminar
GROUP BY ROLLUP (dter.macroregion, dter.departamento)
ORDER BY GROUPING(dter.macroregion), dter.macroregion, GROUPING(dter.departamento), fallecidos DESC;""",
    },
    {
        "id": "cube",
        "tag": "Cube",
        "question": "¿Qué combinaciones de zona y tipo de siniestro son más letales?",
        "explanation": "Operación CUBE que evalúa todas las combinaciones marginales de Zona (Urbana/Rural) y Grupo de Siniestro, destacando Despiste rural.",
        "sql": """SELECT
    CASE WHEN GROUPING(dv.zona) = 1 THEN 'TODAS LAS ZONAS' ELSE dv.zona END AS zona,
    CASE WHEN GROUPING(dts.grupo_siniestro) = 1 THEN 'TODOS LOS GRUPOS' ELSE dts.grupo_siniestro END AS grupo_siniestro,
    COUNT(*)::BIGINT AS siniestros,
    SUM(fs.fallecidos)::BIGINT AS fallecidos,
    ROUND(SUM(fs.fallecidos)::DOUBLE / NULLIF(COUNT(*), 0), 2) AS letalidad
FROM fact_siniestros fs
JOIN dim_via dv ON dv.via_key = fs.via_key
JOIN dim_tipo_siniestro dts ON dts.tipo_siniestro_key = fs.tipo_siniestro_key
WHERE NOT fs.es_preliminar
GROUP BY CUBE (dv.zona, dts.grupo_siniestro)
ORDER BY GROUPING(dv.zona), GROUPING(dts.grupo_siniestro), fallecidos DESC;""",
    },
    {
        "id": "constelacion",
        "tag": "Constelación",
        "question": "¿Qué perfiles de víctimas (peatones, conductores, edades) sufren más?",
        "explanation": "Consulta sobre la tabla de hechos fact_personas conciliada al 100% con fact_siniestros (10,070 fallecidos en 2021–2024).",
        "sql": """SELECT
    dp.tipo_persona,
    dp.grupo_etario,
    COUNT(*)::BIGINT AS personas_involucradas,
    SUM(fp.es_fallecido)::BIGINT AS fallecidos,
    ROUND(SUM(fp.es_fallecido) * 100.0 / NULLIF(COUNT(*), 0), 1) AS letalidad_pct
FROM fact_personas fp
JOIN dim_persona_perfil dp ON dp.persona_perfil_key = fp.persona_perfil_key
WHERE NOT fp.es_preliminar
GROUP BY dp.tipo_persona, dp.grupo_etario
ORDER BY fallecidos DESC
LIMIT 15;""",
    },
    {
        "id": "antifantrap",
        "tag": "Anti Fan-Trap",
        "question": "¿Por qué no debemos unir siniestros y vehículos directamente?",
        "explanation": "Demuestra por qué el modelo usa una constelación Kimball: un JOIN ingenuo entre siniestros y vehículos infla los fallecidos en +4,047 (+40.19%).",
        "sql": """SELECT
    '1. Consulta correcta (fact_siniestros)' AS metodo,
    COUNT(*)::BIGINT AS filas_leidas,
    SUM(fallecidos)::BIGINT AS fallecidos_calculados,
    0::BIGINT AS sobreestimacion
FROM fact_siniestros
WHERE NOT es_preliminar
UNION ALL
SELECT
    '2. JOIN ingenuo (fact_siniestros × fact_vehiculos) — FAN-TRAP' AS metodo,
    COUNT(*)::BIGINT AS filas_leidas,
    SUM(fs.fallecidos)::BIGINT AS fallecidos_calculados,
    (SUM(fs.fallecidos) - (SELECT SUM(fallecidos) FROM fact_siniestros WHERE NOT es_preliminar))::BIGINT AS sobreestimacion
FROM fact_siniestros fs
JOIN fact_vehiculos fv ON fv.codigo_siniestro = fs.codigo_siniestro
WHERE NOT fs.es_preliminar;""",
    },
]


def run_readonly_sql(
    con: duckdb.DuckDBPyConnection, sql: str
) -> tuple[pd.DataFrame, float]:
    """Ejecuta una consulta SQL de solo lectura sobre DuckDB devolviendo DataFrame y tiempo en ms."""
    cleaned = sql.strip()
    if not cleaned:
        raise ValueError("Ingresa una consulta SQL de lectura (SELECT, WITH, PIVOT o DESCRIBE).")
    if FORBIDDEN_SQL.search(cleaned):
        raise ValueError("Por seguridad, solo se permiten consultas SQL de solo lectura.")
    t0 = time.perf_counter()
    df = con.execute(cleaned).df()
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return df, elapsed_ms
