# Esquema Estrella / Constelación Kimball — VíaSegura

> **Metodología:** Modelado Dimensional de Ralph Kimball (*Fact Constellation / Galaxy Schema*)  
> **Inventario físico:** 11 tablas Parquet ZSTD (`data/warehouse/parquet/*.parquet`, **703.38 KB** totales) — **3 tablas de hechos** + **8 dimensiones conformadas**  
> **Integridad referencial:** **100.00%** verificada (0 llaves huérfanas en las 23 relaciones FK-PK)

---

## 1. Diagrama Entidad-Relación de la Constelación (Mermaid `erDiagram`)

```mermaid
erDiagram
    dim_tiempo {
        INTEGER fecha_key PK
        DATE fecha
        INTEGER anio
        INTEGER trimestre
        VARCHAR trimestre_label
        INTEGER mes
        VARCHAR mes_nombre
        VARCHAR mes_corto
        INTEGER dia_semana_num
        VARCHAR dia_semana
        BOOLEAN es_fin_de_semana
        BOOLEAN es_preliminar
    }

    dim_hora {
        INTEGER hora_key PK
        VARCHAR hora_label
        VARCHAR franja_horaria
        VARCHAR periodo_dia
        INTEGER orden_franja
    }

    dim_territorio {
        INTEGER territorio_key PK
        VARCHAR macroregion
        VARCHAR departamento
        VARCHAR departamento_geo
        VARCHAR provincia
        VARCHAR distrito
    }

    dim_tipo_siniestro {
        INTEGER tipo_siniestro_key PK
        VARCHAR clase_siniestro
        VARCHAR grupo_siniestro
    }

    dim_via {
        INTEGER via_key PK
        VARCHAR zona
        VARCHAR tipo_via
        VARCHAR red_vial
        VARCHAR condicion_climatica
        VARCHAR superficie_calzada
    }

    dim_causa {
        INTEGER causa_key PK
        VARCHAR factor_principal
        VARCHAR causa_especifica
    }

    dim_vehiculo {
        INTEGER vehiculo_key PK
        VARCHAR categoria_vehiculo
        VARCHAR tipo_vehiculo
        VARCHAR situacion_vehiculo
        VARCHAR modalidad_transporte
    }

    dim_persona_perfil {
        INTEGER persona_perfil_key PK
        VARCHAR tipo_persona
        VARCHAR gravedad
        VARCHAR sexo
        VARCHAR grupo_etario
        VARCHAR estado_licencia
    }

    fact_siniestros {
        VARCHAR codigo_siniestro PK
        INTEGER fecha_key FK
        INTEGER hora_key FK
        INTEGER territorio_key FK
        INTEGER tipo_siniestro_key FK
        INTEGER via_key FK
        INTEGER causa_key FK
        INTEGER vehiculo_principal_key FK
        INTEGER fallecidos
        INTEGER lesionados
        INTEGER vehiculos_involucrados
        INTEGER vehiculos_danados
        INTEGER personas_involucradas
        DOUBLE lat
        DOUBLE lon
        BOOLEAN coord_valida
        BOOLEAN es_preliminar
    }

    fact_vehiculos {
        VARCHAR codigo_vehiculo PK
        VARCHAR codigo_siniestro FK
        INTEGER fecha_key FK
        INTEGER hora_key FK
        INTEGER territorio_key FK
        INTEGER tipo_siniestro_key FK
        INTEGER via_key FK
        INTEGER causa_key FK
        INTEGER vehiculo_key FK
        BOOLEAN es_preliminar
    }

    fact_personas {
        VARCHAR codigo_persona PK
        VARCHAR codigo_siniestro FK
        VARCHAR codigo_vehiculo FK
        INTEGER fecha_key FK
        INTEGER hora_key FK
        INTEGER territorio_key FK
        INTEGER tipo_siniestro_key FK
        INTEGER vehiculo_key FK
        INTEGER persona_perfil_key FK
        INTEGER edad
        INTEGER es_fallecido
        INTEGER es_lesionado
        BOOLEAN es_preliminar
    }

    dim_tiempo ||--o{ fact_siniestros : "fecha_key"
    dim_hora ||--o{ fact_siniestros : "hora_key"
    dim_territorio ||--o{ fact_siniestros : "territorio_key"
    dim_tipo_siniestro ||--o{ fact_siniestros : "tipo_siniestro_key"
    dim_via ||--o{ fact_siniestros : "via_key"
    dim_causa ||--o{ fact_siniestros : "causa_key"
    dim_vehiculo ||--o{ fact_siniestros : "vehiculo_principal_key"

    dim_tiempo ||--o{ fact_vehiculos : "fecha_key"
    dim_hora ||--o{ fact_vehiculos : "hora_key"
    dim_territorio ||--o{ fact_vehiculos : "territorio_key"
    dim_tipo_siniestro ||--o{ fact_vehiculos : "tipo_siniestro_key"
    dim_via ||--o{ fact_vehiculos : "via_key"
    dim_causa ||--o{ fact_vehiculos : "causa_key"
    dim_vehiculo ||--o{ fact_vehiculos : "vehiculo_key"
    fact_siniestros ||--o{ fact_vehiculos : "codigo_siniestro"

    dim_tiempo ||--o{ fact_personas : "fecha_key"
    dim_hora ||--o{ fact_personas : "hora_key"
    dim_territorio ||--o{ fact_personas : "territorio_key"
    dim_tipo_siniestro ||--o{ fact_personas : "tipo_siniestro_key"
    dim_vehiculo ||--o{ fact_personas : "vehiculo_key"
    dim_persona_perfil ||--o{ fact_personas : "persona_perfil_key"
    fact_siniestros ||--o{ fact_personas : "codigo_siniestro"
    fact_vehiculos ||--o{ fact_personas : "codigo_vehiculo"
```

