# Diccionario de Datos — Almacén OLAP VíaSegura

> **Alcance:** Especificación columna por columna de las **11 tablas Parquet (compresión ZSTD)** publicadas en `data/warehouse/parquet/` y `web/public/data/` (**86 columnas** totales, **703.38 KB**).  
> **Verificación:** Todos los tipos DuckDB, rangos, cardinalidades, conteos de nulos y dominios fueron perfilados directamente sobre los archivos Parquet reales mediante DuckDB `2.0.1` y conciliados contra `data/warehouse/metadata.json` y `etl/pipeline.py`.

---

## 1. Catálogo Resumen de Tablas Parquet

| # | Tabla | Tipo Kimball | Filas | Columnas | Tamaño Parquet (ZSTD) | Llave Primaria (PK) | Nulos en PK |
| :-: | :--- | :--- | ---: | ---: | ---: | :--- | :-: |
| 1 | `dim_tiempo` | Dimensión Conformada | 1,825 | 12 | 11.38 KB | `fecha_key` | 0 |
| 2 | `dim_hora` | Dimensión Conformada | 25 | 5 | 1.33 KB | `hora_key` | 0 |
| 3 | `dim_territorio` | Dimensión Conformada | 1,151 | 6 | 12.16 KB | `territorio_key` | 0 |
| 4 | `dim_tipo_siniestro` | Dimensión Conformada | 11 | 3 | 0.75 KB | `tipo_siniestro_key` | 0 |
| 5 | `dim_via` | Dimensión Conformada | 243 | 6 | 2.45 KB | `via_key` | 0 |
| 6 | `dim_causa` | Dimensión Conformada | 43 | 3 | 1.59 KB | `causa_key` | 0 |
| 7 | `dim_vehiculo` | Dimensión Conformada | 213 | 5 | 2.50 KB | `vehiculo_key` | 0 |
| 8 | `dim_persona_perfil` | Dimensión Conformada | 361 | 6 | 2.98 KB | `persona_perfil_key` | 0 |
| 9 | `fact_siniestros` | Tabla de Hechos (Cabecera) | 9,106 | 17 | 230.62 KB | `codigo_siniestro` | 0 |
| 10 | `fact_vehiculos` | Tabla de Hechos (Flota) | 12,667 | 10 | 143.27 KB | `codigo_vehiculo` | 0 |
| 11 | `fact_personas` | Tabla de Hechos (Personas) | 25,412 | 13 | 294.36 KB | `codigo_persona` | 0 |
| — | **TOTAL** | **8 Dimensiones + 3 Hechos** | **51,057** | **86** | **703.38 KB** | — | **0** |

---

## 2. Dimensiones Conformadas

### 2.1. `dim_tiempo` (1,825 filas | 12 columnas | 11.38 KB)
Calendario diario contiguo generado desde la fecha mínima (`2021-01-01`) hasta la fecha máxima observada (`2025-12-30`).

| Columna | Tipo DuckDB | Rol | Descripción | Dominio / Rango Observado (Distintos / Nulos) | Regla de Limpieza / Generación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `fecha_key` | `INTEGER` | PK | Llave subrogada inteligente en formato `YYYYMMDD`. | `20210101` .. `20251230` (`1,825` / `0`) | Derivada de `FECHA SINIESTRO` (`%d/%m/%Y`) vía `strftime("%Y%m%d")`. |
| `fecha` | `DATE` | Atributo | Fecha calendario ISO-8601. | `2021-01-01` .. `2025-12-30` (`1,825` / `0`) | Generación contigua `pd.date_range(min_dt, max_dt, freq="D")`. |
| `anio` | `INTEGER` | Jerarquía L1 | Año calendario. | `{2021, 2022, 2023, 2024, 2025}` (`5` / `0`) | Extraído de `fecha.year`. |
| `trimestre` | `INTEGER` | Jerarquía L2 | Número de trimestre del año. | `{1, 2, 3, 4}` (`4` / `0`) | `(mes - 1) // 3 + 1`. |
| `trimestre_label` | `VARCHAR` | Jerarquía L2 | Etiqueta legible de trimestre. | `{'T1', 'T2', 'T3', 'T4'}` (`4` / `0`) | Formato `f"T{trimestre}"`. |
| `mes` | `INTEGER` | Jerarquía L3 | Número ordinal del mes. | `1` .. `12` (`12` / `0`) | Extraído de `fecha.month`. |
| `mes_nombre` | `VARCHAR` | Jerarquía L3 | Nombre completo del mes en español. | `'Enero'` .. `'Diciembre'` (`12` / `0`) | Diccionario canónico `MESES_ES`. |
| `mes_corto` | `VARCHAR` | Atributo | Abreviatura de 3 letras del mes. | `'Ene'`, `'Feb'`, ..., `'Dic'` (`12` / `0`) | Diccionario canónico `MESES_ES`. |
| `dia_semana_num` | `INTEGER` | Ordenamiento | Día de la semana ISO (`1=Lunes` .. `7=Domingo`). | `1` .. `7` (`7` / `0`) | `dt.dayofweek + 1`. |
| `dia_semana` | `VARCHAR` | Atributo | Nombre del día de la semana en español. | `{'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'}` (`7` / `0`) | Diccionario canónico `DIAS_SEMANA_ES`. |
| `es_fin_de_semana` | `BOOLEAN` | Bandera | Indica si el día corresponde a sábado o domingo. | `{false, true}` (`2` / `0`) | `dia_semana_num >= 6`. |
| `es_preliminar` | `BOOLEAN` | Bandera | Marca el año 2025 como preliminar para aislar el alcance consolidado 2021–2024. | `{false, true}` (`2` / `0`) | `anio >= 2025`. |

