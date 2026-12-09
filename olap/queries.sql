-- =============================================================================
-- VíaSegura — Librería Canónica de Consultas SQL OLAP (DuckDB)
-- =============================================================================
-- Proyecto:    Observatorio OLAP de Siniestros Fatales de Tránsito en Perú
-- Fuente:      Observatorio Nacional de Seguridad Vial (ONSV) - MTC / UPIAT-PNP
-- Modelo:      Constelación Kimball (3 hechos + 8 dimensiones conformadas)
-- Motor:       DuckDB (compatible con Python DuckDB y DuckDB-WASM en navegador)
-- Alcance:     Periodo consolidado 2021-2024 (es_preliminar = FALSE), salvo
--              indicación explícita. El año 2025 es preliminar y se excluye por
--              defecto para evitar sesgos de subregistro en comparaciones YoY.
-- Convención:  Cada consulta está delimitada por `-- @name: <identificador>`
--              para su ejecución y validación automatizada en pytest.
-- =============================================================================


-- @name: 01_kpis_consolidado_slice
-- @operation: SLICE (Corte dimensional por periodo consolidado 2021-2024)
-- @description: Fija el eje temporal en el alcance consolidado (es_preliminar = FALSE)
--               para calcular los KPIs ejecutivos nacionales sin fan-trap.
-- @tables: fact_siniestros, dim_tiempo
SELECT
    MIN(t.anio)                                                            AS anio_inicio,
    MAX(t.anio)                                                            AS anio_fin,
    COUNT(*)::BIGINT                                                       AS total_siniestros,
    SUM(f.fallecidos)::BIGINT                                              AS total_fallecidos,
    SUM(f.lesionados)::BIGINT                                              AS total_lesionados,
    SUM(f.vehiculos_involucrados)::BIGINT                                  AS total_vehiculos,
    SUM(f.vehiculos_danados)::BIGINT                                       AS total_vehiculos_danados,
    SUM(f.personas_involucradas)::BIGINT                                   AS total_personas,
    ROUND(SUM(f.fallecidos)::DOUBLE / COUNT(*), 4)                         AS indice_letalidad_siniestro,
    ROUND(100.0 * SUM(f.fallecidos) / NULLIF(SUM(f.personas_involucradas), 0), 2)
                                                                           AS tasa_letalidad_personas_pct,
    ROUND(SUM(f.vehiculos_involucrados)::DOUBLE / COUNT(*), 2)             AS promedio_vehiculos_siniestro
FROM fact_siniestros f
JOIN dim_tiempo t
  ON f.fecha_key = t.fecha_key
WHERE NOT t.es_preliminar;


-- @name: 02_dice_multidimensional
-- @operation: DICE (Subcubo multidimensional)
-- @description: Extrae un subcubo acotado simultáneamente en 4 dimensiones:
--               Tiempo (2022-2024), Territorio (Lima y Callao, Norte),
--               Vía (URBANA, RURAL) y Vehículo Principal (3 categorías dominantes).
--               Usa vehiculo_principal_key (1:1 por siniestro) evitando fan-trap.
-- @tables: fact_siniestros, dim_tiempo, dim_territorio, dim_via, dim_vehiculo
SELECT
    t.anio,
    g.macroregion,
    v.zona,
    dv.categoria_vehiculo,
    COUNT(*)::BIGINT                                                       AS siniestros,
    SUM(f.fallecidos)::BIGINT                                              AS fallecidos,
    SUM(f.lesionados)::BIGINT                                              AS lesionados,
    ROUND(SUM(f.fallecidos)::DOUBLE / COUNT(*), 4)                         AS letalidad_por_siniestro
FROM fact_siniestros f
JOIN dim_tiempo t
  ON f.fecha_key = t.fecha_key
JOIN dim_territorio g
  ON f.territorio_key = g.territorio_key
JOIN dim_via v
  ON f.via_key = v.via_key
JOIN dim_vehiculo dv
  ON f.vehiculo_principal_key = dv.vehiculo_key
WHERE NOT t.es_preliminar
  AND t.anio BETWEEN 2022 AND 2024
  AND g.macroregion IN ('Lima y Callao', 'Norte')
  AND v.zona IN ('URBANA', 'RURAL')
  AND dv.categoria_vehiculo IN (
      'Automóvil y Camioneta',
      'Motocicleta y Trimoto',
      'Camión y Carga Pesada'
  )
