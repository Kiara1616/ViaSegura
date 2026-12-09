"""VíaSegura — Observatorio OLAP de Siniestros Fatales de Tránsito en Perú.

Aplicación Streamlit + DuckDB + Plotly sobre el Esquema Estrella/Constelación
en Parquet (datos oficiales ONSV / MTC Perú, 2021–2024 consolidado + 2025 preliminar).
"""

from __future__ import annotations

import json
from typing import Any

import duckdb
import pandas as pd
import plotly.graph_objects as go
from plotly.subplots import make_subplots
import streamlit as st

from olap.duckdb_service import (
    PIVOT_COL_DIMS,
    PIVOT_METRICS,
    PIVOT_ROW_DIMS,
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
)

# ---------------------------------------------------------------------------
# Configuración de página y estilos editoriales
# ---------------------------------------------------------------------------
st.set_page_config(
    page_title="VíaSegura · Observatorio de Siniestros Fatales en Perú",
    page_icon="🛡️",
    layout="wide",
    initial_sidebar_state="collapsed",
)

EDITORIAL_CSS_LIGHT = """
<style>
@import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');

html, body, [class*="css"] {
    font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
}
.stApp {
    background-color: #F6F8FB;
    color: #0F172A;
}
.block-container {
    padding-top: 1.25rem;
    padding-bottom: 2.5rem;
    max-width: 1320px;
}
#MainMenu, footer { visibility: hidden; }
header[data-testid="stHeader"] { background: transparent; }

.vs-hero {
    background: linear-gradient(115deg, #09192F 0%, #0E3A64 52%, #1B6499 100%);
    border-radius: 18px;
    padding: 2rem 2.35rem;
    color: #FFFFFF;
    margin-bottom: 1.25rem;
    border: 1px solid rgba(255, 255, 255, 0.12);
    box-shadow: 0 10px 28px rgba(9, 25, 47, 0.14);
}
.vs-hero-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
    margin-bottom: 0.85rem;
}
.vs-hero-kicker {
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: rgba(186, 230, 253, 0.92);
    margin: 0;
}
.vs-hero-link {
    font-size: 0.78rem;
    font-weight: 600;
    color: #FFFFFF !important;
    text-decoration: none !important;
    border: 1px solid rgba(255, 255, 255, 0.28);
    background: rgba(255, 255, 255, 0.06);
    padding: 0.34rem 0.82rem;
    border-radius: 999px;
}
.vs-hero-link:hover {
    background: rgba(255, 255, 255, 0.16);
}
.vs-hero-title {
    font-size: 2.85rem;
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.06;
    color: #FFFFFF;
    margin: 0;
}
.vs-hero-lead {
    font-size: 1.0rem;
    color: rgba(241, 245, 249, 0.92);
    margin: 0.7rem 0 0 0;
    max-width: 680px;
    line-height: 1.5;
}
.vs-hero-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    margin-top: 1.35rem;
}
.vs-hero-pill {
    font-size: 0.78rem;
    font-weight: 600;
    color: rgba(255, 255, 255, 0.96);
    border: 1px solid rgba(255, 255, 255, 0.32);
    background: rgba(255, 255, 255, 0.05);
    padding: 0.38rem 0.9rem;
    border-radius: 999px;
}

.vs-panorama-heading {
    font-size: 1.15rem;
    font-weight: 700;
    color: #0F172A;
    margin: 0.25rem 0 0.65rem 0;
    letter-spacing: -0.015em;
}

.vs-kpi-card {
    background: #FFFFFF;
    border: 1px solid #E2E8F0;
    border-top: 2px solid #0F4C81;
    border-radius: 14px;
    padding: 1.1rem 1.25rem;
    min-height: 122px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}
.vs-kpi-label {
    font-size: 0.80rem;
    font-weight: 500;
    color: #64748B;
    margin-bottom: 0.35rem;
}
.vs-kpi-value {
    font-family: 'JetBrains Mono', monospace;
    font-size: 1.95rem;
    font-weight: 700;
    color: #0F172A;
    line-height: 1.1;
}
.vs-kpi-value.danger {
    color: #B91C1C;
}
.vs-kpi-sub {
    font-size: 0.78rem;
    color: #64748B;
    margin-top: 0.38rem;
}

.vs-prelim-note {
    font-size: 0.82rem;
    color: #92400E;
    background: #FFFBEB;
    border: 1px solid #FDE68A;
    border-radius: 8px;
    padding: 0.45rem 0.8rem;
    margin-top: 0.35rem;
    margin-bottom: 0.35rem;
}

.vs-footer {
    clear: both;
    position: relative;
    margin-top: 2.5rem;
    padding-top: 1rem;
    border-top: 1px solid #E2E8F0;
    text-align: center;
    font-size: 0.80rem;
    color: #64748B;
}
</style>
"""

EDITORIAL_CSS_DARK = """
<style>
.stApp {
    background-color: #111318 !important;
    color: #F8FAFC !important;
}
[data-testid="stVerticalBlockBorderWrapper"] {
    background-color: #181B22 !important;
    border-color: #2A2F3A !important;
    border-radius: 14px !important;
}
.stApp p, .stApp label, .stApp h1, .stApp h2, .stApp h3, .stApp h4, .stApp h5, .stApp span {
    color: #E2E8F0;
}
.vs-panorama-heading {
    color: #F8FAFC !important;
}
.vs-kpi-card {
    background: #181B22 !important;
    border: 1px solid #2A2F3A !important;
    border-top: 2px solid #2B7AB8 !important;
}
.vs-kpi-label, .vs-kpi-sub {
    color: #94A3B8 !important;
}
.vs-kpi-value {
    color: #F8FAFC !important;
}
.vs-kpi-value.danger {
    color: #F87171 !important;
}
.vs-prelim-note {
    color: #FDE68A !important;
    background: rgba(180, 83, 9, 0.22) !important;
    border-color: rgba(245, 158, 11, 0.45) !important;
}
.vs-footer {
    border-top-color: #2A2F3A !important;
    color: #94A3B8 !important;
}
button[data-baseweb="tab"] {
    color: #94A3B8 !important;
}
button[data-baseweb="tab"][aria-selected="true"] {
    color: #60A5FA !important;
}
div[data-baseweb="select"] > div, .stButton > button {
    background-color: #1F242D !important;
    border-color: #323946 !important;
    color: #F1F5F9 !important;
}
</style>
"""

if "dark_mode" not in st.session_state:
    st.session_state["dark_mode"] = False

IS_DARK = bool(st.session_state["dark_mode"])
st.markdown(EDITORIAL_CSS_LIGHT, unsafe_allow_html=True)
if IS_DARK:
    st.markdown(EDITORIAL_CSS_DARK, unsafe_allow_html=True)