---

### 2.2. `dim_hora` (25 filas | 5 columnas | 1.33 KB)
Dimensión estática de horas del día (`0..23`) más miembro centinela (`-1`) para registros sin hora parseable.

| Columna | Tipo DuckDB | Rol | Descripción | Dominio / Rango Observado (Distintos / Nulos) | Regla de Limpieza / Generación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `hora_key` | `INTEGER` | PK | Hora entera de 0 a 23, o `-1` si no es válida/parseable. | `-1` .. `23` (`25` / `0`) | `parse_hour(HORA SINIESTRO)`; 0 hechos cayeron en `-1` en la carga actual. |
| `hora_label` | `VARCHAR` | Jerarquía L3 | Etiqueta horaria `HH:00` o `'Sin hora'`. | `'00:00'` .. `'23:00'`, `'Sin hora'` (`25` / `0`) | Formato `f"{h:02d}:00"` para `0..23`. |
| `franja_horaria` | `VARCHAR` | Jerarquía L2 | Bloque de 6 horas para análisis de concentración. | `{'00-05 Madrugada', '06-11 Mañana', '12-17 Tarde', '18-23 Noche', 'Sin hora'}` (`5` / `0`) | Partición fija: `0-5`, `6-11`, `12-17`, `18-23`, `-1`. |
| `periodo_dia` | `VARCHAR` | Jerarquía L1 | Clasificación diurna vs. nocturna. | `{'Diurno', 'Nocturno', 'Sin registro'}` (`3` / `0`) | `Diurno` (`06-17`), `Nocturno` (`00-05` y `18-23`), `Sin registro` (`-1`). |
| `orden_franja` | `INTEGER` | Ordenamiento | Secuencia cronológica de `franja_horaria`. | `{1, 2, 3, 4, 5}` (`5` / `0`) | `1=Madrugada`, `2=Mañana`, `3=Tarde`, `4=Noche`, `5=Sin hora`. |

---

### 2.3. `dim_territorio` (1,151 filas | 6 columnas | 12.16 KB)
Jerarquía geográfica del Perú homologada al 100% con los 25 departamentos del archivo `peru_departamentos.geojson`.

| Columna | Tipo DuckDB | Rol | Descripción | Dominio / Rango Observado (Distintos / Nulos) | Regla de Limpieza / Generación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `territorio_key` | `INTEGER` | PK | Llave subrogada secuencial determinista. | `1` .. `1,151` (`1,151` / `0`) | Generada tras `drop_duplicates()` y orden lexicográfico. |
| `macroregion` | `VARCHAR` | Jerarquía L1 | Macroregión de planificación vial del Perú. | `{'Centro', 'Lima y Callao', 'Norte', 'Oriente', 'Sur'}` (`5` / `0`) | Mapeo determinista `DEPARTAMENTO_MAP` (Lima y Callao: 2 dptos; Norte: 6; Centro: 6; Sur: 6; Oriente: 5). |
| `departamento` | `VARCHAR` | Jerarquía L2 | Nombre legible del departamento con tildes oficiales. | `'Amazonas'` .. `'Áncash'` (`25` / `0`) | Homologado vía `normalize_departamento()` (alias como `'LIMA METROPOLITANA'` -> `'Lima'`). |
| `departamento_geo` | `VARCHAR` | Llave GeoJSON | Clave en mayúsculas sin tildes para cruce exacto con `NOMBDEP`. | `'AMAZONAS'` .. `'UCAYALI'` (`25` / `0`) | `strip_accents().upper()` + validación estricta 25/25 contra `peru_departamentos.geojson`. |
| `provincia` | `VARCHAR` | Jerarquía L3 | Provincia del siniestro. | `'ABANCAY'` .. `'ZARUMILLA'` (`182` / `0`) | `clean_str(PROVINCIA)`. |
| `distrito` | `VARCHAR` | Jerarquía L4 | Distrito del siniestro. | `'ABANCAY'` .. `'ÑAHUIMPUQUIO'` (`1,086` nombres distintos en `1,151` tuplas / `0`) | `clean_str(DISTRITO)`. |

