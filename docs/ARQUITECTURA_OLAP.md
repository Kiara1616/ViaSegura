# Arquitectura OLAP — Observatorio VíaSegura

> **Proyecto:** VíaSegura — Observatorio OLAP de Siniestros Fatales de Tránsito en Perú (2021–2024 consolidado + 2025 preliminar)  
> **Fuente Oficial:** Observatorio Nacional de Seguridad Vial (ONSV) — Ministerio de Transportes y Comunicaciones (MTC) / UPIAT-PNP  
> **Patrón Arquitectónico:** *Zero-Server Client-Side OLAP* (ETL Offline Python + DuckDB -> Parquet ZSTD -> DuckDB-WASM en navegador sobre GitHub Pages)

---

## 1. Visión General de la Arquitectura

VíaSegura adopta una arquitectura **OLAP analítica sin servidor (*serverless / zero-backend*)** diseñada para democratizar el análisis multidimensional sobre microdatos oficiales de siniestralidad vial del Perú con **costo operativo cero**, **latencia de consulta de milisegundos** y **reproducibilidad auditable**.

En lugar de aprovisionar un clúster analítico permanente en la nube (como AWS Redshift, Snowflake, ClickHouse o Apache Druid), el procesamiento intensivo de limpieza, modelado dimensional Kimball, validación referencial y compresión columnar se ejecuta en un **pipeline ETL determinista en Python + DuckDB** (`etl/pipeline.py`). El resultado son **11 archivos Apache Parquet comprimidos con ZSTD** que suman apenas **703.38 KB** (una reducción de **10.39×** respecto a los **7.14 MB** de los tres libros Excel originales del ONSV).

Estos artefactos estáticos —junto con el GeoJSON oficial de los 25 departamentos (`136.41 KB`) y la auditoría `metadata.json` (`6.33 KB`)— se publican directamente en **GitHub Pages** (`web/public/data/`). Al abrir la aplicación web, el navegador descarga menos de **850 KB** en total y ejecuta **DuckDB-WASM** localmente dentro de un Web Worker, permitiendo ejecutar consultas SQL OLAP reales (`ROLLUP`, `CUBE`, `GROUPING SETS`, `PIVOT`, funciones de ventana Pareto y cruces multidimensionales) sin enviar solicitudes SQL a ningún servidor remoto.

---

## 2. Diagrama de Flujo de Datos End-to-End

```mermaid
flowchart LR
    subgraph SRC["1. Fuentes Oficiales ONSV / MTC"]
        X1["siniestros_fatales.xlsx (9,106 filas | 1.45 MB)"]
        X2["vehiculos.xlsx (12,667 filas | 1.68 MB)"]
        X3["personas.xlsx (25,412 filas | 4.01 MB)"]
        G1["peru_departamentos.geojson (25 dptos | 136 KB)"]
    end

    subgraph ETL["2. Pipeline ETL Determinista (Python + DuckDB)"]
        E1["Limpieza y Normalizacion (texto, horas, edades, bbox Peru)"]
        E2["Desambiguacion PK y Reglas de Calidad (SHA-256 + Auditoria)"]
        E3["Modelado Kimball Constelacion (3 Hechos + 8 Dimensiones)"]
        E4["Persistencia viasegura.duckdb y Exportacion Parquet ZSTD"]
    end

    subgraph WH["3. Capa Almacenamiento Columnar y Pruebas"]
        P1["data/warehouse/parquet/*.parquet (11 tablas | 703.38 KB)"]
        M1["data/warehouse/metadata.json (Auditoria y Conciliacion)"]
        Q1["olap/queries.sql (12 Consultas Canonicas OLAP)"]
        T1["pytest (test_etl_and_olap.py + test_olap_queries.py)"]
    end

    subgraph WEB["4. Entrega Estatica (GitHub Pages + DuckDB-WASM)"]
        W1["CDN Estatico web/public/data/ (Parquet + GeoJSON + JSON)"]
        W2["DuckDB-WASM en Navegador (SQL OLAP Vectorizado Local)"]
        W3["Dashboard Interactivo (Slice, Dice, Drill-Down, Mapas, Pareto)"]
    end

    X1 --> E1
    X2 --> E1
    X3 --> E1
    G1 --> E2
    E1 --> E2 --> E3 --> E4
    E4 --> P1
    E4 --> M1
    P1 --> T1
    M1 --> T1
    Q1 --> T1
    P1 --> W1
    M1 --> W1
    G1 --> W1
    W1 --> W2 --> W3
```

---

## 3. Capas y Componentes Técnicos

### 3.1. Capa de Ingesta (`data/raw/` y `data/geo/`)
Los tres libros Excel oficiales del ONSV poseen metadatos en las filas iniciales (`header=4`) y se verifican mediante huella criptográfica **SHA-256** registrada en `data/warehouse/metadata.json`:

| Archivo Fuente | Filas Raw | Columnas | Tamaño | SHA-256 (prefijo) |
| :--- | ---: | ---: | ---: | :--- |
| `siniestros_fatales.xlsx` | 9,106 | 27 | 1,519,015 B (1.45 MB) | `4b815b6823cd558d...` |
| `vehiculos.xlsx` | 12,667 | 25 | 1,763,791 B (1.68 MB) | `4335dbcdcf9dc0d4...` |
| `personas.xlsx` | 25,412 | 32 | 4,203,578 B (4.01 MB) | `6bd03aa2b8918147...` |
| `peru_departamentos.geojson` | 25 polígonos | — | 139,681 B (136.41 KB) | `3d34d5450a1b1f05...` |
| **Total Excel Raw** | **47,185 filas** | **84 cols** | **7,486,384 B (7.14 MB)** | — |

### 3.2. Capa ETL y Almacén Analítico (`etl/pipeline.py` -> `data/warehouse/`)
- **Estandarización determinista:** colapso de espacios múltiples, normalización de valores nulos/vacíos a `"NO REGISTRA"`, homologación de departamentos contra los 25 códigos `NOMBDEP` del GeoJSON (incluyendo alias como `"LIMA METROPOLITANA"` -> `"LIMA"` y `"PROVINCIA CONSTITUCIONAL DEL CALLAO"` -> `"CALLAO"`), validación de coordenadas dentro del *bounding box* de Perú (`lat ∈ [-18.5, 0.2]`, `lon ∈ [-81.6, -68.4]`, incluyendo limpieza de símbolo `°` en 1 registro) y clasificación analítica de vehículos (6 categorías) y tipos de siniestro (4 grupos).
- **Motor columnar DuckDB + Parquet ZSTD:** se materializa `data/warehouse/viasegura.duckdb` (`4.51 MB`) y se exporta cada tabla con `COPY ... (FORMAT PARQUET, COMPRESSION ZSTD)`. El conjunto completo de 11 tablas Parquet ocupa **703.38 KB**, logrando una compresión de **90.38%** sobre los Excel originales.
- **Paridad criptográfica:** el pipeline copia los 11 Parquet, `metadata.json` y `peru_departamentos.geojson` a `web/public/data/`, y `tests/test_etl_and_olap.py` verifica igualdad de SHA-256 byte a byte entre el almacén y los archivos servidos al frontend.

### 3.3. Capa Semántica OLAP y Aseguramiento de Calidad (`olap/queries.sql`, `tests/`)
- `olap/queries.sql` centraliza **12 consultas SQL OLAP canónicas** (Slice, Dice, Drill-Down Temporal con YoY, Drill-Down Territorial, `ROLLUP`, `CUBE`, `GROUPING SETS`, `PIVOT` nativo, Pareto 80/20, Mapa de Calor Día × Franja, Análisis de Flota sin fan-trap y Perfil Demográfico de Víctimas).
- La suite automatizada (`pytest`: `test_etl_and_olap.py` + `test_olap_queries.py`) ejecuta **78 verificaciones** sobre DuckDB real comprobando esquemas exactos, unicidad de PK, integridad referencial al 100%, conciliación de totales en cada operador OLAP y demostración explícita de prevención del *fan-trap*.

### 3.4. Capa de Visualización (`web/` en GitHub Pages)
- El navegador carga **DuckDB-WASM** y registra las 11 vistas Parquet directamente desde el hosting estático de GitHub Pages (sin API backend, sin servidor AWS, sin costos de infraestructura ni límites de concurrencia en base de datos).
- Al ejecutarse las consultas localmente en la máquina del usuario mediante ejecución vectorizada SIMD sobre columnas Parquet, la escalabilidad horizontal es inherentemente ilimitada por diseño: cada visitante aporta su propia CPU/memoria para el motor OLAP.

---

## 4. Justificación Técnica Frente a Alternativas OLAP

La elección de **DuckDB + Parquet ZSTD + DuckDB-WASM** responde estrictamente al perfil real de la carga de trabajo de VíaSegura: volumen analítico compacto (< 50,000 filas totales, 703 KB comprimidos), actualización por lotes (*batch* periódico según publicaciones del ONSV), consultas analíticas multidimensionales complejas y requisito de despliegue público sostenible sin dependencias cloud propietarias.