NAVY = "#4E9AF1" if IS_DARK else "#0F4C81"
CRIMSON = "#F87171" if IS_DARK else "#C81E1E"
AMBER = "#FBBF24" if IS_DARK else "#D97706"
SLATE = "#94A3B8" if IS_DARK else "#475569"
TEAL = "#2DD4BF" if IS_DARK else "#0D9488"
GRID_COLOR = "rgba(148, 163, 184, 0.14)" if IS_DARK else "#E2E8F0"
TEXT_COLOR = "#E2E8F0" if IS_DARK else "#0F172A"
MAP_EMPTY_COLOR = "#222630" if IS_DARK else "#EEF2F7"
MAP_BORDER_COLOR = "#384152" if IS_DARK else "#94A3B8"


# ---------------------------------------------------------------------------
# Recursos en caché
# ---------------------------------------------------------------------------
@st.cache_resource(show_spinner="Cargando observatorio VíaSegura...")
def get_db() -> duckdb.DuckDBPyConnection:
    return create_connection()


@st.cache_data(show_spinner=False)
def get_cached_metadata() -> dict[str, Any]:
    return load_metadata()


@st.cache_data(show_spinner=False)
def get_cached_geojson() -> dict[str, Any]:
    return load_peru_geojson()


@st.cache_data(show_spinner=False)
def get_cached_options() -> dict[str, Any]:
    return get_filter_options(get_db())


def fmt_int(n: float | int) -> str:
    return f"{int(round(n)):,}"


def base_plotly_layout(
    height: int = 360, title: str | None = None, margin_r: int = 24
) -> dict[str, Any]:
    layout: dict[str, Any] = {
        "height": height,
        "paper_bgcolor": "rgba(0,0,0,0)",
        "plot_bgcolor": "rgba(0,0,0,0)",
        "font": {"family": "Plus Jakarta Sans, sans-serif", "color": TEXT_COLOR, "size": 12},
        "margin": {"l": 16, "r": margin_r, "t": 44 if title else 28, "b": 28},
        "hoverlabel": {"bgcolor": "#181B22" if IS_DARK else "#0F172A", "font_color": "#FFFFFF", "font_size": 12},
    }
    if title:
        layout["title"] = {"text": title, "font": {"size": 14, "color": TEXT_COLOR}, "x": 0.0}
    return layout


def blue_tint_css(val: Any, vmax: float) -> str:
    """Degradado azul editorial en CSS puro (sin depender de matplotlib en Streamlit Cloud)."""
    try:
        num = float(val)
    except (TypeError, ValueError):
        return ""
    if vmax <= 0 or num <= 0:
        return "background-color: #FFFFFF; color: #0F172A;"
    ratio = min(max(num / vmax, 0.0), 1.0)
    r = int(round(248 - ratio * (248 - 15)))
    g = int(round(250 - ratio * (250 - 76)))
    b = int(round(252 - ratio * (252 - 129)))
    text_color = "#FFFFFF" if ratio >= 0.58 else "#0F172A"
    return f"background-color: rgb({r}, {g}, {b}); color: {text_color};"


# ---------------------------------------------------------------------------
# Inicialización de estado de filtros
# ---------------------------------------------------------------------------
YEAR_LABELS = {
    2021: "2021",
    2022: "2022",
    2023: "2023",
    2024: "2024",
    2025: "2025* prelim.",
}
LABEL_TO_YEAR = {v: k for k, v in YEAR_LABELS.items()}
DEFAULT_YEAR_LABELS = ["2021", "2022", "2023", "2024"]
ALL_YEAR_LABELS = ["2021", "2022", "2023", "2024", "2025* prelim."]

DEFAULTS = {
    "f_years": list(DEFAULT_YEAR_LABELS),
    "f_macros": [],
    "f_deptos": [],
    "f_grupos": [],
    "f_zonas": [],
    "f_redes": [],
    "f_veh_cats": [],
    "temporal_level": "anio",
}
for k, v in DEFAULTS.items():
    if k not in st.session_state:
        st.session_state[k] = list(v) if isinstance(v, list) else v


def reset_filters() -> None:
    st.session_state["f_years"] = list(DEFAULT_YEAR_LABELS)
    st.session_state["f_macros"] = []
    st.session_state["f_deptos"] = []
    st.session_state["f_grupos"] = []
    st.session_state["f_zonas"] = []
    st.session_state["f_redes"] = []
    st.session_state["f_veh_cats"] = []


def set_consolidated_years() -> None:
    st.session_state["f_years"] = list(DEFAULT_YEAR_LABELS)


def set_all_years() -> None:
    st.session_state["f_years"] = list(ALL_YEAR_LABELS)


TEMPORAL_LEVELS = [
    ("anio", "Año"),
    ("trimestre", "Trimestre"),
    ("mes", "Mes"),
    ("dia_semana", "Día de Semana"),
]
TEMPORAL_LEVEL_KEYS = [lv[0] for lv in TEMPORAL_LEVELS]
TEMPORAL_LEVEL_LABELS = dict(TEMPORAL_LEVELS)


def step_temporal_level(delta: int) -> None:
    cur = st.session_state.get("temporal_level", "anio")
    idx = TEMPORAL_LEVEL_KEYS.index(cur) if cur in TEMPORAL_LEVEL_KEYS else 0
    new_idx = min(max(idx + delta, 0), len(TEMPORAL_LEVEL_KEYS) - 1)
    st.session_state["temporal_level"] = TEMPORAL_LEVEL_KEYS[new_idx]


def toggle_dark_mode() -> None:
    st.session_state["dark_mode"] = not st.session_state.get("dark_mode", False)


# ---------------------------------------------------------------------------
# Encabezado Editorial Hero (estilo limpio, sin íconos genéricos)
# ---------------------------------------------------------------------------
_, mode_col = st.columns([5.2, 1.3])
with mode_col:
    st.button(
        "Cambiar a modo claro" if IS_DARK else "Cambiar a modo oscuro",
        on_click=toggle_dark_mode,
        use_container_width=True,
    )

st.markdown(
    """
    <div class="vs-hero">
        <div class="vs-hero-top">
            <p class="vs-hero-kicker">OBSERVATORIO DE SEGURIDAD VIAL · PERÚ</p>
            <a class="vs-hero-link" href="https://github.com/Kiara1616/ViaSegura" target="_blank" rel="noopener noreferrer">
                GitHub · Repositorio ↗
            </a>
        </div>
        <h1 class="vs-hero-title">VíaSegura</h1>
        <p class="vs-hero-lead">
            Explora dónde, cuándo y cómo se concentran los siniestros fatales de tránsito en Perú, con el contexto de cada registro oficial.
        </p>
        <div class="vs-hero-pills">
            <span class="vs-hero-pill">Datos oficiales ONSV · MTC</span>
            <span class="vs-hero-pill">Cobertura: 2021–2024 (+ 2025* prelim.)</span>
        </div>
    </div>
    """,
    unsafe_allow_html=True,
)

