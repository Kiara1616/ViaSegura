import * as duckdb from '@duckdb/duckdb-wasm';
import duckdb_wasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url';
import mvp_worker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url';
import duckdb_wasm_eh from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import eh_worker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';
import type { QueryResult } from '../types';

export const PARQUET_TABLES = [
  'dim_tiempo',
  'dim_hora',
  'dim_territorio',
  'dim_tipo_siniestro',
  'dim_via',
  'dim_causa',
  'dim_vehiculo',
  'dim_persona_perfil',
  'fact_siniestros',
  'fact_vehiculos',
  'fact_personas',
] as const;

export type ParquetTableName = (typeof PARQUET_TABLES)[number];

const MANUAL_BUNDLES: duckdb.DuckDBBundles = {
  mvp: {
    mainModule: duckdb_wasm,
    mainWorker: mvp_worker,
  },
  eh: {
    mainModule: duckdb_wasm_eh,
    mainWorker: eh_worker,
  },
};

export interface EngineStatus {
  ready: boolean;
  initMs: number;
  tablesLoaded: number;
  totalTables: number;
  bundleType: 'eh' | 'mvp' | 'unknown';
}

type LatencyListener = (ms: number, totalQueries: number) => void;

let dbInstance: duckdb.AsyncDuckDB | null = null;
let connInstance: duckdb.AsyncDuckDBConnection | null = null;
let initPromise: Promise<EngineStatus> | null = null;
let engineStatus: EngineStatus = {
  ready: false,
  initMs: 0,
  tablesLoaded: 0,
  totalTables: PARQUET_TABLES.length,
  bundleType: 'unknown',
};

let queryQueue: Promise<unknown> = Promise.resolve();
let queryCount = 0;
const latencyListeners = new Set<LatencyListener>();

export function subscribeLatency(listener: LatencyListener): () => void {
  latencyListeners.add(listener);
  return () => {
    latencyListeners.delete(listener);
  };
}

function notifyLatency(ms: number) {
  queryCount += 1;
  latencyListeners.forEach((fn) => fn(ms, queryCount));
}

function createDuckDbWorker(workerUrl: string): Worker {
  const absoluteUrl = new URL(workerUrl, window.location.href).href;
  try {
    return new Worker(absoluteUrl);
  } catch {
    const blob = new Blob([`importScripts(${JSON.stringify(absoluteUrl)});`], {
      type: 'text/javascript',
    });
    const blobUrl = URL.createObjectURL(blob);
    return new Worker(blobUrl);
  }
}

function normalizeValue(val: unknown): unknown {
  if (val === null || val === undefined) return null;
  if (typeof val === 'bigint') {
    const num = Number(val);
    return Number.isSafeInteger(num) ? num : val.toString();
  }
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  // DuckDB Arrow Decimal / Int128 objects sometimes expose toJSON or valueOf
  if (typeof val === 'object') {
    if (ArrayBuffer.isView(val)) {
      return Number(val.toString());
    }
    const obj = val as Record<string, unknown>;
    if (typeof obj.toJSON === 'function') {
      const jsonVal = obj.toJSON();
      if (typeof jsonVal === 'bigint') return Number(jsonVal);
      return jsonVal;
    }
  }
  return val;
}