---

### 2.4. `dim_tipo_siniestro` (11 filas | 3 columnas | 0.75 KB)
Clasificación tipológica del evento vial según nomenclatura ONSV y su agrupación analítica.

| Columna | Tipo DuckDB | Rol | Descripción | Dominio / Rango Observado (Distintos / Nulos) | Regla de Limpieza / Generación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `tipo_siniestro_key` | `INTEGER` | PK | Llave subrogada secuencial. | `1` .. `11` (`11` / `0`) | Secuencia determinista sobre pares únicos ordenados. |
| `clase_siniestro` | `VARCHAR` | Jerarquía L2 | Clase detallada reportada por UPIAT-PNP / ONSV. | `{'ATROPELLO', 'ATROPELLO FUGA', 'CAÍDA DE PASAJERO', 'CHOQUE', 'CHOQUE CON OBJETO FIJO', 'CHOQUE FUGA', 'DESPISTE', 'ESPECIAL', 'FERROVIARIO', 'INCENDIO', 'VOLCADURA'}` (`11` / `0`) | `clean_str(CLASE SINIESTRO)`. |
| `grupo_siniestro` | `VARCHAR` | Jerarquía L1 | Macro-categoría analítica del siniestro. | `{'Atropello', 'Choque', 'Despiste y Volcadura', 'Otros'}` (`4` / `0`) | `classify_crash_group()`: agrupa variantes de atropello, choque, despiste/volcadura y otros. |

---

### 2.5. `dim_via` (243 filas | 6 columnas | 2.45 KB)
Entorno vial, red de infraestructura y condiciones ambientales del lugar del siniestro.

| Columna | Tipo DuckDB | Rol | Descripción | Dominio / Rango Observado (Distintos / Nulos) | Regla de Limpieza / Generación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `via_key` | `INTEGER` | PK | Llave subrogada secuencial. | `1` .. `243` (`243` / `0`) | Combinaciones únicas de los 5 atributos viales. |
| `zona` | `VARCHAR` | Jerarquía L1 | Ámbito territorial del entorno vial. | `{'URBANA', 'RURAL', 'NO REGISTRA'}` (`3` / `0`) | `clean_str(ZONA)`. |
| `tipo_via` | `VARCHAR` | Jerarquía L3 | Tipología física de la vía. | `{'ALAMEDA', 'AUTOPISTA', 'AVENIDA', 'CALLE', 'CARRETERA', 'FERREO', 'JIRÓN', 'OTRO', 'PASAJE', 'PLAYA', 'PUENTE', 'SIN CLASIFICAR', 'VIA EXPRESA'}` (`13` / `0`) | `clean_str(TIPO DE VÍA)`. |
| `red_vial` | `VARCHAR` | Jerarquía L2 | Jerarquía administrativa de la red vial. | `{'DEPARTAMENTAL', 'NACIONAL', 'PROVINCIAL', 'SIN CLASIFICAR', 'URBANO'}` (`5` / `0`) | `clean_str(RED VIAL)`. |
| `condicion_climatica` | `VARCHAR` | Atributo | Condición atmosférica al momento del evento. | `{'DESPEJADO', 'GRANIZADO', 'LLUVIOSO', 'NEVADO', 'NIEBLA', 'NO REGISTRA', 'NUBLADO', 'SOLEADO', 'VENTARRÓN'}` (`9` / `0`) | `clean_str(CONDICIÓN CLIMÁTICA)`. |
| `superficie_calzada` | `VARCHAR` | Atributo | Tipo de recubrimiento de la superficie de rodadura. | `{'ADOQUINADO', 'AFIRMADO', 'ASFALTADA', 'CASCAJO/RIPIO', 'CONCRETO', 'EMPEDRADO', 'NO REGISTRA', 'TROCHA'}` (`8` / `0`) | `clean_str(SUPERFICIE DE CALZADA)`. |