con = get_db()
metadata = get_cached_metadata()
geojson_peru = get_cached_geojson()
options = get_cached_options()

# ---------------------------------------------------------------------------
# Panel de Filtros Global (Slice & Dice) — Claro, espacioso y con 2025* integrado
# ---------------------------------------------------------------------------
with st.container(border=True):
    top_l, top_m1, top_m2, top_r = st.columns([4.6, 1.45, 1.85, 1.3], vertical_alignment="bottom")
    with top_l:
        selected_year_labels = st.multiselect(
            "Periodo (Años)",
            options=ALL_YEAR_LABELS,
            key="f_years",
            placeholder="Selecciona uno o más años...",
            help="2021–2024 corresponde a años consolidados. 2025* corresponde al corte preliminar publicado por el ONSV.",
        )
    with top_m1:
        st.button(
            "2021–2024",
            use_container_width=True,
            on_click=set_consolidated_years,
            help="Seleccionar periodo consolidado 2021–2024",
        )
    with top_m2:
        st.button(
            "Todos (2021–2025*)",
            use_container_width=True,
            on_click=set_all_years,
            help="Incluir el corte preliminar de 2025*",
        )
    with top_r:
        st.button(
            "Restablecer",
            use_container_width=True,
            on_click=reset_filters,
        )

    selected_years = tuple(sorted(LABEL_TO_YEAR[lbl] for lbl in selected_year_labels))
    if 2025 in selected_years:
        st.markdown(
            '<div class="vs-prelim-note">'
            "Nota: <strong>2025*</strong> corresponde a un corte preliminar del ONSV (año incompleto); "
            "evita compararlo directamente con totales anuales cerrados."
            "</div>",
            unsafe_allow_html=True,
        )

    c1, c2, c3, c4 = st.columns(4)
    with c1:
        sel_macros = st.multiselect(
            "Macroregión",
            options=options["macroregiones"],
            key="f_macros",
            placeholder="Todas",
        )
    # Cascada dinámica de departamentos según macroregión
    if sel_macros:
        avail_deptos = sorted(
            {d for m in sel_macros for d in options["macro_to_deptos"].get(m, [])}
        )
        valid_current = [d for d in st.session_state["f_deptos"] if d in avail_deptos]
        if valid_current != st.session_state["f_deptos"]:
            st.session_state["f_deptos"] = valid_current
    else:
        avail_deptos = options["departamentos"]

    with c2:
        sel_deptos = st.multiselect(
            "Departamento",
            options=avail_deptos,
            key="f_deptos",
            placeholder="Todos (25)",
        )
    with c3:
        sel_grupos = st.multiselect(
            "Tipo de Siniestro",
            options=options["grupos_siniestro"],
            key="f_grupos",
            placeholder="Todos",
        )
    with c4:
        sel_zonas = st.multiselect(
            "Zona",
            options=options["zonas"],
            key="f_zonas",
            placeholder="Urbana y Rural",
        )

    extra_count = len(st.session_state["f_redes"]) + len(st.session_state["f_veh_cats"])
    extra_label = (
        f"+ Más filtros (Red Vial y Categoría de Vehículo · {extra_count} activos)"
        if extra_count > 0
        else "+ Más filtros (Red Vial y Categoría de Vehículo)"
    )
    with st.expander(extra_label, expanded=False):
        e1, e2 = st.columns(2)
        with e1:
            sel_redes = st.multiselect(
                "Red Vial",
                options=options["redes_viales"],
                key="f_redes",
                placeholder="Todas las redes viales",
            )
        with e2:
            sel_veh_cats = st.multiselect(
                "Categoría de Vehículo",
                options=options["categorias_vehiculo"],
                key="f_veh_cats",
                placeholder="Todas las categorías",
                help="Filtra siniestros donde participó al menos un vehículo de la categoría seleccionada (usando EXISTS para evitar duplicar fallecidos).",
            )

active_filter = OlapFilter(
    anios=selected_years,
    macroregiones=tuple(sel_macros),
    departamentos=tuple(sel_deptos),
    grupos_siniestro=tuple(sel_grupos),
    zonas=tuple(sel_zonas),
    redes_viales=tuple(sel_redes),
    categorias_vehiculo=tuple(sel_veh_cats),
)

if not active_filter.anios:
    st.warning("Selecciona al menos un año en el panel de periodo para mostrar el análisis.")
    st.stop()

# ---------------------------------------------------------------------------
# Panorama — 4 Tarjetas KPI Ejecutivas (amplias y limpias)
# ---------------------------------------------------------------------------
kpis = query_kpis(con, active_filter)
st.markdown('<p class="vs-panorama-heading">Panorama</p>', unsafe_allow_html=True)
k1, k2, k3, k4 = st.columns(4)
with k1:
    st.markdown(
        f"""
        <div class="vs-kpi-card">
            <div class="vs-kpi-label">Siniestros fatales</div>
            <div class="vs-kpi-value">{fmt_int(kpis["siniestros"])}</div>
            <div class="vs-kpi-sub">{kpis["pct_periodo"]:.1f}% del periodo</div>
        </div>
        """,
        unsafe_allow_html=True,
    )
with k2:
    st.markdown(
        f"""
        <div class="vs-kpi-card">
            <div class="vs-kpi-label">Personas fallecidas</div>
            <div class="vs-kpi-value danger">{fmt_int(kpis["fallecidos"])}</div>
            <div class="vs-kpi-sub">{kpis["letalidad"]:.2f} fallecidos por siniestro</div>
        </div>
        """,
        unsafe_allow_html=True,
    )
with k3:
    st.markdown(
        f"""
        <div class="vs-kpi-card">
            <div class="vs-kpi-label">Personas lesionadas</div>
            <div class="vs-kpi-value">{fmt_int(kpis["lesionados"])}</div>
            <div class="vs-kpi-sub">{kpis["lesionados_por_siniestro"]:.2f} lesionados por siniestro</div>
        </div>
        """,
        unsafe_allow_html=True,
    )
with k4:
    st.markdown(
        f"""
        <div class="vs-kpi-card">
            <div class="vs-kpi-label">Vehículos involucrados</div>
            <div class="vs-kpi-value">{fmt_int(kpis["vehiculos"])}</div>
            <div class="vs-kpi-sub">{kpis["vehiculos_por_siniestro"]:.2f} vehículos por siniestro</div>
        </div>
        """,
        unsafe_allow_html=True,
    )

