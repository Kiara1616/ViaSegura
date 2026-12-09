# VíaSegura — Observatorio OLAP de Siniestros Fatales de Tránsito en Perú

> **Análisis multidimensional (*Slice, Dice, Drill-Down, Roll-Up, Pivot, Cube, Grouping Sets, Pareto 80/20 y Drill-Across*) sobre los microdatos oficiales de siniestralidad vial fatal del Perú (`2021–2024` consolidado + trazabilidad `2025 preliminar`), impulsado por DuckDB-WASM 100% en el navegador — sin servidores y sin AWS.**

[![CI — OLAP Tests & Web Build](https://github.com/Kiara1616/ViaSegura/actions/workflows/ci.yml/badge.svg)](https://github.com/Kiara1616/ViaSegura/actions/workflows/ci.yml)
[![Deploy — GitHub Pages](https://github.com/Kiara1616/ViaSegura/actions/workflows/deploy.yml/badge.svg)](https://github.com/Kiara1616/ViaSegura/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-0F4C81.svg)](LICENSE)
[![Engine: DuckDB-WASM](https://img.shields.io/badge/OLAP%20Engine-DuckDB--WASM-FFF000?logo=duckdb&logoColor=black)](docs/ARQUITECTURA_OLAP.md)
[![Hosting: GitHub Pages](https://img.shields.io/badge/Hosting-GitHub%20Pages%20%28$0%20%7C%20Sin%20AWS%29-222222?logo=github)](https://kiara1616.github.io/ViaSegura/)

---

### 🌐 Observatorio en Vivo (SaaS Público Zero-Server)

👉 **[Abrir VíaSegura en vivo: https://kiara1616.github.io/ViaSegura/](https://kiara1616.github.io/ViaSegura/)**

- **Periodo analizado por defecto:** `2021–2024` consolidado (con conmutador transparente para explorar `2025 preliminar`).
- **Fuente oficial:** Observatorio Nacional de Seguridad Vial (**ONSV**) — Ministerio de Transportes y Comunicaciones (**MTC Perú**) / **UPIAT-PNP**.
- **Stack tecnológico:** `Python 3.12` · `DuckDB` · `Apache Parquet (ZSTD)` · `DuckDB-WASM` · `React 18` · `TypeScript` · `Tailwind CSS` · `Apache ECharts` · `GitHub Actions & Pages` (**0 dependencia de AWS, $0/mes**).

---

## 1. Cifras Oficiales Verificadas (`metadata.json` & DuckDB)

Todas las cifras del observatorio provienen de los tres libros Excel oficiales del ONSV (`47,185` filas crudas, `7.14 MB`), transformados por nuestro pipeline ETL determinista en **11 tablas Parquet comprimidas con ZSTD (`703.38 KB`, compresión 10.39×)** y verificados automáticamente por **92 pruebas unitarias y de conciliación OLAP (`pytest`)**:

| Indicador Analítico | Consolidado `2021–2024` *(Defecto OLAP)* | Preliminar `2025` *(Aislado)* | Total Almacén `2021–2025` |
| :--- | ---: | ---: | ---: |
| **Siniestros fatales** (`fact_siniestros`) | **8,428** | 678 | **9,106** |
| **Personas fallecidas** (`fallecidos` / `es_fallecido`) | **10,070** | 789 | **10,859** |
| **Personas lesionadas** (`fact_siniestros`) | **7,256** | 581 | **7,837** |
| **Vehículos involucrados** (`fact_vehiculos`) | **11,743** | 924 | **12,667** |
| **Vehículos dañados** (cabecera ONSV) | **7,517** | 486 | **8,003** |
| **Personas involucradas** (`fact_personas`) | **23,502** | 1,910 | **25,412** |
| **Índice de letalidad** (fallecidos / siniestro) | **1.1948** | 1.1637 | **1.1925** |
| **Tasa de letalidad** (% fallecidos / personas invol.) | **42.85%** | 41.31% | **42.73%** |
| **Cobertura geoespacial válida** (bbox Perú) | **100.00%** | 100.00% | **100.00%** (`9,106 / 9,106`) |
| **Integridad referencial Kimball** (23 FK-PK) | **100.00%** | 100.00% | **100.00%** (`0` huérfanas) |

<details>
<summary><strong>Desglose anual verificado (2021–2025)</strong></summary>

| Año | Estado | Siniestros | Fallecidos | Lesionados | Vehículos | Personas | Letalidad (fall/sin) |
| :---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **2021** | Consolidado | 2,392 | 2,826 | 1,914 | 3,434 | 6,502 | 1.1814 |
| **2022** | Consolidado | 2,480 | 2,970 | 1,985 | 3,486 | 6,804 | 1.1976 |
| **2023** | Consolidado | 2,001 | 2,382 | 1,829 | 2,729 | 5,689 | 1.1904 |
| **2024** | Consolidado | 1,555 | 1,892 | 1,528 | 2,094 | 4,507 | 1.2167 |
| **2025** | *Preliminar* | 678 | 789 | 581 | 924 | 1,910 | 1.1637 |

</details>

---

## 2. Cinco Hallazgos Principales (Periodo Consolidado 2021–2024)

1. **Concentración y severidad rural (`61.96%` de los fallecidos):**
   Aunque los siniestros en zona **RURAL** representan el `56.63%` de los eventos (`4,773`), concentran el **`61.96%`** de las víctimas mortales (`6,239` de `10,070`), con un índice de letalidad de **`1.3071`** fallecidos/siniestro frente a `1.0483` en zona **URBANA** (`3,795` fallecidos, `37.69%`). En la operación `CUBE (zona, grupo_siniestro)`, la celda más letal del país es **RURAL × Despiste y Volcadura** (`2,890` fallecidos, `28.70%` del total, letalidad **`1.4618`**).
2. **Principio de Pareto territorial (`11` de `25` departamentos = `81.45%`):**
   Solo **11 departamentos** (`44%` del país) concentran **`8,202` fallecidos (`81.45%`)**: Lima (`1,920` · `19.07%`), La Libertad (`1,040` · `10.33%`), Puno (`839` · `8.33%`), Cusco (`834` · `8.28%`), Arequipa (`766` · `7.61%`), Cajamarca (`594` · `5.90%`), Piura (`505` · `5.01%`), Ica (`484` · `4.81%`), Junín (`469` · `4.66%`), Áncash (`405` · `4.02%`, con la mayor severidad del Core 80%: **`1.5000`** fall/sin) y Lambayeque (`346` · `3.44%`). A nivel macroregional, el **Norte** lidera (`2,995` · `29.74%`), seguido del **Sur** (`2,856` · `28.36%`).
3. **Patrón nocturno (`52.23%`) y picos críticos de fin de semana (`36.35%`):**
   Más de la mitad de las fatalidades ocurre en horario **Nocturno** (`18:00–05:59`, `5,260` fallecidos = **`52.23%`** vs. `4,810` Diurno = `47.77%`). Además, sábado y domingo (apenas `28.57%` de los días de la semana) concentran **`3,660` fallecidos (`36.35%`)**. Las tres celdas más críticas del mapa de calor `dim_tiempo × dim_hora` son **Domingo 18–23 Noche** (`636` fallecidos, `6.32%`), **Sábado 18–23 Noche** (`571`, `5.67%`) y **Domingo 00–05 Madrugada** (`534`, `5.30%`).
4. **Motocicletas #1 en flota y extrema letalidad peatonal (`94.67%`):**
   En `fact_vehiculos` (`11,743` vehículos involucrados sin *fan-trap*), la **MOTOCICLETA** es el tipo vehicular individual #1 (`2,720` unidades, **`23.16%`**), seguida por el **AUTOMÓVIL** (`2,130`, `18.14%`), el **CAMIÓN** (`1,042`, `8.87%`) y los **VEHÍCULOS NO IDENTIFICADOS** (`1,011`, `8.61%`, con tasa de fuga de **`99.51%`**). En `fact_personas` (`23,502` personas), los **CONDUCTORES** acumulan `4,019` fallecidos (`39.91%`), los **PASAJEROS** `3,263` (`32.40%`) y los **PEATONES** `2,720` (`27.01%`), pero el **PEATÓN** exhibe una letalidad dramática de **`94.67%`** (`2,720` fallecidos de `2,873` involucrados). El **`74.97%`** de los fallecidos (`7,549`) son varones.
5. **Prevención rigurosa del *fan-trap* (`+40.19%` de inflación evitada):**
   Debido a la relación `1:N` entre siniestros, vehículos (`1–5`/siniestro) y personas (`1–74`/siniestro), un `JOIN` ingenuo entre `fact_siniestros` y `fact_vehiculos` infla los fallecidos de `10,070` a **`14,117` (`+40.19%`, `+4,047` víctimas fantasma)**, y con `fact_personas` los infla a **`44,238` (`+339.30%`)**. La constelación Kimball de VíaSegura (3 hechos + 8 dimensiones conformadas + `vehiculo_principal_key` 1:1 + *Drill-Across*) elimina por diseño este error analítico y lo valida automáticamente en `pytest`.

---

## 3. Arquitectura Zero-Server OLAP (Sin AWS)

VíaSegura ejecuta todo el motor analítico **dentro del navegador del usuario** mediante **DuckDB-WASM** leyendo los 11 archivos Parquet comprimidos con ZSTD (`703.38 KB`) directamente desde el CDN estático de **GitHub Pages**.

```mermaid
flowchart LR
    subgraph SRC["1. Datos Oficiales ONSV / MTC"]
        X1["siniestros_fatales.xlsx (9,106 filas)"]
        X2["vehiculos.xlsx (12,667 filas)"]
        X3["personas.xlsx (25,412 filas)"]
        G1["peru_departamentos.geojson (25 dptos)"]
    end

    subgraph ETL["2. ETL Determinista + QA (Python & DuckDB)"]
        E1["Limpieza, BBox Peru y Desambiguacion PK"]
        E2["Constelacion Kimball (3 Hechos + 8 Dimensiones)"]
        E3["Parquet ZSTD (703.38 KB) + metadata.json"]
        T1["pytest: 78 Pruebas (Integridad + 12 SQL OLAP)"]
    end

    subgraph CICD["3. Automatizacion GitHub Actions (Sin AWS)"]
        A1["ci.yml (pytest + tsc + vite build)"]
        A2["update-data.yml (Cron Semanal ONSV)"]
        A3["deploy.yml (GitHub Pages Static Deploy)"]
    end

    subgraph APP["4. Observatorio Zero-Server (Navegador)"]
        W1["GitHub Pages CDN (< 850 KB descargados)"]
        W2["DuckDB-WASM (SQL OLAP Local < 20 ms)"]
        W3["React + TypeScript + ECharts (5 Vistas OLAP)"]
    end

    X1 --> E1
    X2 --> E1
    X3 --> E1
    G1 --> E1
    E1 --> E2 --> E3 --> T1
    T1 --> A1
    A2 --> E1
    A1 --> A3 --> W1 --> W2 --> W3
```

📖 Profundiza en la documentación técnica del almacén:
- [Arquitectura OLAP y Comparativa Tecnológica](docs/ARQUITECTURA_OLAP.md)
- [Esquema Estrella / Constelación Kimball y Matriz Bus](docs/ESQUEMA_ESTRELLA.md)
- [Diccionario de Datos Completo (11 tablas, 86 columnas)](docs/DICCIONARIO_DATOS.md)
- [Librería Canónica de 12 Consultas SQL OLAP](olap/queries.sql)

---

## 4. Matriz de Operaciones OLAP Implementadas

Todas las operaciones se encuentran implementadas tanto en la librería SQL canónica ([`olap/queries.sql`](olap/queries.sql)) como de forma interactiva en el observatorio web (filtros globales, tablas dinámicas, mapas, gráficos ECharts y consola SQL en vivo):

| Operación OLAP | Consulta Canónica (`olap/queries.sql`) | Implementación Técnica en DuckDB | Disponibilidad en UI Web |
| :--- | :--- | :--- | :--- |
| **SLICE** | `01_kpis_consolidado_slice` | Fija `WHERE NOT t.es_preliminar` (`2021–2024`) | Toggle `Incluir 2025` + barra de KPIs ejecutivos |
| **DICE** | `02_dice_multidimensional` | Subcubo simultáneo en 4+ dimensiones (`tiempo`, `territorio`, `vía`, `vehículo`) | Barra global de filtros multi-selección combinados |
| **DRILL-DOWN (Temporal)** | `03_drilldown_tiempo_anio_trimestre_mes` | Jerarquía `Año → Trimestre → Mes` + `LAG()` YoY | Pestaña *Resumen*: clic en barras anuales/trimestrales |
| **DRILL-DOWN (Territorial)** | `04_drilldown_territorio_macro_depto_prov` | Jerarquía `Macroregión → Departamento → Provincia → Distrito` | Pestaña *Geografía*: clic en mapa coroplético y tabla |
| **ROLL-UP** | `05_rollup_territorio_tiempo` | `GROUP BY ROLLUP (anio, macroregion, departamento)` + `GROUPING()` | Pestaña *Tabla Dinámica OLAP* (subtotales jerárquicos) |
| **CUBE** | `06_cube_zona_clase_anio` | `GROUP BY CUBE (zona, grupo_siniestro)` con totales marginales | Pestaña *Tabla Dinámica OLAP* y Consola SQL |
| **GROUPING SETS** | `07_grouping_sets_multidimensional` | Agregación multi-eje en un único escaneo columnar | Consola SQL OLAP (consulta precargada) |
| **PIVOT** | `08_pivot_macroregion_anio` | Operador `PIVOT ... ON anio USING SUM(fallecidos)` nativo de DuckDB | Pestaña *Tabla Dinámica OLAP* (rotación Filas × Columnas) |
| **Pareto 80/20** | `09_pareto_departamentos` | Funciones de ventana `RANK()` + `SUM() OVER (ROWS UNBOUNDED PRECEDING)` | Pestaña *Geografía*: curva combinada Pareto 80/20 |
| **Heatmap Temporal** | `10_heatmap_dia_franja_horaria` | Matriz `dia_semana × franja_horaria` (`dim_tiempo × dim_hora`) | Pestaña *Resumen*: mapa de calor Día × Franja |
| **Constelación / Flota** | `11_flota_sin_fantrap` | Agregación directa en `fact_vehiculos` + `COUNT(DISTINCT codigo_siniestro)` | Pestaña *Flota y Víctimas* (cero *fan-trap*) |
| **Drill-Across / Víctimas** | `12_victimas_perfil_demografico` | Análisis demográfico en `fact_personas` y cruce por dimensiones conformadas | Pestaña *Flota y Víctimas* + Consola SQL |

---

## 5. Instalación y Ejecución Local

El repositorio incluye los 11 archivos Parquet ZSTD (`703.38 KB`), `peru_departamentos.geojson` y `metadata.json` versionados para garantizar reproducibilidad inmediata en cualquier máquina sin descargar archivos pesados.

### 5.1. Requisitos Previos
- **Python 3.12+** (para ETL y pruebas `pytest`)
- **Node.js 20+ / 22+** (para compilar y ejecutar el frontend React + Vite)

### 5.2. Pipeline Python ETL y Suite de 92 Pruebas OLAP

```bash
# 1. Clonar el repositorio
git clone https://github.com/Kiara1616/ViaSegura.git
cd ViaSegura

# 2. Crear entorno virtual e instalar dependencias
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# Linux / macOS:
# source .venv/bin/activate
pip install -r requirements-dev.txt

# 3. Opción A: Descargar Excel oficiales desde ONSV y reconstruir todo el almacén
python -m etl.pipeline --download

#    Opción B (sin descarga de red): Materializar viasegura.duckdb desde los Parquet versionados
python -c "import duckdb; from etl.pipeline import ORDERED_TABLES, WAREHOUSE_DB_PATH, WAREHOUSE_PARQUET_DIR; con = duckdb.connect(str(WAREHOUSE_DB_PATH)); [con.execute(f\"CREATE OR REPLACE TABLE {t} AS SELECT * FROM read_parquet('{(WAREHOUSE_PARQUET_DIR / f'{t}.parquet').as_posix()}')\") for t in ORDERED_TABLES]; con.close()"

# 4. Ejecutar las 92 pruebas de esquema Kimball, integridad, consultas OLAP y app Streamlit
pytest -v
```

### 5.3. Versión Streamlit (Local y Streamlit Community Cloud)

```bash
streamlit run app.py
```

Para desplegar directamente en **Streamlit Community Cloud** (`share.streamlit.io`):
1. Conecta el repositorio `Kiara1616/ViaSegura` en rama `main`.
2. Selecciona `app.py` como **Main file path** (las dependencias están declaradas en `requirements.txt` y el tema editorial en `.streamlit/config.toml`).
3. Haz clic en **Deploy** (se actualiza automáticamente con cada `push` a `main`).

### 5.4. Aplicación Web Interactiva (DuckDB-WASM + React + ECharts)

```bash
cd web
npm ci
npm run dev
```

Abre `http://localhost:5173/` en tu navegador. Para compilar el bundle de producción idéntico al desplegado en GitHub Pages:

```bash
# Linux / macOS:
VITE_BASE_PATH=/ViaSegura/ npm run build

# Windows PowerShell:
$env:VITE_BASE_PATH="/ViaSegura/"; npm run build
```

---

## 6. Estructura del Repositorio

```text
ViaSegura/
├── .github/
│   └── workflows/
│       ├── ci.yml                  # CI: 78 pruebas pytest en DuckDB + tsc + vite build
│       ├── deploy.yml              # CD: Despliegue automático a GitHub Pages (sin AWS)
│       └── update-data.yml         # Cron semanal: descarga ONSV, ETL, pytest y commit
├── data/
│   ├── geo/
│   │   └── peru_departamentos.geojson   # 25 polígonos departamentales (MIT)
│   └── warehouse/
│       ├── metadata.json                # Auditoría SHA-256, cifras y conciliación
│       └── parquet/                     # 11 tablas Kimball ZSTD (703.38 KB)
├── docs/
│   ├── ARQUITECTURA_OLAP.md        # Diseño Zero-Server OLAP y comparativa técnica
│   ├── ESQUEMA_ESTRELLA.md         # Diagrama ER Mermaid, Matriz Bus y resultados OLAP
│   ├── DICCIONARIO_DATOS.md        # Perfilado columna por columna (86 columnas)
│   └── ENTREGA.md                  # Checklist académico (Actividad Grupal 02-U2)
├── etl/
│   ├── __init__.py
│   └── pipeline.py                 # Pipeline ETL determinista (ONSV -> DuckDB -> Parquet)
├── .streamlit/
│   └── config.toml                 # Tema editorial de Streamlit Community Cloud
├── app.py                          # App Streamlit + DuckDB + Plotly sobre los 11 Parquet
├── olap/
│   ├── duckdb_service.py           # Servicio OLAP DuckDB compartido (app.py + pytest)
│   └── queries.sql                 # 12 consultas SQL OLAP canónicas verificadas
├── tests/
│   ├── test_etl_and_olap.py        # Pruebas de limpieza, esquema, PK/FK y fan-trap
│   ├── test_olap_queries.py        # Ejecución y conciliación de las 12 consultas SQL
│   └── test_streamlit_app.py       # Pruebas del servicio OLAP y compilación de app.py
├── web/
│   ├── public/data/                # Copia exacta (SHA-256) de Parquet, GeoJSON y metadata
│   ├── src/                        # React 18 + TypeScript + DuckDB-WASM + ECharts
│   ├── package.json
│   └── vite.config.ts
├── ARTICLE_DRAFT.md                # Borrador completo para Medium / Dev.to / Hashnode
├── VIDEO_SCRIPT.md                 # Guion cronometrado de 5:00 min para video demostrativo
├── LINKS_TEMPLATE.txt              # Plantilla de enlaces de entrega
├── LICENSE                         # Licencia MIT + atribución ONSV y peru-geojson
├── pytest.ini
├── requirements.txt
├── requirements-dev.txt
└── README.md
```

---

## 7. Entregables Académicos — Actividad Grupal 02-U2 (OLAP)

| Entregable | Artefacto / Enlace | Estado |
| :--- | :--- | :---: |
| **Artículo técnico** (Medium / Dev.to / Hashnode) | Borrador listo en [`ARTICLE_DRAFT.md`](ARTICLE_DRAFT.md) | Listo para publicar |
| **Repositorio público GitHub** | `https://github.com/Kiara1616/ViaSegura` | Verificado |
| **Despliegue automatizado CI/CD** | [`.github/workflows/ci.yml`](.github/workflows/ci.yml), [`deploy.yml`](.github/workflows/deploy.yml), [`update-data.yml`](.github/workflows/update-data.yml) | Configurado (GitHub Actions, sin AWS) |
| **Aplicación OLAP SaaS pública** | `https://kiara1616.github.io/ViaSegura/` | GitHub Pages |
| **Documentación técnica del cubo** | [`ARQUITECTURA_OLAP.md`](docs/ARQUITECTURA_OLAP.md), [`ESQUEMA_ESTRELLA.md`](docs/ESQUEMA_ESTRELLA.md), [`DICCIONARIO_DATOS.md`](docs/DICCIONARIO_DATOS.md) | Completo |
| **Guion de video demostrativo (≤ 5 min)** | [`VIDEO_SCRIPT.md`](VIDEO_SCRIPT.md) | Completo (5:00 exactos) |
| **Checklist y plantilla de entrega** | [`docs/ENTREGA.md`](docs/ENTREGA.md) y [`LINKS_TEMPLATE.txt`](LINKS_TEMPLATE.txt) | Completo |

---

## 8. Límites de Interpretación y Transparencia Metodológica

Para evitar lecturas erróneas de los indicadores, VíaSegura documenta explícitamente cuatro límites inherentes a los microdatos del ONSV / UPIAT-PNP:

1. **Solo siniestros fatales (`MIN(fallecidos) = 1`):** El dataset oficial no incluye accidentes solo con heridos o daños materiales. La tasa de letalidad (`42.85%`) mide fallecidos sobre el total de personas presentes en *siniestros fatales*, no sobre la siniestralidad vial total del país.
2. **Causas en investigación (`48.71%`):** En `2021–2024`, **`4,905` de `10,070` fallecidos** tienen registrado `factor_principal = 'EN PROCESO DE INVESTIGACIÓN'`. Los porcentajes por causa determinada (como imprudencia del conductor, `40.58%`) son cotas inferiores (*lower bounds*) sujetas a actualización conforme concluyen las investigaciones policiales/fiscales.
3. **Carácter preliminar de `2025`:** El año `2025` registra un corte parcial (`678` siniestros y `789` fallecidos) por rezago en el cierre de actas policiales. Por ello, está **excluido por defecto** (`NOT es_preliminar`) de todas las métricas principales y aislado bajo un conmutador con aviso explícito.
4. **Sin denominadores de exposición y brechas menores de fuente:** No se cuenta con parque vehicular departamental ni vehículos-kilómetro recorridos (VKT), por lo que los rankings absolutos deben leerse junto al índice `letalidad_por_siniestro`. Asimismo, `fact_personas` presenta `10.55%` de edades sin registro (`NULL`), `fact_vehiculos` registra `8.61%` de vehículos no identificados (`99.51%` fugados), y existe una brecha original de `7` lesionados entre cabeceras y fichas nominales (2022 y 2024) preservada con transparencia en [`data/warehouse/metadata.json`](data/warehouse/metadata.json).

---

## 9. Licencia y Atribución

- **Código fuente:** Distribuido bajo licencia [MIT](LICENSE) (`Copyright (c) 2026 Kiara1616`).
- **Datos de siniestralidad vial:** Observatorio Nacional de Seguridad Vial (**ONSV**) — Ministerio de Transportes y Comunicaciones (**MTC Perú**) / **UPIAT-PNP**.
- **Cartografía departamental:** [`juaneladio/peru-geojson`](https://github.com/juaneladio/peru-geojson) (Licencia MIT).