GROUP BY
    t.anio,
    g.macroregion,
    v.zona,
    dv.categoria_vehiculo
ORDER BY
    t.anio ASC,
    g.macroregion ASC,
    fallecidos DESC;


-- @name: 03_drilldown_tiempo_anio_trimestre_mes
-- @operation: DRILL-DOWN Temporal (anio -> trimestre_label -> mes_nombre)
-- @description: Desagregación jerárquica del calendario 2021-2024 con
--               participación porcentual dentro de cada año y variación
--               interanual (YoY) respecto al mismo mes del año anterior.
-- @tables: fact_siniestros, dim_tiempo
WITH mensual AS (
    SELECT
        t.anio,
        t.trimestre,
        t.trimestre_label,
        t.mes,
        t.mes_nombre,
        COUNT(*)::BIGINT                                                   AS siniestros,
        SUM(f.fallecidos)::BIGINT                                          AS fallecidos,
        SUM(f.lesionados)::BIGINT                                          AS lesionados,
        ROUND(SUM(f.fallecidos)::DOUBLE / COUNT(*), 4)                     AS letalidad_por_siniestro
    FROM fact_siniestros f
    JOIN dim_tiempo t
      ON f.fecha_key = t.fecha_key
    WHERE NOT t.es_preliminar
    GROUP BY
        t.anio,
        t.trimestre,
        t.trimestre_label,
        t.mes,
        t.mes_nombre
)
SELECT
    anio,
    trimestre_label,
    mes,
    mes_nombre,
    siniestros,
    fallecidos,
    lesionados,
    letalidad_por_siniestro,
    ROUND(
        100.0 * fallecidos / SUM(fallecidos) OVER (PARTITION BY anio),
        2
    )                                                                      AS participacion_anual_pct,
    LAG(fallecidos) OVER (PARTITION BY mes ORDER BY anio)                  AS fallecidos_anio_anterior,
    ROUND(
        100.0 * (fallecidos - LAG(fallecidos) OVER (PARTITION BY mes ORDER BY anio))
        / NULLIF(LAG(fallecidos) OVER (PARTITION BY mes ORDER BY anio), 0),
        2
    )                                                                      AS variacion_yoy_pct
FROM mensual
ORDER BY
    anio ASC,
    trimestre ASC,
    mes ASC;


-- @name: 04_drilldown_territorio_macro_depto_prov
-- @operation: DRILL-DOWN Territorial (macroregion -> departamento -> provincia)
-- @description: Desagregación geográfica completa 2021-2024 con ranking
--               nacional, ranking intradepartamental, participación y letalidad.
-- @tables: fact_siniestros, dim_tiempo, dim_territorio
WITH territorial AS (
    SELECT
        g.macroregion,
        g.departamento,
        g.provincia,
        COUNT(*)::BIGINT                                                   AS siniestros,
        SUM(f.fallecidos)::BIGINT                                          AS fallecidos,
        SUM(f.lesionados)::BIGINT                                          AS lesionados,
        ROUND(SUM(f.fallecidos)::DOUBLE / COUNT(*), 4)                     AS letalidad_por_siniestro
    FROM fact_siniestros f
    JOIN dim_tiempo t
      ON f.fecha_key = t.fecha_key
    JOIN dim_territorio g
      ON f.territorio_key = g.territorio_key
    WHERE NOT t.es_preliminar
    GROUP BY
        g.macroregion,
        g.departamento,
        g.provincia
)
SELECT
    macroregion,
    departamento,
    provincia,
    siniestros,
    fallecidos,
    lesionados,
    letalidad_por_siniestro,
    RANK() OVER (ORDER BY fallecidos DESC, siniestros DESC)                AS ranking_nacional,
    RANK() OVER (PARTITION BY departamento ORDER BY fallecidos DESC, siniestros DESC)
                                                                           AS ranking_en_departamento,
    ROUND(100.0 * fallecidos / SUM(fallecidos) OVER (), 2)                 AS participacion_nacional_pct