---

### 2.6. `dim_causa` (43 filas | 3 columnas | 1.59 KB)
Factores contributivos y causas específicas atribuidas al siniestro.

| Columna | Tipo DuckDB | Rol | Descripción | Dominio / Rango Observado (Distintos / Nulos) | Regla de Limpieza / Generación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `causa_key` | `INTEGER` | PK | Llave subrogada secuencial. | `1` .. `43` (`43` / `0`) | Combinaciones únicas `(factor_principal, causa_especifica)`. |
| `factor_principal` | `VARCHAR` | Jerarquía L1 | Factor macro de causalidad. | `{'EN PROCESO DE INVESTIGACIÓN', 'IMPERICIA DEL CONDUCTOR', 'IMPRUDENCIA DEL CONDUCTOR', 'IMPRUDENCIA DEL PASAJERO/OCUPANTE', 'IMPRUDENCIA DEL PEATÓN', 'INFRAESTRUCTURA Y ENTORNO VIAL', 'NEGLIGENCIA DEL CONDUCTOR'}` (`7` / `0`) | `clean_str(CAUSA FACTOR PRINCIPAL)`. **Hallazgo:** `EN PROCESO DE INVESTIGACIÓN` concentra el `48.71%` de fallecidos 2021–2024. |
| `causa_especifica` | `VARCHAR` | Jerarquía L2 | Causa específica detallada dentro del factor principal. | `39` valores distintos (`'ABANDONO DE OBJETOS EN LA VÍA'` .. `'VEHÍCULO MAL ESTACIONADO'`, incl. `'EXCESO DE VELOCIDAD'`, `'DESACATO DE SEÑAL DE TRÁNSITO'`) / `0` nulos | `clean_str(CAUSA ESPECÍFICA)`. |

---

### 2.7. `dim_vehiculo` (213 filas | 5 columnas | 2.50 KB)
Características tipológicas, situación legal/identificación y modalidad de transporte del parque involucrado.

| Columna | Tipo DuckDB | Rol | Descripción | Dominio / Rango Observado (Distintos / Nulos) | Regla de Limpieza / Generación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `vehiculo_key` | `INTEGER` | PK | Llave subrogada secuencial. | `1` .. `213` (`213` / `0`) | Combinaciones únicas de los 4 atributos vehiculares. |
| `categoria_vehiculo` | `VARCHAR` | Jerarquía L1 | Categoría analítica consolidada de flota. | `{'Automóvil y Camioneta', 'Bicicleta y Menores', 'Bus y Transporte Público', 'Camión y Carga Pesada', 'Motocicleta y Trimoto', 'No Identificado / Otro'}` (`6` / `0`) | `classify_vehicle(tipo_vehiculo)` mediante mapa canónico `VEHICULO_CATEGORIA_MAP`. |
| `tipo_vehiculo` | `VARCHAR` | Jerarquía L2 | Tipo vehicular original reportado en `vehiculos.xlsx`. | `23` tipos (`AUTOMÓVIL`, `BICICLETA`, `BICIMOTO`, `CAMIONETA PANEL`, `CAMIONETA PICK UP`, `CAMIONETA RURAL`, `CAMIÓN`, `MINIBUS`, `MOTOCICLETA`, `MOTOCICLETA ELECTRICA`, `OTRO`, `REMOLCADOR`, `REMOLCADOR-SEMIREMOLQUE`, `REMOLQUE`, `SCOOTER`, `SEMIREMOLQUE`, `STATION WAGON`, `TRICICLO MOTORIZADO`, `TRICICLO NO MOTORIZADO`, `TRIMOTO CARGA`, `TRIMOTO PASAJERO`, `VEHICULO NO IDENTIFICADO`, `ÓMNIBUS`) / `0` nulos | `clean_str(VEHÍCULO)`. |
| `situacion_vehiculo` | `VARCHAR` | Atributo | Estado de identificación/presencia del vehículo tras el hecho. | `{'ESTACIONADO', 'FUGADO', 'IDENTIFICADO'}` (`3` / `0`) | `clean_str(SITUACIÓN VEHÍCULO)`. |
| `modalidad_transporte` | `VARCHAR` | Atributo | Modalidad de servicio u operación del vehículo. | `18` valores (`AMBULANCIA`, `AUTO COLECTIVO`, `CARGA`, `ESCOLAR`, `MATERIALES PELIGROSOS`, `NO CORRESPONDE`, `NO REGISTRA`, `OTRO`, `PARTICULAR`, `PUBLICO URBANO`, `REGULAR(INTERPROVINCIAL)`, `SERENAZGO`, `SERVICIO ESPECIAL DE PASAJEROS`, `TAXI`, `TRABAJADORES`, `TURISTICO`, `VEHICULO OFICIAL`, `VEHICULO POLICIAL`) / `0` nulos | `clean_str(MODALIDAD DE TRANSPORTE)`. |