st.markdown("<div style='height: 0.75rem;'></div>", unsafe_allow_html=True)

# ---------------------------------------------------------------------------
# 5 Pestañas Analíticas
# ---------------------------------------------------------------------------
tab_resumen, tab_geo, tab_pivot, tab_flota, tab_datos = st.tabs(
    [
        "Resumen y Evolución",
        "Mapa y Territorio",
        "Tabla Cruzada",
        "Flota y Víctimas",
        "Metodología y Datos",
    ]
)

# ===========================================================================
# TAB 1: RESUMEN Y DRILL-DOWN TEMPORAL
# ===========================================================================
with tab_resumen:
    with st.container(border=True):
        h_left, h_right = st.columns([2.2, 2.8], vertical_alignment="center")
        with h_left:
            st.markdown("#### Evolución Temporal")
            st.caption("Explora los registros por Año, Trimestre, Mes o Día de la Semana.")
        with h_right:
            b1, b2, b3 = st.columns([2.0, 1.1, 1.2], vertical_alignment="bottom")
            with b1:
                current_level = st.selectbox(
                    "Nivel jerárquico",
                    options=TEMPORAL_LEVEL_KEYS,
                    format_func=lambda x: TEMPORAL_LEVEL_LABELS[x],
                    key="temporal_level",
                )
            idx_lv = TEMPORAL_LEVEL_KEYS.index(current_level)
            with b2:
                st.button(
                    "↑ Agrupar",
                    disabled=idx_lv == 0,
                    use_container_width=True,
                    help="Subir un nivel temporal (Roll-Up)",
                    on_click=step_temporal_level,
                    args=(-1,),
                )
            with b3:
                st.button(
                    "↓ Detallar",
                    disabled=idx_lv == len(TEMPORAL_LEVEL_KEYS) - 1,
                    use_container_width=True,
                    help="Bajar un nivel de detalle temporal (Drill-Down)",
                    on_click=step_temporal_level,
                    args=(1,),
                )

        focus_year: int | None = None
        focus_quarter: str | None = None
        if current_level in ("trimestre", "mes", "dia_semana"):
            fc1, fc2 = st.columns(2)
            with fc1:
                yr_choice = st.selectbox(
                    "Enfocar un año (opcional)",
                    options=["Todos los años seleccionados", *[str(y) for y in active_filter.anios]],
                )
                if yr_choice != "Todos los años seleccionados":
                    focus_year = int(yr_choice)
            with fc2:
                if current_level in ("mes", "dia_semana"):
                    q_choice = st.selectbox(
                        "Enfocar un trimestre (opcional)",
                        options=["Todos", "T1", "T2", "T3", "T4"],
                    )
                    if q_choice != "Todos":
                        focus_quarter = q_choice

        df_temp = query_temporal_drilldown(
            con, active_filter, level=current_level, selected_year=focus_year, selected_quarter=focus_quarter
        )
        if df_temp.empty:
            st.info("No hay registros para la combinación de filtros actual.")
        else:
            fig_temp = make_subplots(specs=[[{"secondary_y": True}]])
            fig_temp.add_trace(
                go.Bar(
                    x=df_temp["periodo"],
                    y=df_temp["siniestros"],
                    name="Siniestros Fatales",
                    marker_color=NAVY,
                    opacity=0.88,
                ),
                secondary_y=False,
            )
            fig_temp.add_trace(
                go.Scatter(
                    x=df_temp["periodo"],
                    y=df_temp["fallecidos"],
                    name="Personas Fallecidas",
                    mode="lines+markers",
                    line={"color": CRIMSON, "width": 2.6},
                    marker={"size": 6, "color": CRIMSON},
                ),
                secondary_y=True,
            )
            fig_temp.update_layout(
                **base_plotly_layout(height=360),
                legend={"orientation": "h", "yanchor": "bottom", "y": 1.04, "xanchor": "center", "x": 0.5},
                barmode="group",
            )
            fig_temp.update_xaxes(showgrid=False)
            fig_temp.update_yaxes(title_text="Siniestros", gridcolor=GRID_COLOR, secondary_y=False)
            fig_temp.update_yaxes(title_text="Fallecidos", showgrid=False, secondary_y=True)
            st.plotly_chart(fig_temp, use_container_width=True)

    # Mapa de calor horario
    with st.container(border=True):
        hm_l, hm_r = st.columns([3.2, 1.2], vertical_alignment="center")
        with hm_l:
            st.markdown("#### Concentración Horaria (Día de Semana × Horario)")
            st.caption("Identifica los picos nocturnos y de fin de semana en fallecidos registrados.")
        with hm_r:
            hm_gran = st.radio(
                "Resolución horaria",
                options=["franja", "hora"],
                format_func=lambda x: "4 Franjas" if x == "franja" else "24 Horas",
                horizontal=True,
                label_visibility="collapsed",
            )
        df_hm = query_heatmap_horario(con, active_filter, granularity=hm_gran)
        if not df_hm.empty:
            days_order = (
                df_hm[["dia_semana", "dia_semana_num"]]
                .drop_duplicates()
                .sort_values("dia_semana_num")["dia_semana"]
                .tolist()
            )
            x_order = (
                df_hm[["eje_x", "orden_x"]]
                .drop_duplicates()
                .sort_values("orden_x")["eje_x"]
                .tolist()
            )
            piv_hm = df_hm.pivot(index="dia_semana", columns="eje_x", values="fallecidos").reindex(
                index=days_order, columns=x_order
            ).fillna(0)

            fig_hm = go.Figure(
                data=go.Heatmap(
                    z=piv_hm.values,
                    x=piv_hm.columns.tolist(),
                    y=piv_hm.index.tolist(),
                    colorscale=[[0, "#F8FAFC"], [0.35, "#FDE68A"], [0.7, "#EA580C"], [1, "#991B1B"]],
                    text=piv_hm.values.astype(int) if hm_gran == "franja" else None,
                    texttemplate="%{text:,}" if hm_gran == "franja" else None,
                    hovertemplate="<b>%{y} · %{x}</b><br>Fallecidos: %{z:,.0f}<extra></extra>",
                    colorbar={"title": {"text": "Fallecidos", "side": "right"}, "thickness": 14},
                )
            )
            fig_hm.update_layout(**base_plotly_layout(height=320, margin_r=40))
            fig_hm.update_yaxes(autorange="reversed")
            st.plotly_chart(fig_hm, use_container_width=True)

    # Causas y Clases
    df_causas, df_clases = query_causas_y_clases(con, active_filter)
    rc1, rc2 = st.columns(2)
    with rc1:
        with st.container(border=True):
            st.markdown("#### Factores Principales Registrados")
            if not df_causas.empty:
                df_c = df_causas.sort_values("fallecidos", ascending=True)
                fig_c = go.Figure(
                    go.Bar(
                        x=df_c["fallecidos"],
                        y=df_c["factor_principal"],
                        orientation="h",
                        marker_color=NAVY,
                        text=df_c["fallecidos"].map(fmt_int),
                        textposition="outside",
                        cliponaxis=False,
                        hovertemplate="<b>%{y}</b><br>Fallecidos: %{x:,.0f}<extra></extra>",
                    )
                )
                fig_c.update_layout(**base_plotly_layout(height=340, margin_r=54))
                fig_c.update_xaxes(gridcolor=GRID_COLOR, range=[0, df_c["fallecidos"].max() * 1.25])
                st.plotly_chart(fig_c, use_container_width=True)
    with rc2:
        with st.container(border=True):
            st.markdown("#### Clases de Siniestro Más Letales")
            if not df_clases.empty:
                df_cl = df_clases.sort_values("fallecidos", ascending=True)
                fig_cl = go.Figure(
                    go.Bar(
                        x=df_cl["fallecidos"],
                        y=df_cl["clase_siniestro"],
                        orientation="h",
                        marker_color=CRIMSON,
                        text=df_cl["fallecidos"].map(fmt_int),
                        textposition="outside",
                        cliponaxis=False,
                        hovertemplate="<b>%{y}</b><br>Fallecidos: %{x:,.0f}<extra></extra>",
                    )
                )
                fig_cl.update_layout(**base_plotly_layout(height=340, margin_r=54))
                fig_cl.update_xaxes(gridcolor=GRID_COLOR, range=[0, df_cl["fallecidos"].max() * 1.25])
                st.plotly_chart(fig_cl, use_container_width=True)


