# Guion de Video Demostrativo — VíaSegura (Duración exacta: 5:00 minutos)

> **Propósito:** Presentación audiovisual para **YouTube / TikTok / Facebook** — *Actividad Grupal 02-U2: Online Analytical Processing (OLAP)*.  
> **Duración objetivo:** **5 minutos exactos (300 segundos)** — ritmo dinámico, demostración en vivo sin cortes innecesarios.  
> **URL en vivo a grabar:** `https://kiara1616.github.io/ViaSegura/`  
> **Repositorio a mostrar:** `https://github.com/Kiara1616/ViaSegura`

---

## Preparación previa a la grabación (Checklist 60 segundos)

- [ ] Abrir en el navegador (`1920×1080`, zoom `100%`) dos pestañas:
  1. `https://kiara1616.github.io/ViaSegura/` (verificando que el badge verde `DuckDB-WASM` esté activo y `2025` desactivado por defecto).
  2. `https://github.com/Kiara1616/ViaSegura` (pestaña **Actions** abierta en segundo plano o lista para clic).
- [ ] Tener abierto en VS Code `docs/ESQUEMA_ESTRELLA.md` (vista previa del diagrama Mermaid) y una terminal lista para ejecutar `pytest -q` (toma ~2 segundos).
- [ ] Verificar micrófono claro, sin notificaciones del sistema y resolución 1080p a 30/60 fps.

---

## Escaleta Cronometrada (0:00 — 5:00)

### Bloque 1 (`0:00 – 0:35` | 35 s) — Gancho, Problema Público y Propuesta

| Tiempo | Qué mostrar en pantalla (Acción UI / Código) | Narración sugerida (Locución) |
| :--- | :--- | :--- |
| `0:00 – 0:15` | Portada de **VíaSegura** en `https://kiara1616.github.io/ViaSegura/` destacando la barra de KPIs consolidados (`8,428` siniestros, `10,070` fallecidos, `7,256` lesionados, letalidad `1.1948`). | *"Entre 2021 y 2024, diez mil setenta personas murieron en siniestros fatales de tránsito en el Perú. Aunque el Observatorio Nacional de Seguridad Vial publica estos microdatos abiertos, vienen repartidos en tres archivos Excel de más de siete megabytes imposibles de cruzar con rigor analítico."* |
| `0:15 – 0:35` | Señalar con el cursor el badge verde **`DuckDB-WASM · XX ms`** en la esquina superior derecha y la URL pública `kiara1616.github.io/ViaSegura/`. | *"Por eso construimos **VíaSegura**: un Observatorio OLAP multidimensional en tiempo real que ejecuta consultas SQL analíticas directamente en tu navegador, en milisegundos, sin backend, sin servidores y sin pagar un solo dólar en AWS."* |

---

### Bloque 2 (`0:35 – 1:25` | 50 s) — Arquitectura Zero-Server OLAP y Modelado Kimball

| Tiempo | Qué mostrar en pantalla (Acción UI / Código) | Narración sugerida (Locución) |
| :--- | :--- | :--- |
| `0:35 – 0:55` | Mostrar el diagrama `flowchart LR` en `README.md` o `docs/ARQUITECTURA_OLAP.md` y resaltar el peso total: `7.14 MB` Excel → **`703.38 KB`** en 11 archivos Parquet ZSTD. | *"¿Por qué no usamos Redshift, Snowflake o Druid? Porque todo el almacén analítico del Perú comprimido en Apache Parquet con ZSTD pesa apenas **703 kilobytes** —diez veces menos que los Excel originales—. El navegador descarga menos de 850 kilobytes desde GitHub Pages y levanta **DuckDB-WASM** localmente."* |
| `0:55 – 1:25` | Cambiar a `docs/ESQUEMA_ESTRELLA.md` mostrando el diagrama ER de la constelación (3 hechos + 8 dimensiones) y la tabla de demostración del *fan-trap*. | *"Modelamos los datos bajo la metodología de **Ralph Kimball** como una constelación de **3 tablas de hechos** —siniestros, vehículos y personas— y **8 dimensiones conformadas**. Esto resuelve el temido **fan-trap**: un JOIN ingenuo entre siniestros y vehículos inflaría las muertes en **+40.19%**, inventando más de cuatro mil víctimas fantasma. Además, aislamos el año **2025** como preliminar para no sesgar la serie histórica."* |