| Criterio | DuckDB + Parquet + DuckDB-WASM (Elegido) | Apache Druid / Apache Pinot | ClickHouse | Snowflake / AWS Redshift / BigQuery |
| :--- | :--- | :--- | :--- | :--- |
| **Caso de uso óptimo** | Analítica embebida y *client-side* sobre volúmenes MB–GB en formato Parquet | Ingesta *streaming* en tiempo real (Kafka) con baja latencia y alta concurrencia | Analítica de TB–PB de eventos/logs con alta tasa de inserción | Data Warehouse empresarial multi-equipo en nube con gobernanza corporativa |
| **Infraestructura requerida** | **Ninguna** (hosting estático en GitHub Pages) | Clúster distribuido (Broker, Historical, Coordinator, ZooKeeper/Deep Storage) | Servidor dedicado o servicio ClickHouse Cloud | Cuenta cloud comercial (AWS/GCP/Azure) + gestión de *warehouses* virtuales |
| **Costo mensual operativo** | **$0 USD** | Alto (nodos siempre activos + operación DevOps) | Medio–Alto (servidor 24/7 o cloud) | Variable/Alto (cómputo + almacenamiento + transferencia) |
| **Latencia OLAP (VíaSegura)** | **< 20 ms** en memoria local tras carga inicial < 1 MB | 20–100 ms + latencia de red API | 10–50 ms + latencia de red API | 200 ms–2 s (arranque de *warehouse* + red) |
| **Soporte SQL OLAP completo** | **Sí** (`ROLLUP`, `CUBE`, `GROUPING SETS`, `PIVOT`, Window Functions) | Parcial (limitaciones en joins complejos y `PIVOT`) | Muy alto (con dialecto propio en varias extensiones) | Muy alto |
| **Reproducibilidad académica** | **100% portable** (repositorio Git + `pytest` local) | Compleja (Docker Compose pesado o Kubernetes) | Media (requiere daemon local o contenedor) | Baja (requiere credenciales cloud activas) |

**Conclusión arquitectónica:** Aprovisionar Druid, Pinot, ClickHouse o Snowflake para un almacén consolidado de **703.38 KB** implicaría sobreingeniería severa, costos recurrentes injustificados y puntos únicos de fallo operativos. DuckDB ofrece el mismo estándar SQL OLAP analítico y ejecución columnar vectorizada con complejidad operativa mínima y portabilidad absoluta.

---

## 5. Decisiones Metodológicas Críticas

### 5.1. Separación de Alcance: Periodo Consolidado (2021–2024) vs. Año Preliminar (2025)
El dataset oficial del ONSV abarca desde el **01/01/2021 hasta el 30/12/2025**, pero el año **2025 es preliminar** (solo registra **678 siniestros** y **789 fallecidos**, frente a 1,555–2,480 siniestros anuales en 2021–2024 debido al rezago de consolidación de actas policiales UPIAT-PNP).

| Alcance | Años | Siniestros | Fallecidos | Lesionados | Vehículos | Personas | Letalidad (fall/sin) |
| :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Consolidado (defecto OLAP)** | 2021–2024 | **8,428** | **10,070** | **7,256** | **11,743** | **23,502** | **1.1948** |
| **Preliminar (aislado)** | 2025 | 678 | 789 | 581 | 924 | 1,910 | 1.1637 |
| **Total Almacén** | 2021–2025 | **9,106** | **10,859** | **7,837** | **12,667** | **25,412** | **1.1925** |

- **Regla de diseño:** Todas las tablas de hechos y `dim_tiempo` incluyen la bandera booleana `es_preliminar` (`anio >= 2025`). Las consultas canónicas OLAP filtran por defecto `WHERE NOT t.es_preliminar` (2021–2024) para evitar distorsionar tendencias YoY, promedios mensuales y participaciones porcentuales, manteniendo disponible el año 2025 para análisis exploratorio explícitamente etiquetado como preliminar.

### 5.2. Prevención de *Fan-Trap* en la Constelación de Hechos
En VíaSegura coexisten tres niveles de granularidad con cardinalidad `1 : N`:
- 1 siniestro (`fact_siniestros`) involucra entre **1 y 5 vehículos** (`fact_vehiculos`, promedio `1.39` vehículos/siniestro en 2021–2024).
- 1 siniestro involucra entre **1 y 74 personas** (`fact_personas`, promedio `2.79` personas/siniestro en 2021–2024).

Unir directamente `fact_siniestros JOIN fact_vehiculos` y sumar `fact_siniestros.fallecidos` genera un ***fan-trap*** clásico que multiplica las víctimas por cada vehículo del siniestro:

| Consulta (Periodo 2021–2024) | Filas evaluadas | `SUM(fallecidos)` | Error / Inflación |
| :--- | ---: | ---: | ---: |
| **Correcta:** `fact_siniestros` (grano siniestro) | 8,428 | **10,070** | **0.00% (exacto)** |
| **Correcta:** `fact_personas` (`SUM(es_fallecido)`) | 23,502 | **10,070** | **0.00% (exacto)** |
| **Anti-patrón:** `fact_siniestros JOIN fact_vehiculos` | 11,743 | ~~14,117~~ | **+40.19% (+4,047 fantasma)** |
| **Anti-patrón:** `fact_siniestros JOIN fact_personas` | 23,502 | ~~44,238~~ | **+339.30% (+34,168 fantasma)** |