# ===========================================================================
# TAB 2: MAPA Y TERRITORIO (COROPLÉTICO PERÚ + GPS + DRILL-DOWN + PARETO)
# ===========================================================================
with tab_geo:
    df_dep = query_geo_departamentos(con, active_filter)

    map_col, drill_col = st.columns([1.25, 1.0])
    with map_col:
        with st.container(border=True):
            mh1, mh2 = st.columns([1.6, 1.4], vertical_alignment="center")
            with mh1:
                st.markdown("#### Mapa del Perú (25 Departamentos)")
            with mh2:
                map_mode = st.radio(
                    "Modo de mapa",
                    options=["Coroplético", "Puntos Críticos GPS"],
                    horizontal=True,
                    label_visibility="collapsed",
                )

            if map_mode == "Coroplético":
                metric_geo = st.selectbox(
                    "Métrica del mapa",
                    options=["fallecidos", "siniestros", "letalidad"],
                    format_func=lambda x: {
                        "fallecidos": "Personas Fallecidas",
                        "siniestros": "Siniestros Fatales",
                        "letalidad": "Letalidad (Fallecidos/Siniestro)",
                    }[x],
                )
                if not df_dep.empty:
                    z_max = float(df_dep[metric_geo].max() or 1.0)
                    fig_map = go.Figure(
                        go.Choropleth(
                            geojson=geojson_peru,
                            locations=df_dep["departamento_geo"],
                            z=df_dep[metric_geo],
                            zmin=0,
                            zmax=max(z_max, 1.0),
                            featureidkey="properties.NOMBDEP",
                            colorscale=[
                                [0.0, MAP_EMPTY_COLOR],
                                [0.0001, "#1E3A5F" if IS_DARK else "#DBEAFE"],
                                [0.35, "#3B82F6" if IS_DARK else "#60A5FA"],
                                [0.7, "#1D4ED8"],
                                [1.0, "#EF4444" if IS_DARK else "#991B1B"],
                            ],
                            marker_line_color=MAP_BORDER_COLOR,
                            marker_line_width=0.9,
                            text=df_dep["departamento"],
                            customdata=df_dep[["siniestros", "fallecidos", "letalidad", "pct_fallecidos"]],
                            hovertemplate=(
                                "<b>%{text}</b><br>"
                                "Fallecidos: %{customdata[1]:,.0f} (%{customdata[3]:.1f}%)<br>"
                                "Siniestros: %{customdata[0]:,.0f}<br>"
                                "Letalidad: %{customdata[2]:.2f} fall./sin.<extra></extra>"
                            ),
                            colorbar={"title": {"text": metric_geo.capitalize(), "side": "right"}, "thickness": 14},
                        )
                    )
                    fig_map.update_geos(
                        fitbounds="geojson",
                        projection_type="mercator",
                        visible=False,
                        bgcolor="rgba(0,0,0,0)",
                    )
                    fig_map.update_layout(**base_plotly_layout(height=500, margin_r=36))
                    st.plotly_chart(fig_map, use_container_width=True)
            else:
                df_gps = query_gps_points(con, active_filter, limit=3000)
                st.caption(f"Mostrando {len(df_gps):,} coordenadas GPS validadas dentro de Perú (se resaltan eventos con 3+ fallecidos).")
                all_geo_locs = [feat["properties"]["NOMBDEP"] for feat in geojson_peru["features"]]
                fig_gps = go.Figure()
                fig_gps.add_trace(
                    go.Choropleth(
                        geojson=geojson_peru,
                        locations=all_geo_locs,
                        z=[1] * len(all_geo_locs),
                        featureidkey="properties.NOMBDEP",
                        colorscale=[[0, "#F1F5F9"], [1, "#F1F5F9"]],
                        showscale=False,
                        marker_line_color="#CBD5E1",
                        marker_line_width=0.9,
                        hoverinfo="skip",
                    )
                )
                if not df_gps.empty:
                    normal_pts = df_gps[df_gps["fallecidos"] < 3]
                    multi_pts = df_gps[df_gps["fallecidos"] >= 3]
                    fig_gps.add_trace(
                        go.Scattergeo(
                            lat=normal_pts["lat"],
                            lon=normal_pts["lon"],
                            mode="markers",
                            name="Fatal (1–2 fallecidos)",
                            marker={"size": 4.5, "color": NAVY, "opacity": 0.45},
                            text=normal_pts["departamento"] + " · " + normal_pts["distrito"] + " (" + normal_pts["clase_siniestro"] + ")",
                            customdata=normal_pts[["fallecidos", "anio"]],
                            hovertemplate="<b>%{text}</b><br>Año: %{customdata[1]} · Fallecidos: %{customdata[0]}<extra></extra>",
                        )
                    )
                    fig_gps.add_trace(
                        go.Scattergeo(
                            lat=multi_pts["lat"],
                            lon=multi_pts["lon"],
                            mode="markers",
                            name="Multifatal (3+ fallecidos)",
                            marker={"size": 8, "color": CRIMSON, "opacity": 0.85, "line": {"width": 0.6, "color": "#FFFFFF"}},
                            text=multi_pts["departamento"] + " · " + multi_pts["distrito"] + " (" + multi_pts["clase_siniestro"] + ")",
                            customdata=multi_pts[["fallecidos", "anio"]],
                            hovertemplate="<b>%{text}</b><br>Año: %{customdata[1]} · Fallecidos: %{customdata[0]}<extra></extra>",
                        )
                    )
                fig_gps.update_geos(
                    fitbounds="geojson",
                    projection_type="mercator",
                    visible=False,
                    bgcolor="rgba(0,0,0,0)",
                )
                fig_gps.update_layout(
                    **base_plotly_layout(height=500),
                    legend={"orientation": "h", "yanchor": "bottom", "y": 1.01, "xanchor": "center", "x": 0.5},
                )
                st.plotly_chart(fig_gps, use_container_width=True)

    with drill_col:
        with st.container(border=True):
            st.markdown("#### Drill-Down Territorial")
            st.caption("Navega de Macroregión → Departamento → Provincia → Distritos.")
            gd_m = st.selectbox("1. Macroregión", options=["Todas", *options["macroregiones"]], key="gd_macro")
            macro_arg = None if gd_m == "Todas" else gd_m

            depto_opts = options["macro_to_deptos"].get(macro_arg, options["departamentos"]) if macro_arg else options["departamentos"]
            gd_d = st.selectbox("2. Departamento", options=["Todos", *sorted(depto_opts)], key="gd_depto")
            depto_arg = None if gd_d == "Todos" else gd_d

            prov_arg: str | None = None
            if depto_arg:
                provs = con.execute(
                    "SELECT DISTINCT provincia FROM dim_territorio WHERE departamento = ? ORDER BY provincia",
                    [depto_arg],
                ).df()["provincia"].tolist()
                gd_p = st.selectbox("3. Provincia", options=["Todas", *provs], key="gd_prov")
                prov_arg = None if gd_p == "Todas" else gd_p

            level_name, df_drill = query_geo_drilldown(
                con, active_filter, macroregion=macro_arg, departamento=depto_arg, provincia=prov_arg
            )
            st.caption(f"Nivel actual: **{level_name}** ({len(df_drill)} registros principales)")
            if not df_drill.empty:
                top_d = df_drill.head(12).sort_values("fallecidos", ascending=True)
                fig_d = go.Figure(
                    go.Bar(
                        x=top_d["fallecidos"],
                        y=top_d["territorio"],
                        orientation="h",
                        marker_color=NAVY,
                        text=top_d["fallecidos"].map(fmt_int),
                        textposition="outside",
                        cliponaxis=False,
                        hovertemplate="<b>%{y}</b><br>Fallecidos: %{x:,.0f}<extra></extra>",
                    )
                )
                fig_d.update_layout(**base_plotly_layout(height=360, margin_r=54))
                fig_d.update_xaxes(gridcolor=GRID_COLOR, range=[0, top_d["fallecidos"].max() * 1.25])
                st.plotly_chart(fig_d, use_container_width=True)

    # Pareto 80/20 + Tabla exportable
    with st.container(border=True):
        df_dep_active = df_dep[df_dep["fallecidos"] > 0].copy()
        if not df_dep_active.empty:
            n_pareto = int((df_dep_active["pct_acumulado"] <= 80.0).sum()) + (
                1 if (df_dep_active["pct_acumulado"] > 80.0).any() and (df_dep_active["pct_acumulado"].iloc[0] <= 80.0) else 0
            )
            n_pareto = min(max(n_pareto, 1), len(df_dep_active))
            st.markdown("#### Concentración Pareto 80/20 por Departamento")
            st.caption(
                f"Solo **{n_pareto} de los {len(df_dep_active)} departamentos con registros** concentran al menos el 80% de los fallecidos."
            )
            fig_par = make_subplots(specs=[[{"secondary_y": True}]])
            fig_par.add_trace(
                go.Bar(
                    x=df_dep_active["departamento"],
                    y=df_dep_active["fallecidos"],
                    name="Fallecidos",
                    marker_color=NAVY,
                ),
                secondary_y=False,
            )
            fig_par.add_trace(
                go.Scatter(
                    x=df_dep_active["departamento"],
                    y=df_dep_active["pct_acumulado"],
                    name="% Acumulado",
                    mode="lines+markers",
                    line={"color": CRIMSON, "width": 2.3},
                    marker={"size": 5},
                ),
                secondary_y=True,
            )
            fig_par.add_hline(y=80, line_dash="dash", line_color=AMBER, secondary_y=True)
            fig_par.update_layout(
                **base_plotly_layout(height=340),
                legend={"orientation": "h", "yanchor": "bottom", "y": 1.04, "xanchor": "center", "x": 0.5},
            )
            fig_par.update_xaxes(tickangle=-35, showgrid=False)
            fig_par.update_yaxes(title_text="Fallecidos", gridcolor=GRID_COLOR, secondary_y=False)
            fig_par.update_yaxes(title_text="% Acumulado", range=[0, 105], showgrid=False, secondary_y=True)
            st.plotly_chart(fig_par, use_container_width=True)

            t_head, t_btn = st.columns([3.5, 1.2], vertical_alignment="center")
            with t_head:
                st.markdown("##### Ranking Territorial Completo")
            with t_btn:
                st.download_button(
                    "Descargar CSV",
                    data=df_dep.drop(columns=["departamento_geo"]).to_csv(index=False).encode("utf-8"),
                    file_name="viasegura_ranking_departamentos.csv",
                    mime="text/csv",
                    use_container_width=True,
                )
            st.dataframe(
                df_dep[["departamento", "macroregion", "siniestros", "fallecidos", "lesionados", "letalidad", "pct_fallecidos", "pct_acumulado"]],
                use_container_width=True,
                hide_index=True,
            )