export async function initDuckDB(
  onProgress?: (loaded: number, total: number, stage: string) => void
): Promise<EngineStatus> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const t0 = performance.now();
    onProgress?.(0, PARQUET_TABLES.length, 'Inicializando motor DuckDB-WASM…');

    const bundle = await duckdb.selectBundle(MANUAL_BUNDLES);
    const worker = createDuckDbWorker(bundle.mainWorker!);
    const logger = new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING);
    const db = new duckdb.AsyncDuckDB(logger, worker);

    const wasmAbsolute = new URL(bundle.mainModule, window.location.href).href;
    const pthreadAbsolute = bundle.pthreadWorker
      ? new URL(bundle.pthreadWorker, window.location.href).href
      : undefined;

    await db.instantiate(wasmAbsolute, pthreadAbsolute);
    const conn = await db.connect();

    const baseUrl = import.meta.env.BASE_URL || '/';
    const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;

    onProgress?.(0, PARQUET_TABLES.length, 'Descargando cubos Parquet (703 KB)…');

    let loadedCount = 0;
    const buffers = await Promise.all(
      PARQUET_TABLES.map(async (table) => {
        const url = `${normalizedBase}data/${table}.parquet`;
        const resp = await fetch(url);
        if (!resp.ok) {
          throw new Error(`No se pudo cargar ${table}.parquet (${resp.status} ${resp.statusText})`);
        }
        const arrayBuf = await resp.arrayBuffer();
        loadedCount += 1;
        onProgress?.(loadedCount, PARQUET_TABLES.length, `Cargado ${table}.parquet`);
        return { table, data: new Uint8Array(arrayBuf) };
      })
    );

    onProgress?.(PARQUET_TABLES.length, PARQUET_TABLES.length, 'Registrando vistas OLAP…');

    for (const { table, data } of buffers) {
      await db.registerFileBuffer(`${table}.parquet`, data);
      await conn.query(
        `CREATE OR REPLACE VIEW ${table} AS SELECT * FROM read_parquet('${table}.parquet')`
      );
    }

    dbInstance = db;
    connInstance = conn;

    const initMs = Math.round(performance.now() - t0);
    engineStatus = {
      ready: true,
      initMs,
      tablesLoaded: PARQUET_TABLES.length,
      totalTables: PARQUET_TABLES.length,
      bundleType: bundle.mainModule === duckdb_wasm_eh ? 'eh' : 'mvp',
    };
    return engineStatus;
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

export function getEngineStatus(): EngineStatus {
  return engineStatus;
}

export function runQuery<T = Record<string, unknown>>(sql: string): Promise<QueryResult<T>> {
  const exec = async (): Promise<QueryResult<T>> => {
    if (!connInstance || !dbInstance) {
      await initDuckDB();
    }
    const conn = connInstance!;
    const t0 = performance.now();
    const arrowTable = await conn.query(sql);
    const elapsedMs = Number((performance.now() - t0).toFixed(1));
    notifyLatency(elapsedMs);

    const columns = arrowTable.schema.fields.map((f) => f.name);
    const rawRows = arrowTable.toArray();
    const rows = rawRows.map((row) => {
      const jsonRow = typeof row.toJSON === 'function' ? row.toJSON() : row;
      const out: Record<string, unknown> = {};
      for (const col of columns) {
        out[col] = normalizeValue(jsonRow[col]);
      }
      return out as T;
    });

    return { rows, columns, elapsedMs };
  };

  const chained = queryQueue.then(exec, exec);
  queryQueue = chained.catch(() => undefined);
  return chained;
}

export function validateReadOnlySql(sql: string): { valid: boolean; reason?: string } {
  const stripped = sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .trim();

  if (!stripped) {
    return { valid: false, reason: 'La consulta SQL está vacía.' };
  }

  const allowedStarts = /^(SELECT|WITH|PIVOT|UNPIVOT|DESCRIBE|DESC|SHOW|SUMMARIZE|EXPLAIN)\b/i;
  if (!allowedStarts.test(stripped)) {
    return {
      valid: false,
      reason:
        'Solo se permiten consultas analíticas de solo lectura (SELECT, WITH, PIVOT, DESCRIBE, SHOW, SUMMARIZE, EXPLAIN).',
    };
  }

  const forbidden = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|ATTACH|DETACH|COPY|EXPORT|IMPORT|PRAGMA|CALL)\b/i;
  if (forbidden.test(stripped)) {
    return {
      valid: false,
      reason: 'Comando no permitido en la consola de solo lectura.',
    };
  }

  return { valid: true };
}