**Solución arquitectónica adoptada:**
1. Cada tabla de hechos hereda las llaves foráneas de las **dimensiones conformadas** (`fecha_key`, `hora_key`, `territorio_key`, `tipo_siniestro_key`, etc.), permitiendo filtrar `fact_vehiculos` y `fact_personas` sin tocar `fact_siniestros`.
2. Para análisis rápidos por vehículo principal a nivel de evento sin abandonar el grano siniestro, `fact_siniestros` incorpora `vehiculo_principal_key` (relación determinista `1:1` basada en el primer vehículo `-1` del siniestro).
3. Para cruzar métricas de distintos hechos (ej. fallecidos vs. flota involucrada por macroregión), se aplica **Drill-Across** (agregar cada hecho en su propia CTE y unir únicamente por la dimensión conformada).

### 5.3. Tratamiento de Anomalías Auditadas de la Fuente ONSV
1. **Clave duplicada en `personas.xlsx`:** Se detectó exactamente 1 código natural duplicado (`P-2023-04-103-1-2`) perteneciente al siniestro `A-2023-04-103` (asociado al segundo vehículo `V-2023-04-103-2`, PEATÓN FALLECIDO). Eliminarlo habría subestimado los fallecidos en `-1`. El ETL aplica **desambiguación determinista preservando el registro** (`P-2023-04-103-1-2#2`), garantizando unicidad de PK y **diferencia = 0** en fallecidos entre `fact_siniestros` (`10,859`) y `fact_personas` (`10,859`).
2. **Diferencia residual de lesionados (`7` registros):** En toda la serie 2021–2025, `fact_siniestros` reporta `7,837` lesionados frente a `7,830` en `fact_personas` (diferencia de `7` casos concentrados en 2022 y 2024 donde la cabecera ONSV registra lesionados agregados sin ficha nominal en `personas.xlsx`). Se conserva tal cual con transparencia documental en `metadata.json` sin fabricar personas sintéticas.
3. **Nulos en vehículos dañados (`2,813` filas):** El campo `CANTIDAD DE VEHICULOS DAÑADOS` viene nulo en 2,813 filas de `siniestros_fatales.xlsx` y se imputa a `0` únicamente para agregación numérica; por ello, el KPI oficial de flota involucrada utiliza siempre `vehiculos_involucrados` (`11,743` en 2021–2024), derivado exactamente desde `fact_vehiculos`.

---

## 6. Límites de Interpretación Analítica

Al interpretar los resultados del observatorio VíaSegura deben observarse cuatro límites metodológicos inherentes a la fuente oficial ONSV / UPIAT-PNP:

1. **Universo exclusivo de siniestros fatales:** El registro ONSV solo incluye siniestros con al menos **1 persona fallecida** (`MIN(fallecidos) = 1`). No incluye siniestros con únicamente daños materiales ni siniestros solo con heridos. Por lo tanto, la métrica `tasa_letalidad_personas_pct` (`42.85%`) representa la proporción de fallecidos *dentro de siniestros fatales*, no sobre la siniestralidad vial total del país.
2. **Alto porcentaje de causas en investigación:** En 2021–2024, el **48.71%** de los fallecidos (`4,905` de `10,070`) corresponde a `factor_principal = 'EN PROCESO DE INVESTIGACIÓN'`. Las cifras por causa específica (como imprudencia del conductor, `40.58%`) representan un límite inferior (*lower bound*) sujeto a reclasificación al cerrarse investigaciones fiscales/policiales.
3. **Ausencia de denominadores de exposición vehicular:** El almacén contiene conteos absolutos de fatalidades y vehículos siniestrados, pero no incorpora parque automotor registrado por departamento ni vehículos-kilómetro recorridos (VKT). Un departamento con mayor volumen (como Lima, `19.07%`) refleja simultáneamente tamaño poblacional/parque y riesgo vial; las comparaciones de severidad por evento deben complementarse con el índice `letalidad_por_siniestro`.
4. **Edades faltantes y vehículos fugados:** En `fact_personas`, `2,681` registros totales (`10.55%`, `2,539` en 2021–2024) carecen de edad válida (`edad IS NULL`, agrupados en `'Sin registro'`). Asimismo, `1,011` vehículos en 2021–2024 (`8.61%`) son `'VEHICULO NO IDENTIFICADO'` (con `99.51%` en situación `'FUGADO'`), lo que impide atribuirles un tipo vehicular específico.