---

## 2. Matriz Bus de Kimball (Procesos de Negocio × Dimensiones Conformadas)

La Matriz Bus define exactamente qué dimensiones conformadas comparte cada tabla de hechos para habilitar operaciones **Drill-Across** consistentes sin *fan-trap*:

| Tabla de Hechos | Filas (Total / 2021–2024) | `dim_tiempo` | `dim_hora` | `dim_territorio` | `dim_tipo_siniestro` | `dim_via` | `dim_causa` | `dim_vehiculo` | `dim_persona_perfil` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`fact_siniestros`** | 9,106 / 8,428 | **X** | **X** | **X** | **X** | **X** | **X** | **X** *(principal)* | — |
| **`fact_vehiculos`** | 12,667 / 11,743 | **X** | **X** | **X** | **X** | **X** | **X** | **X** | — |
| **`fact_personas`** | 25,412 / 23,502 | **X** | **X** | **X** | **X** | — | — | **X** | **X** |

> **Nota de diseño:** `fact_vehiculos` y `fact_personas` incluyen las llaves foráneas de sus dimensiones conformadas directamente (evitando tener que hacer `JOIN` hacia `fact_siniestros` para filtrar por año, hora, departamento o clase de siniestro). Además conservan `codigo_siniestro` (y `codigo_vehiculo` en `fact_personas`) como **dimensiones degeneradas / llaves de trazabilidad** para conteos `COUNT(DISTINCT codigo_siniestro)` y auditoría forense de eventos individuales.

---

## 3. Definición Formal de Grano y Medidas por Tabla de Hechos

### 3.1. `fact_siniestros` (Hecho Transaccional de Cabecera)
- **Grano atómico:** **1 fila = 1 siniestro fatal de tránsito registrado por ONSV/UPIAT-PNP** (identificado unívocamente por `codigo_siniestro`, p. ej. `A-2021-01-108`).
- **Volumen:** `9,106` filas totales (`8,428` en 2021–2024 consolidado; `678` en 2025 preliminar) | `230.62 KB` Parquet ZSTD.
- **Medidas y aditividad:**
  - **Aditivas:** `fallecidos` (`SUM` 2021–2024 = `10,070`), `lesionados` (`7,256`), `vehiculos_involucrados` (`11,743`), `vehiculos_danados` (`7,517`), `personas_involucradas` (`23,502`).
  - **No aditivas / derivadas en consulta:** `indice_letalidad_siniestro = SUM(fallecidos) / COUNT(*)` (`1.1948` en 2021–2024), `tasa_letalidad_personas_pct = 100.0 * SUM(fallecidos) / SUM(personas_involucradas)` (`42.85%`).
  - **Atributos geoespaciales / de control:** `lat`, `lon`, `coord_valida` (`100.0%` válidas dentro del bounding box de Perú), `es_preliminar`.