---

### 2.8. `dim_persona_perfil` (361 filas | 6 columnas | 2.98 KB)
Perfil demográfico, vulnerabilidad vial, desenlace clínico y condición de licencia de las personas involucradas.

| Columna | Tipo DuckDB | Rol | Descripción | Dominio / Rango Observado (Distintos / Nulos) | Regla de Limpieza / Generación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `persona_perfil_key` | `INTEGER` | PK | Llave subrogada secuencial. | `1` .. `361` (`361` / `0`) | Combinaciones únicas de los 5 atributos de perfil. |
| `tipo_persona` | `VARCHAR` | Atributo | Rol vial de la persona en el siniestro. | `{'CONDUCTOR', 'CONDUCTOR FUGADO', 'OCUPANTE', 'PASAJERO', 'PEATÓN', 'SIN CONDUCTOR'}` (`6` / `0`) | `clean_str(TIPO PERSONA)`. |
| `gravedad` | `VARCHAR` | Atributo | Desenlace físico registrado para la persona. | `{'FALLECIDO', 'ILESO', 'LESIONADO', 'NO SE CONOCE'}` (`4` / `0`) | `clean_str(GRAVEDAD)`. Conteos totales 2021–2025: `10,859` fallecidos, `7,830` lesionados, `5,284` ilesos, `1,439` no se conoce. |
| `sexo` | `VARCHAR` | Atributo | Sexo biológico registrado. | `{'FEMENINO', 'MASCULINO', 'NO INDICA', 'NO REGISTRA'}` (`4` / `0`) | `clean_str(SEXO)`. |
| `grupo_etario` | `VARCHAR` | Atributo | Tramo de edad estandarizado para análisis demográfico. | `{'0-17 Menores', '18-29 Jóvenes', '30-44 Adultos', '45-59 Adultos Medios', '60+ Adultos Mayores', 'Sin registro'}` (`6` / `0`) | `parse_age_and_group(EDAD)`: edades fuera de `[0..120]` o texto no numérico -> `'Sin registro'`. |
| `estado_licencia` | `VARCHAR` | Atributo | Estado administrativo de la licencia de conducir. | `19` valores (`ANULADA / CONDUCTOR INHABILITADO`, `CANCELADA`, `CANCELADA / CONDUCTOR INHABILITADO`, `CANCELADA / INHABILITADA`, `CONDUCTOR INHABILITADO`, `FUGADO`, `INHABILITADO`, `LICENCIA CLASE A`, `NO CONDUCTOR`, `NO CORRESPONDE`, `NO ESPECIFICA`, `NO REGISTRA`, `OBSERVADA`, `RETENIDA`, `SIN DNI IDENTIFICADO`, `SIN LICENCIA`, `SUSPENDIDA`, `VENCIDA`, `VIGENTE`) / `0` nulos | `clean_str(ESTADO LICENCIA)`. |

---

## 3. Tablas de Hechos

### 3.1. `fact_siniestros` (9,106 filas | 17 columnas | 230.62 KB)
Grano: **1 fila por siniestro fatal** (`8,428` en 2021–2024; `678` en 2025 preliminar).

