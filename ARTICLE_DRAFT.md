# VíaSegura: Cómo construimos un Observatorio OLAP de Siniestros Fatales en Perú con DuckDB-WASM y sin pagar servidores (sin AWS)

> **Subtítulo sugerido para Medium / Dev.to / Hashnode:** De tres hojas de Excel dispersas del ONSV (7.14 MB) a una constelación dimensional Kimball de 703 KB en Parquet ZSTD que ejecuta `ROLLUP`, `CUBE`, `PIVOT` y Pareto 80/20 en menos de 20 milisegundos directamente en tu navegador, desplegado con GitHub Actions y Pages a costo $0.
>
> **Tags recomendados:** `OLAP` · `DuckDB` · `Data Engineering` · `Kimball` · `Open Data Peru` · `WebAssembly`

---

## 1. El problema público — y por qué los datos abiertos en Excel no bastan

Entre 2021 y 2024, **10,070 personas perdieron la vida** en **8,428 siniestros fatales de tránsito** en el Perú, y otras **7,256 resultaron lesionadas** en esos mismos eventos. Si incorporamos el corte preliminar de 2025, los microdatos del **Observatorio Nacional de Seguridad Vial (ONSV)** del Ministerio de Transportes y Comunicaciones (MTC / UPIAT-PNP) superan los **9,106 siniestros**, **10,859 fallecidos**, **12,667 vehículos** y **25,412 personas involucradas**.

Es una enorme virtud cívica que el Estado peruano publique estos microdatos abiertos. Sin embargo, cualquiera que haya intentado analizar seguridad vial en el Perú choca rápidamente contra una barrera técnica: los datos se distribuyen como **tres libros de Excel independientes** (`siniestros_fatales.xlsx`, `vehiculos.xlsx` y `personas.xlsx`) que suman **7.14 MB** y **47,185 filas crudas** con encabezados desplazados (`header=4`), textos inconsistentes (`"LIMA METROPOLITANA"` mezclado con `"LIMA"`), una coordenada con símbolo de grado (`°`), valores nulos en campos numéricos y hasta **una clave primaria duplicada** (`P-2023-04-103-1-2`) que, si se elimina mecánicamente, borra a una persona fallecida de la estadística nacional.

Más grave aún: **Excel no es un motor OLAP multidimensional**. Responder preguntas críticas de política pública —como *¿qué subconjunto mínimo de departamentos concentra el 80% de las muertes?*, *¿cuál es la intersección más letal entre zona urbana/rural y clase de siniestro?* o *¿qué tipos de vehículos lideran los siniestros sin duplicar víctimas?*— exige cruzar tablas con distinta granularidad, rotar dimensiones, navegar jerarquías y evitar trampas silenciosas de agregación.