FROM territorial
ORDER BY
    ranking_nacional ASC,
    macroregion ASC,
    departamento ASC,
    provincia ASC;


-- @name: 05_rollup_territorio_tiempo
-- @operation: ROLL-UP Jerárquico (GROUP BY ROLLUP)
-- @description: Calcula simultáneamente el detalle por año-macroregión-departamento,
--               subtotales por año-macroregión, subtotales anuales y el total
--               general consolidado 2021-2024 usando GROUPING().
-- @tables: fact_siniestros, dim_tiempo, dim_territorio
SELECT
    t.anio,
    COALESCE(g.macroregion, 'TODAS LAS MACROREGIONES')                     AS macroregion,
    COALESCE(g.departamento, 'TODOS LOS DEPARTAMENTOS')                    AS departamento,
    CASE
        WHEN GROUPING(t.anio) = 1
         AND GROUPING(g.macroregion) = 1
         AND GROUPING(g.departamento) = 1 THEN 'TOTAL_GENERAL'
        WHEN GROUPING(g.macroregion) = 1
         AND GROUPING(g.departamento) = 1 THEN 'SUBTOTAL_ANIO'
        WHEN GROUPING(g.departamento) = 1 THEN 'SUBTOTAL_MACROREGION'
        ELSE 'DETALLE_DEPARTAMENTO'
    END                                                                    AS nivel_rollup,
    GROUPING(t.anio)                                                       AS grp_anio,
    GROUPING(g.macroregion)                                                AS grp_macroregion,
    GROUPING(g.departamento)                                               AS grp_departamento,
    COUNT(*)::BIGINT                                                       AS siniestros,
    SUM(f.fallecidos)::BIGINT                                              AS fallecidos,
    SUM(f.lesionados)::BIGINT                                              AS lesionados,
    ROUND(SUM(f.fallecidos)::DOUBLE / COUNT(*), 4)                         AS letalidad_por_siniestro
FROM fact_siniestros f
JOIN dim_tiempo t
  ON f.fecha_key = t.fecha_key
JOIN dim_territorio g
  ON f.territorio_key = g.territorio_key
WHERE NOT t.es_preliminar
GROUP BY ROLLUP (t.anio, g.macroregion, g.departamento)
ORDER BY
    GROUPING(t.anio) ASC,
    t.anio ASC,
    GROUPING(g.macroregion) ASC,
    g.macroregion ASC,
    GROUPING(g.departamento) ASC,
    fallecidos DESC;


-- @name: 06_cube_zona_clase_anio
-- @operation: CUBE Multidimensional (GROUP BY CUBE)
-- @description: Genera la matriz completa de combinaciones marginales entre
--               zona geográfica (URBANA/RURAL/NO REGISTRA) y grupo de siniestro
--               para el periodo consolidado 2021-2024.
-- @tables: fact_siniestros, dim_tiempo, dim_via, dim_tipo_siniestro
WITH base_cube AS (
    SELECT
        COALESCE(v.zona, 'TODAS LAS ZONAS')                                AS zona,
        COALESCE(ts.grupo_siniestro, 'TODOS LOS GRUPOS')                   AS grupo_siniestro,
        CASE
            WHEN GROUPING(v.zona) = 1 AND GROUPING(ts.grupo_siniestro) = 1 THEN 'TOTAL_GENERAL'
            WHEN GROUPING(v.zona) = 1                                      THEN 'SUBTOTAL_GRUPO_SINIESTRO'
            WHEN GROUPING(ts.grupo_siniestro) = 1                          THEN 'SUBTOTAL_ZONA'
            ELSE 'CELDA_ZONA_GRUPO'
        END                                                                AS nivel_cubo,
        GROUPING(v.zona)                                                   AS grp_zona,
        GROUPING(ts.grupo_siniestro)                                       AS grp_grupo,
        COUNT(*)::BIGINT                                                   AS siniestros,
        SUM(f.fallecidos)::BIGINT                                          AS fallecidos,
        SUM(f.lesionados)::BIGINT                                          AS lesionados,
        ROUND(SUM(f.fallecidos)::DOUBLE / COUNT(*), 4)                     AS letalidad_por_siniestro
    FROM fact_siniestros f
    JOIN dim_tiempo t
      ON f.fecha_key = t.fecha_key
    JOIN dim_via v
      ON f.via_key = v.via_key
    JOIN dim_tipo_siniestro ts
      ON f.tipo_siniestro_key = ts.tipo_siniestro_key
    WHERE NOT t.es_preliminar
    GROUP BY CUBE (v.zona, ts.grupo_siniestro)
)
SELECT
    zona,
    grupo_siniestro,
    nivel_cubo,
    grp_zona,
    grp_grupo,
    siniestros,
    fallecidos,
    lesionados,
    letalidad_por_siniestro,
    ROUND(
        100.0 * fallecidos / MAX(CASE WHEN nivel_cubo = 'TOTAL_GENERAL' THEN fallecidos END) OVER (),
        2
    )                                                                      AS participacion_total_pct
