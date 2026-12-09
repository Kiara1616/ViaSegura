"""Pruebas unitarias y de conciliación OLAP para el Data Warehouse Kimball de VíaSegura."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import duckdb
import pytest

from etl.pipeline import (
    DATA_GEO_PATH,
    ORDERED_TABLES,
    PERU_BBOX,
    WAREHOUSE_DB_PATH,
    WAREHOUSE_DIR,
    WAREHOUSE_PARQUET_DIR,
    WEB_DATA_DIR,
    classify_crash_group,
    classify_vehicle,
    clean_str,
    normalize_departamento,
    parse_age_and_group,
    parse_coordinate,
    parse_hour,
)

EXPECTED_SCHEMAS: dict[str, list[str]] = {
    "dim_tiempo": [
        "fecha_key",
        "fecha",
        "anio",
        "trimestre",
        "trimestre_label",
        "mes",
        "mes_nombre",
        "mes_corto",
        "dia_semana_num",
        "dia_semana",
        "es_fin_de_semana",
        "es_preliminar",
    ],
    "dim_hora": [
        "hora_key",
        "hora_label",
        "franja_horaria",
        "periodo_dia",
        "orden_franja",
    ],
    "dim_territorio": [
        "territorio_key",
        "macroregion",
        "departamento",
        "departamento_geo",
        "provincia",
        "distrito",
    ],
    "dim_tipo_siniestro": [
        "tipo_siniestro_key",
        "clase_siniestro",
        "grupo_siniestro",
    ],
    "dim_via": [
        "via_key",
        "zona",
        "tipo_via",
        "red_vial",
        "condicion_climatica",
        "superficie_calzada",
    ],
    "dim_causa": [
        "causa_key",
        "factor_principal",
        "causa_especifica",
    ],
    "dim_vehiculo": [
        "vehiculo_key",
        "categoria_vehiculo",
        "tipo_vehiculo",
        "situacion_vehiculo",
        "modalidad_transporte",
    ],
    "dim_persona_perfil": [
        "persona_perfil_key",
        "tipo_persona",
        "gravedad",
        "sexo",
        "grupo_etario",
        "estado_licencia",
    ],
    "fact_siniestros": [
        "codigo_siniestro",
        "fecha_key",
        "hora_key",
        "territorio_key",
        "tipo_siniestro_key",
        "via_key",
        "causa_key",
        "vehiculo_principal_key",
        "fallecidos",
        "lesionados",
        "vehiculos_involucrados",
        "vehiculos_danados",
        "personas_involucradas",
        "lat",
        "lon",
        "coord_valida",
        "es_preliminar",
    ],
    "fact_vehiculos": [
        "codigo_vehiculo",
        "codigo_siniestro",
        "fecha_key",
        "hora_key",
        "territorio_key",
        "tipo_siniestro_key",
        "via_key",
        "causa_key",
        "vehiculo_key",
        "es_preliminar",
    ],
    "fact_personas": [
        "codigo_persona",
        "codigo_siniestro",
        "codigo_vehiculo",
        "fecha_key",
        "hora_key",
        "territorio_key",
        "tipo_siniestro_key",
        "vehiculo_key",
        "persona_perfil_key",
        "edad",
        "es_fallecido",
        "es_lesionado",
        "es_preliminar",
    ],
}


@pytest.fixture(scope="module")
def con() -> duckdb.DuckDBPyConnection:
    """Conexión DuckDB en memoria con vistas apuntando a los Parquet publicados en web/public/data."""
    conn = duckdb.connect(":memory:")
    for table in ORDERED_TABLES:
        pq = (WEB_DATA_DIR / f"{table}.parquet").as_posix()
        conn.execute(f"CREATE VIEW {table} AS SELECT * FROM read_parquet('{pq}')")
    yield conn
    conn.close()


@pytest.fixture(scope="module")
def metadata() -> dict:
    return json.loads((WAREHOUSE_DIR / "metadata.json").read_text(encoding="utf-8"))


# ---------------------------------------------------------------------------
# 1. Pruebas unitarias de funciones de transformación
# ---------------------------------------------------------------------------


def test_clean_str_normalizes_whitespace_and_nulls():
    assert clean_str(None) == "NO REGISTRA"
    assert clean_str(float("nan")) == "NO REGISTRA"
    assert clean_str("   ") == "NO REGISTRA"
    assert clean_str("  CARRETERA   NACIONAL  ") == "CARRETERA NACIONAL"


def test_normalize_departamento_and_macroregion():
    assert normalize_departamento("ANCASH") == ("ANCASH", "Áncash", "Norte")
    assert normalize_departamento("  San Martín ") == ("SAN MARTIN", "San Martín", "Oriente")
    assert normalize_departamento("CALLAO") == ("CALLAO", "Callao", "Lima y Callao")
    assert normalize_departamento("APURIMAC") == ("APURIMAC", "Apurímac", "Sur")
    assert normalize_departamento("HUÁNUCO") == ("HUANUCO", "Huánuco", "Centro")


def test_parse_coordinate_handles_commas_and_degree_symbol():
    val, deg = parse_coordinate("-71.325300°")
    assert val == pytest.approx(-71.3253)
    assert deg is True
    val2, deg2 = parse_coordinate("-12,0464")
    assert val2 == pytest.approx(-12.0464)
    assert deg2 is False
    assert parse_coordinate("no_num") == (None, False)
    assert parse_coordinate(None) == (None, False)


def test_parse_hour_edge_cases():
    assert parse_hour("00:05") == 0
    assert parse_hour("19:45") == 19
    assert parse_hour("23:59") == 23
    assert parse_hour(7) == 7
    assert parse_hour("25:00") == -1
    assert parse_hour(None) == -1
    assert parse_hour("SIN HORA") == -1


def test_classify_vehicle_and_crash_group():
    assert classify_vehicle("TRIMOTO PASAJERO") == "Motocicleta y Trimoto"
    assert classify_vehicle("CAMIONETA PICK UP") == "Automóvil y Camioneta"
    assert classify_vehicle("ÓMNIBUS") == "Bus y Transporte Público"
    assert classify_vehicle("REMOLCADOR-SEMIREMOLQUE") == "Camión y Carga Pesada"
    assert classify_vehicle("BICICLETA") == "Bicicleta y Menores"
    assert classify_vehicle("VEHICULO NO IDENTIFICADO") == "No Identificado / Otro"

    assert classify_crash_group("ATROPELLO FUGA") == "Atropello"
    assert classify_crash_group("CHOQUE CON OBJETO FIJO") == "Choque"
    assert classify_crash_group("VOLCADURA") == "Despiste y Volcadura"
    assert classify_crash_group("CAÍDA DE PASAJERO") == "Otros"


def test_parse_age_and_group():
    assert parse_age_and_group(0) == (0, "0-17 Menores")
    assert parse_age_and_group("17") == (17, "0-17 Menores")
    assert parse_age_and_group(18) == (18, "18-29 Jóvenes")
    assert parse_age_and_group(29) == (29, "18-29 Jóvenes")
    assert parse_age_and_group(30) == (30, "30-44 Adultos")
    assert parse_age_and_group(44) == (44, "30-44 Adultos")
    assert parse_age_and_group(45) == (45, "45-59 Adultos Medios")
    assert parse_age_and_group(59) == (59, "45-59 Adultos Medios")
    assert parse_age_and_group(60) == (60, "60+ Adultos Mayores")
    assert parse_age_and_group("NO INDICA") == (None, "Sin registro")
    assert parse_age_and_group(None) == (None, "Sin registro")
    assert parse_age_and_group(-5) == (None, "Sin registro")


# ---------------------------------------------------------------------------
# 2. Existencia y paridad de artefactos (DuckDB, Parquet, GeoJSON, metadata)
# ---------------------------------------------------------------------------


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_all_artifacts_exist_and_match_across_warehouse_and_web():
    assert WAREHOUSE_DB_PATH.exists() and WAREHOUSE_DB_PATH.stat().st_size > 0

    for table in ORDERED_TABLES:
        wh_pq = WAREHOUSE_PARQUET_DIR / f"{table}.parquet"
        web_pq = WEB_DATA_DIR / f"{table}.parquet"
        assert wh_pq.exists(), f"Falta {wh_pq}"
        assert web_pq.exists(), f"Falta {web_pq}"
        assert wh_pq.stat().st_size > 0
        assert _sha256(wh_pq) == _sha256(web_pq), f"Parquet divergente en {table}"

    wh_meta = WAREHOUSE_DIR / "metadata.json"
    web_meta = WEB_DATA_DIR / "metadata.json"
    assert wh_meta.exists() and web_meta.exists()
    assert _sha256(wh_meta) == _sha256(web_meta)

    web_geo = WEB_DATA_DIR / "peru_departamentos.geojson"
    assert DATA_GEO_PATH.exists() and web_geo.exists()
    assert _sha256(DATA_GEO_PATH) == _sha256(web_geo)


# ---------------------------------------------------------------------------
# 3. Esquemas exactos y unicidad de llaves primarias
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("table,expected_cols", list(EXPECTED_SCHEMAS.items()))
def test_table_exact_column_names(con: duckdb.DuckDBPyConnection, table: str, expected_cols: list[str]):
    actual_cols = [row[0] for row in con.execute(f"DESCRIBE {table}").fetchall()]
    assert actual_cols == expected_cols


@pytest.mark.parametrize(
    "table,pk_col",
    [
        ("dim_tiempo", "fecha_key"),
        ("dim_hora", "hora_key"),
        ("dim_territorio", "territorio_key"),
        ("dim_tipo_siniestro", "tipo_siniestro_key"),
        ("dim_via", "via_key"),
        ("dim_causa", "causa_key"),
        ("dim_vehiculo", "vehiculo_key"),
        ("dim_persona_perfil", "persona_perfil_key"),
        ("fact_siniestros", "codigo_siniestro"),
        ("fact_vehiculos", "codigo_vehiculo"),
        ("fact_personas", "codigo_persona"),
    ],
)
def test_primary_key_uniqueness_and_non_null(con: duckdb.DuckDBPyConnection, table: str, pk_col: str):
    total, distinct_cnt, null_cnt = con.execute(
        f"""
        SELECT
            COUNT(*),
            COUNT(DISTINCT {pk_col}),
            SUM(CASE WHEN {pk_col} IS NULL THEN 1 ELSE 0 END)
        FROM {table}
        """
    ).fetchone()
    assert total > 0
    assert null_cnt == 0
    assert total == distinct_cnt


# ---------------------------------------------------------------------------
# 4. Integridad referencial 100% en las 3 tablas de hechos
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "fact_table,fk_col,dim_table,pk_col",
    [
        # fact_siniestros -> 7 dimensiones
        ("fact_siniestros", "fecha_key", "dim_tiempo", "fecha_key"),
        ("fact_siniestros", "hora_key", "dim_hora", "hora_key"),
        ("fact_siniestros", "territorio_key", "dim_territorio", "territorio_key"),
        ("fact_siniestros", "tipo_siniestro_key", "dim_tipo_siniestro", "tipo_siniestro_key"),
        ("fact_siniestros", "via_key", "dim_via", "via_key"),
        ("fact_siniestros", "causa_key", "dim_causa", "causa_key"),
        ("fact_siniestros", "vehiculo_principal_key", "dim_vehiculo", "vehiculo_key"),
        # fact_vehiculos -> fact_siniestros + 7 dimensiones
        ("fact_vehiculos", "codigo_siniestro", "fact_siniestros", "codigo_siniestro"),
        ("fact_vehiculos", "fecha_key", "dim_tiempo", "fecha_key"),
        ("fact_vehiculos", "hora_key", "dim_hora", "hora_key"),
        ("fact_vehiculos", "territorio_key", "dim_territorio", "territorio_key"),
        ("fact_vehiculos", "tipo_siniestro_key", "dim_tipo_siniestro", "tipo_siniestro_key"),
        ("fact_vehiculos", "via_key", "dim_via", "via_key"),
        ("fact_vehiculos", "causa_key", "dim_causa", "causa_key"),
        ("fact_vehiculos", "vehiculo_key", "dim_vehiculo", "vehiculo_key"),
        # fact_personas -> fact_siniestros + fact_vehiculos + 6 dimensiones
        ("fact_personas", "codigo_siniestro", "fact_siniestros", "codigo_siniestro"),
        ("fact_personas", "codigo_vehiculo", "fact_vehiculos", "codigo_vehiculo"),
        ("fact_personas", "fecha_key", "dim_tiempo", "fecha_key"),
        ("fact_personas", "hora_key", "dim_hora", "hora_key"),
        ("fact_personas", "territorio_key", "dim_territorio", "territorio_key"),
        ("fact_personas", "tipo_siniestro_key", "dim_tipo_siniestro", "tipo_siniestro_key"),
        ("fact_personas", "vehiculo_key", "dim_vehiculo", "vehiculo_key"),
        ("fact_personas", "persona_perfil_key", "dim_persona_perfil", "persona_perfil_key"),
    ],
)
def test_referential_integrity_100_percent(
    con: duckdb.DuckDBPyConnection,
    fact_table: str,
    fk_col: str,
    dim_table: str,
    pk_col: str,
):
    orphans = con.execute(
        f"""
        SELECT COUNT(*)
        FROM {fact_table} f
        LEFT JOIN {dim_table} d ON f.{fk_col} = d.{pk_col}
        WHERE f.{fk_col} IS NULL OR d.{pk_col} IS NULL
        """
    ).fetchone()[0]
    assert orphans == 0, f"Se encontraron {orphans} llaves huérfanas en {fact_table}.{fk_col} -> {dim_table}.{pk_col}"


# ---------------------------------------------------------------------------
# 5. Coincidencia 100% exacta de los 25 departamento_geo con el GeoJSON
# ---------------------------------------------------------------------------


def test_geojson_departments_match_100_percent(con: duckdb.DuckDBPyConnection):
    geo = json.loads(DATA_GEO_PATH.read_text(encoding="utf-8"))
    geo_set = {str(f["properties"]["NOMBDEP"]).strip().upper() for f in geo["features"]}
    assert len(geo_set) == 25

    dim_rows = con.execute(
        "SELECT DISTINCT departamento_geo, macroregion FROM dim_territorio"
    ).fetchall()
    dim_geo_set = {r[0] for r in dim_rows}
    assert dim_geo_set == geo_set

    macro_counts: dict[str, int] = {}
    for _, macro in dim_rows:
        macro_counts[macro] = macro_counts.get(macro, 0) + 1
    assert macro_counts == {
        "Lima y Callao": 2,
        "Norte": 6,
        "Centro": 6,
        "Sur": 6,
        "Oriente": 5,
    }


# ---------------------------------------------------------------------------
# 6. Conciliación OLAP sin fan-trap entre hechos, dimensiones y metadata.json
# ---------------------------------------------------------------------------


def test_olap_reconciliation_no_fan_trap(con: duckdb.DuckDBPyConnection, metadata: dict):
    # Join completo de fact_siniestros contra las 7 dimensiones (cero fan-trap)
    raw_s = con.execute(
        "SELECT COUNT(*), SUM(fallecidos), SUM(lesionados), SUM(vehiculos_involucrados), SUM(personas_involucradas) FROM fact_siniestros"
    ).fetchone()
    joined_s = con.execute(
        """
        SELECT
            COUNT(*),
            SUM(f.fallecidos),
            SUM(f.lesionados),
            SUM(f.vehiculos_involucrados),
            SUM(f.personas_involucradas)
        FROM fact_siniestros f
        JOIN dim_tiempo t ON f.fecha_key = t.fecha_key
        JOIN dim_hora h ON f.hora_key = h.hora_key
        JOIN dim_territorio ter ON f.territorio_key = ter.territorio_key
        JOIN dim_tipo_siniestro ts ON f.tipo_siniestro_key = ts.tipo_siniestro_key
        JOIN dim_via v ON f.via_key = v.via_key
        JOIN dim_causa c ON f.causa_key = c.causa_key
        JOIN dim_vehiculo veh ON f.vehiculo_principal_key = veh.vehiculo_key
        """
    ).fetchone()
    assert joined_s == raw_s

    # Join completo de fact_vehiculos contra todas sus dimensiones
    joined_v = con.execute(
        """
        SELECT COUNT(*)
        FROM fact_vehiculos f
        JOIN dim_tiempo t ON f.fecha_key = t.fecha_key
        JOIN dim_hora h ON f.hora_key = h.hora_key
        JOIN dim_territorio ter ON f.territorio_key = ter.territorio_key
        JOIN dim_tipo_siniestro ts ON f.tipo_siniestro_key = ts.tipo_siniestro_key
        JOIN dim_via v ON f.via_key = v.via_key
        JOIN dim_causa c ON f.causa_key = c.causa_key
        JOIN dim_vehiculo veh ON f.vehiculo_key = veh.vehiculo_key
        """
    ).fetchone()[0]
    assert joined_v == raw_s[3]

    # Join completo de fact_personas contra todas sus dimensiones
    joined_p_cnt, joined_p_fall, joined_p_les = con.execute(
        """
        SELECT COUNT(*), SUM(f.es_fallecido), SUM(f.es_lesionado)
        FROM fact_personas f
        JOIN dim_tiempo t ON f.fecha_key = t.fecha_key
        JOIN dim_hora h ON f.hora_key = h.hora_key
        JOIN dim_territorio ter ON f.territorio_key = ter.territorio_key
        JOIN dim_tipo_siniestro ts ON f.tipo_siniestro_key = ts.tipo_siniestro_key
        JOIN dim_vehiculo veh ON f.vehiculo_key = veh.vehiculo_key
        JOIN dim_persona_perfil pp ON f.persona_perfil_key = pp.persona_perfil_key
        """
    ).fetchone()
    assert joined_p_cnt == raw_s[4]
    # Conciliación exacta de fallecidos entre fact_siniestros y fact_personas
    assert joined_p_fall == raw_s[1]

    # Conciliación contra metadata.json
    tot = metadata["resumen_total"]
    assert tot["siniestros"] == raw_s[0]
    assert tot["fallecidos"] == raw_s[1]
    assert tot["lesionados"] == raw_s[2]
    assert tot["vehiculos"] == joined_v
    assert tot["personas"] == joined_p_cnt
    assert tot["personas_fallecidas"] == joined_p_fall
    assert tot["personas_lesionadas"] == joined_p_les

    # Suma 2021-2024 + 2025 preliminar == total
    r_21_24 = metadata["resumen_2021_2024"]
    r_25 = metadata["resumen_2025_preliminar"]
    for key in ("siniestros", "fallecidos", "lesionados", "vehiculos", "personas"):
        assert r_21_24[key] + r_25[key] == tot[key]

    # Conciliación por año (fallecidos en siniestros == fallecidos en personas cada año)
    yearly_check = con.execute(
        """
        WITH s_yr AS (
            SELECT t.anio, COUNT(*) AS sin_n, SUM(f.fallecidos) AS fall_s
            FROM fact_siniestros f
            JOIN dim_tiempo t ON f.fecha_key = t.fecha_key
            GROUP BY 1
        ),
        p_yr AS (
            SELECT t.anio, SUM(f.es_fallecido) AS fall_p
            FROM fact_personas f
            JOIN dim_tiempo t ON f.fecha_key = t.fecha_key
            GROUP BY 1
        )
        SELECT s_yr.anio, s_yr.sin_n, s_yr.fall_s, p_yr.fall_p
        FROM s_yr JOIN p_yr ON s_yr.anio = p_yr.anio
        ORDER BY 1
        """
    ).fetchall()
    assert len(yearly_check) == len(metadata["resumen_por_anio"])
    for db_row, meta_row in zip(yearly_check, metadata["resumen_por_anio"]):
        anio, sin_n, fall_s, fall_p = db_row
        assert anio == meta_row["anio"]
        assert sin_n == meta_row["siniestros"]
        assert fall_s == meta_row["fallecidos"]
        assert fall_s == fall_p

    # Conteo de filas en metadata.tablas_parquet coincide 100% con cada archivo Parquet
    for table, info in metadata["tablas_parquet"].items():
        actual_rows = con.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
        assert actual_rows == info["filas"]


def test_duplicate_persona_explicitly_audited(con: duckdb.DuckDBPyConnection, metadata: dict):
    dup_info = metadata["calidad_datos"]["duplicados_resueltos"]
    assert dup_info["personas"] == 1
    detail = dup_info["detalle_personas"][0]
    assert detail["codigo_persona_original"] == "P-2023-04-103-1-2"
    assert detail["codigo_persona_asignado"] == "P-2023-04-103-1-2#2"
    assert detail["codigo_siniestro"] == "A-2023-04-103"

    # Ambos registros existen y suman exactamente los 2 fallecidos del siniestro A-2023-04-103
    fall_p = con.execute(
        "SELECT SUM(es_fallecido) FROM fact_personas WHERE codigo_siniestro = 'A-2023-04-103'"
    ).fetchone()[0]
    fall_s = con.execute(
        "SELECT fallecidos FROM fact_siniestros WHERE codigo_siniestro = 'A-2023-04-103'"
    ).fetchone()[0]
    assert fall_s == 2
    assert fall_p == 2


# ---------------------------------------------------------------------------
# 7. Validación de coordenadas y ausencia de valores negativos
# ---------------------------------------------------------------------------


def test_coordinates_within_peru_bounding_box(con: duckdb.DuckDBPyConnection, metadata: dict):
    out_of_bounds = con.execute(
        f"""
        SELECT COUNT(*)
        FROM fact_siniestros
        WHERE coord_valida
          AND (
              lat IS NULL OR lon IS NULL
              OR lat < {PERU_BBOX['lat_min']} OR lat > {PERU_BBOX['lat_max']}
              OR lon < {PERU_BBOX['lon_min']} OR lon > {PERU_BBOX['lon_max']}
          )
        """
    ).fetchone()[0]
    assert out_of_bounds == 0

    invalid_with_values = con.execute(
        """
        SELECT COUNT(*)
        FROM fact_siniestros
        WHERE NOT coord_valida AND (lat IS NOT NULL OR lon IS NOT NULL)
        """
    ).fetchone()[0]
    assert invalid_with_values == 0

    valid_cnt = con.execute(
        "SELECT COUNT(*) FROM fact_siniestros WHERE coord_valida"
    ).fetchone()[0]
    assert valid_cnt == metadata["calidad_datos"]["coordenadas"]["coordenadas_validas"]


def test_no_negative_values_and_valid_flags(con: duckdb.DuckDBPyConnection):
    neg_s = con.execute(
        """
        SELECT COUNT(*)
        FROM fact_siniestros
        WHERE fallecidos < 0
           OR lesionados < 0
           OR vehiculos_involucrados < 0
           OR vehiculos_danados < 0
           OR personas_involucradas < 0
        """
    ).fetchone()[0]
    assert neg_s == 0

    neg_p = con.execute(
        """
        SELECT COUNT(*)
        FROM fact_personas
        WHERE (edad IS NOT NULL AND (edad < 0 OR edad > 120))
           OR es_fallecido NOT IN (0, 1)
           OR es_lesionado NOT IN (0, 1)
           OR (es_fallecido + es_lesionado) > 1
        """
    ).fetchone()[0]
    assert neg_p == 0