- **Rol de `vehiculo_principal_key`:** Llave foránea determinista (`1:1`) hacia el vehículo principal del siniestro (seleccionado por sufijo numérico mínimo `-1`, `-2`, ... de `codigo_vehiculo`). Permite realizar `SLICE`/`DICE` rápidos por categoría de vehículo sobre `fact_siniestros` sin provocar *fan-trap*.

### 3.2. `fact_vehiculos` (Hecho Transaccional sin Medidas / *Factless Fact Table* de Flota)
- **Grano atómico:** **1 fila = 1 vehículo involucrado en un siniestro fatal** (identificado unívocamente por `codigo_vehiculo`, p. ej. `V-2021-01-108-1`).
- **Volumen:** `12,667` filas totales (`11,743` en 2021–2024; `924` en 2025 preliminar) | `143.27 KB` Parquet ZSTD.
- **Medidas:** Hecho de tipo *event count* (`COUNT(*)` = vehículos involucrados; `COUNT(DISTINCT codigo_siniestro)` = siniestros distintos donde participó cada tipo de vehículo). No almacena `fallecidos` precisamente para eliminar cualquier riesgo de doble contabilización en siniestros multivehículo.

### 3.3. `fact_personas` (Hecho Transaccional de Víctimas y Participantes)
- **Grano atómico:** **1 fila = 1 persona involucrada (conductor, pasajero, ocupante o peatón) asociada a un vehículo y siniestro fatal** (identificada unívocamente por `codigo_persona`, p. ej. `P-2021-01-108-1-1`; incluye desambiguación auditada `P-2023-04-103-1-2#2`).
- **Volumen:** `25,412` filas totales (`23,502` en 2021–2024; `1,910` en 2025 preliminar) | `294.36 KB` Parquet ZSTD.
- **Medidas:**
  - **Aditivas (banderas binarias 0/1):** `es_fallecido` (`SUM` 2021–2024 = `10,070`, conciliación **exacta** con `fact_siniestros`), `es_lesionado` (`SUM` 2021–2024 = `7,249`).
  - **No aditivas:** `edad` (entero `0..100`, con `2,681` nulos totales / `2,539` en 2021–2024 -> se agrega mediante `AVG(edad)`, `MEDIAN(edad)` o percentiles).

---

## 4. Jerarquías Formales de Drill-Down y Roll-Up

| Dimensión | Filas | Jerarquía Formal (de menor a mayor detalle) | Atributos Auxiliares / Conformación |
| :--- | ---: | :--- | :--- |
| **`dim_tiempo`** | 1,825 | `anio` (5) -> `trimestre_label` (4) -> `mes_nombre` (12) -> `fecha` (1,825) | `dia_semana` (7), `es_fin_de_semana`, `es_preliminar` |
| **`dim_hora`** | 25 | `periodo_dia` (3) -> `franja_horaria` (5) -> `hora_label` (25) | `orden_franja` (1..5), centinela `-1` (`Sin hora`) |
| **`dim_territorio`** | 1,151 | `macroregion` (5) -> `departamento` (25) -> `provincia` (182) -> `distrito` (1,086) | `departamento_geo` (match 25/25 con GeoJSON `NOMBDEP`) |
| **`dim_tipo_siniestro`** | 11 | `grupo_siniestro` (4) -> `clase_siniestro` (11) | Agrupación analítica de 11 clases ONSV |
| **`dim_via`** | 243 | `zona` (3) -> `red_vial` (5) -> `tipo_via` (13) | `condicion_climatica` (9), `superficie_calzada` (8) |
| **`dim_causa`** | 43 | `factor_principal` (7) -> `causa_especifica` (39) | Combina factor y causa específica única |
| **`dim_vehiculo`** | 213 | `categoria_vehiculo` (6) -> `tipo_vehiculo` (23) | `situacion_vehiculo` (3), `modalidad_transporte` (18) |
| **`dim_persona_perfil`** | 361 | `tipo_persona` (6) × `gravedad` (4) × `sexo` (4) × `grupo_etario` (6) | `estado_licencia` (19) |

---

## 5. Mapeo Completo a las 12 Consultas Canónicas (`olap/queries.sql`) y Resultados Verificados