FROM base_cube
ORDER BY
    grp_zona ASC,
    grp_grupo ASC,
    fallecidos DESC;


-- @name: 07_grouping_sets_multidimensional
-- @operation: GROUPING SETS (Agregación multi-eje en una sola pasada)
-- @description: Evalúa simultáneamente agregados independientes por año,
--               macroregión, grupo de siniestro y total general consolidado
--               (2021-2024) en un único escaneo columnar.
-- @tables: fact_siniestros, dim_tiempo, dim_territorio, dim_tipo_siniestro
SELECT
    CASE
        WHEN GROUPING(t.anio) = 0             THEN 'ANIO'
        WHEN GROUPING(g.macroregion) = 0      THEN 'MACROREGION'
        WHEN GROUPING(ts.grupo_siniestro) = 0 THEN 'GRUPO_SINIESTRO'
        ELSE 'TOTAL_GENERAL'
    END                                                                    AS eje_dimension,
    COALESCE(
        CAST(t.anio AS VARCHAR),
        g.macroregion,
        ts.grupo_siniestro,
        'TOTAL 2021-2024'
    )                                                                      AS categoria,
    COUNT(*)::BIGINT                                                       AS siniestros,
    SUM(f.fallecidos)::BIGINT                                              AS fallecidos,
    SUM(f.lesionados)::BIGINT                                              AS lesionados,
    ROUND(SUM(f.fallecidos)::DOUBLE / COUNT(*), 4)                         AS letalidad_por_siniestro
FROM fact_siniestros f
JOIN dim_tiempo t
  ON f.fecha_key = t.fecha_key
JOIN dim_territorio g
  ON f.territorio_key = g.territorio_key
JOIN dim_tipo_siniestro ts
  ON f.tipo_siniestro_key = ts.tipo_siniestro_key
WHERE NOT t.es_preliminar
GROUP BY GROUPING SETS (
    (t.anio),
    (g.macroregion),
    (ts.grupo_siniestro),
    ()
)
ORDER BY
    CASE
        WHEN GROUPING(t.anio) = 0             THEN 1
        WHEN GROUPING(g.macroregion) = 0      THEN 2
        WHEN GROUPING(ts.grupo_siniestro) = 0 THEN 3
        ELSE 4
    END ASC,
    fallecidos DESC;


-- @name: 08_pivot_macroregion_anio
-- @operation: PIVOT Nativo de DuckDB (Rotación de eje temporal a columnas)
-- @description: Construye una tabla cruzada de fallecidos por macroregión (filas)
--               y año consolidado 2021-2024 (columnas) con total acumulado,
--               participación porcentual y variación 2024 vs 2021.
-- @tables: fact_siniestros, dim_tiempo, dim_territorio
WITH pivoted AS (
    PIVOT (
        SELECT
            g.macroregion,
            t.anio,
            f.fallecidos
        FROM fact_siniestros f
        JOIN dim_tiempo t
          ON f.fecha_key = t.fecha_key
        JOIN dim_territorio g
          ON f.territorio_key = g.territorio_key
        WHERE NOT t.es_preliminar
    )
    ON anio IN (2021, 2022, 2023, 2024)
    USING SUM(fallecidos)
),
con_totales AS (
    SELECT
        macroregion,
        COALESCE("2021", 0)::BIGINT                                        AS "2021",
        COALESCE("2022", 0)::BIGINT                                        AS "2022",
        COALESCE("2023", 0)::BIGINT                                        AS "2023",
        COALESCE("2024", 0)::BIGINT                                        AS "2024",
        (
            COALESCE("2021", 0)
            + COALESCE("2022", 0)
            + COALESCE("2023", 0)
            + COALESCE("2024", 0)
        )::BIGINT                                                          AS total_fallecidos
    FROM pivoted
)
SELECT
    macroregion,
    "2021",
    "2022",
    "2023",
    "2024",
    total_fallecidos,
    ROUND(100.0 * total_fallecidos / SUM(total_fallecidos) OVER (), 2)     AS participacion_pct,
    ROUND(100.0 * ("2024" - "2021") / NULLIF("2021", 0), 2)                AS variacion_2024_vs_2021_pct