---

### Bloque 3 (`1:25 – 2:30` | 65 s) — Demostración en Vivo: Slice, Dice, Drill-Down y Mapa Pareto

| Tiempo | Qué mostrar en pantalla (Acción UI / Código) | Narración sugerida (Locución) |
| :--- | :--- | :--- |
| `1:25 – 1:50` | En la pestaña **Resumen Ejecutivo**, hacer clic en la barra del año `2022` (pico de `2,970` fallecidos) para ejecutar **DRILL-DOWN** (`Año → Trimestre → Mes`) y señalar el **Mapa de Calor Día × Franja Horaria**. | *"Veamos las operaciones OLAP en vivo. En el Resumen Ejecutivo hacemos **Drill-Down temporal** de año a trimestre y mes con un solo clic. En el mapa de calor día por franja horaria salta un patrón clarísimo: el **52.23%** de las muertes ocurre de noche y **36.35%** en fin de semana, con el pico nacional los domingos de 18 a 23 horas."* |
| `1:50 – 2:10` | Usar la barra superior de filtros globales (**DICE**): seleccionar `Zona = RURAL` y observar cómo los KPIs y gráficos se recalculan al instante mostrando **`6,239` fallecidos (`61.96%`)** y letalidad **`1.3071`**. Luego limpiar el filtro. | *"Al aplicar un **Dice multidimensional** filtrando solo zona **RURAL**, DuckDB-WASM recalcula todo en menos de 20 milisegundos y revela que el ámbito rural concentra casi el **62%** de las muertes del país, con una letalidad de **1.31 fallecidos por siniestro**."* |
| `2:10 – 2:30` | Ir a la pestaña **Geografía**: mostrar el mapa coroplético de los 25 departamentos, hacer clic en `Lima` o `La Libertad` para **Drill-Down Territorial** (`Macroregión → Departamento → Provincia → Distrito`) y señalar la curva **Pareto 80/20**. | *"En la vista geográfica exploramos el **Drill-Down territorial** hasta provincia y distrito. La curva de **Pareto 80/20** demuestra que apenas **11 de los 25 departamentos** —encabezados por Lima, La Libertad, Puno, Cusco y Arequipa— concentran el **81.45%** de todas las fatalidades."* |

---

### Bloque 4 (`2:30 – 3:45` | 75 s) — Pivot/Roll-Up/Cube, Flota sin Fan-Trap y Consola SQL OLAP