# ===========================================================================
# TAB 3: TABLA CRUZADA INTERACTIVA (PIVOT OLAP SIN EXPONER SQL)
# ===========================================================================
with tab_pivot:
    with st.container(border=True):
        st.markdown("#### Tabla Cruzada Interactiva")
        st.caption("Cruza libremente dos variables y elige un indicador para comparar concentraciones, subtotales y totales.")

        p1, p2, p3 = st.columns(3)
        with p1:
            row_dim = st.selectbox("Dimensión de Filas", options=list(PIVOT_ROW_DIMS.keys()), index=0)
        with p2:
            col_dim = st.selectbox("Dimensión de Columnas", options=list(PIVOT_COL_DIMS.keys()), index=0)
        with p3:
            metric_p = st.selectbox("Indicador", options=list(PIVOT_METRICS.keys()), index=0)

        if row_dim == col_dim:
            st.info("Selecciona variables distintas en Filas y Columnas para construir la tabla cruzada.")
        else:
            df_piv, _ = query_pivot_cube(con, active_filter, row_dim, col_dim, metric_p)
            if df_piv.empty:
                st.info("No hay datos para los filtros activos.")
            else:
                is_ratio = metric_p.startswith("Letalidad")
                fmt_str = "{:.2f}" if is_ratio else "{:,.0f}"
                display_df = df_piv.copy()
                if not is_ratio:
                    display_df = display_df.round(0).astype(int)

                body_idx = [i for i in display_df.index if i != "TOTAL GENERAL"]
                body_cols = [c for c in display_df.columns if c != "Total"]
                styler = display_df.style.format(fmt_str)
                if body_idx and body_cols:
                    vmax = float(display_df.loc[body_idx, body_cols].to_numpy().max() or 0.0)
                    styler = styler.map(
                        lambda v: blue_tint_css(v, vmax),
                        subset=pd.IndexSlice[body_idx, body_cols],
                    )
                if "TOTAL GENERAL" in display_df.index:
                    styler = styler.set_properties(
                        subset=pd.IndexSlice[["TOTAL GENERAL"], :],
                        **{"font-weight": "700", "background-color": "#F1F5F9"},
                    )
                st.dataframe(styler, use_container_width=True)

                dl_col, _ = st.columns([1.4, 3.6])
                with dl_col:
                    st.download_button(
                        "Exportar tabla CSV",
                        data=display_df.reset_index().to_csv(index=False).encode("utf-8"),
                        file_name="viasegura_tabla_cruzada.csv",
                        mime="text/csv",
                        use_container_width=True,
                    )