FROM con_totales
ORDER BY total_fallecidos DESC;


-- @name: 09_pareto_departamentos
-- @operation: Análisis Pareto 80/20 (Window Functions: RANK + SUM OVER)
-- @description: Ordena los 25 departamentos del Perú según fatalidades
--               consolidadas (2021-2024) e identifica el subconjunto mínimo
--               que concentra el 80% del total nacional.
-- @tables: fact_siniestros, dim_tiempo, dim_territorio
WITH por_depto AS (
    SELECT
        g.departamento,
        g.departamento_geo,
        g.macroregion,
        COUNT(*)::BIGINT                                                   AS siniestros,
        SUM(f.fallecidos)::BIGINT                                          AS fallecidos,
        SUM(f.lesionados)::BIGINT                                          AS lesionados,
        ROUND(SUM(f.fallecidos)::DOUBLE / COUNT(*), 4)                     AS letalidad_por_siniestro
    FROM fact_siniestros f
    JOIN dim_tiempo t
      ON f.fecha_key = t.fecha_key
    JOIN dim_territorio g
      ON f.territorio_key = g.territorio_key
    WHERE NOT t.es_preliminar
    GROUP BY
        g.departamento,
        g.departamento_geo,
        g.macroregion
),
acumulado AS (
    SELECT
        RANK() OVER (ORDER BY fallecidos DESC, siniestros DESC)            AS ranking,
        departamento,
        departamento_geo,
        macroregion,
        siniestros,
        fallecidos,
        lesionados,
        letalidad_por_siniestro,
        SUM(fallecidos) OVER ()                                            AS total_nacional,
        SUM(fallecidos) OVER (
            ORDER BY fallecidos DESC, siniestros DESC
            ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        )                                                                  AS fallecidos_acumulados
    FROM por_depto
)
SELECT
    ranking,
    departamento,
    departamento_geo,
    macroregion,
    siniestros,
    fallecidos,
    lesionados,
    letalidad_por_siniestro,
    ROUND(100.0 * fallecidos / total_nacional, 2)                          AS participacion_pct,
    fallecidos_acumulados,
    ROUND(100.0 * fallecidos_acumulados / total_nacional, 2)               AS acumulado_pct,
    CASE
        WHEN (fallecidos_acumulados - fallecidos)::DOUBLE / total_nacional < 0.80
        THEN 'Core 80%'
        ELSE 'Resto 20%'
    END                                                                    AS segmento_pareto
FROM acumulado
ORDER BY ranking ASC;


-- @name: 10_heatmap_dia_franja_horaria
-- @operation: Matriz de Calor Temporal (dim_tiempo x dim_hora)
-- @description: Cruza los 7 días de la semana contra las franjas horarias
--               para revelar picos nocturnos y de fin de semana (2021-2024).
-- @tables: fact_siniestros, dim_tiempo, dim_hora
SELECT
    t.dia_semana_num,
    t.dia_semana,
    t.es_fin_de_semana,
    h.orden_franja,
    h.franja_horaria,
    h.periodo_dia,
    COUNT(*)::BIGINT                                                       AS siniestros,
    SUM(f.fallecidos)::BIGINT                                              AS fallecidos,
    SUM(f.lesionados)::BIGINT                                              AS lesionados,
    ROUND(SUM(f.fallecidos)::DOUBLE / COUNT(*), 4)                         AS letalidad_por_siniestro,
    ROUND(100.0 * SUM(f.fallecidos) / SUM(SUM(f.fallecidos)) OVER (), 2)   AS participacion_total_pct,
    ROUND(
        100.0 * SUM(f.fallecidos) / SUM(SUM(f.fallecidos)) OVER (PARTITION BY t.dia_semana_num),
        2
    )                                                                      AS participacion_en_dia_pct
