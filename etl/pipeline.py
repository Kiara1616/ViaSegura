"""Pipeline ETL y construcción del Data Warehouse Kimball (Constelación) de VíaSegura.

Fuente oficial: Observatorio Nacional de Seguridad Vial (ONSV) - MTC / UPIAT-PNP.
Genera la base analítica en DuckDB (`data/warehouse/viasegura.duckdb`), exporta los
11 archivos Parquet comprimidos con ZSTD en `data/warehouse/parquet/` y `web/public/data/`,
copia el GeoJSON de departamentos y escribe `metadata.json` con auditoría completa.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import unicodedata
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import duckdb
import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_RAW_DIR = PROJECT_ROOT / "data" / "raw"
DATA_GEO_PATH = PROJECT_ROOT / "data" / "geo" / "peru_departamentos.geojson"
WAREHOUSE_DIR = PROJECT_ROOT / "data" / "warehouse"
WAREHOUSE_DB_PATH = WAREHOUSE_DIR / "viasegura.duckdb"
WAREHOUSE_PARQUET_DIR = WAREHOUSE_DIR / "parquet"
WEB_DATA_DIR = PROJECT_ROOT / "web" / "public" / "data"

ONSV_BASE_URL = "https://www.onsv.gob.pe/estaticos/excel/"
ONSV_SOURCE_FILES: dict[str, str] = {
    "siniestros_fatales.xlsx": "BBDD ONSV - SINIESTROS FATALES 2021-2025 (preliminar).xlsx",
    "vehiculos.xlsx": "BBDD ONSV - VEHICULOS 2021-2025 (preliminar).xlsx",
    "personas.xlsx": "BBDD ONSV - PERSONAS 2021-2025 (preliminar).xlsx",
}

PERU_BBOX = {
    "lat_min": -18.5,
    "lat_max": 0.2,
    "lon_min": -81.6,
    "lon_max": -68.4,
}

# Mapeo canónico: NOMBDEP (GeoJSON sin tildes) -> (Nombre legible con tildes, Macroregión)
DEPARTAMENTO_MAP: dict[str, tuple[str, str]] = {
    "AMAZONAS": ("Amazonas", "Oriente"),
    "ANCASH": ("Áncash", "Norte"),
    "APURIMAC": ("Apurímac", "Sur"),
    "AREQUIPA": ("Arequipa", "Sur"),
    "AYACUCHO": ("Ayacucho", "Centro"),
    "CAJAMARCA": ("Cajamarca", "Norte"),
    "CALLAO": ("Callao", "Lima y Callao"),
    "CUSCO": ("Cusco", "Sur"),
    "HUANCAVELICA": ("Huancavelica", "Centro"),
    "HUANUCO": ("Huánuco", "Centro"),
    "ICA": ("Ica", "Centro"),
    "JUNIN": ("Junín", "Centro"),
    "LA LIBERTAD": ("La Libertad", "Norte"),
    "LAMBAYEQUE": ("Lambayeque", "Norte"),
    "LIMA": ("Lima", "Lima y Callao"),
    "LORETO": ("Loreto", "Oriente"),
    "MADRE DE DIOS": ("Madre de Dios", "Oriente"),
    "MOQUEGUA": ("Moquegua", "Sur"),
    "PASCO": ("Pasco", "Centro"),
    "PIURA": ("Piura", "Norte"),
    "PUNO": ("Puno", "Sur"),
    "SAN MARTIN": ("San Martín", "Oriente"),
    "TACNA": ("Tacna", "Sur"),
    "TUMBES": ("Tumbes", "Norte"),
    "UCAYALI": ("Ucayali", "Oriente"),
}

DEPARTAMENTO_ALIASES: dict[str, str] = {
    "PROVINCIA CONSTITUCIONAL DEL CALLAO": "CALLAO",
    "PROV CONST DEL CALLAO": "CALLAO",
    "LIMA METROPOLITANA": "LIMA",
    "LIMA REGION": "LIMA",
    "LIMA PROVINCIAS": "LIMA",
}

MESES_ES: dict[int, tuple[str, str]] = {
    1: ("Enero", "Ene"),
    2: ("Febrero", "Feb"),
    3: ("Marzo", "Mar"),
    4: ("Abril", "Abr"),
    5: ("Mayo", "May"),
    6: ("Junio", "Jun"),
    7: ("Julio", "Jul"),
    8: ("Agosto", "Ago"),
    9: ("Septiembre", "Sep"),
    10: ("Octubre", "Oct"),
    11: ("Noviembre", "Nov"),
    12: ("Diciembre", "Dic"),
}

DIAS_SEMANA_ES: dict[int, str] = {
    1: "Lunes",
    2: "Martes",
    3: "Miércoles",
    4: "Jueves",
    5: "Viernes",
    6: "Sábado",
    7: "Domingo",
}

VEHICULO_CATEGORIA_MAP: dict[str, str] = {
    "MOTOCICLETA": "Motocicleta y Trimoto",
    "MOTOCICLETA ELECTRICA": "Motocicleta y Trimoto",
    "MOTOCICLETA ELÉCTRICA": "Motocicleta y Trimoto",
    "TRIMOTO PASAJERO": "Motocicleta y Trimoto",
    "TRIMOTO CARGA": "Motocicleta y Trimoto",
    "TRICICLO MOTORIZADO": "Motocicleta y Trimoto",
    "BICIMOTO": "Motocicleta y Trimoto",
    "AUTOMÓVIL": "Automóvil y Camioneta",
    "AUTOMOVIL": "Automóvil y Camioneta",
    "CAMIONETA PICK UP": "Automóvil y Camioneta",
    "CAMIONETA RURAL": "Automóvil y Camioneta",
    "CAMIONETA PANEL": "Automóvil y Camioneta",
    "STATION WAGON": "Automóvil y Camioneta",
    "ÓMNIBUS": "Bus y Transporte Público",
    "OMNIBUS": "Bus y Transporte Público",
    "MINIBUS": "Bus y Transporte Público",
    "MINIBÚS": "Bus y Transporte Público",
    "CAMIÓN": "Camión y Carga Pesada",
    "CAMION": "Camión y Carga Pesada",
    "REMOLCADOR-SEMIREMOLQUE": "Camión y Carga Pesada",
    "REMOLCADOR": "Camión y Carga Pesada",
    "SEMIREMOLQUE": "Camión y Carga Pesada",
    "REMOLQUE": "Camión y Carga Pesada",
    "BICICLETA": "Bicicleta y Menores",
    "TRICICLO NO MOTORIZADO": "Bicicleta y Menores",
    "SCOOTER": "Bicicleta y Menores",
    "VEHICULO NO IDENTIFICADO": "No Identificado / Otro",
    "VEHÍCULO NO IDENTIFICADO": "No Identificado / Otro",
    "OTRO": "No Identificado / Otro",
    "NO REGISTRA": "No Identificado / Otro",
}

ORDERED_TABLES: list[str] = [
    "dim_tiempo",
    "dim_hora",
    "dim_territorio",
    "dim_tipo_siniestro",
    "dim_via",
    "dim_causa",
    "dim_vehiculo",
    "dim_persona_perfil",
    "fact_siniestros",
    "fact_vehiculos",
    "fact_personas",
]


def strip_accents(text: str) -> str:
    """Elimina signos diacríticos manteniendo la letra base."""
    normalized = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in normalized if not unicodedata.combining(ch))


def clean_str(value: Any, default: str = "NO REGISTRA") -> str:
    """Limpia cadenas: strip, colapsa espacios múltiples y normaliza nulos/vacíos."""
    if value is None or (isinstance(value, float) and pd.isna(value)) or pd.isna(value):
        return default
    text = re.sub(r"\s+", " ", str(value).strip())
    if not text or text.upper() in {"NAN", "NONE", "NULL", "N/A", "-"}:
        return default
    return text


def normalize_columns(df: pd.DataFrame) -> pd.DataFrame:
    """Normaliza los nombres de columnas colapsando espacios múltiples y bordes."""
    df = df.copy()
    df.columns = [re.sub(r"\s+", " ", str(c).strip()) for c in df.columns]
    return df


def normalize_departamento(raw_val: Any) -> tuple[str, str, str]:
    """Devuelve (departamento_geo, departamento_display, macroregion)."""
    cleaned = clean_str(raw_val)
    geo_key = strip_accents(cleaned).upper()
    geo_key = DEPARTAMENTO_ALIASES.get(geo_key, geo_key)
    if geo_key not in DEPARTAMENTO_MAP:
        raise ValueError(f"Departamento no reconocido para el GeoJSON de Perú: {raw_val!r} -> {geo_key!r}")
    display, macroregion = DEPARTAMENTO_MAP[geo_key]
    return geo_key, display, macroregion


def parse_hour(value: Any) -> int:
    """Extrae la hora entera (0..23) de HORA SINIESTRO; retorna -1 si no es parseable."""
    if value is None or pd.isna(value):
        return -1
    txt = str(value).strip()
    if not txt:
        return -1
    if ":" in txt:
        head = txt.split(":", 1)[0].strip()
        try:
            hour = int(head)
            return hour if 0 <= hour <= 23 else -1
        except ValueError:
            return -1
    try:
        hour = int(float(txt))
        return hour if 0 <= hour <= 23 else -1
    except ValueError:
        return -1


def parse_coordinate(raw_val: Any) -> tuple[float | None, bool]:
    """Convierte coordenada (con soporte de coma decimal y símbolo °) a float.

    Retorna (valor_float | None, tuvo_simbolo_grado).
    """
    if raw_val is None or pd.isna(raw_val):
        return None, False
    txt = str(raw_val).strip()
    if not txt:
        return None, False
    had_degree = "°" in txt
    txt = txt.replace("°", "").replace(",", ".").strip()
    try:
        val = float(txt)
        if pd.isna(val):
            return None, had_degree
        return val, had_degree
    except ValueError:
        return None, had_degree


def classify_vehicle(tipo_vehiculo: str) -> str:
    """Agrupa tipo_vehiculo en categoria_vehiculo analítica limpia."""
    key = clean_str(tipo_vehiculo).upper()
    if key in VEHICULO_CATEGORIA_MAP:
        return VEHICULO_CATEGORIA_MAP[key]
    plain = strip_accents(key)
    if any(tok in plain for tok in ("MOTO", "TRIMOTO", "TRICICLO MOTOR")):
        return "Motocicleta y Trimoto"
    if any(tok in plain for tok in ("OMNIBUS", "BUS", "COLECTIVO")):
        return "Bus y Transporte Público"
    if any(tok in plain for tok in ("CAMION", "REMOLC", "SEMIREMOL", "REMOLQUE")) and "CAMIONETA" not in plain:
        return "Camión y Carga Pesada"
    if any(tok in plain for tok in ("AUTOMOVIL", "CAMIONETA", "STATION WAGON")):
        return "Automóvil y Camioneta"
    if any(tok in plain for tok in ("BICICLETA", "SCOOTER", "TRICICLO NO MOTOR")):
        return "Bicicleta y Menores"
    return "No Identificado / Otro"


def classify_crash_group(clase_siniestro: str) -> str:
    """Agrupa clase_siniestro en grupo_siniestro."""
    plain = strip_accents(clean_str(clase_siniestro)).upper()
    if "ATROPELLO" in plain:
        return "Atropello"
    if "CHOQUE" in plain:
        return "Choque"
    if "DESPISTE" in plain or "VOLCADURA" in plain:
        return "Despiste y Volcadura"
    return "Otros"


def parse_age_and_group(raw_val: Any) -> tuple[int | None, str]:
    """Parsea edad entera válida [0..120] y asigna grupo_etario."""
    if raw_val is None or pd.isna(raw_val):
        return None, "Sin registro"
    txt = str(raw_val).strip()
    if not txt:
        return None, "Sin registro"
    try:
        age_f = float(txt.replace(",", "."))
        if pd.isna(age_f):
            return None, "Sin registro"
        age = int(round(age_f))
    except ValueError:
        return None, "Sin registro"
    if age < 0 or age > 120:
        return None, "Sin registro"
    if age <= 17:
        return age, "0-17 Menores"
    if age <= 29:
        return age, "18-29 Jóvenes"
    if age <= 44:
        return age, "30-44 Adultos"
    if age <= 59:
        return age, "45-59 Adultos Medios"
    return age, "60+ Adultos Mayores"


def sha256_file(path: Path) -> str:
    """Calcula el hash SHA-256 hexadecimal de un archivo."""
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def download_onsv_files(target_dir: Path = DATA_RAW_DIR) -> None:
    """Descarga los 3 archivos Excel oficiales desde el portal del ONSV."""
    target_dir.mkdir(parents=True, exist_ok=True)
    for local_name, remote_name in ONSV_SOURCE_FILES.items():
        url = ONSV_BASE_URL + urllib.parse.quote(remote_name)
        dest = target_dir / local_name
        print(f"[DOWNLOAD] {url} -> {dest}")
        req = urllib.request.Request(url, headers={"User-Agent": "ViaSegura-ETL/1.0"})
        with urllib.request.urlopen(req, timeout=60) as resp, dest.open("wb") as out:
            shutil.copyfileobj(resp, out)


def load_geojson_departments(geo_path: Path = DATA_GEO_PATH) -> set[str]:
    """Carga el conjunto oficial de 25 códigos NOMBDEP del GeoJSON de Perú."""
    with geo_path.open("r", encoding="utf-8") as f:
        geo = json.load(f)
    return {str(feat["properties"]["NOMBDEP"]).strip().upper() for feat in geo["features"]}


def build_dim_hora() -> pd.DataFrame:
    """Construye la dimensión estática dim_hora (horas 0..23 y -1 Sin hora)."""
    rows: list[dict[str, Any]] = []
    for h in range(24):
        if h <= 5:
            franja, orden, periodo = "00-05 Madrugada", 1, "Nocturno"
        elif h <= 11:
            franja, orden, periodo = "06-11 Mañana", 2, "Diurno"
        elif h <= 17:
            franja, orden, periodo = "12-17 Tarde", 3, "Diurno"
        else:
            franja, orden, periodo = "18-23 Noche", 4, "Nocturno"
        rows.append(
            {
                "hora_key": h,
                "hora_label": f"{h:02d}:00",
                "franja_horaria": franja,
                "periodo_dia": periodo,
                "orden_franja": orden,
            }
        )
    rows.append(
        {
            "hora_key": -1,
            "hora_label": "Sin hora",
            "franja_horaria": "Sin hora",
            "periodo_dia": "Sin registro",
            "orden_franja": 5,
        }
    )
    return pd.DataFrame(rows)


def build_dim_tiempo(fechas: pd.Series) -> pd.DataFrame:
    """Construye dim_tiempo contigua desde la fecha mínima hasta la máxima observada."""
    min_dt = fechas.min()
    max_dt = fechas.max()
    date_range = pd.date_range(start=min_dt, end=max_dt, freq="D")
    rows: list[dict[str, Any]] = []
    for dt in date_range:
        anio = int(dt.year)
        mes = int(dt.month)
        trimestre = (mes - 1) // 3 + 1
        dia_sem = int(dt.dayofweek) + 1  # 1=Lunes .. 7=Domingo
        mes_nombre, mes_corto = MESES_ES[mes]
        rows.append(
            {
                "fecha_key": int(dt.strftime("%Y%m%d")),
                "fecha": dt.date(),
                "anio": anio,
                "trimestre": trimestre,
                "trimestre_label": f"T{trimestre}",
                "mes": mes,
                "mes_nombre": mes_nombre,
                "mes_corto": mes_corto,
                "dia_semana_num": dia_sem,
                "dia_semana": DIAS_SEMANA_ES[dia_sem],
                "es_fin_de_semana": dia_sem >= 6,
                "es_preliminar": anio >= 2025,
            }
        )
    return pd.DataFrame(rows)


def vehicle_sort_key(codigo_vehiculo: str) -> tuple[int, str]:
    """Ordena vehículos de un siniestro por su sufijo numérico (-1, -2, ...)."""
    match = re.search(r"-(\d+)$", codigo_vehiculo)
    num = int(match.group(1)) if match else 999999
    return (num, codigo_vehiculo)


def run_etl(download: bool = False) -> dict[str, Any]:
    """Ejecuta el pipeline completo ETL + DuckDB + Parquet + auditoría metadata.json."""
    if download:
        download_onsv_files(DATA_RAW_DIR)

    siniestros_path = DATA_RAW_DIR / "siniestros_fatales.xlsx"
    vehiculos_path = DATA_RAW_DIR / "vehiculos.xlsx"
    personas_path = DATA_RAW_DIR / "personas.xlsx"

    for p in (siniestros_path, vehiculos_path, personas_path, DATA_GEO_PATH):
        if not p.exists():
            raise FileNotFoundError(f"Archivo requerido no encontrado: {p}")

    geo_departments = load_geojson_departments(DATA_GEO_PATH)

    print("[ETL] Leyendo archivos Excel oficiales del ONSV (header=4)...")
    raw_s = normalize_columns(pd.read_excel(siniestros_path, header=4))
    raw_v = normalize_columns(pd.read_excel(vehiculos_path, header=4))
    raw_p = normalize_columns(pd.read_excel(personas_path, header=4))

    raw_counts = {
        "siniestros": {"filas": len(raw_s), "columnas": len(raw_s.columns)},
        "vehiculos": {"filas": len(raw_v), "columnas": len(raw_v.columns)},
        "personas": {"filas": len(raw_p), "columnas": len(raw_p.columns)},
    }

    # --- 1. Limpieza de SINIESTROS ---
    s = pd.DataFrame()
    s["codigo_siniestro"] = raw_s["CÓDIGO SINIESTRO"].map(clean_str)
    s_dup_count = int(s.duplicated(subset=["codigo_siniestro"]).sum())
    if s_dup_count > 0:
        keep_mask = ~s.duplicated(subset=["codigo_siniestro"], keep="first")
        raw_s = raw_s.loc[keep_mask].reset_index(drop=True)
        s = s.loc[keep_mask].reset_index(drop=True)

    fechas = pd.to_datetime(raw_s["FECHA SINIESTRO"], format="%d/%m/%Y", errors="coerce")
    if fechas.isna().any():
        bad = raw_s.loc[fechas.isna(), "FECHA SINIESTRO"].head(5).tolist()
        raise ValueError(f"Fechas no parseables en siniestros_fatales.xlsx: {bad}")

    s["fecha_dt"] = fechas
    s["fecha_key"] = fechas.dt.strftime("%Y%m%d").astype(int)
    s["anio"] = fechas.dt.year.astype(int)
    s["es_preliminar"] = s["anio"] >= 2025
    s["hora_key"] = raw_s["HORA SINIESTRO"].map(parse_hour).astype(int)

    # Territorio
    dept_parsed = raw_s["DEPARTAMENTO"].map(normalize_departamento)
    s["departamento_geo"] = [d[0] for d in dept_parsed]
    s["departamento"] = [d[1] for d in dept_parsed]
    s["macroregion"] = [d[2] for d in dept_parsed]
    s["provincia"] = raw_s["PROVINCIA"].map(clean_str)
    s["distrito"] = raw_s["DISTRITO"].map(clean_str)

    unmatched_geo = set(s["departamento_geo"].unique()) - geo_departments
    if unmatched_geo:
        raise ValueError(f"Departamentos sin match en GeoJSON: {sorted(unmatched_geo)}")

    # Tipo de siniestro
    s["clase_siniestro"] = raw_s["CLASE SINIESTRO"].map(clean_str)
    s["grupo_siniestro"] = s["clase_siniestro"].map(classify_crash_group)

    # Vía y entorno
    s["zona"] = raw_s["ZONA"].map(clean_str)
    s["tipo_via"] = raw_s["TIPO DE VÍA"].map(clean_str)
    s["red_vial"] = raw_s["RED VIAL"].map(clean_str)
    s["condicion_climatica"] = raw_s["CONDICIÓN CLIMÁTICA"].map(clean_str)
    s["superficie_calzada"] = raw_s["SUPERFICIE DE CALZADA"].map(clean_str)

    # Causa
    s["factor_principal"] = raw_s["CAUSA FACTOR PRINCIPAL"].map(clean_str)
    s["causa_especifica"] = raw_s["CAUSA ESPECÍFICA"].map(clean_str)

    # Métricas numéricas
    s["fallecidos"] = pd.to_numeric(raw_s["CANTIDAD DE FALLECIDOS"], errors="coerce").fillna(0).astype(int)
    s["lesionados"] = pd.to_numeric(raw_s["CANTIDAD DE LESIONADOS"], errors="coerce").fillna(0).astype(int)
    veh_dan_num = pd.to_numeric(raw_s["CANTIDAD DE VEHICULOS DAÑADOS"], errors="coerce")
    veh_dan_nulls = int(veh_dan_num.isna().sum())
    s["vehiculos_danados"] = veh_dan_num.fillna(0).astype(int)

    if (s["fallecidos"] < 0).any() or (s["lesionados"] < 0).any() or (s["vehiculos_danados"] < 0).any():
        raise ValueError("Se detectaron valores negativos en métricas numéricas de siniestros.")

    # Coordenadas con validación de bounding box de Perú
    lat_col = "COORDENADAS LATITUD"
    lon_col = "COORDENADAS LONGITUD"  # normalizada desde "COORDENADAS  LONGITUD"
    lats_out: list[float | None] = []
    lons_out: list[float | None] = []
    valid_flags: list[bool] = []
    degree_cleaned_count = 0

    for raw_lat, raw_lon in zip(raw_s[lat_col], raw_s[lon_col]):
        lat_val, lat_deg = parse_coordinate(raw_lat)
        lon_val, lon_deg = parse_coordinate(raw_lon)
        if lat_deg or lon_deg:
            degree_cleaned_count += 1
        is_valid = (
            lat_val is not None
            and lon_val is not None
            and PERU_BBOX["lat_min"] <= lat_val <= PERU_BBOX["lat_max"]
            and PERU_BBOX["lon_min"] <= lon_val <= PERU_BBOX["lon_max"]
        )
        if is_valid:
            lats_out.append(lat_val)
            lons_out.append(lon_val)
            valid_flags.append(True)
        else:
            lats_out.append(None)
            lons_out.append(None)
            valid_flags.append(False)

    s["lat"] = lats_out
    s["lon"] = lons_out
    s["coord_valida"] = valid_flags

    # --- 2. Limpieza de VEHÍCULOS ---
    v = pd.DataFrame()
    v["codigo_vehiculo"] = raw_v["CÓDIGO VEHICULO"].map(clean_str)
    v["codigo_siniestro"] = raw_v["CÓDIGO SINIESTRO"].map(clean_str)
    v["tipo_vehiculo"] = raw_v["VEHÍCULO"].map(clean_str)
    v["categoria_vehiculo"] = v["tipo_vehiculo"].map(classify_vehicle)
    v["situacion_vehiculo"] = raw_v["SITUACIÓN VEHÍCULO"].map(clean_str)
    v["modalidad_transporte"] = raw_v["MODALIDAD DE TRANSPORTE"].map(clean_str)

    v_dup_count = int(v.duplicated(subset=["codigo_vehiculo"]).sum())
    if v_dup_count > 0:
        v = v.drop_duplicates(subset=["codigo_vehiculo"], keep="first").reset_index(drop=True)

    # --- 3. Limpieza de PERSONAS y manejo explícito de duplicado en CÓDIGO PERSONA ---
    p = pd.DataFrame()
    p["codigo_persona_raw"] = raw_p["CÓDIGO PERSONA"].map(clean_str)
    p["codigo_siniestro"] = raw_p["CÓDIGO SINIESTRO"].map(clean_str)
    p["codigo_vehiculo"] = raw_p["CÓDIGO VEHÍCULO"].map(clean_str)
    p["tipo_persona"] = raw_p["TIPO PERSONA"].map(clean_str)
    p["gravedad"] = raw_p["GRAVEDAD"].map(clean_str)
    p["sexo"] = raw_p["SEXO"].map(clean_str)
    p["estado_licencia"] = raw_p["ESTADO LICENCIA"].map(clean_str)

    age_parsed = raw_p["EDAD"].map(parse_age_and_group)
    p["edad"] = pd.array([a[0] for a in age_parsed], dtype="Int64")
    p["grupo_etario"] = [a[1] for a in age_parsed]
    p["es_fallecido"] = (p["gravedad"] == "FALLECIDO").astype(int)
    p["es_lesionado"] = (p["gravedad"] == "LESIONADO").astype(int)

    # Detección y resolución explícita de duplicados en CÓDIGO PERSONA
    seen_person_codes: dict[str, int] = {}
    resolved_codes: list[str] = []
    personas_dup_audit: list[dict[str, Any]] = []

    for row in p.itertuples(index=False):
        code = row.codigo_persona_raw
        count = seen_person_codes.get(code, 0) + 1
        seen_person_codes[code] = count
        if count == 1:
            resolved_codes.append(code)
        else:
            new_code = f"{code}#{count}"
            resolved_codes.append(new_code)
            personas_dup_audit.append(
                {
                    "codigo_persona_original": code,
                    "codigo_persona_asignado": new_code,
                    "codigo_siniestro": row.codigo_siniestro,
                    "codigo_vehiculo": row.codigo_vehiculo,
                    "tipo_persona": row.tipo_persona,
                    "gravedad": row.gravedad,
                    "estrategia": "desambiguacion_clave_preservando_registro",
                    "motivo": (
                        "Clave natural duplicada en fuente ONSV asociada a un segundo vehículo del mismo siniestro; "
                        "se desambiguó con sufijo determinístico para garantizar unicidad de PK y conciliación 100% "
                        "exacta de fallecidos con fact_siniestros."
                    ),
                }
            )

    p["codigo_persona"] = resolved_codes

    # --- 4. Construcción de Dimensiones (Kimball) ---
    dim_tiempo = build_dim_tiempo(s["fecha_dt"])
    dim_hora = build_dim_hora()

    dim_territorio = (
        s[["macroregion", "departamento", "departamento_geo", "provincia", "distrito"]]
        .drop_duplicates()
        .sort_values(["macroregion", "departamento", "provincia", "distrito"])
        .reset_index(drop=True)
    )
    dim_territorio.insert(0, "territorio_key", range(1, len(dim_territorio) + 1))

    dim_tipo_siniestro = (
        s[["clase_siniestro", "grupo_siniestro"]]
        .drop_duplicates()
        .sort_values(["grupo_siniestro", "clase_siniestro"])
        .reset_index(drop=True)
    )
    dim_tipo_siniestro.insert(0, "tipo_siniestro_key", range(1, len(dim_tipo_siniestro) + 1))

    dim_via = (
        s[["zona", "tipo_via", "red_vial", "condicion_climatica", "superficie_calzada"]]
        .drop_duplicates()
        .sort_values(["zona", "tipo_via", "red_vial", "condicion_climatica", "superficie_calzada"])
        .reset_index(drop=True)
    )
    dim_via.insert(0, "via_key", range(1, len(dim_via) + 1))

    dim_causa = (
        s[["factor_principal", "causa_especifica"]]
        .drop_duplicates()
        .sort_values(["factor_principal", "causa_especifica"])
        .reset_index(drop=True)
    )
    dim_causa.insert(0, "causa_key", range(1, len(dim_causa) + 1))

    dim_vehiculo = (
        v[["categoria_vehiculo", "tipo_vehiculo", "situacion_vehiculo", "modalidad_transporte"]]
        .drop_duplicates()
        .sort_values(["categoria_vehiculo", "tipo_vehiculo", "situacion_vehiculo", "modalidad_transporte"])
        .reset_index(drop=True)
    )
    dim_vehiculo.insert(0, "vehiculo_key", range(1, len(dim_vehiculo) + 1))

    dim_persona_perfil = (
        p[["tipo_persona", "gravedad", "sexo", "grupo_etario", "estado_licencia"]]
        .drop_duplicates()
        .sort_values(["tipo_persona", "gravedad", "sexo", "grupo_etario", "estado_licencia"])
        .reset_index(drop=True)
    )
    dim_persona_perfil.insert(0, "persona_perfil_key", range(1, len(dim_persona_perfil) + 1))

    # --- 5. Resolución de Foreign Keys y Construcción de Tablas de Hechos ---
    s_joined = (
        s.merge(
            dim_territorio,
            on=["macroregion", "departamento", "departamento_geo", "provincia", "distrito"],
            how="left",
            validate="many_to_one",
        )
        .merge(
            dim_tipo_siniestro,
            on=["clase_siniestro", "grupo_siniestro"],
            how="left",
            validate="many_to_one",
        )
        .merge(
            dim_via,
            on=["zona", "tipo_via", "red_vial", "condicion_climatica", "superficie_calzada"],
            how="left",
            validate="many_to_one",
        )
        .merge(
            dim_causa,
            on=["factor_principal", "causa_especifica"],
            how="left",
            validate="many_to_one",
        )
    )

    # Enriquecer vehículos con vehiculo_key y llaves conformadas de siniestros
    v_joined = v.merge(
        dim_vehiculo,
        on=["categoria_vehiculo", "tipo_vehiculo", "situacion_vehiculo", "modalidad_transporte"],
        how="left",
        validate="many_to_one",
    )

    s_conformed = s_joined[
        [
            "codigo_siniestro",
            "fecha_key",
            "hora_key",
            "territorio_key",
            "tipo_siniestro_key",
            "via_key",
            "causa_key",
            "es_preliminar",
        ]
    ]

    v_joined = v_joined.merge(
        s_conformed,
        on="codigo_siniestro",
        how="inner",
        validate="many_to_one",
    )
    if len(v_joined) != len(v):
        raise ValueError(
            f"Vehículos huérfanos sin siniestro padre: {len(v) - len(v_joined)}"
        )

    # Vehículo principal por siniestro (ordenado determinísticamente por sufijo numérico -1, -2, ...)
    v_sorted = v_joined.assign(
        _sort_num=v_joined["codigo_vehiculo"].map(lambda c: vehicle_sort_key(c)[0])
    ).sort_values(["codigo_siniestro", "_sort_num", "codigo_vehiculo"])

    veh_principal = (
        v_sorted.drop_duplicates(subset=["codigo_siniestro"], keep="first")[
            ["codigo_siniestro", "vehiculo_key"]
        ]
        .rename(columns={"vehiculo_key": "vehiculo_principal_key"})
    )

    veh_counts = (
        v_joined.groupby("codigo_siniestro", as_index=False)
        .agg(vehiculos_involucrados=("codigo_vehiculo", "count"))
    )

    # Enriquecer personas con persona_perfil_key, vehiculo_key y llaves conformadas
    p_joined = p.merge(
        dim_persona_perfil,
        on=["tipo_persona", "gravedad", "sexo", "grupo_etario", "estado_licencia"],
        how="left",
        validate="many_to_one",
    )
    p_joined = p_joined.merge(
        v_joined[["codigo_vehiculo", "vehiculo_key"]],
        on="codigo_vehiculo",
        how="inner",
        validate="many_to_one",
    )
    if len(p_joined) != len(p):
        raise ValueError(
            f"Personas huérfanas sin vehículo padre: {len(p) - len(p_joined)}"
        )

    p_joined = p_joined.merge(
        s_conformed[
            [
                "codigo_siniestro",
                "fecha_key",
                "hora_key",
                "territorio_key",
                "tipo_siniestro_key",
                "es_preliminar",
            ]
        ],
        on="codigo_siniestro",
        how="inner",
        validate="many_to_one",
    )
    if len(p_joined) != len(p):
        raise ValueError(
            f"Personas huérfanas sin siniestro padre: {len(p) - len(p_joined)}"
        )

    per_counts = (
        p_joined.groupby("codigo_siniestro", as_index=False)
        .agg(personas_involucradas=("codigo_persona", "count"))
    )

    s_final = (
        s_joined.merge(veh_principal, on="codigo_siniestro", how="left", validate="one_to_one")
        .merge(veh_counts, on="codigo_siniestro", how="left", validate="one_to_one")
        .merge(per_counts, on="codigo_siniestro", how="left", validate="one_to_one")
    )

    if s_final["vehiculo_principal_key"].isna().any():
        raise ValueError("Existen siniestros sin vehículo principal asignado.")

    fact_siniestros = s_final[
        [
            "codigo_siniestro",
            "fecha_key",
            "hora_key",
            "territorio_key",
            "tipo_siniestro_key",
            "via_key",
            "causa_key",
            "vehiculo_principal_key",
            "fallecidos",
            "lesionados",
            "vehiculos_involucrados",
            "vehiculos_danados",
            "personas_involucradas",
            "lat",
            "lon",
            "coord_valida",
            "es_preliminar",
        ]
    ].copy()

    fact_vehiculos = v_joined[
        [
            "codigo_vehiculo",
            "codigo_siniestro",
            "fecha_key",
            "hora_key",
            "territorio_key",
            "tipo_siniestro_key",
            "via_key",
            "causa_key",
            "vehiculo_key",
            "es_preliminar",
        ]
    ].copy()

    fact_personas = p_joined[
        [
            "codigo_persona",
            "codigo_siniestro",
            "codigo_vehiculo",
            "fecha_key",
            "hora_key",
            "territorio_key",
            "tipo_siniestro_key",
            "vehiculo_key",
            "persona_perfil_key",
            "edad",
            "es_fallecido",
            "es_lesionado",
            "es_preliminar",
        ]
    ].copy()

    # --- 6. Persistencia en DuckDB y exportación ZSTD Parquet ---
    WAREHOUSE_DIR.mkdir(parents=True, exist_ok=True)
    WAREHOUSE_PARQUET_DIR.mkdir(parents=True, exist_ok=True)
    WEB_DATA_DIR.mkdir(parents=True, exist_ok=True)

    if WAREHOUSE_DB_PATH.exists():
        WAREHOUSE_DB_PATH.unlink()

    print(f"[ETL] Construyendo esquema estrella en DuckDB: {WAREHOUSE_DB_PATH}")
    con = duckdb.connect(str(WAREHOUSE_DB_PATH))
    try:
        con.register("src_dim_tiempo", dim_tiempo)
        con.execute(
            """
            CREATE TABLE dim_tiempo AS
            SELECT
                CAST(fecha_key AS INTEGER) AS fecha_key,
                CAST(fecha AS DATE) AS fecha,
                CAST(anio AS INTEGER) AS anio,
                CAST(trimestre AS INTEGER) AS trimestre,
                CAST(trimestre_label AS VARCHAR) AS trimestre_label,
                CAST(mes AS INTEGER) AS mes,
                CAST(mes_nombre AS VARCHAR) AS mes_nombre,
                CAST(mes_corto AS VARCHAR) AS mes_corto,
                CAST(dia_semana_num AS INTEGER) AS dia_semana_num,
                CAST(dia_semana AS VARCHAR) AS dia_semana,
                CAST(es_fin_de_semana AS BOOLEAN) AS es_fin_de_semana,
                CAST(es_preliminar AS BOOLEAN) AS es_preliminar
            FROM src_dim_tiempo
            """
        )

        con.register("src_dim_hora", dim_hora)
        con.execute(
            """
            CREATE TABLE dim_hora AS
            SELECT
                CAST(hora_key AS INTEGER) AS hora_key,
                CAST(hora_label AS VARCHAR) AS hora_label,
                CAST(franja_horaria AS VARCHAR) AS franja_horaria,
                CAST(periodo_dia AS VARCHAR) AS periodo_dia,
                CAST(orden_franja AS INTEGER) AS orden_franja
            FROM src_dim_hora
            """
        )

        con.register("src_dim_territorio", dim_territorio)
        con.execute(
            """
            CREATE TABLE dim_territorio AS
            SELECT
                CAST(territorio_key AS INTEGER) AS territorio_key,
                CAST(macroregion AS VARCHAR) AS macroregion,
                CAST(departamento AS VARCHAR) AS departamento,
                CAST(departamento_geo AS VARCHAR) AS departamento_geo,
                CAST(provincia AS VARCHAR) AS provincia,
                CAST(distrito AS VARCHAR) AS distrito
            FROM src_dim_territorio
            """
        )

        con.register("src_dim_tipo_siniestro", dim_tipo_siniestro)
        con.execute(
            """
            CREATE TABLE dim_tipo_siniestro AS
            SELECT
                CAST(tipo_siniestro_key AS INTEGER) AS tipo_siniestro_key,
                CAST(clase_siniestro AS VARCHAR) AS clase_siniestro,
                CAST(grupo_siniestro AS VARCHAR) AS grupo_siniestro
            FROM src_dim_tipo_siniestro
            """
        )

        con.register("src_dim_via", dim_via)
        con.execute(
            """
            CREATE TABLE dim_via AS
            SELECT
                CAST(via_key AS INTEGER) AS via_key,
                CAST(zona AS VARCHAR) AS zona,
                CAST(tipo_via AS VARCHAR) AS tipo_via,
                CAST(red_vial AS VARCHAR) AS red_vial,
                CAST(condicion_climatica AS VARCHAR) AS condicion_climatica,
                CAST(superficie_calzada AS VARCHAR) AS superficie_calzada
            FROM src_dim_via
            """
        )

        con.register("src_dim_causa", dim_causa)
        con.execute(
            """
            CREATE TABLE dim_causa AS
            SELECT
                CAST(causa_key AS INTEGER) AS causa_key,
                CAST(factor_principal AS VARCHAR) AS factor_principal,
                CAST(causa_especifica AS VARCHAR) AS causa_especifica
            FROM src_dim_causa
            """
        )

        con.register("src_dim_vehiculo", dim_vehiculo)
        con.execute(
            """
            CREATE TABLE dim_vehiculo AS
            SELECT
                CAST(vehiculo_key AS INTEGER) AS vehiculo_key,
                CAST(categoria_vehiculo AS VARCHAR) AS categoria_vehiculo,
                CAST(tipo_vehiculo AS VARCHAR) AS tipo_vehiculo,
                CAST(situacion_vehiculo AS VARCHAR) AS situacion_vehiculo,
                CAST(modalidad_transporte AS VARCHAR) AS modalidad_transporte
            FROM src_dim_vehiculo
            """
        )

        con.register("src_dim_persona_perfil", dim_persona_perfil)
        con.execute(
            """
            CREATE TABLE dim_persona_perfil AS
            SELECT
                CAST(persona_perfil_key AS INTEGER) AS persona_perfil_key,
                CAST(tipo_persona AS VARCHAR) AS tipo_persona,
                CAST(gravedad AS VARCHAR) AS gravedad,
                CAST(sexo AS VARCHAR) AS sexo,
                CAST(grupo_etario AS VARCHAR) AS grupo_etario,
                CAST(estado_licencia AS VARCHAR) AS estado_licencia
            FROM src_dim_persona_perfil
            """
        )

        con.register("src_fact_siniestros", fact_siniestros)
        con.execute(
            """
            CREATE TABLE fact_siniestros AS
            SELECT
                CAST(codigo_siniestro AS VARCHAR) AS codigo_siniestro,
                CAST(fecha_key AS INTEGER) AS fecha_key,
                CAST(hora_key AS INTEGER) AS hora_key,
                CAST(territorio_key AS INTEGER) AS territorio_key,
                CAST(tipo_siniestro_key AS INTEGER) AS tipo_siniestro_key,
                CAST(via_key AS INTEGER) AS via_key,
                CAST(causa_key AS INTEGER) AS causa_key,
                CAST(vehiculo_principal_key AS INTEGER) AS vehiculo_principal_key,
                CAST(fallecidos AS INTEGER) AS fallecidos,
                CAST(lesionados AS INTEGER) AS lesionados,
                CAST(vehiculos_involucrados AS INTEGER) AS vehiculos_involucrados,
                CAST(vehiculos_danados AS INTEGER) AS vehiculos_danados,
                CAST(personas_involucradas AS INTEGER) AS personas_involucradas,
                CAST(lat AS DOUBLE) AS lat,
                CAST(lon AS DOUBLE) AS lon,
                CAST(coord_valida AS BOOLEAN) AS coord_valida,
                CAST(es_preliminar AS BOOLEAN) AS es_preliminar
            FROM src_fact_siniestros
            """
        )

        con.register("src_fact_vehiculos", fact_vehiculos)
        con.execute(
            """
            CREATE TABLE fact_vehiculos AS
            SELECT
                CAST(codigo_vehiculo AS VARCHAR) AS codigo_vehiculo,
                CAST(codigo_siniestro AS VARCHAR) AS codigo_siniestro,
                CAST(fecha_key AS INTEGER) AS fecha_key,
                CAST(hora_key AS INTEGER) AS hora_key,
                CAST(territorio_key AS INTEGER) AS territorio_key,
                CAST(tipo_siniestro_key AS INTEGER) AS tipo_siniestro_key,
                CAST(via_key AS INTEGER) AS via_key,
                CAST(causa_key AS INTEGER) AS causa_key,
                CAST(vehiculo_key AS INTEGER) AS vehiculo_key,
                CAST(es_preliminar AS BOOLEAN) AS es_preliminar
            FROM src_fact_vehiculos
            """
        )

        con.register("src_fact_personas", fact_personas)
        con.execute(
            """
            CREATE TABLE fact_personas AS
            SELECT
                CAST(codigo_persona AS VARCHAR) AS codigo_persona,
                CAST(codigo_siniestro AS VARCHAR) AS codigo_siniestro,
                CAST(codigo_vehiculo AS VARCHAR) AS codigo_vehiculo,
                CAST(fecha_key AS INTEGER) AS fecha_key,
                CAST(hora_key AS INTEGER) AS hora_key,
                CAST(territorio_key AS INTEGER) AS territorio_key,
                CAST(tipo_siniestro_key AS INTEGER) AS tipo_siniestro_key,
                CAST(vehiculo_key AS INTEGER) AS vehiculo_key,
                CAST(persona_perfil_key AS INTEGER) AS persona_perfil_key,
                CAST(edad AS INTEGER) AS edad,
                CAST(es_fallecido AS INTEGER) AS es_fallecido,
                CAST(es_lesionado AS INTEGER) AS es_lesionado,
                CAST(es_preliminar AS BOOLEAN) AS es_preliminar
            FROM src_fact_personas
            """
        )

        # Exportar los 11 Parquet con compresión ZSTD a ambas carpetas
        parquet_stats: dict[str, dict[str, Any]] = {}
        for table in ORDERED_TABLES:
            wh_file = WAREHOUSE_PARQUET_DIR / f"{table}.parquet"
            web_file = WEB_DATA_DIR / f"{table}.parquet"
            con.execute(
                f"COPY {table} TO '{wh_file.as_posix()}' (FORMAT PARQUET, COMPRESSION ZSTD)"
            )
            shutil.copy2(wh_file, web_file)
            row_count = int(con.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])
            size_bytes = wh_file.stat().st_size
            parquet_stats[table] = {
                "filas": row_count,
                "tamano_bytes": size_bytes,
                "tamano_kb": round(size_bytes / 1024, 2),
            }

        # --- 7. Métricas de auditoría directamente desde DuckDB (OLAP verificado) ---
        def summarize_period(where_clause: str) -> dict[str, Any]:
            row_s = con.execute(
                f"""
                SELECT
                    COUNT(*)::BIGINT,
                    COALESCE(SUM(fallecidos), 0)::BIGINT,
                    COALESCE(SUM(lesionados), 0)::BIGINT,
                    COALESCE(SUM(vehiculos_danados), 0)::BIGINT
                FROM fact_siniestros
                WHERE {where_clause}
                """
            ).fetchone()
            cnt_v = int(
                con.execute(
                    f"SELECT COUNT(*)::BIGINT FROM fact_vehiculos WHERE {where_clause}"
                ).fetchone()[0]
            )
            row_p = con.execute(
                f"""
                SELECT
                    COUNT(*)::BIGINT,
                    COALESCE(SUM(es_fallecido), 0)::BIGINT,
                    COALESCE(SUM(es_lesionado), 0)::BIGINT
                FROM fact_personas
                WHERE {where_clause}
                """
            ).fetchone()
            siniestros_n, fallecidos_n, lesionados_n, veh_dan_n = [int(x) for x in row_s]
            personas_n, per_fall_n, per_les_n = [int(x) for x in row_p]
            letalidad_sin = round(fallecidos_n / siniestros_n, 4) if siniestros_n else 0.0
            tasa_let_per = round((fallecidos_n / personas_n) * 100, 2) if personas_n else 0.0
            return {
                "siniestros": siniestros_n,
                "fallecidos": fallecidos_n,
                "lesionados": lesionados_n,
                "vehiculos": cnt_v,
                "vehiculos_danados": veh_dan_n,
                "personas": personas_n,
                "personas_fallecidas": per_fall_n,
                "personas_lesionadas": per_les_n,
                "letalidad_por_siniestro": letalidad_sin,
                "tasa_letalidad_personas_pct": tasa_let_per,
            }

        resumen_2021_2024 = summarize_period("NOT es_preliminar")
        resumen_2025 = summarize_period("es_preliminar")
        resumen_total = summarize_period("TRUE")

        yearly_rows = con.execute(
            """
            WITH s_yr AS (
                SELECT
                    t.anio,
                    t.es_preliminar,
                    COUNT(*)::BIGINT AS siniestros,
                    SUM(f.fallecidos)::BIGINT AS fallecidos,
                    SUM(f.lesionados)::BIGINT AS lesionados,
                    SUM(f.vehiculos_danados)::BIGINT AS vehiculos_danados
                FROM fact_siniestros f
                JOIN dim_tiempo t ON f.fecha_key = t.fecha_key
                GROUP BY 1, 2
            ),
            v_yr AS (
                SELECT t.anio, COUNT(*)::BIGINT AS vehiculos
                FROM fact_vehiculos f
                JOIN dim_tiempo t ON f.fecha_key = t.fecha_key
                GROUP BY 1
            ),
            p_yr AS (
                SELECT t.anio, COUNT(*)::BIGINT AS personas
                FROM fact_personas f
                JOIN dim_tiempo t ON f.fecha_key = t.fecha_key
                GROUP BY 1
            )
            SELECT
                s_yr.anio,
                s_yr.es_preliminar,
                s_yr.siniestros,
                s_yr.fallecidos,
                s_yr.lesionados,
                v_yr.vehiculos,
                s_yr.vehiculos_danados,
                p_yr.personas
            FROM s_yr
            JOIN v_yr ON s_yr.anio = v_yr.anio
            JOIN p_yr ON s_yr.anio = p_yr.anio
            ORDER BY s_yr.anio
            """
        ).fetchall()

        resumen_por_anio = [
            {
                "anio": int(r[0]),
                "es_preliminar": bool(r[1]),
                "siniestros": int(r[2]),
                "fallecidos": int(r[3]),
                "lesionados": int(r[4]),
                "vehiculos": int(r[5]),
                "vehiculos_danados": int(r[6]),
                "personas": int(r[7]),
                "letalidad_por_siniestro": round(int(r[3]) / int(r[2]), 4) if int(r[2]) else 0.0,
            }
            for r in yearly_rows
        ]

        coord_valid_n = int(
            con.execute("SELECT COUNT(*) FROM fact_siniestros WHERE coord_valida").fetchone()[0]
        )
        coord_invalid_n = int(
            con.execute("SELECT COUNT(*) FROM fact_siniestros WHERE NOT coord_valida").fetchone()[0]
        )
        total_sin = resumen_total["siniestros"]
    finally:
        con.close()

    # Copiar GeoJSON a web/public/data/
    web_geo_dest = WEB_DATA_DIR / "peru_departamentos.geojson"
    shutil.copy2(DATA_GEO_PATH, web_geo_dest)

    # Construir metadata.json de auditoría
    metadata: dict[str, Any] = {
        "proyecto": "VíaSegura",
        "descripcion": "Observatorio OLAP de Siniestros Fatales de Tránsito en Perú (2021-2024 consolidado + 2025 preliminar)",
        "fuente": "Observatorio Nacional de Seguridad Vial (ONSV) - MTC / UPIAT-PNP",
        "generado_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "periodo_consolidado": "2021-2024",
        "anio_preliminar": 2025,
        "archivos_fuente": {
            "siniestros_fatales.xlsx": {
                "filas_raw": raw_counts["siniestros"]["filas"],
                "columnas": raw_counts["siniestros"]["columnas"],
                "tamano_bytes": siniestros_path.stat().st_size,
                "sha256": sha256_file(siniestros_path),
            },
            "vehiculos.xlsx": {
                "filas_raw": raw_counts["vehiculos"]["filas"],
                "columnas": raw_counts["vehiculos"]["columnas"],
                "tamano_bytes": vehiculos_path.stat().st_size,
                "sha256": sha256_file(vehiculos_path),
            },
            "personas.xlsx": {
                "filas_raw": raw_counts["personas"]["filas"],
                "columnas": raw_counts["personas"]["columnas"],
                "tamano_bytes": personas_path.stat().st_size,
                "sha256": sha256_file(personas_path),
            },
            "peru_departamentos.geojson": {
                "departamentos": len(geo_departments),
                "tamano_bytes": DATA_GEO_PATH.stat().st_size,
                "sha256": sha256_file(DATA_GEO_PATH),
            },
        },
        "resumen_2021_2024": resumen_2021_2024,
        "resumen_2025_preliminar": resumen_2025,
        "resumen_total": resumen_total,
        "resumen_por_anio": resumen_por_anio,
        "calidad_datos": {
            "duplicados_resueltos": {
                "siniestros": s_dup_count,
                "vehiculos": v_dup_count,
                "personas": len(personas_dup_audit),
                "detalle_personas": personas_dup_audit,
            },
            "coordenadas": {
                "total_siniestros": total_sin,
                "coordenadas_validas": coord_valid_n,
                "coordenadas_invalidas": coord_invalid_n,
                "cobertura_pct": round((coord_valid_n / total_sin) * 100, 4) if total_sin else 0.0,
                "normalizadas_simbolo_grado": degree_cleaned_count,
                "bounding_box_peru": PERU_BBOX,
            },
            "conciliacion_fuente": {
                "fallecidos_siniestros": resumen_total["fallecidos"],
                "fallecidos_personas": resumen_total["personas_fallecidas"],
                "diferencia_fallecidos": resumen_total["fallecidos"] - resumen_total["personas_fallecidas"],
                "lesionados_siniestros": resumen_total["lesionados"],
                "lesionados_personas": resumen_total["personas_lesionadas"],
                "diferencia_lesionados": resumen_total["lesionados"] - resumen_total["personas_lesionadas"],
                "vehiculos_danados_nulos_imputados_cero": veh_dan_nulls,
                "nota_lesionados": (
                    "Diferencia de fuente ONSV en 7 siniestros (2022 y 2024) donde la cabecera registra "
                    "lesionados agregados sin registro nominal equivalente en personas.xlsx."
                ),
            },
        },
        "tablas_parquet": parquet_stats,
        "tamano_total_parquet_kb": round(
            sum(t["tamano_bytes"] for t in parquet_stats.values()) / 1024, 2
        ),
    }

    for meta_path in (WAREHOUSE_DIR / "metadata.json", WEB_DATA_DIR / "metadata.json"):
        meta_path.write_text(json.dumps(metadata, indent=2, ensure_ascii=False), encoding="utf-8")

    print("[ETL] Pipeline completado exitosamente.")
    print(
        f"      Total: {resumen_total['siniestros']:,} siniestros | "
        f"{resumen_total['fallecidos']:,} fallecidos | "
        f"{resumen_total['lesionados']:,} lesionados | "
        f"{resumen_total['vehiculos']:,} vehículos | "
        f"{resumen_total['personas']:,} personas"
    )
    print(
        f"      2021-2024: {resumen_2021_2024['siniestros']:,} siniestros | "
        f"{resumen_2021_2024['fallecidos']:,} fallecidos | "
        f"{resumen_2021_2024['lesionados']:,} lesionados"
    )
    print(
        f"      2025 (preliminar): {resumen_2025['siniestros']:,} siniestros | "
        f"{resumen_2025['fallecidos']:,} fallecidos | "
        f"{resumen_2025['lesionados']:,} lesionados"
    )
    print(f"      Tamaño total Parquet (ZSTD): {metadata['tamano_total_parquet_kb']} KB")
    return metadata


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="ETL del Observatorio OLAP VíaSegura (ONSV / MTC)."
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--use-local",
        action="store_true",
        help="Usa los archivos Excel locales en data/raw/*.xlsx (opción por defecto).",
    )
    mode.add_argument(
        "--download",
        action="store_true",
        help="Descarga primero los 3 archivos Excel oficiales desde https://www.onsv.gob.pe/estaticos/excel/.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> None:
    args = parse_args(argv)
    run_etl(download=bool(args.download))


if __name__ == "__main__":
    main()
