import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import type { ECharts, EChartsOption } from 'echarts';

interface EChartProps {
  option: EChartsOption;
  className?: string;
  style?: React.CSSProperties;
  loading?: boolean;
  onChartClick?: (params: {
    name: string;
    value: unknown;
    seriesName?: string;
    dataIndex?: number;
    data?: unknown;
  }) => void;
}

export function EChart({
  option,
  className = 'w-full h-[340px]',
  style,
  loading = false,
  onChartClick,
}: EChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<ECharts | null>(null);
  const clickHandlerRef = useRef(onChartClick);
  clickHandlerRef.current = onChartClick;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const instance = echarts.init(el, undefined, { renderer: 'canvas' });
    chartRef.current = instance;

    instance.on('click', (params: unknown) => {
      if (clickHandlerRef.current && params && typeof params === 'object') {
        const p = params as {
          name?: string;
          value?: unknown;
          seriesName?: string;
          dataIndex?: number;
          data?: unknown;
        };
        clickHandlerRef.current({
          name: p.name ?? '',
          value: p.value,
          seriesName: p.seriesName,
          dataIndex: p.dataIndex,
          data: p.data,
        });
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      if (chartRef.current && !chartRef.current.isDisposed()) {
        chartRef.current.resize();
      }
    });
    resizeObserver.observe(el);

    return () => {
      resizeObserver.disconnect();
      instance.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = chartRef.current;
    if (!instance || instance.isDisposed()) return;
    instance.setOption(option, { notMerge: true, lazyUpdate: false });
  }, [option]);

  useEffect(() => {
    const instance = chartRef.current;
    if (!instance || instance.isDisposed()) return;
    if (loading) {
      instance.showLoading('default', {
        text: 'Consultando DuckDB…',
        color: '#0F4C81',
        textColor: '#64748B',
        maskColor: 'rgba(248, 250, 252, 0.45)',
        fontSize: 12,
      });
    } else {
      instance.hideLoading();
    }
  }, [loading]);

  return <div ref={containerRef} className={className} style={style} />;
}