# ===========================================================================
# TAB 4: FLOTA VEHICULAR Y VÍCTIMAS
# ===========================================================================
with tab_flota:
    st.info(
        "**Nota metodológica:** Un mismo siniestro fatal puede involucrar varios vehículos y varias personas; "
        "por eso los gráficos de flota y el perfil de víctimas se calculan en sus propias unidades sin alterar ni duplicar el conteo de fallecidos."
    )
    fv_data = query_flota_y_victimas(con, active_filter)

    f1, f2 = st.columns(2)
    with f1:
        with st.container(border=True):
            st.markdown("#### Categorías de Vehículos Involucrados")
            df_vc = fv_data["veh_cat"].sort_values("vehiculos", ascending=True)
            if not df_vc.empty:
                fig_vc = go.Figure(
                    go.Bar(
                        x=df_vc["vehiculos"],
                        y=df_vc["categoria_vehiculo"],
                        orientation="h",
                        marker_color=NAVY,
                        text=df_vc["vehiculos"].map(fmt_int),
                        textposition="outside",
                        cliponaxis=False,
                    )
                )
                fig_vc.update_layout(**base_plotly_layout(height=320, margin_r=54))
                fig_vc.update_xaxes(gridcolor=GRID_COLOR, range=[0, df_vc["vehiculos"].max() * 1.25])
                st.plotly_chart(fig_vc, use_container_width=True)
    with f2:
        with st.container(border=True):
            st.markdown("#### Top 10 Tipos de Vehículo")
            df_vt = fv_data["veh_tipo"].sort_values("vehiculos", ascending=True)
            if not df_vt.empty:
                fig_vt = go.Figure(
                    go.Bar(
                        x=df_vt["vehiculos"],
                        y=df_vt["tipo_vehiculo"],
                        orientation="h",
                        marker_color=TEAL,
                        text=df_vt["vehiculos"].map(fmt_int),
                        textposition="outside",
                        cliponaxis=False,
                    )
                )
                fig_vt.update_layout(**base_plotly_layout(height=320, margin_r=54))
                fig_vt.update_xaxes(gridcolor=GRID_COLOR, range=[0, df_vt["vehiculos"].max() * 1.25])
                st.plotly_chart(fig_vt, use_container_width=True)

    f3, f4 = st.columns([1.3, 1.0])
    with f3:
        with st.container(border=True):
            st.markdown("#### Modalidad de Transporte")
            df_vm = fv_data["veh_modalidad"].sort_values("vehiculos", ascending=True)
            if not df_vm.empty:
                fig_vm = go.Figure(
                    go.Bar(
                        x=df_vm["vehiculos"],
                        y=df_vm["modalidad_transporte"],
                        orientation="h",
                        marker_color=SLATE,
                        text=df_vm["vehiculos"].map(fmt_int),
                        textposition="outside",
                        cliponaxis=False,
                    )
                )
                fig_vm.update_layout(**base_plotly_layout(height=310, margin_r=54))
                fig_vm.update_xaxes(gridcolor=GRID_COLOR, range=[0, df_vm["vehiculos"].max() * 1.25])
                st.plotly_chart(fig_vm, use_container_width=True)
    with f4:
        with st.container(border=True):
            st.markdown("#### Situación del Vehículo (Identificado vs Fugado)")
            df_vs = fv_data["veh_situacion"]
            if not df_vs.empty:
                fig_vs = go.Figure(
                    go.Pie(
                        labels=df_vs["situacion_vehiculo"],
                        values=df_vs["vehiculos"],
                        hole=0.55,
                        marker={"colors": [NAVY, CRIMSON, "#94A3B8"]},
                        textinfo="percent+label",
                    )
                )
                fig_vs.update_layout(**base_plotly_layout(height=310), showlegend=False)
                st.plotly_chart(fig_vs, use_container_width=True)

    p1_col, p2_col = st.columns(2)
    with p1_col:
        with st.container(border=True):
            st.markdown("#### Víctimas por Rol y Gravedad")
            df_pr = fv_data["pers_rol"]
            if not df_pr.empty:
                fig_pr = go.Figure()
                fig_pr.add_trace(
                    go.Bar(name="Fallecidos", x=df_pr["tipo_persona"], y=df_pr["fallecidos"], marker_color=CRIMSON)
                )
                fig_pr.add_trace(
                    go.Bar(name="Lesionados", x=df_pr["tipo_persona"], y=df_pr["lesionados"], marker_color=AMBER)
                )
                fig_pr.update_layout(
                    **base_plotly_layout(height=330),
                    barmode="group",
                    legend={"orientation": "h", "yanchor": "bottom", "y": 1.04, "xanchor": "center", "x": 0.5},
                )
                fig_pr.update_yaxes(gridcolor=GRID_COLOR)
                st.plotly_chart(fig_pr, use_container_width=True)
    with p2_col:
        with st.container(border=True):
            st.markdown("#### Fallecidos por Grupo Etario y Sexo")
            df_pir = fv_data["pers_piramide"]
            if not df_pir.empty:
                order_age = [
                    "0-17 Menores",
                    "18-29 Jóvenes",
                    "30-44 Adultos",
                    "45-59 Adultos Medios",
                    "60+ Adultos Mayores",
                    "Sin registro",
                ]
                piv_p = (
                    df_pir.pivot(index="grupo_etario", columns="sexo", values="fallecidos")
                    .reindex(order_age)
                    .fillna(0)
                )
                masc = piv_p.get("MASCULINO", pd.Series(0, index=piv_p.index))
                fem = piv_p.get("FEMENINO", pd.Series(0, index=piv_p.index))
                max_v = max(float(masc.max()), float(fem.max()), 1.0)
                fig_pir = go.Figure()
                fig_pir.add_trace(
                    go.Bar(
                        y=piv_p.index,
                        x=-masc,
                        name="Masculino",
                        orientation="h",
                        marker_color=NAVY,
                        text=masc.map(fmt_int),
                        textposition="outside",
                        cliponaxis=False,
                        customdata=masc,
                        hovertemplate="<b>%{y} · Masculino</b><br>Fallecidos: %{customdata:,.0f}<extra></extra>",
                    )
                )
                fig_pir.add_trace(
                    go.Bar(
                        y=piv_p.index,
                        x=fem,
                        name="Femenino",
                        orientation="h",
                        marker_color="#DB2777",
                        text=fem.map(fmt_int),
                        textposition="outside",
                        cliponaxis=False,
                        hovertemplate="<b>%{y} · Femenino</b><br>Fallecidos: %{x:,.0f}<extra></extra>",
                    )
                )
                fig_pir.update_layout(
                    **base_plotly_layout(height=330, margin_r=44),
                    barmode="overlay",
                    legend={"orientation": "h", "yanchor": "bottom", "y": 1.04, "xanchor": "center", "x": 0.5},
                )
                fig_pir.update_xaxes(
                    range=[-max_v * 1.42, max_v * 1.42],
                    tickvals=[-round(max_v), -round(max_v / 2), 0, round(max_v / 2), round(max_v)],
                    ticktext=[fmt_int(max_v), fmt_int(max_v / 2), "0", fmt_int(max_v / 2), fmt_int(max_v)],
                    gridcolor=GRID_COLOR,
                )
                st.plotly_chart(fig_pir, use_container_width=True)


