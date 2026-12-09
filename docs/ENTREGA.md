# Checklist de Entrega Académica — Actividad Grupal 02-U2 (OLAP)

> **Proyecto:** VíaSegura — Observatorio OLAP de Siniestros Fatales de Tránsito en Perú (`2021–2024` consolidado + `2025` preliminar)  
> **Repositorio público:** `https://github.com/Kiara1616/ViaSegura`  
> **Aplicación SaaS pública (Zero-Server, sin AWS):** `https://kiara1616.github.io/ViaSegura/`

---

## 1. Matriz de Cumplimiento de Entregables

| # | Requisito de la Actividad Grupal 02-U2 | Evidencia / Artefacto en el Repositorio | Estado |
| :-: | :--- | :--- | :---: |
| 1 | **Artículo técnico publicado** (Medium / Dev.to / Hashnode) explicando arquitectura OLAP, modelado Kimball, operaciones y hallazgos | Borrador editorial completo y listo para copiar/pegar en [`ARTICLE_DRAFT.md`](../ARTICLE_DRAFT.md) | ⏳ Publicar manualmente y pegar URL en [`LINKS_TEMPLATE.txt`](../LINKS_TEMPLATE.txt) |
| 2 | **Repositorio público en GitHub** con código fuente, ETL, SQL OLAP, pruebas y documentación completa | `https://github.com/Kiara1616/ViaSegura` · [`README.md`](../README.md) · [`LICENSE`](../LICENSE) | ✅ Listo (verificar visibilidad **Public**) |
| 3 | **Despliegue automatizado CI/CD** (GitHub Actions, sin AWS) | [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) · [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) · [`.github/workflows/update-data.yml`](../.github/workflows/update-data.yml) | ✅ Configurado (verificar *badges* en verde tras push) |
| 4 | **Aplicación analítica OLAP pública (SaaS)** accesible por navegador | `https://kiara1616.github.io/ViaSegura/` (GitHub Pages + DuckDB-WASM, `< 850 KB` de datos) | ✅ Listo (habilitar Pages → *GitHub Actions* en Settings) |
| 5 | **Arquitectura OLAP, Esquema Estrella/Constelación y Diccionario de Datos** | [`ARQUITECTURA_OLAP.md`](ARQUITECTURA_OLAP.md) · [`ESQUEMA_ESTRELLA.md`](ESQUEMA_ESTRELLA.md) · [`DICCIONARIO_DATOS.md`](DICCIONARIO_DATOS.md) · [`olap/queries.sql`](../olap/queries.sql) | ✅ Completo y conciliado con DuckDB |
| 6 | **Aseguramiento de calidad automatizado (QA)** | `pytest -v` ejecuta **78 pruebas** ([`tests/test_etl_and_olap.py`](../tests/test_etl_and_olap.py) y [`tests/test_olap_queries.py`](../tests/test_olap_queries.py)) | ✅ Verificado |
| 7 | **Video demostrativo ≤ 5 minutos** publicado en YouTube / TikTok / Facebook | Guion cronometrado exacto `5:00` en [`VIDEO_SCRIPT.md`](../VIDEO_SCRIPT.md) | ⏳ Grabar, subir y pegar URL en [`LINKS_TEMPLATE.txt`](../LINKS_TEMPLATE.txt) |
| 8 | **Difusión por Telegram del curso** | Enviar mensaje resumen con los 4 enlaces finales desde [`LINKS_TEMPLATE.txt`](../LINKS_TEMPLATE.txt) | ⏳ Enviar tras publicar artículo y video |
| 9 | **Empaquetado final ZIP** para aula virtual | Comprimir archivo de enlaces (`LINKS_TEMPLATE.txt` renombrado o completado) + PDF/capturas si solicita la rúbrica | ⏳ Generar al completar URLs pendientes |

---

## 2. Pasos Finales Antes de Entregar (Guía Rápida para el Equipo)

### Paso A — Verificar GitHub Pages y Workflows en verde
1. Ir a `https://github.com/Kiara1616/ViaSegura/settings/pages`.
2. En **Build and deployment → Source**, seleccionar **GitHub Actions**.
3. En la pestaña **Actions**, confirmar que `CI — OLAP Tests & Web Build` y `Deploy — GitHub Pages (Zero-Server OLAP)` terminaron en verde (✅).
4. Abrir `https://kiara1616.github.io/ViaSegura/` en una ventana de incógnito y verificar:
   - Badge `DuckDB-WASM` verde activo.
   - KPIs consolidados `2021–2024`: **8,428** siniestros, **10,070** fallecidos, **7,256** lesionados, letalidad **1.1948**.
   - Mapa coroplético de los 25 departamentos y curva Pareto 80/20 cargando sin errores en consola.
   - Consola SQL ejecutando `08_pivot_macroregion_anio` con total `10,070`.

### Paso B — Publicar el artículo técnico
1. Abrir [`ARTICLE_DRAFT.md`](../ARTICLE_DRAFT.md).
2. Copiar el contenido a **Medium**, **Dev.to** o **Hashnode** (recomendado Dev.to o Hashnode por soporte nativo de tablas Markdown y bloques SQL).
3. Adjuntar 2–3 capturas reales de `https://kiara1616.github.io/ViaSegura/` (Portada + Mapa Pareto + Consola SQL) y el diagrama de arquitectura.
4. Publicar y copiar la URL pública en [`LINKS_TEMPLATE.txt`](../LINKS_TEMPLATE.txt).

### Paso C — Grabar y publicar el video (≤ 5:00 min)
1. Seguir el guion cronometrado de [`VIDEO_SCRIPT.md`](../VIDEO_SCRIPT.md).
2. Verificar que la duración final sea **≤ 5:00 minutos** y el audio sea claro.
3. Subir a **YouTube** (público o no listado según indique el docente), **TikTok** o **Facebook**.
4. Copiar la URL pública del video en [`LINKS_TEMPLATE.txt`](../LINKS_TEMPLATE.txt).

### Paso D — Envío por Telegram y empaquetado ZIP
1. Revisar que [`LINKS_TEMPLATE.txt`](../LINKS_TEMPLATE.txt) no tenga ningún marcador `[PENDIENTE: ...]`.
2. Enviar los enlaces al grupo de **Telegram** del curso con una breve presentación del equipo.
3. Crear el archivo `.zip` de entrega (por ejemplo `GrupoXX_ViaSegura_Actividad02_U2.zip`) incluyendo el archivo de enlaces completado (`LINKS.txt` / `LINKS_TEMPLATE.txt`) y, si la rúbrica lo requiere, la versión PDF del artículo y capturas de los workflows en verde.