FROM fact_siniestros f
JOIN dim_tiempo t
  ON f.fecha_key = t.fecha_key
JOIN dim_hora h
  ON f.hora_key = h.hora_key
WHERE NOT t.es_preliminar
GROUP BY
    t.dia_semana_num,
    t.dia_semana,
    t.es_fin_de_semana,
    h.orden_franja,
    h.franja_horaria,
    h.periodo_dia
ORDER BY
    t.dia_semana_num ASC,
    h.orden_franja ASC;


-- @name: 11_flota_sin_fantrap
-- @operation: Análisis de Flota en Constelación (Prevención de Fan-Trap)
-- @description: Consulta la tabla de hechos de grano vehículo (fact_vehiculos)
--               directamente con dim_vehiculo sin hacer JOIN con fact_siniestros,
--               evitando duplicar fallecidos en siniestros multivehículo.
-- @tables: fact_vehiculos, dim_tiempo, dim_vehiculo
SELECT
    dv.categoria_vehiculo,
    dv.tipo_vehiculo,
    COUNT(*)::BIGINT                                                       AS vehiculos_involucrados,
    COUNT(DISTINCT fv.codigo_siniestro)::BIGINT                            AS siniestros_distintos,
    SUM(CASE WHEN dv.situacion_vehiculo = 'FUGADO' THEN 1 ELSE 0 END)::BIGINT
                                                                           AS vehiculos_fugados,
    ROUND(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (), 2)                     AS participacion_flota_pct,
    ROUND(
        100.0 * SUM(CASE WHEN dv.situacion_vehiculo = 'FUGADO' THEN 1 ELSE 0 END) / COUNT(*),
        2
    )                                                                      AS tasa_fuga_pct
FROM fact_vehiculos fv
JOIN dim_tiempo t
  ON fv.fecha_key = t.fecha_key
JOIN dim_vehiculo dv
  ON fv.vehiculo_key = dv.vehiculo_key
WHERE NOT t.es_preliminar
GROUP BY
    dv.categoria_vehiculo,
    dv.tipo_vehiculo
ORDER BY
    vehiculos_involucrados DESC,
    dv.categoria_vehiculo ASC,
    dv.tipo_vehiculo ASC;


-- @name: 12_victimas_perfil_demografico
-- @operation: Perfil Demográfico de Víctimas (fact_personas + dim_persona_perfil)
-- @description: Analiza la distribución de personas involucradas en siniestros
--               fatales (2021-2024) por rol (usuario vulnerable), sexo, grupo
--               etario y gravedad, preservando la conciliación exacta de fallecidos.
-- @tables: fact_personas, dim_tiempo, dim_persona_perfil
SELECT
    pp.tipo_persona,
    pp.sexo,
    pp.grupo_etario,
    pp.gravedad,
    COUNT(*)::BIGINT                                                       AS personas,
    SUM(fp.es_fallecido)::BIGINT                                           AS fallecidos,
    SUM(fp.es_lesionado)::BIGINT                                           AS lesionados,
    ROUND(AVG(fp.edad), 1)                                                 AS edad_promedio,
    ROUND(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (), 2)                     AS participacion_personas_pct,
    ROUND(
        100.0 * SUM(fp.es_fallecido)
        / NULLIF(SUM(SUM(fp.es_fallecido)) OVER (), 0),
        2
    )                                                                      AS participacion_fallecidos_pct
FROM fact_personas fp
JOIN dim_tiempo t
  ON fp.fecha_key = t.fecha_key
JOIN dim_persona_perfil pp
  ON fp.persona_perfil_key = pp.persona_perfil_key
WHERE NOT t.es_preliminar
GROUP BY
    pp.tipo_persona,
    pp.sexo,
    pp.grupo_etario,
    pp.gravedad
ORDER BY
    fallecidos DESC,
    personas DESC,
    pp.tipo_persona ASC;