Así nació **VíaSegura**, un observatorio OLAP público y de código abierto disponible en [https://kiara1616.github.io/ViaSegura/](https://kiara1616.github.io/ViaSegura/), construido para demostrar que la analítica multidimensional seria no necesita presupuestos millonarios en la nube.

---

## 2. Por qué DuckDB + Parquet + DuckDB-WASM (Zero-Server OLAP sin AWS)

Cuando un equipo de ingeniería escucha "sistema OLAP en producción", el reflejo automático suele ser desplegar un clúster en la nube: **Apache Druid**, **Apache Pinot**, **ClickHouse**, **Snowflake** o **Amazon Redshift** detrás de un API en AWS.

Antes de provisionar infraestructura, hicimos el ejercicio más importante de la ingeniería de datos: **medir la carga real**.

Nuestro almacén completo tiene **51,057 filas totales** repartidas en 11 tablas (3 hechos y 8 dimensiones) y se actualiza en modo *batch* conforme el ONSV publica cortes periódicos. Al convertir los tres Excel originales (`7.14 MB`) a **11 archivos Apache Parquet comprimidos con ZSTD** mediante Python + DuckDB, el almacén completo cayó a apenas **703.38 KB** —una reducción de **10.39×** (90.38% menos tamaño). Sumando el GeoJSON de los 25 departamentos (`136.41 KB`) y la auditoría `metadata.json` (`6.33 KB`), todo el observatorio pesa **menos de 850 KB**: menos que una sola fotografía de un portal de noticias.

| Criterio | DuckDB + Parquet + DuckDB-WASM *(VíaSegura)* | Apache Druid / Pinot | ClickHouse | Snowflake / AWS Redshift |
| :--- | :--- | :--- | :--- | :--- |
| **Infraestructura** | **Ninguna** (archivos estáticos en GitHub Pages) | Clúster distribuido (Broker, Historical, Deep Storage) | Servidor dedicado o ClickHouse Cloud | Cuenta AWS/Cloud + *warehouses* virtuales |
| **Costo operativo mensual** | **$0 USD** | Alto (nodos 24/7 + DevOps) | Medio–Alto | Variable / Alto |
| **Latencia OLAP** | **< 20 ms** local tras descarga inicial < 1 MB | 20–100 ms + red | 10–50 ms + red | 200 ms–2 s + *cold start* |
| **SQL OLAP estándar** | Completo (`ROLLUP`, `CUBE`, `GROUPING SETS`, `PIVOT`, Window Functions) | Parcial en joins y `PIVOT` | Muy alto (con dialectos propios) | Muy alto |
| **Escalabilidad** | Ilimitada por diseño (cómputo local en el navegador) | Escalamiento horizontal con costo lineal | Escalamiento vertical/horizontal | Escalamiento elástico facturado |

La conclusión fue irrefutable: usar AWS Redshift, Snowflake o Druid para un almacén columnar de **703 KB** sería sobreingeniería con costo recurrente y fecha de caducidad (en cuanto se apagan los créditos académicos, el observatorio muere).

Con **Zero-Server Client-Side OLAP**, el trabajo pesado ocurre offline en un pipeline ETL determinista (`etl/pipeline.py`), y el navegador del usuario ejecuta **DuckDB-WASM** dentro de un *Web Worker* sobre los Parquet descargados desde GitHub Pages. No hay backend que mantener, no hay cuello de botella de concurrencia —cada visitante aporta su propia CPU— y el observatorio puede vivir gratis indefinidamente.

---

## 3. Modelado Dimensional Kimball y la trampa del *Fan-Trap* (+40.19%)

Para soportar análisis multidimensional real, diseñamos una **Constelación de Hechos (*Fact Constellation / Galaxy Schema*)** siguiendo la metodología de Ralph Kimball: **3 tablas de hechos** y **8 dimensiones conformadas** (`dim_tiempo`, `dim_hora`, `dim_territorio`, `dim_tipo_siniestro`, `dim_via`, `dim_causa`, `dim_vehiculo` y `dim_persona_perfil`), con **100.00% de integridad referencial** verificada sobre las 23 relaciones FK–PK.

Las tres tablas de hechos capturan tres granos distintos del mismo fenómeno vial:

1. **`fact_siniestros`** (`9,106` filas; `8,428` en 2021–2024): **1 fila = 1 siniestro fatal**. Contiene medidas aditivas (`fallecidos`, `lesionados`, `vehiculos_involucrados`, `personas_involucradas`) y coordenadas WGS84 validadas al 100% dentro del *bounding box* de Perú.
2. **`fact_vehiculos`** (`12,667` filas; `11,743` en 2021–2024): **1 fila = 1 vehículo involucrado** (*factless fact table* de conteo de eventos).
3. **`fact_personas`** (`25,412` filas; `23,502` en 2021–2024): **1 fila = 1 persona involucrada**, con indicadores binarios aditivos `es_fallecido` y `es_lesionado`.

### El peligro silencioso del *Fan-Trap*

En nuestros microdatos (2021–2024), **1 siniestro involucra entre 1 y 5 vehículos** (promedio `1.39`) y **entre 1 y 74 personas** (promedio `2.79`). ¿Qué ocurre si un analista hace el `JOIN` aparentemente inocente entre siniestros y vehículos para contar fallecidos por tipo vehicular?

Ejecutamos la prueba directamente en DuckDB (y la convertimos en una prueba automatizada permanente dentro de `tests/test_olap_queries.py`):

| Consulta SQL (Periodo consolidado 2021–2024) | Filas evaluadas | `SUM(fallecidos)` | Error / Inflación |
| :--- | ---: | ---: | ---: |
| **Correcta:** `fact_siniestros` (grano evento) | 8,428 | **10,070** | **0.00% (exacto)** |
| **Correcta:** `fact_personas` (`SUM(es_fallecido)`) | 23,502 | **10,070** | **0.00% (exacto)** |
| **Anti-patrón:** `fact_siniestros JOIN fact_vehiculos` | 11,743 | ~~14,117~~ | **+40.19% (+4,047 víctimas fantasma)** |
| **Anti-patrón:** `fact_siniestros JOIN fact_personas` | 23,502 | ~~44,238~~ | **+339.30% (+34,168 víctimas fantasma)** |

Un simple `JOIN` ingenuo con vehículos **inventa 4,047 fallecidos adicionales (+40.19%)** al duplicar la cabecera de cada choque múltiple por cada vehículo presente.

¿Cómo lo resolvimos estructuralmente en el esquema Kimball?
- **Dimensiones conformadas propagadas:** Tanto `fact_vehiculos` como `fact_personas` heredan directamente `fecha_key`, `hora_key`, `territorio_key` y `tipo_siniestro_key`. Así pueden filtrarse por año, macroregión o clase de siniestro **sin hacer `JOIN` con `fact_siniestros`**.
- **Llave `vehiculo_principal_key` (1:1):** `fact_siniestros` incluye una llave determinista al primer vehículo (`-1`) del siniestro para habilitar filtros rápidos `SLICE`/`DICE` a grano evento sin duplicar filas.
- **Patrón *Drill-Across*:** Cuando combinamos métricas de hechos distintos (por ejemplo, fallecidos frente a flota involucrada por macroregión), cada hecho se agrega en su propia CTE y se une únicamente por la dimensión conformada.
- **Aislamiento del año preliminar `2025`:** Todas las tablas de hechos y `dim_tiempo` incluyen la bandera `es_preliminar` (`anio >= 2025`). Como 2025 es un corte parcial (`678` siniestros, `789` fallecidos), todas las consultas OLAP filtran por defecto `WHERE NOT t.es_preliminar` para no contaminar variaciones interanuales (YoY) ni participaciones.

Además, al auditar `personas.xlsx` descubrimos **1 clave natural duplicada** (`P-2023-04-103-1-2`) correspondiente a un peatón fallecido asociado a un segundo vehículo del siniestro `A-2023-04-103`. En lugar de aplicar un `drop_duplicates()` ciego —que habría roto la conciliación en `-1` fallecido—, el ETL aplica una **desambiguación determinista (`P-2023-04-103-1-2#2`)**, logrando **diferencia = 0** entre `SUM(fact_siniestros.fallecidos)` y `SUM(fact_personas.es_fallecido)` (`10,859` exactos en 2021–2025; `10,070` exactos en 2021–2024).

---

## 4. Las operaciones OLAP en acción: SQL real en DuckDB

Toda la capa semántica vive centralizada en [`olap/queries.sql`](olap/queries.sql) (12 consultas canónicas que corren idénticas en Python DuckDB y en DuckDB-WASM). Veamos cuatro operadores OLAP reales en acción:

### A. `ROLLUP` jerárquico (Año → Macroregión → Departamento)

Calcula detalle, subtotales regionales, subtotales anuales y total general consolidado en una sola consulta utilizando `GROUPING()` para etiquetar cada nivel:

```sql
SELECT
    t.anio,
    COALESCE(g.macroregion, 'TODAS LAS MACROREGIONES')   AS macroregion,
    COALESCE(g.departamento, 'TODOS LOS DEPARTAMENTOS')  AS departamento,
    CASE
        WHEN GROUPING(t.anio) = 1 AND GROUPING(g.macroregion) = 1
         AND GROUPING(g.departamento) = 1 THEN 'TOTAL_GENERAL'
        WHEN GROUPING(g.macroregion) = 1
         AND GROUPING(g.departamento) = 1 THEN 'SUBTOTAL_ANIO'
        WHEN GROUPING(g.departamento) = 1 THEN 'SUBTOTAL_MACROREGION'
        ELSE 'DETALLE_DEPARTAMENTO'
    END                                                  AS nivel_rollup,
    COUNT(*)::BIGINT                                     AS siniestros,
    SUM(f.fallecidos)::BIGINT                            AS fallecidos
FROM fact_siniestros f
JOIN dim_tiempo t      ON f.fecha_key = t.fecha_key
JOIN dim_territorio g  ON f.territorio_key = g.territorio_key
WHERE NOT t.es_preliminar
GROUP BY ROLLUP (t.anio, g.macroregion, g.departamento);
```

En los cuatro niveles jerárquicos (`120` filas resultantes), la suma concilia exactamente en **`8,428` siniestros y `10,070` fallecidos**.

### B. `CUBE` multidimensional (Zona × Grupo de Siniestro)

Evalúa todas las intersecciones y totales marginales posibles entre ámbito vial y tipología del evento:

```sql
SELECT
    COALESCE(v.zona, 'TODAS LAS ZONAS')               AS zona,
    COALESCE(ts.grupo_siniestro, 'TODOS LOS GRUPOS')  AS grupo_siniestro,
    COUNT(*)::BIGINT                                  AS siniestros,
    SUM(f.fallecidos)::BIGINT                         AS fallecidos,
    ROUND(SUM(f.fallecidos)::DOUBLE / COUNT(*), 4)    AS letalidad_por_siniestro
FROM fact_siniestros f
JOIN dim_tiempo t          ON f.fecha_key = t.fecha_key
JOIN dim_via v             ON f.via_key = v.via_key
JOIN dim_tipo_siniestro ts ON f.tipo_siniestro_key = ts.tipo_siniestro_key
WHERE NOT t.es_preliminar
GROUP BY CUBE (v.zona, ts.grupo_siniestro);
```

El resultado revela de inmediato la celda crítica del país: **RURAL × Despiste y Volcadura** (`2,890` fallecidos, `28.70%` del total, letalidad `1.4618`), seguida de **RURAL × Choque** (`2,336`, `23.20%`) y **URBANA × Atropello** (`1,668`, `16.56%`).

### C. `PIVOT` nativo de DuckDB (Macroregión × Año)

DuckDB ofrece sintaxis `PIVOT` declarativa sin tener que escribir diez `CASE WHEN` manuales:

```sql
WITH pivoted AS (
    PIVOT (
        SELECT g.macroregion, t.anio, f.fallecidos
        FROM fact_siniestros f
        JOIN dim_tiempo t     ON f.fecha_key = t.fecha_key
        JOIN dim_territorio g ON f.territorio_key = g.territorio_key
        WHERE NOT t.es_preliminar
    )
    ON anio IN (2021, 2022, 2023, 2024)
    USING SUM(fallecidos)
)
SELECT
    macroregion, "2021", "2022", "2023", "2024",
    ("2021" + "2022" + "2023" + "2024") AS total_fallecidos,
    ROUND(100.0 * ("2024" - "2021") / NULLIF("2021", 0), 2) AS var_2024_vs_2021_pct
FROM pivoted
ORDER BY total_fallecidos DESC;
```

### D. Análisis Pareto 80/20 con Funciones de Ventana

Combinando `RANK()` y una suma acumulada (`SUM(...) OVER (ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)`), identificamos automáticamente el núcleo territorial que explica el 80% de las fatalidades nacionales:

```sql
WITH por_depto AS (
    SELECT g.departamento, g.macroregion,
           COUNT(*)::BIGINT AS siniestros,
           SUM(f.fallecidos)::BIGINT AS fallecidos
    FROM fact_siniestros f
    JOIN dim_tiempo t     ON f.fecha_key = t.fecha_key
    JOIN dim_territorio g ON f.territorio_key = g.territorio_key
    WHERE NOT t.es_preliminar
    GROUP BY g.departamento, g.macroregion
),
acumulado AS (
    SELECT *,
           RANK() OVER (ORDER BY fallecidos DESC, siniestros DESC) AS ranking,
           SUM(fallecidos) OVER () AS total_nacional,
           SUM(fallecidos) OVER (
               ORDER BY fallecidos DESC, siniestros DESC
               ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
           ) AS fallecidos_acumulados
    FROM por_depto
)
SELECT ranking, departamento, macroregion, fallecidos,
       ROUND(100.0 * fallecidos_acumulados / total_nacional, 2) AS acumulado_pct,
       CASE WHEN (fallecidos_acumulados - fallecidos)::DOUBLE / total_nacional < 0.80
            THEN 'Core 80%' ELSE 'Resto 20%' END AS segmento_pareto
FROM acumulado
ORDER BY ranking;
```

---

## 5. Cinco hallazgos clave sobre la seguridad vial en Perú (2021–2024)

Cuando la ingeniería de datos elimina la fricción y los sesgos de agregación, los patrones emergen con una nitidez contundente:

1. **La tragedia vial peruana es predominantemente rural y de alta severidad.** La zona **RURAL** concentra el **`61.96%`** de todos los fallecidos (`6,239` de `10,070`) con **`1.3071`** fallecidos por siniestro (frente a `1.0483` en zona **URBANA**, `37.69%`). La **Red Vial Nacional** por sí sola acumula el **`57.32%`** de las muertes (`5,772` fallecidos, letalidad `1.2469`). Los despistes y volcaduras en carreteras rurales son eventos de múltiples víctimas que elevan drásticamente la letalidad.
2. **El principio de Pareto se cumple con precisión quirúrgica.** Apenas **11 de los 25 departamentos** del Perú (`44%`) explican el **`81.45%`** de las fatalidades (`8,202` fallecidos): **Lima** (`1,920` · `19.07%`), **La Libertad** (`1,040` · `10.33%`), **Puno** (`839` · `8.33%`), **Cusco** (`834` · `8.28%`), **Arequipa** (`766` · `7.61%`), **Cajamarca** (`594`), **Piura** (`505`), **Ica** (`484`), **Junín** (`469`), **Áncash** (`405`) y **Lambayeque** (`346`). Dentro de ese núcleo, **Áncash** destaca con la mayor severidad por siniestro (**`1.5000`** fallecidos/evento), mientras que a nivel provincial **Caylloma (Arequipa)** alcanza **`1.6204`**.
3. **La noche y el fin de semana concentran el riesgo máximo.** El **`52.23%`** de las muertes ocurre en horario **Nocturno** (`18:00–05:59`, `5,260` fallecidos). Por día de semana, sábado y domingo suman **`3,660` fallecidos (`36.35%`)**, pese a representar solo dos séptimos de la semana. El mapa de calor `dim_tiempo × dim_hora` señala las tres ventanas más peligrosas del país: **Domingo 18–23 Noche** (`636` fallecidos), **Sábado 18–23 Noche** (`571`) y **Domingo 00–05 Madrugada** (`534`).
4. **Motocicletas al frente de la flota, fuga masiva en no identificados y vulnerabilidad extrema del peatón.** Analizando `fact_vehiculos` sin *fan-trap* (`11,743` vehículos), la **MOTOCICLETA** es el vehículo individual #1 (`2,720`, **`23.16%`**), por encima del **AUTOMÓVIL** (`2,130`, `18.14%`) y el **CAMIÓN** (`1,042`, `8.87%`). A su vez, **1,011 vehículos (`8.61%`)** figuran como **NO IDENTIFICADOS**, y el **`99.51%`** de ellos huyó de la escena (`FUGADO`). Del lado humano (`fact_personas`), aunque los conductores representan el mayor volumen de fallecidos (`4,019` · `39.91%`), **94.67% de los peatones involucrados en estos siniestros fallece** (`2,720` de `2,873`). El perfil demográfico muestra además una fuerte asimetría de género (**`74.97%` varones**) y concentración en población en edad productiva (`30–44` años: `24.85%`; `18–29` años: `21.91%`).
5. **Una tendencia a la baja en 2023–2024 que exige lectura cautelosa.** Tras el pico de **2022 (`2,970` fallecidos)**, las cifras descienden en **2023 (`2,382`)** y **2024 (`1,892`, `-33.05%` respecto a 2021)**, con caídas más fuertes en Oriente (`-53.99%`) y Norte (`-42.84%`) que en Lima y Callao (`-9.76%`). Sin embargo, la letalidad por siniestro en 2024 subió a **`1.2167`**, el valor más alto de la serie consolidada.

---

## 6. Automatización CI/CD, límites de interpretación y enlaces

Un observatorio cívico solo genera confianza si es reproducible y auditable de extremo a extremo. Por eso automatizamos todo el ciclo de vida con **tres flujos de GitHub Actions (sin AWS)**:

1. **Integración Continua (`ci.yml`):** En cada *push* o *pull request* a `main`, reconstruye el almacén, ejecuta las **78 pruebas `pytest`** (esquemas exactos, unicidad PK, 23 relaciones FK–PK, paridad SHA-256, prevención del *fan-trap* y conciliación de las 12 consultas OLAP) y verifica el compilado estricto TypeScript (`tsc --noEmit`) + bundle Vite de producción.
2. **Despliegue Continuo (`deploy.yml`):** Compila el frontend con `VITE_BASE_PATH=/ViaSegura/` y publica el sitio estático junto con los 11 Parquet, el GeoJSON y `metadata.json` directamente en **GitHub Pages**.
3. **Actualización Programada (`update-data.yml`):** Cada lunes descarga los tres Excel más recientes del portal del ONSV (`python -m etl.pipeline --download`), vuelve a ejecutar las 78 pruebas de conciliación como *quality gate* y, si detecta datos nuevos, publica el *snapshot* actualizado en el repositorio.

### Límites metodológicos que todo analista debe recordar

La honestidad analítica es tan importante como el código:
- **Solo siniestros fatales:** El registro ONSV solo incluye eventos con al menos 1 fallecido; no mide accidentes con solo heridos o daños materiales.
- **`48.71%` de causas siguen en investigación:** `4,905` de `10,070` fallecidos (2021–2024) figuran bajo `EN PROCESO DE INVESTIGACIÓN`. Las cifras por causa confirmada (como imprudencia del conductor, `40.58%`) son cotas inferiores sujetas a cierre de carpetas fiscales.
- **Sin denominadores de exposición:** No incluimos parque automotor regional ni vehículos-kilómetro recorridos (VKT); las cifras absolutas deben leerse junto a la letalidad por evento.
- **2025 es preliminar:** Se mantiene aislado bajo conmutador explícito para no distorsionar la serie histórica 2021–2024.

### Explora VíaSegura hoy mismo

- 🌐 **Observatorio OLAP en vivo (Zero-Server):** [https://kiara1616.github.io/ViaSegura/](https://kiara1616.github.io/ViaSegura/)
- 💻 **Repositorio completo en GitHub (Código, ETL, SQL y 78 tests):** [https://github.com/Kiara1616/ViaSegura](https://github.com/Kiara1616/ViaSegura)
- 📐 **Documentación de Arquitectura, Esquema Kimball y Diccionario:** [`docs/`](https://github.com/Kiara1616/ViaSegura/tree/main/docs)

Si te interesa cómo llevar la analítica OLAP profesional al navegador sin pagar servidores, abre la pestaña **Consola SQL** dentro de la app, ejecuta un `GROUP BY CUBE` o un `PIVOT` en vivo y comprueba el tiempo de respuesta en milisegundos. ¡Los comentarios, *issues* y *pull requests* son bienvenidos!