Todas las consultas siguientes fueron ejecutadas y conciliadas automáticamente por `tests/test_olap_queries.py` sobre los Parquet reales (periodo consolidado **2021–2024**, `NOT es_preliminar`):

| # | ID en `olap/queries.sql` | Operación OLAP | Tablas Usadas | Filas | Hallazgo Real Verificado (2021–2024) |
| :-: | :--- | :--- | :--- | ---: | :--- |
| 01 | `01_kpis_consolidado_slice` | **SLICE** | `fact_siniestros`, `dim_tiempo` | 1 | **8,428** siniestros, **10,070** fallecidos, **7,256** lesionados, **11,743** vehículos, **23,502** personas, letalidad **1.1948** fall/sin (**42.85%** de personas). |
| 02 | `02_dice_multidimensional` | **DICE** | `fact_siniestros`, `dim_tiempo`, `dim_territorio`, `dim_via`, `dim_vehiculo` | 36 | Subcubo 2022–2024 × {Lima y Callao, Norte} × {URBANA, RURAL} × 3 categorías vehiculares; pico en 2022 Norte RURAL Automóvil/Camioneta (**324** fallecidos, letalidad **1.4273**). |
| 03 | `03_drilldown_tiempo_anio_trimestre_mes` | **DRILL-DOWN Temporal + YoY** | `fact_siniestros`, `dim_tiempo` | 48 | Serie completa de 48 meses (`anio -> T1..T4 -> mes_nombre`) con participación anual y `LAG()` YoY; todos los meses de 2024 muestran caídas interanuales (ej. Dic 2024: **-21.58%** YoY). |
| 04 | `04_drilldown_territorio_macro_depto_prov` | **DRILL-DOWN Territorial** | `fact_siniestros`, `dim_tiempo`, `dim_territorio` | 182 | Top provincias: **LIMA** (**1,584** fall, 15.73%), **AREQUIPA** (**425**, 4.22%), **TRUJILLO** (**267**, 2.65%), **PIURA** (**258**, 2.56%), **ICA** (**185**, 1.84%), **CAYLLOMA** (**175**, letalidad **1.6204**). |
| 05 | `05_rollup_territorio_tiempo` | **ROLL-UP** (`GROUP BY ROLLUP`) | `fact_siniestros`, `dim_tiempo`, `dim_territorio` | 120 | 4 niveles jerárquicos (`DETALLE_DEPARTAMENTO`, `SUBTOTAL_MACROREGION`, `SUBTOTAL_ANIO`, `TOTAL_GENERAL`); cada nivel concilia exactamente en **8,428** siniestros y **10,070** fallecidos. |
| 06 | `06_cube_zona_clase_anio` | **CUBE** (`GROUP BY CUBE`) | `fact_siniestros`, `dim_tiempo`, `dim_via`, `dim_tipo_siniestro` | 20 | Celda dominante: **RURAL × Despiste y Volcadura** (**2,890** fall, 28.70%, letalidad **1.4618**), seguida por **RURAL × Choque** (**2,336**, 23.20%) y **URBANA × Atropello** (**1,668**, 16.56%). |
| 07 | `07_grouping_sets_multidimensional` | **GROUPING SETS** | `fact_siniestros`, `dim_tiempo`, `dim_territorio`, `dim_tipo_siniestro` | 14 | 4 ejes en un solo escaneo: Año (`2022` pico con **2,970**), Macroregión (`Norte` líder con **2,995**), Grupo (`Choque` **3,675**; `Despiste y Volcadura` **3,606**; `Atropello` **2,586**; `Otros` **203**) y Total (**10,070**). |
| 08 | `08_pivot_macroregion_anio` | **PIVOT** nativo DuckDB | `fact_siniestros`, `dim_tiempo`, `dim_territorio` | 5 | Matriz Macroregión × {2021, 2022, 2023, 2024} suma exactamente **2,826 + 2,970 + 2,382 + 1,892 = 10,070** fallecidos (ver Tabla 5.1). |
| 09 | `09_pareto_departamentos` | **Pareto 80/20** (`RANK` + `SUM OVER`) | `fact_siniestros`, `dim_tiempo`, `dim_territorio` | 25 | **11 de 25 departamentos** (44%) concentran el **81.45%** de los fallecidos (**8,202** de 10,070), liderados por Lima (19.07%), La Libertad (10.33%), Puno (8.33%) y Cusco (8.28%) (ver Tabla 5.2). |
| 10 | `10_heatmap_dia_franja_horaria` | **Heatmap Temporal** (`dim_tiempo × dim_hora`) | `fact_siniestros`, `dim_tiempo`, `dim_hora` | 28 | Celda crítica: **Domingo 18-23 Noche** (**636** fall, 6.32%), **Sábado 18-23 Noche** (**571**, 5.67%), **Domingo 00-05 Madrugada** (**534**, 5.30%). Fin de semana = **36.35%** del total. |
| 11 | `11_flota_sin_fantrap` | **Flota sin Fan-Trap** | `fact_vehiculos`, `dim_tiempo`, `dim_vehiculo` | 23 | **11,743** vehículos exactos: **MOTOCICLETA** (**2,720**, 23.16%), **AUTOMÓVIL** (**2,130**, 18.14%), **CAMIÓN** (**1,042**, 8.87%), **VEHICULO NO IDENTIFICADO** (**1,011**, 8.61%, tasa fuga **99.51%**). |
| 12 | `12_victimas_perfil_demografico` | **Perfil Demográfico** | `fact_personas`, `dim_tiempo`, `dim_persona_perfil` | 153 | **23,502** personas y **10,070** fallecidos exactos: **CONDUCTOR** (4,019 fall, 39.91%), **PASAJERO** (3,263, 32.40%), **PEATÓN** (2,720, 27.01%, letalidad **94.67%**). **74.97%** varones. |

