import { AlertTriangle, BookOpen, ExternalLink, FileCheck2, ShieldCheck } from 'lucide-react';
import type { MetadataJson } from '../types';
import { formatDec, formatInt } from '../utils/format';

interface SqlAuditTabProps {
  metadata: MetadataJson | null;
}

export function SqlAuditTab({ metadata }: SqlAuditTabProps) {
  const r21_24 = metadata?.resumen_2021_2024;
  const r25 = metadata?.resumen_2025_preliminar;
  const porAnio = metadata?.resumen_por_anio ?? [];

  return (
    <div className="space-y-5">
      {/* Fuente oficial & Limites de interpretacion */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="editorial-card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0F4C81] dark:text-sky-400" />
            <h2 className="editorial-section-title">Fuente oficial y cobertura temporal</h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            VíaSegura analiza los microdatos oficiales publicados por el{' '}
            <strong className="text-slate-900 dark:text-white">
              Observatorio Nacional de Seguridad Vial (ONSV)
            </strong>{' '}
            del Ministerio de Transportes y Comunicaciones del Perú (registros consolidados de UPIAT–PNP).
          </p>
          <ul className="space-y-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            <li className="flex items-start gap-2">
              <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#0F4C81] dark:bg-sky-400 shrink-0" />
              <span>
                <strong className="text-slate-900 dark:text-white">Periodo consolidado (2021–2024):</strong>{' '}
                {r21_24
                  ? `${formatInt(r21_24.siniestros)} siniestros fatales, ${formatInt(r21_24.fallecidos)} fallecidos y ${formatInt(r21_24.lesionados)} lesionados.`
                  : 'cuatro años cerrados completos.'}
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#D97706] shrink-0" />
              <span>
                <strong className="text-slate-900 dark:text-white">Corte preliminar (2025*):</strong>{' '}
                {r25
                  ? `${formatInt(r25.siniestros)} siniestros y ${formatInt(r25.fallecidos)} fallecidos. `
                  : ''}
                Se incluye como opción en el selector de años para evitar mezclar un corte parcial con años cerrados.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0" />
              <span>
                <strong className="text-slate-900 dark:text-white">Cobertura territorial:</strong> 25 departamentos del Perú con coordenadas geográficas validadas al 100%.
              </span>
            </li>
          </ul>
        </div>

        <div className="editorial-card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#D97706]" />
            <h2 className="editorial-section-title">Cómo leer estos datos (límites de interpretación)</h2>
          </div>
          <ul className="space-y-2.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            <li className="flex items-start gap-2">
              <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#C81E1E] shrink-0" />
              <span>
                <strong className="text-slate-900 dark:text-white">Solo siniestros fatales:</strong>{' '}
                esta base registra eventos con al menos una persona fallecida; no incluye accidentes con solo daños materiales ni heridos leves.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#D97706] shrink-0" />
              <span>
                <strong className="text-slate-900 dark:text-white">Causas en investigación:</strong>{' '}
                alrededor del 48.7% de los fallecidos entre 2021 y 2024 aún figuran <em>en proceso de investigación</em>, por lo que el ranking de causas refleja únicamente los casos ya determinados.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-slate-500 shrink-0" />
              <span>
                <strong className="text-slate-900 dark:text-white">Conteos absolutos:</strong>{' '}
                las comparaciones por departamento muestran volumen absoluto y fallecidos por siniestro, no tasas ajustadas por población ni parque automotor.
              </span>
            </li>
          </ul>
        </div>
      </div>

      {/* Resumen Anual Oficial */}
      {porAnio.length > 0 && (
        <div className="editorial-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-[#0F4C81] dark:text-sky-400" />
              <h3 className="editorial-section-title">Resumen Anual Oficial (ONSV 2021–2025*)</h3>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300">
                  <th className="py-2.5 px-4 text-left font-bold uppercase tracking-wider">Año</th>
                  <th className="py-2.5 px-4 text-left font-bold uppercase tracking-wider">Estado</th>
                  <th className="py-2.5 px-4 text-right font-bold uppercase tracking-wider">Siniestros</th>
                  <th className="py-2.5 px-4 text-right font-bold uppercase tracking-wider">Fallecidos</th>
                  <th className="py-2.5 px-4 text-right font-bold uppercase tracking-wider">Lesionados</th>
                  <th className="py-2.5 px-4 text-right font-bold uppercase tracking-wider">Vehículos</th>
                  <th className="py-2.5 px-4 text-right font-bold uppercase tracking-wider">Personas</th>
                  <th className="py-2.5 px-4 text-right font-bold uppercase tracking-wider">Letalidad</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {porAnio.map((row) => (
                  <tr key={row.anio} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-mono font-bold text-slate-900 dark:text-white">
                      {row.anio}{row.es_preliminar ? '*' : ''}
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          row.es_preliminar
                            ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                            : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                        }`}
                      >
                        {row.es_preliminar ? 'Preliminar (parcial)' : 'Consolidado'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatInt(row.siniestros)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#C81E1E] dark:text-red-400">
                      {formatInt(row.fallecidos)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatInt(row.lesionados)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatInt(row.vehiculos)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatInt(row.personas)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatDec(row.letalidad_por_siniestro, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Documentacion tecnica en GitHub */}
      <div className="editorial-card p-5">
        <div className="flex items-center gap-2 mb-2">
          <BookOpen className="w-4 h-4 text-[#0F4C81] dark:text-sky-400" />
          <h3 className="editorial-section-title">Transparencia y Documentación Técnica</h3>
        </div>
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mb-3 leading-relaxed">
          Si eres perfil técnico o deseas auditar el modelo dimensional en Esquema Estrella, las consultas SQL OLAP,
          el pipeline de transformación y las pruebas automatizadas, toda la documentación está abierta en GitHub:
        </p>
        <div className="flex flex-wrap gap-2">
          {[
            { label: 'Arquitectura OLAP', href: 'https://github.com/Kiara1616/ViaSegura/blob/main/docs/ARQUITECTURA_OLAP.md' },
            { label: 'Esquema Estrella', href: 'https://github.com/Kiara1616/ViaSegura/blob/main/docs/ESQUEMA_ESTRELLA.md' },
            { label: 'Diccionario de Datos', href: 'https://github.com/Kiara1616/ViaSegura/blob/main/docs/DICCIONARIO_DATOS.md' },
            { label: 'Consultas SQL OLAP', href: 'https://github.com/Kiara1616/ViaSegura/blob/main/olap/queries.sql' },
          ].map((link) => (
            <a
              key={link.label}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#0F4C81] hover:text-[#0F4C81] dark:hover:text-sky-400 transition-colors"
            >
              {link.label}
              <ExternalLink className="w-3 h-3" />
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
