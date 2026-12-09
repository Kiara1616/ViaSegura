export function formatInt(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return new Intl.NumberFormat('es-PE', { maximumFractionDigits: 0 }).format(Math.round(value));
}

export function formatDec(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return new Intl.NumberFormat('es-PE', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatPct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${formatDec(value, digits)}%`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function escapeSqlString(val: string): string {
  return `'${val.replace(/'/g, "''")}'`;
}

export function exportRowsToCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): void {
  const escapeCell = (v: string | number | boolean | null | undefined): string => {
    if (v === null || v === undefined) return '';
    const str = String(v);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ];

  // UTF-8 BOM for clean Spanish characters in Excel
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function getChartThemeTokens(isDark: boolean) {
  return {
    textPrimary: isDark ? '#F1F5F9' : '#0F172A',
    textSecondary: isDark ? '#94A3B8' : '#475569',
    textMuted: isDark ? '#64748B' : '#94A3B8',
    gridLine: isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)',
    axisLine: isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.16)',
    tooltipBg: isDark ? 'rgba(24, 27, 34, 0.97)' : 'rgba(255, 255, 255, 0.98)',
    tooltipBorder: isDark ? '#2A2F3A' : '#CBD5E1',
    steel: isDark ? '#4E9AF1' : '#0F4C81',
    steelMuted: isDark ? '#23354D' : '#CBD5E1',
    crimson: isDark ? '#F87171' : '#C81E1E',
    amber: isDark ? '#FBBF24' : '#D97706',
    teal: isDark ? '#2DD4BF' : '#0D9488',
    slate: isDark ? '#64748B' : '#64748B',
    surface: isDark ? '#181B22' : '#FFFFFF',
    mapBorder: isDark ? '#343A46' : '#FFFFFF',
    mapAreaEmpty: isDark ? '#222630' : '#E2E8F0',
  };
}