### 5.1. Resultado Verificado de `08_pivot_macroregion_anio` (Fallecidos 2021–2024)

| Macroregión | 2021 | 2022 | 2023 | 2024 | Total 2021–2024 | Participación | Var. 2024 vs 2021 |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Norte** | 852 | 1,004 | 652 | 487 | **2,995** | 29.74% | -42.84% |
| **Sur** | 820 | 797 | 716 | 523 | **2,856** | 28.36% | -36.22% |
| **Lima y Callao** | 553 | 499 | 509 | 499 | **2,060** | 20.46% | -9.76% |
| **Centro** | 438 | 521 | 418 | 308 | **1,685** | 16.73% | -29.68% |
| **Oriente** | 163 | 149 | 87 | 75 | **474** | 4.71% | -53.99% |
| **TOTAL NACIONAL** | **2,826** | **2,970** | **2,382** | **1,892** | **10,070** | **100.00%** | **-33.05%** |

### 5.2. Resultado Verificado de `09_pareto_departamentos` (Core 80% — 2021–2024)

| Ranking | Departamento | Macroregión | Siniestros | Fallecidos | Letalidad | Participación | Acumulado % | Segmento |
| :-: | :--- | :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| 1 | Lima | Lima y Callao | 1,785 | 1,920 | 1.0756 | 19.07% | 19.07% | Core 80% |
| 2 | La Libertad | Norte | 829 | 1,040 | 1.2545 | 10.33% | 29.39% | Core 80% |
| 3 | Puno | Sur | 733 | 839 | 1.1446 | 8.33% | 37.73% | Core 80% |
| 4 | Cusco | Sur | 686 | 834 | 1.2157 | 8.28% | 46.01% | Core 80% |
| 5 | Arequipa | Sur | 594 | 766 | 1.2896 | 7.61% | 53.61% | Core 80% |
| 6 | Cajamarca | Norte | 483 | 594 | 1.2298 | 5.90% | 59.51% | Core 80% |
| 7 | Piura | Norte | 435 | 505 | 1.1609 | 5.01% | 64.53% | Core 80% |
| 8 | Ica | Centro | 427 | 484 | 1.1335 | 4.81% | 69.33% | Core 80% |
| 9 | Junín | Centro | 383 | 469 | 1.2245 | 4.66% | 73.99% | Core 80% |
| 10 | Áncash | Norte | 270 | 405 | 1.5000 | 4.02% | 78.01% | Core 80% |
| 11 | Lambayeque | Norte | 320 | 346 | 1.0813 | 3.44% | **81.45%** | Core 80% |
| 12–25 | *Resto de 14 departamentos* | *Todas* | 1,483 | 1,868 | 1.2596 | 18.55% | 100.00% | Resto 20% |