| Columna | Tipo DuckDB | Rol | Descripción | Dominio / Rango Observado (Distintos / Nulos) | Regla de Limpieza / Derivación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `codigo_siniestro` | `VARCHAR` | PK | Código único ONSV del siniestro fatal. | `'A-2021-01-108'` .. `'A-2025-12-93'` (`9,106` / `0`) | `clean_str(CÓDIGO SINIESTRO)`. `0` duplicados detectados en fuente. |
| `fecha_key` | `INTEGER` | FK -> `dim_tiempo` | Fecha de ocurrencia del siniestro. | `20210101` .. `20251230` (`1,727` días con eventos / `0` nulos) | Integridad referencial 100% (0 huérfanos). |
| `hora_key` | `INTEGER` | FK -> `dim_hora` | Hora entera de ocurrencia (`0..23`). | `0` .. `23` (`24` / `0`) | `parse_hour()`. 0 registros cayeron en `-1`. |
| `territorio_key` | `INTEGER` | FK -> `dim_territorio` | Ubicación geográfica normalizada. | `1` .. `1,151` (`1,151` / `0`) | Integridad referencial 100%. |
| `tipo_siniestro_key` | `INTEGER` | FK -> `dim_tipo_siniestro` | Clase y grupo del siniestro. | `1` .. `11` (`11` / `0`) | Integridad referencial 100%. |
| `via_key` | `INTEGER` | FK -> `dim_via` | Perfil de vía, zona, clima y calzada. | `1` .. `243` (`243` / `0`) | Integridad referencial 100%. |
| `causa_key` | `INTEGER` | FK -> `dim_causa` | Factor principal y causa específica. | `1` .. `43` (`43` / `0`) | Integridad referencial 100%. |
| `vehiculo_principal_key` | `INTEGER` | FK -> `dim_vehiculo` | Llave 1:1 del vehículo principal del siniestro (evita fan-trap). | `1` .. `213` (`181` usados / `0` nulos) | Seleccionado determinísticamente por menor sufijo numérico (`-1`, `-2`, ...) de `codigo_vehiculo`. |
| `fallecidos` | `INTEGER` | Medida Aditiva | Cantidad de fallecidos en el siniestro. | `1` .. `33` (`21` valores; total `10,859`; 2021–2024: `10,070` / `0` nulos) | `to_numeric().fillna(0).astype(int)`; validado `>= 0`. |
| `lesionados` | `INTEGER` | Medida Aditiva | Cantidad de lesionados en el siniestro. | `0` .. `71` (`41` valores; total `7,837`; 2021–2024: `7,256` / `0` nulos) | `to_numeric().fillna(0).astype(int)`; validado `>= 0`. |
| `vehiculos_involucrados` | `INTEGER` | Medida Aditiva | Conteo exacto de vehículos asociados en `fact_vehiculos`. | `{1, 2, 3, 4, 5}` (total `12,667`; 2021–2024: `11,743` / `0` nulos) | Agregado `COUNT(codigo_vehiculo)` desde `fact_vehiculos` durante ETL. |
| `vehiculos_danados` | `INTEGER` | Medida Aditiva | Cantidad de vehículos reportados como dañados en cabecera ONSV. | `{0, 1, 2, 3, 4, 5, 6, 8, 15}` (total `8,003`; 2021–2024: `7,517` / `0` nulos) | `2,813` nulos originales imputados a `0` (auditado en `metadata.json`). |
| `personas_involucradas` | `INTEGER` | Medida Aditiva | Conteo exacto de personas asociadas en `fact_personas`. | `1` .. `74` (total `25,412`; 2021–2024: `23,502` / `0` nulos) | Agregado `COUNT(codigo_persona)` desde `fact_personas` durante ETL. |
| `lat` | `DOUBLE` | Geoespacial | Latitud WGS84 validada dentro del territorio peruano. | `-18.305434` .. `-3.482889` (`9,101` distintos / `0` nulos) | `parse_coordinate()` (coma decimal y símbolo `°` limpiado en 1 registro) + filtro `[-18.5, 0.2]`. |
| `lon` | `DOUBLE` | Geoespacial | Longitud WGS84 validada dentro del territorio peruano. | `-81.288901` .. `-68.953099` (`9,095` distintos / `0` nulos) | `parse_coordinate()` + filtro `[-81.6, -68.4]`. |
| `coord_valida` | `BOOLEAN` | Bandera Calidad | Indica si `(lat, lon)` cayó dentro del *bounding box* de Perú. | `{true}` (`100.0%` válidas: `9,106 / 9,106` / `0` nulos) | Evaluada en ETL; si fuera `false`, `lat` y `lon` se nulifican. |
| `es_preliminar` | `BOOLEAN` | Bandera Alcance | Indica si el evento pertenece al año preliminar 2025. | `{false, true}` (`8,428` false; `678` true / `0` nulos) | `anio >= 2025`. |

---

### 3.2. `fact_vehiculos` (12,667 filas | 10 columnas | 143.27 KB)
Grano: **1 fila por vehículo involucrado en un siniestro fatal** (`11,743` en 2021–2024; `924` en 2025 preliminar).

