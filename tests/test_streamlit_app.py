"""Pruebas automatizadas del servicio OLAP de Streamlit (olap/duckdb_service.py y app.py)."""

from __future__ import annotations

import py_compile
from pathlib import Path

import pytest

from olap.duckdb_service import (
    GUIDED_QUERIES,
    OlapFilter,
    create_connection,
    get_filter_options,
    load_metadata,
    load_peru_geojson,
    query_causas_y_clases,
    query_flota_y_victimas,
    query_geo_departamentos,
    query_geo_drilldown,
    query_gps_points,
    query_heatmap_horario,
    query_kpis,
    query_pivot_cube,
    query_temporal_drilldown,
    run_readonly_sql,
)

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="module")
def db():
    con = create_connection()
    yield con
    con.close()


def test_app_py_compiles_cleanly():
    py_compile.compile(str(ROOT / "app.py"), doraise=True)


def test_kpis_consolidated_and_with_2025(db):
    k_cons = query_kpis(db, OlapFilter())
    assert k_cons["siniestros"] == 8428
    assert k_cons["fallecidos"] == 10070
    assert k_cons["lesionados"] == 7256
    assert k_cons["vehiculos"] == 11743

    k_all = query_kpis(db, OlapFilter(anios=(2021, 2022, 2023, 2024, 2025)))
    assert k_all["siniestros"] == 9106
    assert k_all["fallecidos"] == 10859
    assert k_all["vehiculos"] == 12667


def test_vehicle_category_filter_avoids_fan_trap(db):
    f = OlapFilter(categorias_vehiculo=("Motocicleta y Trimoto",))
    k = query_kpis(db, f)
    assert k["siniestros"] > 0
    assert k["siniestros"] < 8428
    assert k["fallecidos"] >= k["siniestros"]


def test_all_streamlit_views_return_data(db):
    f = OlapFilter()
    opts = get_filter_options(db)
    assert len(opts["departamentos"]) == 25
    assert len(opts["macroregiones"]) == 5

    for level in ("anio", "trimestre", "mes", "dia_semana"):
        df_t = query_temporal_drilldown(db, f, level=level)
        assert not df_t.empty
        assert int(df_t["fallecidos"].sum()) == 10070

    assert not query_heatmap_horario(db, f, "franja").empty
    assert not query_heatmap_horario(db, f, "hora").empty

    df_causas, df_clases = query_causas_y_clases(db, f)
    assert not df_causas.empty and not df_clases.empty

    df_dep = query_geo_departamentos(db, f)
    assert len(df_dep) == 25
    gj = load_peru_geojson()
    gj_names = {feat["properties"]["NOMBDEP"] for feat in gj["features"]}
    assert set(df_dep["departamento_geo"]) == gj_names

    lvl, df_drill = query_geo_drilldown(db, f, macroregion="Norte")
    assert lvl == "Departamento"
    assert len(df_drill) == 6

    df_gps = query_gps_points(db, f, limit=500)
    assert len(df_gps) == 500

    df_piv, _ = query_pivot_cube(db, f, "Macroregión", "Año", "Fallecidos")
    assert int(round(df_piv.loc["TOTAL GENERAL", "Total"])) == 10070

    fv = query_flota_y_victimas(db, f)
    assert int(fv["veh_cat"]["vehiculos"].sum()) == 11743
    assert int(fv["pers_rol"]["fallecidos"].sum()) <= 10070
    assert not fv["pers_piramide"].empty


@pytest.mark.parametrize("q", GUIDED_QUERIES, ids=[q["id"] for q in GUIDED_QUERIES])
def test_guided_queries_execute_cleanly(db, q):
    df, elapsed = run_readonly_sql(db, q["sql"])
    assert not df.empty
    assert elapsed >= 0


def test_readonly_sql_blocks_mutations(db):
    with pytest.raises(ValueError):
        run_readonly_sql(db, "DROP VIEW fact_siniestros")
    with pytest.raises(ValueError):
        run_readonly_sql(db, "DELETE FROM fact_siniestros")


def test_geo_departamentos_always_returns_all_25_even_with_strict_filter(db):
    strict = OlapFilter(anios=(2022,), categorias_vehiculo=("Bus y Transporte Público",))
    df_dep = query_geo_departamentos(db, strict)
    assert len(df_dep) == 25
    gj = load_peru_geojson()
    gj_names = {feat["properties"]["NOMBDEP"] for feat in gj["features"]}
    assert set(df_dep["departamento_geo"]) == gj_names
    assert (df_dep["fallecidos"] == 0).any()
    assert (df_dep["fallecidos"] > 0).any()


def test_metadata_loaded():
    meta = load_metadata()
    assert meta["resumen_2021_2024"]["fallecidos"] == 10070
