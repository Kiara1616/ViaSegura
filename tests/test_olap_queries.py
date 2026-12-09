"""Pruebas automatizadas de la librería canónica SQL OLAP (`olap/queries.sql`).

Carga los 11 archivos Parquet de `data/warehouse/parquet/` como vistas en DuckDB
en memoria, parsea y ejecuta todas las consultas etiquetadas con `-- @name:`,
valida conciliación exacta (ROLLUP, CUBE, GROUPING SETS, PIVOT, Pareto, Heatmap,
Flota, Víctimas) y demuestra cuantitativamente la prevención del fan-trap.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import duckdb
import pytest

PROJECT_ROOT = Path(__file__).resolve().parent.parent
PARQUET_DIR = PROJECT_ROOT / "data" / "warehouse" / "parquet"
METADATA_PATH = PROJECT_ROOT / "data" / "warehouse" / "metadata.json"
QUERIES_SQL_PATH = PROJECT_ROOT / "olap" / "queries.sql"

WAREHOUSE_TABLES: tuple[str, ...] = (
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

EXPECTED_QUERY_NAMES: tuple[str, ...] = (
    "01_kpis_consolidado_slice",
    "02_dice_multidimensional",
    "03_drilldown_tiempo_anio_trimestre_mes",
    "04_drilldown_territorio_macro_depto_prov",
    "05_rollup_territorio_tiempo",
    "06_cube_zona_clase_anio",
    "07_grouping_sets_multidimensional",
    "08_pivot_macroregion_anio",
    "09_pareto_departamentos",
    "10_heatmap_dia_franja_horaria",
    "11_flota_sin_fantrap",
    "12_victimas_perfil_demografico",
)


def parse_named_queries(sql_path: Path = QUERIES_SQL_PATH) -> dict[str, str]:
    """Extrae bloques SQL delimitados por comentarios `-- @name: <id>`."""
    raw = sql_path.read_text(encoding="utf-8")
    parts = re.split(r"(?m)^--\s*@name:\s*", raw)[1:]
    parsed: dict[str, str] = {}
    for block in parts:
        lines = block.splitlines()
        name = lines[0].strip()
        sql_body = "\n".join(lines[1:]).strip()
        assert name, "Se encontró una etiqueta `-- @name:` vacía."
        assert name not in parsed, f"Identificador de consulta duplicado: {name}"
        assert sql_body, f"Consulta SQL vacía para `{name}`."
        parsed[name] = sql_body
    return parsed


QUERIES_MAP = parse_named_queries()


@pytest.fixture(scope="module")
def con() -> duckdb.DuckDBPyConnection:
    """Conexión DuckDB en memoria sobre los 11 Parquet de data/warehouse/parquet/."""
    conn = duckdb.connect(":memory:")
    for table in WAREHOUSE_TABLES:
        pq = PARQUET_DIR / f"{table}.parquet"
        assert pq.exists(), f"No se encontró el archivo Parquet requerido: {pq}"
        conn.execute(f"CREATE VIEW {table} AS SELECT * FROM read_parquet('{pq.as_posix()}')")
    yield conn
    conn.close()


@pytest.fixture(scope="module")
def metadata() -> dict:
    return json.loads(METADATA_PATH.read_text(encoding="utf-8"))


# ---------------------------------------------------------------------------
# 1. Integridad del catálogo SQL y ejecución sin errores de las 12 consultas
# ---------------------------------------------------------------------------


def test_all_expected_olap_queries_are_present():
    assert tuple(QUERIES_MAP.keys()) == EXPECTED_QUERY_NAMES


@pytest.mark.parametrize("query_name", EXPECTED_QUERY_NAMES)
def test_olap_query_executes_and_returns_rows(
    con: duckdb.DuckDBPyConnection,
    query_name: str,
):
    cursor = con.execute(QUERIES_MAP[query_name])
    columns = [d[0] for d in cursor.description]
    rows = cursor.fetchall()
    assert len(columns) > 0, f"{query_name} no devolvió columnas."
    assert len(rows) > 0, f"{query_name} devolvió 0 filas."


# ---------------------------------------------------------------------------
# 2. Conciliación exacta de SLICE, DRILL-DOWN, ROLLUP, CUBE, GROUPING SETS, PIVOT
# ---------------------------------------------------------------------------


def test_slice_kpis_reconcile_with_fact_siniestros_and_metadata(
    con: duckdb.DuckDBPyConnection,
    metadata: dict,
):
    rows = con.execute(QUERIES_MAP["01_kpis_consolidado_slice"]).fetchall()
    assert len(rows) == 1
    (
        anio_ini,
        anio_fin,
        siniestros,
        fallecidos,
        lesionados,
        vehiculos,
        vehiculos_danados,
        personas,
        letalidad_sin,
        tasa_let_per,
        _prom_veh,
    ) = rows[0]

    r2124 = metadata["resumen_2021_2024"]
    assert (anio_ini, anio_fin) == (2021, 2024)
    assert siniestros == 8428 == r2124["siniestros"]
    assert fallecidos == 10070 == r2124["fallecidos"]
    assert lesionados == 7256 == r2124["lesionados"]
    assert vehiculos == 11743 == r2124["vehiculos"]
    assert vehiculos_danados == 7517 == r2124["vehiculos_danados"]
    assert personas == 23502 == r2124["personas"]
    assert letalidad_sin == pytest.approx(r2124["letalidad_por_siniestro"], abs=1e-4)
    assert tasa_let_per == pytest.approx(r2124["tasa_letalidad_personas_pct"], abs=1e-2)


def test_drilldown_tiempo_covers_48_months_and_reconciles(con: duckdb.DuckDBPyConnection):
    rows = con.execute(QUERIES_MAP["03_drilldown_tiempo_anio_trimestre_mes"]).fetchall()
    assert len(rows) == 48  # 4 años consolidados x 12 meses
    assert sum(r[4] for r in rows) == 8428
    assert sum(r[5] for r in rows) == 10070
    # 2021 no tiene año previo; 2022-2024 sí tienen variación YoY calculada
    yoy_2021 = [r[10] for r in rows if r[0] == 2021]
    yoy_2022_2024 = [r[10] for r in rows if r[0] >= 2022]
    assert all(v is None for v in yoy_2021)
    assert all(v is not None for v in yoy_2022_2024)


def test_rollup_reconciles_all_hierarchical_levels(con: duckdb.DuckDBPyConnection):
    rows = con.execute(QUERIES_MAP["05_rollup_territorio_tiempo"]).fetchall()

    by_level: dict[str, list[tuple]] = {}
    for row in rows:
        by_level.setdefault(row[3], []).append(row)

    assert set(by_level.keys()) == {
        "TOTAL_GENERAL",
        "SUBTOTAL_ANIO",
        "SUBTOTAL_MACROREGION",
        "DETALLE_DEPARTAMENTO",
    }
    assert len(by_level["TOTAL_GENERAL"]) == 1
    assert len(by_level["SUBTOTAL_ANIO"]) == 4

    # Cada nivel jerárquico del ROLLUP debe sumar exactamente 8,428 siniestros y 10,070 fallecidos
    for level, level_rows in by_level.items():
        sum_sin = sum(r[7] for r in level_rows)
        sum_fall = sum(r[8] for r in level_rows)
        sum_les = sum(r[9] for r in level_rows)
        assert sum_sin == 8428, f"Descuadre de siniestros en nivel {level}: {sum_sin}"
        assert sum_fall == 10070, f"Descuadre de fallecidos en nivel {level}: {sum_fall}"
        assert sum_les == 7256, f"Descuadre de lesionados en nivel {level}: {sum_les}"


def test_cube_reconciles_all_marginal_combinations(con: duckdb.DuckDBPyConnection):
    rows = con.execute(QUERIES_MAP["06_cube_zona_clase_anio"]).fetchall()
    by_level: dict[str, list[tuple]] = {}
    for row in rows:
        by_level.setdefault(row[2], []).append(row)

    assert set(by_level.keys()) == {
        "TOTAL_GENERAL",
        "SUBTOTAL_ZONA",
        "SUBTOTAL_GRUPO_SINIESTRO",
        "CELDA_ZONA_GRUPO",
    }
    for level, level_rows in by_level.items():
        assert sum(r[5] for r in level_rows) == 8428, f"Descuadre siniestros en CUBE/{level}"
        assert sum(r[6] for r in level_rows) == 10070, f"Descuadre fallecidos en CUBE/{level}"


def test_grouping_sets_reconcile_across_every_axis(con: duckdb.DuckDBPyConnection):
    rows = con.execute(QUERIES_MAP["07_grouping_sets_multidimensional"]).fetchall()
    by_axis: dict[str, list[tuple]] = {}
    for row in rows:
        by_axis.setdefault(row[0], []).append(row)

    assert set(by_axis.keys()) == {"ANIO", "MACROREGION", "GRUPO_SINIESTRO", "TOTAL_GENERAL"}
    for axis, axis_rows in by_axis.items():
        assert sum(r[2] for r in axis_rows) == 8428, f"Descuadre siniestros en eje {axis}"
        assert sum(r[3] for r in axis_rows) == 10070, f"Descuadre fallecidos en eje {axis}"


def test_pivot_macroregion_anio_sums_exactly_10070(con: duckdb.DuckDBPyConnection):
    cursor = con.execute(QUERIES_MAP["08_pivot_macroregion_anio"])
    cols = [d[0] for d in cursor.description]
    rows = cursor.fetchall()

    assert cols[:6] == ["macroregion", "2021", "2022", "2023", "2024", "total_fallecidos"]
    assert len(rows) == 5

    # Conciliación horizontal (cada fila) y vertical (cada año y total general)
    for r in rows:
        assert r[1] + r[2] + r[3] + r[4] == r[5]

    assert sum(r[1] for r in rows) == 2826
    assert sum(r[2] for r in rows) == 2970
    assert sum(r[3] for r in rows) == 2382
    assert sum(r[4] for r in rows) == 1892
    assert sum(r[5] for r in rows) == 10070


def test_pareto_heatmap_flota_and_victimas_reconcile(con: duckdb.DuckDBPyConnection):
    # Pareto 80/20 sobre 25 departamentos
    pareto_rows = con.execute(QUERIES_MAP["09_pareto_departamentos"]).fetchall()
    assert len(pareto_rows) == 25
    assert pareto_rows[-1][9] == 10070
    assert pareto_rows[-1][10] == pytest.approx(100.0, abs=0.01)
    core_80 = [r for r in pareto_rows if r[11] == "Core 80%"]
    assert len(core_80) == 11
    assert core_80[-1][10] >= 80.0

    # Heatmap Día x Franja
    hm_rows = con.execute(QUERIES_MAP["10_heatmap_dia_franja_horaria"]).fetchall()
    assert len(hm_rows) == 28  # 7 días x 4 franjas con registros
    assert sum(r[6] for r in hm_rows) == 8428
    assert sum(r[7] for r in hm_rows) == 10070

    # Flota sin fan-trap (fact_vehiculos)
    flota_rows = con.execute(QUERIES_MAP["11_flota_sin_fantrap"]).fetchall()
    assert sum(r[2] for r in flota_rows) == 11743

    # Perfil de víctimas (fact_personas)
    vic_rows = con.execute(QUERIES_MAP["12_victimas_perfil_demografico"]).fetchall()
    assert sum(r[4] for r in vic_rows) == 23502
    assert sum(r[5] for r in vic_rows) == 10070


# ---------------------------------------------------------------------------
# 3. Demostración explícita del Fan-Trap vs consulta correcta en Constelación
# ---------------------------------------------------------------------------


def test_fan_trap_naive_join_inflates_fatalities_vs_constellation_queries(
    con: duckdb.DuckDBPyConnection,
):
    """Demuestra por qué nunca debe sumarse fact_siniestros.fallecidos tras un JOIN a fact_vehiculos.

    En siniestros con 2 a 5 vehículos involucrados, unir fact_siniestros (grano siniestro)
    directamente con fact_vehiculos (grano vehículo) multiplica las filas de cabecera e
    infla artificialmente los fallecidos en +40.19% (14,117 vs 10,070 reales).
    La consulta correcta agrega cada tabla de hechos en su propio grano y une solo a nivel
    de dimensiones conformadas (drill-across).
    """
    real_siniestros, real_fallecidos = con.execute(
        """
        SELECT COUNT(*)::BIGINT, SUM(fallecidos)::BIGINT
        FROM fact_siniestros
        WHERE NOT es_preliminar
        """
    ).fetchone()

    real_vehiculos = con.execute(
        """
        SELECT COUNT(*)::BIGINT
        FROM fact_vehiculos
        WHERE NOT es_preliminar
        """
    ).fetchone()[0]

    # Anti-patrón: JOIN ingenuo 1:N entre dos tablas de hechos de distinto grano
    naive_rows, inflated_fallecidos = con.execute(
        """
        SELECT COUNT(*)::BIGINT, SUM(s.fallecidos)::BIGINT
        FROM fact_siniestros s
        JOIN fact_vehiculos v
          ON s.codigo_siniestro = v.codigo_siniestro
        WHERE NOT s.es_preliminar
        """
    ).fetchone()

    assert real_siniestros == 8428
    assert real_fallecidos == 10070
    assert real_vehiculos == 11743
    assert naive_rows == real_vehiculos
    assert inflated_fallecidos == 14117
    assert inflated_fallecidos > real_fallecidos

    inflacion_pct = ((inflated_fallecidos - real_fallecidos) / real_fallecidos) * 100.0
    assert inflacion_pct == pytest.approx(40.19, abs=0.05)

    # Patrón correcto Kimball (Drill-Across): agregar por separado y unir por dimensión conformada
    drill_across = con.execute(
        """
        WITH agg_s AS (
            SELECT g.macroregion, COUNT(*)::BIGINT AS siniestros, SUM(f.fallecidos)::BIGINT AS fallecidos
            FROM fact_siniestros f
            JOIN dim_territorio g ON f.territorio_key = g.territorio_key
            WHERE NOT f.es_preliminar
            GROUP BY g.macroregion
        ),
        agg_v AS (
            SELECT g.macroregion, COUNT(*)::BIGINT AS vehiculos
            FROM fact_vehiculos f
            JOIN dim_territorio g ON f.territorio_key = g.territorio_key
            WHERE NOT f.es_preliminar
            GROUP BY g.macroregion
        )
        SELECT
            SUM(s.siniestros)::BIGINT,
            SUM(s.fallecidos)::BIGINT,
            SUM(v.vehiculos)::BIGINT
        FROM agg_s s
        JOIN agg_v v ON s.macroregion = v.macroregion
        """
    ).fetchone()

    assert drill_across == (8428, 10070, 11743)