# ===========================================================================
# TAB 5: METODOLOGÍA Y DATOS (LIMPIA, PARA LECTORES Y USUARIOS FINALES)
# ===========================================================================
with tab_datos:
    r21_24 = metadata["resumen_2021_2024"]
    r25 = metadata["resumen_2025_preliminar"]

    d1, d2 = st.columns(2)
    with d1:
        with st.container(border=True):
            st.markdown("#### Fuente oficial y cobertura temporal")
            st.write(
                "Los datos provienen del **Observatorio Nacional de Seguridad Vial (ONSV)** "
                "del Ministerio de Transportes y Comunicaciones del Perú (registros consolidados de UPIAT–PNP)."
            )
            st.markdown(
                f"""
- **Periodo consolidado (2021–2024):** `{fmt_int(r21_24['siniestros'])}` siniestros fatales, `{fmt_int(r21_24['fallecidos'])}` fallecidos y `{fmt_int(r21_24['lesionados'])}` lesionados.
- **Corte preliminar (2025*):** `{fmt_int(r25['siniestros'])}` siniestros y `{fmt_int(r25['fallecidos'])}` fallecidos. Se incluye de forma opcional en el selector de años para no comparar un año parcial con años cerrados.
- **Cobertura territorial:** 25 departamentos del Perú con coordenadas geográficas validadas al 100%.
"""
            )
    with d2:
        with st.container(border=True):
            st.markdown("#### Cómo leer estos datos (límites de interpretación)")
            st.markdown(
                """
- **Solo siniestros fatales:** esta base registra eventos con al menos una persona fallecida; no representa el total de accidentes con daños materiales o heridos leves.
- **Causas en investigación:** cerca del **48.7%** de los fallecidos entre 2021 y 2024 aún figuran *en proceso de investigación*, por lo que el ranking de causas refleja los casos ya determinados.
- **Conteos absolutos:** las comparaciones territoriales muestran volumen total y fallecidos por siniestro, no tasas ajustadas por población ni parque automotor.
"""
            )

    with st.container(border=True):
        st.markdown("#### Resumen Anual Oficial (ONSV 2021–2025*)")
        df_anual = pd.DataFrame(metadata.get("resumen_por_anio", []))
        if not df_anual.empty:
            df_anual_show = df_anual.rename(
                columns={
                    "anio": "Año",
                    "es_preliminar": "Preliminar",
                    "siniestros": "Siniestros Fatales",
                    "fallecidos": "Fallecidos",
                    "lesionados": "Lesionados",
                    "vehiculos": "Vehículos Involucrados",
                    "personas": "Personas Involucradas",
                    "letalidad_por_siniestro": "Letalidad (Fall./Sin.)",
                }
            )[
                [
                    "Año",
                    "Preliminar",
                    "Siniestros Fatales",
                    "Fallecidos",
                    "Lesionados",
                    "Vehículos Involucrados",
                    "Personas Involucradas",
                    "Letalidad (Fall./Sin.)",
                ]
            ]
            df_anual_show["Preliminar"] = df_anual_show["Preliminar"].map(
                lambda x: "Sí (parcial)" if x else "No (consolidado)"
            )
            st.dataframe(df_anual_show, use_container_width=True, hide_index=True)

    with st.container(border=True):
        st.markdown("#### Transparencia y Documentación Técnica")
        st.markdown(
            "Si deseas revisar el **modelo dimensional en Esquema Estrella**, las **12 consultas SQL OLAP**, "
            "el pipeline ETL reproducible y las **92 pruebas automatizadas**, toda la documentación técnica vive en el repositorio público:\n\n"
            "- [Arquitectura OLAP](https://github.com/Kiara1616/ViaSegura/blob/main/docs/ARQUITECTURA_OLAP.md) · "
            "[Esquema Estrella](https://github.com/Kiara1616/ViaSegura/blob/main/docs/ESQUEMA_ESTRELLA.md) · "
            "[Diccionario de Datos](https://github.com/Kiara1616/ViaSegura/blob/main/docs/DICCIONARIO_DATOS.md) · "
            "[Consultas SQL OLAP](https://github.com/Kiara1616/ViaSegura/blob/main/olap/queries.sql)"
        )

# ---------------------------------------------------------------------------
# Footer discreto
# ---------------------------------------------------------------------------
st.markdown(
    '<div class="vs-footer">'
    "VíaSegura · Observatorio ciudadano basado en datos abiertos oficiales del ONSV (MTC Perú)"
    "</div>",
    unsafe_allow_html=True,
)