| Columna | Tipo DuckDB | Rol | Descripción | Dominio / Rango Observado (Distintos / Nulos) | Regla de Limpieza / Derivación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `codigo_vehiculo` | `VARCHAR` | PK | Código único ONSV del vehículo involucrado. | `'V-2021-01-108-1'` .. `'V-2025-12-93-1'` (`12,667` / `0`) | `clean_str(CÓDIGO VEHICULO)`. `0` duplicados detectados. |
| `codigo_siniestro` | `VARCHAR` | FK -> `fact_siniestros` / Degenerada | Código del siniestro padre para `COUNT(DISTINCT)` y trazabilidad. | `9,106` siniestros distintos (`1` a `5` vehículos/siniestro / `0` nulos) | Integridad referencial 100% (0 vehículos huérfanos). |
| `fecha_key` | `INTEGER` | FK -> `dim_tiempo` | Llave conformada de fecha heredada del siniestro. | `20210101` .. `20251230` (`1,727` / `0`) | Propagada desde `fact_siniestros` para filtrado sin *fan-trap*. |
| `hora_key` | `INTEGER` | FK -> `dim_hora` | Llave conformada de hora heredada del siniestro. | `0` .. `23` (`24` / `0`) | Propagada desde `fact_siniestros`. |
| `territorio_key` | `INTEGER` | FK -> `dim_territorio` | Llave conformada de territorio heredada del siniestro. | `1` .. `1,151` (`1,151` / `0`) | Propagada desde `fact_siniestros`. |
| `tipo_siniestro_key` | `INTEGER` | FK -> `dim_tipo_siniestro` | Llave conformada de clase/grupo de siniestro. | `1` .. `11` (`11` / `0`) | Propagada desde `fact_siniestros`. |
| `via_key` | `INTEGER` | FK -> `dim_via` | Llave conformada de entorno vial. | `1` .. `243` (`243` / `0`) | Propagada desde `fact_siniestros`. |
| `causa_key` | `INTEGER` | FK -> `dim_causa` | Llave conformada de causa. | `1` .. `43` (`43` / `0`) | Propagada desde `fact_siniestros`. |
| `vehiculo_key` | `INTEGER` | FK -> `dim_vehiculo` | Llave al perfil tipológico y modalidad del vehículo. | `1` .. `213` (`213` / `0`) | Resolución `many_to_one` sobre `dim_vehiculo`. |
| `es_preliminar` | `BOOLEAN` | Bandera Alcance | Indica pertenencia al año preliminar 2025. | `{false, true}` (`11,743` false; `924` true / `0` nulos) | Propagada desde `fact_siniestros`. |

---

### 3.3. `fact_personas` (25,412 filas | 13 columnas | 294.36 KB)
Grano: **1 fila por persona involucrada en un siniestro fatal** (`23,502` en 2021–2024; `1,910` en 2025 preliminar).