| Tiempo | Qué mostrar en pantalla (Acción UI / Código) | Narración sugerida (Locución) |
| :--- | :--- | :--- |
| `2:30 – 2:55` | Cambiar a la pestaña **Tabla Dinámica OLAP**: mostrar una matriz **PIVOT** (`Macroregión × Año 2021–2024`) y alternar a `Zona × Grupo de Siniestro` (`CUBE` / `ROLLUP`) destacando la celda crítica `RURAL × Despiste y Volcadura` (`2,890` fallecidos, letalidad `1.4618`). | *"En la pestaña de **Tabla Dinámica OLAP**, el usuario rota dimensiones en vivo con **PIVOT**, **ROLL-UP** y **CUBE**. Al cruzar zona por tipo de siniestro aparece la intersección más mortal del Perú: **despiste y volcadura en zona rural**, con 2,890 fallecidos y una letalidad de 1.46."* |
| `2:55 – 3:20` | Cambiar a la pestaña **Flota y Víctimas**: señalar el ranking de `fact_vehiculos` (`MOTOCICLETA` #1 con `2,720` unidades / `23.16%`; `1,011` vehículos no identificados con `99.51%` de fuga) y el perfil de `fact_personas` (`PEATÓN` con **`94.67%`** de letalidad; `74.97%` varones). | *"En **Flota y Víctimas** consultamos directamente `fact_vehiculos` y `fact_personas` sin *fan-trap*. La **motocicleta** lidera la flota involucrada con **23.16%**, y casi todos los vehículos no identificados —**99.51%**— se dieron a la fuga. Del lado humano, **94.67%** de los peatones involucrados en estos siniestros fallece."* |
| `3:20 – 3:45` | Abrir la pestaña **Consola SQL OLAP**: elegir una consulta canónica precargada (por ejemplo `08_pivot_macroregion_anio` o `06_cube_zona_clase_anio`), hacer clic en **Ejecutar SQL** y señalar los milisegundos de ejecución y la tabla resultante exacta (`10,070` fallecidos). Activar brevemente el toggle `Incluir 2025 (preliminar)` mostrando el banner ámbar de advertencia. | *"Para usuarios técnicos, incluimos una **Consola SQL OLAP** completa sobre DuckDB-WASM con nuestras 12 consultas canónicas listas para ejecutar y editar. Y si activamos el modo **2025 preliminar**, el sistema muestra un aviso transparente explicando que es un corte parcial de 678 siniestros."* |

---

### Bloque 5 (`3:45 – 4:30` | 45 s) — QA Automatizado (78 Tests) y CI/CD en GitHub Actions

| Tiempo | Qué mostrar en pantalla (Acción UI / Código) | Narración sugerida (Locución) |
| :--- | :--- | :--- |
| `3:45 – 4:05` | Cambiar a la terminal en VS Code y ejecutar `pytest -q` mostrando **`78 passed`** en pantalla (mientras se ven los archivos `test_etl_and_olap.py` y `test_olap_queries.py`). | *"La calidad de los datos no se asume, se prueba. Nuestra suite automatizada ejecuta **78 pruebas en DuckDB** que verifican las 23 llaves foráneas con cero huérfanas, paridad SHA-256 de los Parquet, conciliación exacta de los 10,859 fallecidos y la prevención del fan-trap."* |
| `4:05 – 4:30` | Mostrar la pestaña **Actions** del repositorio `github.com/Kiara1616/ViaSegura` señalando los 3 workflows: `ci.yml`, `deploy.yml` (GitHub Pages) y `update-data.yml` (actualización semanal automática desde el ONSV). | *"Todo está automatizado con **GitHub Actions** sin tocar AWS: `ci.yml` valida las 78 pruebas y el build TypeScript en cada cambio; `deploy.yml` publica automáticamente en GitHub Pages; y `update-data.yml` descarga cada semana los nuevos Excel del ONSV y solo publica si pasan todas las validaciones."* |

---

### Bloque 6 (`4:30 – 5:00` | 30 s) — Límites de Interpretación, Cierre y Llamado a la Acción

| Tiempo | Qué mostrar en pantalla (Acción UI / Código) | Narración sugerida (Locución) |
| :--- | :--- | :--- |
| `4:30 – 4:48` | Volver a la portada de VíaSegura o la sección de transparencia metodológica del `README.md` (destacando el `48.71%` de causas en investigación y el universo exclusivo de siniestros fatales). | *"Como todo observatorio riguroso, documentamos con transparencia nuestros límites: el registro ONSV cubre solo siniestros fatales y el **48.71%** de las muertes aún figura en proceso de investigación, por lo que las causas específicas son cotas inferiores."* |
| `4:48 – 5:00` | Mostrar placa final o pantalla dividida con la URL en vivo (`https://kiara1616.github.io/ViaSegura/`) y el repositorio (`https://github.com/Kiara1616/ViaSegura`). | *"VíaSegura demuestra que el OLAP abierto, reproducible y de alto rendimiento está al alcance de cualquier equipo sin costo de servidor. Explora el observatorio y el código en los enlaces de la descripción. ¡Gracias!"* |

---

## Notas rápidas de producción (YouTube / TikTok / Facebook)

- **Título sugerido del video:** *VíaSegura: Observatorio OLAP de Siniestros Fatales en Perú con DuckDB-WASM (Sin AWS)*
- **Descripción sugerida:** Pegar los enlaces de `LINKS_TEMPLATE.txt` (app en vivo, repositorio GitHub y artículo técnico en Medium/Dev.to/Hashnode).
- **Subtítulos / Formato vertical (si se recorta para TikTok/Reels):** Los Bloques 1, 3 y 4 contienen el máximo impacto visual con el mapa coroplético, la curva Pareto 80/20 y la Consola SQL ejecutando en milisegundos.