| Columna | Tipo DuckDB | Rol | Descripción | Dominio / Rango Observado (Distintos / Nulos) | Regla de Limpieza / Derivación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `codigo_persona` | `VARCHAR` | PK | Código único de persona (desambiguado determinísticamente ante duplicado fuente). | `'P-2021-01-108-1-1'` .. `'p-2021-10-93-2-6'` (`25,412` / `0`) | `clean_str(CÓDIGO PERSONA)`. **Auditoría:** 1 clave duplicada (`P-2023-04-103-1-2`) desambiguada a `P-2023-04-103-1-2#2` preservando ambos fallecidos del siniestro `A-2023-04-103`. |
| `codigo_siniestro` | `VARCHAR` | FK -> `fact_siniestros` / Degenerada | Código del siniestro padre. | `9,106` siniestros distintos (`0` nulos) | Integridad referencial 100% (0 personas huérfanas). |
| `codigo_vehiculo` | `VARCHAR` | FK -> `fact_vehiculos` / Degenerada | Código del vehículo asociado a la persona (o vehículo que impactó al peatón). | `12,631` vehículos distintos (`0` nulos; `36` vehículos en `fact_vehiculos` sin ficha personal nominal) | Integridad referencial 100% contra `fact_vehiculos`. |
| `fecha_key` | `INTEGER` | FK -> `dim_tiempo` | Llave conformada de fecha heredada del siniestro. | `20210101` .. `20251230` (`1,727` / `0`) | Propagada desde `fact_siniestros`. |
| `hora_key` | `INTEGER` | FK -> `dim_hora` | Llave conformada de hora heredada del siniestro. | `0` .. `23` (`24` / `0`) | Propagada desde `fact_siniestros`. |
| `territorio_key` | `INTEGER` | FK -> `dim_territorio` | Llave conformada de territorio heredada del siniestro. | `1` .. `1,151` (`1,151` / `0`) | Propagada desde `fact_siniestros`. |
| `tipo_siniestro_key` | `INTEGER` | FK -> `dim_tipo_siniestro` | Llave conformada de tipo de siniestro. | `1` .. `11` (`11` / `0`) | Propagada desde `fact_siniestros`. |
| `vehiculo_key` | `INTEGER` | FK -> `dim_vehiculo` | Llave conformada al perfil del vehículo asociado. | `1` .. `213` (`210` usados / `0` nulos) | Propagada desde `fact_vehiculos`. |
| `persona_perfil_key` | `INTEGER` | FK -> `dim_persona_perfil` | Llave al perfil demográfico, gravedad y licencia. | `1` .. `361` (`361` / `0`) | Resolución `many_to_one` sobre `dim_persona_perfil`. |
| `edad` | `INTEGER` | Medida No Aditiva | Edad en años cumplidos (`0..120`) o `NULL` cuando no consta. | `0` .. `100` (`100` valores; **`2,681` nulos** = `10.55%` total; `2,539` nulos en 2021–2024) | `parse_age_and_group(EDAD)`; textos como `'NO INDICA'` o valores fuera de `[0..120]` pasan a `NULL`. |
| `es_fallecido` | `INTEGER` | Medida Aditiva (0/1) | Indicador binario de fatalidad (`1` si `gravedad = 'FALLECIDO'`). | `{0, 1}` (suma total `10,859`; 2021–2024: `10,070` / `0` nulos) | Conciliación **exacta (diferencia = 0)** contra `SUM(fact_siniestros.fallecidos)`. |
| `es_lesionado` | `INTEGER` | Medida Aditiva (0/1) | Indicador binario de lesión (`1` si `gravedad = 'LESIONADO'`). | `{0, 1}` (suma total `7,830`; 2021–2024: `7,249` / `0` nulos) | Exclusivo con `es_fallecido` (`es_fallecido + es_lesionado <= 1`). |
| `es_preliminar` | `BOOLEAN` | Bandera Alcance | Indica pertenencia al año preliminar 2025. | `{false, true}` (`23,502` false; `1,910` true / `0` nulos) | Propagada desde `fact_siniestros`. |

---

## 4. Registro Consolidado de Hallazgos de Auditoría de Calidad

| Dimensión de Calidad | Indicador Auditado | Valor Observado | Tratamiento en ETL / Regla de Uso |
| :--- | :--- | :--- | :--- |
| **Unicidad de PK** | Duplicados en `siniestros` / `vehiculos` / `personas` | `0` / `0` / `1` | Desambiguación determinista `P-2023-04-103-1-2#2` preservando ambos fallecidos del siniestro `A-2023-04-103`. |
| **Integridad Referencial** | Llaves huérfanas en 23 relaciones FK-PK | `0` (`100.00%` integridad) | Verificado automáticamente en `test_etl_and_olap.py`. |
| **Conciliación de Fallecidos** | `SUM(fact_siniestros.fallecidos)` vs `SUM(fact_personas.es_fallecido)` | `10,859` vs `10,859` (diff = `0`) | Conciliación exacta tanto en total (2021–2025) como en cada año individual (2021–2024 = `10,070`). |
| **Conciliación de Lesionados** | `SUM(fact_siniestros.lesionados)` vs `SUM(fact_personas.es_lesionado)` | `7,837` vs `7,830` (diff = `7`) | Brecha original de fuente ONSV en 7 siniestros (2022 y 2024) documentada en `metadata.json` sin fabricar registros sintéticos. |
| **Calidad Geoespacial** | Coordenadas válidas dentro de *bounding box* Perú | `9,106 / 9,106` (`100.00%`) | 1 coordenada normalizada eliminando el símbolo `°`. |
| **Imputación Numérica** | Nulos en `CANTIDAD DE VEHICULOS DAÑADOS` | `2,813` filas (`30.89%`) | Imputados a `0` en `vehiculos_danados`; para flota oficial usar `vehiculos_involucrados` o `fact_vehiculos`. |
| **Completitud Demográfica** | Nulos en `fact_personas.edad` | `2,681` filas (`10.55%`) | Conservados como `NULL` en `edad` (para no sesgar promedios) y mapeados a `'Sin registro'` en `dim_persona_perfil.grupo_etario`. |
| **Completitud Geográfica** | Match `dim_territorio.departamento_geo` vs GeoJSON | `25 / 25` (`100.00%`) | Validación estricta contra `peru_departamentos.geojson` (SHA-256 verificado). |
