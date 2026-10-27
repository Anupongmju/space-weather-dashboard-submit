import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import ReactECharts from 'echarts-for-react'
import { useTheme } from '../../context/ThemeContext'
import {
  fetchRealtimeSolarEvent,
  SolarEventData,
  LascoFrame
} from '../../services/solarEventService'
import LoadingSpinner from '../../components/ui/LoadingSpinner'
import { createTimeAxisLabel } from '../../utils/chartHelpers'
import { formatPowerOf10 } from '../../utils/formatters'
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  Activity,
  Maximize2,
  Minimize2,
  RefreshCw,
  Radio
} from 'lucide-react'

// 8 Integral Proton channels matching StandardOverview.tsx & GOES SGPS
const PROTON_CHANNELS = [
  { key: 'p1' as const, label: '>=1 MeV', color: '#60A5FA' },
  { key: 'p5' as const, label: '>=5 MeV', color: '#34D399' },
  { key: 'p10' as const, label: '>=10 MeV', color: '#FBBF24' },
  { key: 'p30' as const, label: '>=30 MeV', color: '#F59E0B' },
  { key: 'p50' as const, label: '>=50 MeV', color: '#38BDF8' },
  { key: 'p60' as const, label: '>=60 MeV', color: '#F97316' },
  { key: 'p100' as const, label: '>=100 MeV', color: '#F87171' },
  { key: 'p500' as const, label: '>=500 MeV', color: '#C084FC' },
]

const safeLog = (val: any) => {
  if (val === null || val === undefined) return null
  const n = Number(val)
  return !isNaN(n) && n > 0 ? n : null
}

// ── Memoized Timeline Chart Component (NEVER re-renders during frame playback!) ──
interface TimelineChartProps {
  data: SolarEventData
  isLight: boolean
  onChartClick: (params: any) => void
  chartHeight: number
  minTime: number
  maxTime: number
}

const TimelineChart = React.memo(function TimelineChart({
  data,
  isLight,
  onChartClick,
  chartHeight,
  minTime,
  maxTime,
}: TimelineChartProps) {
  const unifiedOption = useMemo(() => {
    if (!data) return {}

    const usableH = chartHeight - 55
    const gap = Math.max(16, Math.round(usableH * 0.035))
    const totalNet = usableH - 4 * gap
    const hGrid = Math.round(totalNet * 0.19)
    const hProton = totalNet - 4 * hGrid

    const top0 = 22
    const top1 = top0 + hGrid + gap
    const top2 = top1 + hProton + gap
    const top3 = top2 + hGrid + gap
    const top4 = top3 + hGrid + gap

    // 5 Stacked Grids proportionally scaled to canvas height
    const GRIDS = [
      { top: top0, left: 88, right: 55, height: hGrid },   // Grid 0: X-Ray
      { top: top1, left: 88, right: 55, height: hProton },  // Grid 1: Proton Flux
      { top: top2, left: 88, right: 55, height: hGrid },   // Grid 2: Solar Wind
      { top: top3, left: 88, right: 55, height: hGrid },   // Grid 3: IMF MAG
      { top: top4, left: 88, right: 55, height: hGrid },   // Grid 4: Neutron Monitor
    ]

    const legTop0 = Math.max(4, top0 - 18)
    const legTop1 = top1 - 18
    const legTop2 = top2 - 18
    const legTop3 = top3 - 18
    const legTop4 = top4 - 18

    const commonSplitLine = {
      show: true,
      lineStyle: {
        color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.07)',
        type: 'dashed' as const,
      },
    }

    // Shared X-Axis for all 5 grids (only bottom grid 4 has labels)
    const makeXAxis = (gridIdx: number, showLabel: boolean) => ({
      gridIndex: gridIdx,
      type: 'time' as const,
      min: minTime,
      max: maxTime,
      axisLine: { lineStyle: { color: isLight ? '#94A3B8' : '#334155' } },
      axisTick: { show: showLabel },
      axisLabel: showLabel
        ? createTimeAxisLabel(isLight, true)
        : { show: false },
      splitLine: commonSplitLine,
    })

    // Helper to keep all instrument data flush and synchronized with [minTime, maxTime]
    const filterTime = <T extends { time: string }>(list: T[]) =>
      list.filter((d) => {
        const t = new Date(d.time).getTime()
        return t >= minTime && t <= maxTime
      })

    // Data series arrays
    const xrayFiltered = filterTime(data.xray)
    const xrayLong = xrayFiltered.map((d) => [new Date(d.time).getTime(), safeLog(d.xrs_long)])
    const xrayShort = xrayFiltered.map((d) => [new Date(d.time).getTime(), safeLog(d.xrs_short)])

    const swFiltered = filterTime(data.solar_wind)
    const swSpeed = swFiltered.map((d, i, arr) => {
      const t = new Date(d.time).getTime()
      const curr = d.speed
      if (curr === null || curr === undefined) return [t, null]

      const prev = arr[i - 1]?.speed
      const next = arr[i + 1]?.speed
      if (
        prev !== null &&
        prev !== undefined &&
        next !== null &&
        next !== undefined
      ) {
        if (Math.abs(curr - prev) > 80 && Math.abs(curr - next) > 80 && Math.abs(prev - next) < 30) {
          return [t, Number(((prev + next) / 2).toFixed(1))]
        }
      }
      return [t, curr]
    })

    const swDensity = swFiltered.map((d, i, arr) => {
      const t = new Date(d.time).getTime()
      const curr = d.density
      if (curr === null || curr === undefined) return [t, null]

      const prev = arr[i - 1]?.density
      const next = arr[i + 1]?.density
      if (
        prev !== null &&
        prev !== undefined &&
        next !== null &&
        next !== undefined
      ) {
        if (curr - prev > 15 && curr - next > 15) {
          return [t, Number(((prev + next) / 2).toFixed(2))]
        }
      }
      return [t, curr]
    })

    const magFiltered = filterTime(data.mag)
    const magBt = magFiltered.map((d) => [new Date(d.time).getTime(), d.bt])
    const magBz = magFiltered.map((d) => [new Date(d.time).getTime(), d.bz])

    const nmFiltered = filterTime(data.neutron_monitor)
    const nmRate = nmFiltered.map((d) => {
      const raw = d.relative_percent
      const val =
        raw !== null && raw !== undefined
          ? raw >= 50
            ? raw - 100
            : raw
          : null
      return [new Date(d.time).getTime(), val !== null ? Number(val.toFixed(2)) : null]
    })

    return {
      animation: false,
      tooltip: {
        trigger: 'axis',
        axisPointer: {
          type: 'line',
          lineStyle: { color: '#0EA5E9', width: 1.5 },
        },
        backgroundColor: isLight ? 'rgba(255, 255, 255, 0.98)' : 'rgba(11, 19, 43, 0.98)',
        borderColor: isLight ? '#CBD5E1' : '#1E293B',
        borderWidth: 1,
        padding: 12,
        textStyle: { color: isLight ? '#0F172A' : '#F8FAFC', fontSize: 12 },
        formatter: (params: any[]) => {
          if (!params || !params.length) return ''
          const ts = Array.isArray(params[0].value) ? params[0].value[0] : params[0].value
          const dateStr = new Date(ts).toUTCString()

          let xrayHtml = ''
          let protonHtml = ''
          let swHtml = ''
          let magHtml = ''
          let nmHtml = ''

          params.forEach((p) => {
            if (!p || p.value === undefined) return
            const val = Array.isArray(p.value) ? p.value[1] : p.value
            if (val === undefined || val === null) return

            const isNm = p.seriesName.includes('Cosmic') || p.seriesName.includes('Neutron') || p.seriesName.includes('NM')
            const valStr =
              typeof val === 'number'
                ? isNm
                  ? `${val > 0 ? '+' : ''}${val.toFixed(2)}%`
                  : val >= 1000 || val < 0.01
                    ? val.toExponential(2)
                    : val.toFixed(1)
                : val

            const line = `<div style="display:flex; justify-content:space-between; gap:16px; margin:2px 0;">
              <span><span style="color:${p.color}; margin-right:5px;">●</span>${p.seriesName}</span>
              <strong style="font-family:monospace; color:${p.color || '#38BDF8'};">${valStr}</strong>
            </div>`

            if (p.seriesName.includes('Å') || p.seriesName.includes('XRS')) xrayHtml += line
            else if (p.seriesName.startsWith('>=') || p.seriesName.includes('MeV') || p.seriesName.includes('P >') || p.seriesName.includes('P>')) protonHtml += line
            else if (p.seriesName.includes('Speed') || p.seriesName.includes('Density')) swHtml += line
            else if (p.seriesName.includes('Bt') || p.seriesName.includes('Bz')) magHtml += line
            else if (p.seriesName.includes('Cosmic') || p.seriesName.includes('Neutron') || p.seriesName.includes('PSNM') || p.seriesName.includes('Thule') || p.seriesName.includes('OULU') || p.seriesName.includes('NM')) nmHtml += line
          })

          return `
            <div style="font-family: var(--font-mono); font-size: 11.5px; min-width: 270px;">
              <div style="color: #94A3B8; border-bottom: 1px solid rgba(255,255,255,0.15); padding-bottom: 4px; margin-bottom: 6px; font-weight: 700;">
                ⏱ ${dateStr}
              </div>
              ${xrayHtml ? `<div style="margin-top:4px;"><strong style="color:#38BDF8;">X-RAY FLUX</strong>${xrayHtml}</div>` : ''}
              ${protonHtml ? `<div style="margin-top:6px;"><strong style="color:#FBBF24;">PROTON FLUX</strong>${protonHtml}</div>` : ''}
              ${swHtml ? `<div style="margin-top:6px;"><strong style="color:#34D399;">SOLAR WIND</strong>${swHtml}</div>` : ''}
              ${magHtml ? `<div style="margin-top:6px;"><strong style="color:#C084FC;">IMF MAGNETIC</strong>${magHtml}</div>` : ''}
              ${nmHtml ? `<div style="margin-top:6px;"><strong style="color:#818CF8;">NM VARIATION (ΔN/N₀)</strong>${nmHtml}</div>` : ''}
            </div>
          `
        },
      },
      axisPointer: {
        link: [{ xAxisIndex: [0, 1, 2, 3, 4] }],
        snap: false,
      },
      dataZoom: [
        {
          type: 'inside',
          xAxisIndex: [0, 1, 2, 3, 4],
          zoomOnMouseWheel: true,
          moveOnMouseMove: true,
          moveOnMouseWheel: true,
        },
      ],
      legend: [
        {
          show: true,
          top: legTop0,
          right: 75,
          icon: 'roundRect',
          itemGap: 10,
          itemWidth: 8,
          itemHeight: 3,
          textStyle: { color: isLight ? '#475569' : '#CBD5E1', fontSize: 9, fontFamily: 'var(--font-mono)' },
          data: ['1-8 Å (Long)', '0.5-4 Å (Short)'],
        },
        {
          show: true,
          top: legTop1,
          right: 65,
          icon: 'roundRect',
          itemGap: 6,
          itemWidth: 7,
          itemHeight: 3,
          textStyle: { color: isLight ? '#475569' : '#CBD5E1', fontSize: 8.5, fontFamily: 'var(--font-mono)' },
          data: PROTON_CHANNELS.map((ch) => ch.label),
        },
        {
          show: true,
          top: legTop2,
          right: 65,
          icon: 'roundRect',
          itemGap: 10,
          itemWidth: 8,
          itemHeight: 3,
          textStyle: { color: isLight ? '#475569' : '#CBD5E1', fontSize: 9, fontFamily: 'var(--font-mono)' },
          data: ['SW Speed', 'Density'],
        },
        {
          show: true,
          top: legTop3,
          right: 65,
          icon: 'roundRect',
          itemGap: 10,
          itemWidth: 8,
          itemHeight: 3,
          textStyle: { color: isLight ? '#475569' : '#CBD5E1', fontSize: 9, fontFamily: 'var(--font-mono)' },
          data: ['Bt', 'Bz'],
        },
        {
          show: true,
          top: legTop4,
          right: 65,
          icon: 'roundRect',
          itemGap: 10,
          itemWidth: 8,
          itemHeight: 3,
          textStyle: { color: isLight ? '#475569' : '#CBD5E1', fontSize: 9, fontFamily: 'var(--font-mono)' },
          data: ['NM Variation (%)'],
        },
      ],
      grid: GRIDS,
      xAxis: [
        makeXAxis(0, false),
        makeXAxis(1, false),
        makeXAxis(2, false),
        makeXAxis(3, false),
        makeXAxis(4, true), // Bottom grid has time labels
      ],
      yAxis: [
        // 0: X-Ray (Grid 0, Left)
        {
          gridIndex: 0,
          type: 'log',
          min: 1e-9,
          max: 1e-3,
          name: 'X-Ray (W/m²)',
          nameLocation: 'middle',
          nameGap: 54,
          nameTextStyle: {
            color: isLight ? '#0284C7' : '#38BDF8',
            fontSize: 11,
            fontWeight: 700,
            fontFamily: 'var(--font-sans, system-ui, sans-serif)',
          },
          axisLabel: {
            color: isLight ? '#475569' : '#CBD5E1',
            formatter: formatPowerOf10,
          },
          splitLine: commonSplitLine,
        },
        // 1: Proton (Grid 1)
        {
          gridIndex: 1,
          type: 'log',
          scale: true,
          name: 'Proton Flux (pfu)',
          nameLocation: 'middle',
          nameGap: 54,
          nameTextStyle: {
            color: isLight ? '#D97706' : '#FBBF24',
            fontSize: 11,
            fontWeight: 700,
            fontFamily: 'var(--font-sans, system-ui, sans-serif)',
          },
          axisLabel: {
            color: isLight ? '#475569' : '#CBD5E1',
            formatter: formatPowerOf10,
          },
          splitLine: commonSplitLine,
        },
        // 2: Solar Wind Speed (Grid 2, Left)
        {
          gridIndex: 2,
          type: 'value',
          scale: true,
          name: 'SW Speed (km/s)',
          nameLocation: 'middle',
          nameGap: 52,
          nameTextStyle: {
            color: '#34D399',
            fontSize: 11,
            fontWeight: 700,
            fontFamily: 'var(--font-sans, system-ui, sans-serif)',
          },
          axisLabel: { color: isLight ? '#059669' : '#34D399' },
          splitLine: commonSplitLine,
        },
        // 3: Solar Wind Density (Grid 2, Right)
        {
          gridIndex: 2,
          type: 'value',
          position: 'right',
          scale: true,
          name: 'Density (p/cm³)',
          nameLocation: 'middle',
          nameGap: 36,
          nameTextStyle: {
            color: '#F59E0B',
            fontSize: 10.5,
            fontWeight: 700,
            fontFamily: 'var(--font-sans, system-ui, sans-serif)',
          },
          axisLabel: { color: isLight ? '#B45309' : '#FBBF24' },
          splitLine: { show: false },
        },
        // 4: IMF Mag (Grid 3)
        {
          gridIndex: 3,
          type: 'value',
          scale: true,
          name: 'Bt & Bz (nT)',
          nameLocation: 'middle',
          nameGap: 48,
          nameTextStyle: {
            color: isLight ? '#9333EA' : '#C084FC',
            fontSize: 11,
            fontWeight: 700,
            fontFamily: 'var(--font-sans, system-ui, sans-serif)',
          },
          axisLabel: { color: isLight ? '#475569' : '#CBD5E1' },
          splitLine: commonSplitLine,
        },
        // 5: Neutron Monitor (Grid 4)
        {
          gridIndex: 4,
          type: 'value',
          scale: true,
          name: 'NM Variation (%)',
          nameLocation: 'middle',
          nameGap: 54,
          nameTextStyle: {
            color: isLight ? '#4F46E5' : '#818CF8',
            fontSize: 11,
            fontWeight: 700,
            fontFamily: 'var(--font-sans, system-ui, sans-serif)',
          },
          axisLabel: {
            color: isLight ? '#475569' : '#CBD5E1',
            fontFamily: 'var(--font-mono), monospace',
            fontSize: 10,
            formatter: (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`,
          },
          splitLine: commonSplitLine,
        },
        // 6: X-Ray Flare Classes (Grid 0, Right)
        {
          gridIndex: 0,
          type: 'log',
          min: 1e-9,
          max: 1e-3,
          position: 'right',
          splitLine: { show: false },
          axisLine: {
            show: true,
            lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.15)' },
          },
          axisTick: {
            show: true,
            lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.15)' },
          },
          axisLabel: {
            fontFamily: 'var(--font-mono), monospace',
            fontSize: 10.5,
            fontWeight: 800,
            margin: 6,
            formatter: (v: number) => {
              if (v >= 0.8e-3 && v <= 1.2e-3) return '{x10|X10}'
              if (v >= 0.8e-4 && v <= 1.2e-4) return '{x|X}'
              if (v >= 0.8e-5 && v <= 1.2e-5) return '{m|M}'
              if (v >= 0.8e-6 && v <= 1.2e-6) return '{c|C}'
              if (v >= 0.8e-7 && v <= 1.2e-7) return '{b|B}'
              if (v >= 0.8e-8 && v <= 1.2e-8) return '{a|A}'
              return ''
            },
            rich: {
              x10: { color: '#EF4444', fontWeight: 800, fontSize: 10, fontFamily: 'var(--font-mono)' },
              x: { color: '#F87171', fontWeight: 800, fontSize: 10, fontFamily: 'var(--font-mono)' },
              m: { color: '#F59E0B', fontWeight: 800, fontSize: 10, fontFamily: 'var(--font-mono)' },
              c: { color: '#06B6D4', fontWeight: 800, fontSize: 10, fontFamily: 'var(--font-mono)' },
              b: { color: '#3B82F6', fontWeight: 800, fontSize: 10, fontFamily: 'var(--font-mono)' },
              a: { color: isLight ? '#64748B' : '#94A3B8', fontWeight: 800, fontSize: 10, fontFamily: 'var(--font-mono)' },
            },
          },
        },
      ],
      series: [
        // ── Grid 0: X-Ray ──
        {
          name: '1-8 Å (Long)',
          type: 'line',
          xAxisIndex: 0,
          yAxisIndex: 0,
          showSymbol: false,
          connectNulls: true,
          data: xrayLong,
          lineStyle: { color: '#EF4444', width: 2 },
          itemStyle: { color: '#EF4444' },
        },
        {
          name: '0.5-4 Å (Short)',
          type: 'line',
          xAxisIndex: 0,
          yAxisIndex: 0,
          showSymbol: false,
          connectNulls: true,
          data: xrayShort,
          lineStyle: { color: '#38BDF8', width: 1.5 },
          itemStyle: { color: '#38BDF8' },
        },

        // ── Grid 1: Proton Flux (All 8 channels) ──
        ...PROTON_CHANNELS.map((ch) => ({
          name: ch.label,
          type: 'line' as const,
          xAxisIndex: 1,
          yAxisIndex: 1,
          showSymbol: false,
          connectNulls: true,
          data: filterTime(data.proton).map((d) => [new Date(d.time).getTime(), safeLog(d[ch.key])]),
          lineStyle: { color: ch.color, width: ch.key === 'p10' ? 2.2 : 1.6 },
          itemStyle: { color: ch.color },
        })),

        // ── Grid 2: Solar Wind ──
        {
          name: 'SW Speed',
          type: 'line',
          xAxisIndex: 2,
          yAxisIndex: 2,
          showSymbol: false,
          connectNulls: true,
          data: swSpeed,
          lineStyle: { color: '#34D399', width: 2.2 },
          itemStyle: { color: '#34D399' },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(52, 211, 153, 0.3)' },
                { offset: 1, color: 'rgba(52, 211, 153, 0.02)' },
              ],
            },
          },
        },
        {
          name: 'Density',
          type: 'line',
          xAxisIndex: 2,
          yAxisIndex: 3,
          showSymbol: false,
          connectNulls: true,
          data: swDensity,
          lineStyle: { color: '#F59E0B', width: 1.8 },
          itemStyle: { color: '#F59E0B' },
        },

        // ── Grid 3: IMF MAG ──
        {
          name: 'Bt',
          type: 'line',
          xAxisIndex: 3,
          yAxisIndex: 4,
          showSymbol: false,
          connectNulls: true,
          data: magBt,
          lineStyle: { color: '#C084FC', width: 2 },
          itemStyle: { color: '#C084FC' },
        },
        {
          name: 'Bz',
          type: 'line',
          xAxisIndex: 3,
          yAxisIndex: 4,
          showSymbol: false,
          connectNulls: true,
          data: magBz,
          lineStyle: { color: '#38BDF8', width: 2.2 },
          itemStyle: { color: '#38BDF8' },
          areaStyle: {
            origin: 'auto',
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(56, 189, 248, 0.3)' },
                { offset: 1, color: 'rgba(56, 189, 248, 0.03)' },
              ],
            },
          },
          markLine: {
            data: [{ yAxis: 0 }],
            lineStyle: { color: 'rgba(239, 68, 68, 0.6)', type: 'dashed', width: 1.2 },
            symbol: ['none', 'none'],
            label: { show: false },
          },
        },

        // ── Grid 4: Neutron Monitor ──
        {
          name: 'NM Variation (%)',
          type: 'line',
          xAxisIndex: 4,
          yAxisIndex: 5,
          showSymbol: false,
          connectNulls: true,
          data: nmRate,
          lineStyle: { color: '#818CF8', width: 2.2 },
          itemStyle: { color: '#818CF8' },
          markLine: {
            data: [{ yAxis: 0 }],
            lineStyle: {
              color: isLight ? 'rgba(0, 0, 0, 0.45)' : 'rgba(255, 255, 255, 0.5)',
              type: 'dashed',
              width: 1.5,
            },
            symbol: ['none', 'none'],
            label: {
              show: true,
              formatter: '0% Baseline',
              position: 'insideEndTop',
              color: isLight ? '#64748B' : '#94A3B8',
              fontSize: 9.5,
              fontFamily: 'monospace',
            },
          },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(129, 140, 248, 0.25)' },
                { offset: 1, color: 'rgba(129, 140, 248, 0.02)' },
              ],
            },
          },
        },
      ],
    }
  }, [data, isLight, chartHeight, minTime, maxTime])

  const onEvents = useMemo(
    () => ({
      click: onChartClick,
    }),
    [onChartClick]
  )

  return (
    <ReactECharts
      option={unifiedOption}
      style={{ height: '100%', width: '100%' }}
      onEvents={onEvents}
      notMerge={false}
      lazyUpdate={true}
    />
  )
})

// ── Main Page Component: Real-time Solar Event ──
export default function SolarEventRealtime() {
  const { theme } = useTheme()
  const isLight = theme === 'light'
  const { i18n } = useTranslation()
  const isThai = i18n.language.startsWith('th')

  const [data, setData] = useState<SolarEventData | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date>(new Date())
  const [currentFrameIdx, setCurrentFrameIdx] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1) // 0.5x, 1x, 2x, 5x
  const [selectedImgModal, setSelectedImgModal] = useState<{ url: string; title: string } | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [isDraggingCursor, setIsDraggingCursor] = useState(false)
  const [windowHeight, setWindowHeight] = useState(
    typeof window !== 'undefined' ? window.innerHeight : 900
  )

  useEffect(() => {
    const handleResize = () => setWindowHeight(window.innerHeight)
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  const chartHeight = useMemo(() => {
    if (!isFullscreen) return 640
    return Math.max(640, windowHeight - 145)
  }, [isFullscreen, windowHeight])

  const timerRef = useRef<any>(null)
  const dashboardWrapperRef = useRef<HTMLDivElement>(null)
  const chartContainerRef = useRef<HTMLDivElement>(null)

  // Hardware-accelerated canvas refs & in-memory image caches
  const c2CanvasRef = useRef<HTMLCanvasElement>(null)
  const c3CanvasRef = useRef<HTMLCanvasElement>(null)
  const c2CacheRef = useRef<Map<number, HTMLImageElement>>(new Map())
  const c3CacheRef = useRef<Map<number, HTMLImageElement>>(new Map())
  const currentFrameIdxRef = useRef(currentFrameIdx)
  currentFrameIdxRef.current = currentFrameIdx
  const [selectedDays, setSelectedDays] = useState<1 | 3 | 7>(1)

  // Load Real-time dataset
  const loadData = useCallback(async (isManual = false, overrideDays?: 1 | 3 | 7) => {
    const daysToFetch = overrideDays ?? selectedDays
    if (isManual) setRefreshing(true)
    try {
      const res = await fetchRealtimeSolarEvent(daysToFetch)
      setData(res)
      setLastRefreshedAt(new Date())
      if (res && res.frames && res.frames.length > 0) {
        c2CacheRef.current.clear()
        c3CacheRef.current.clear()
        setCurrentFrameIdx(res.frames.length - 1)
      }
    } catch (err) {
      console.error('Failed to load realtime solar event data:', err)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [selectedDays])

  useEffect(() => {
    loadData(false, selectedDays)
  }, [selectedDays, loadData])

  useEffect(() => {
    // Auto-refresh every 60 seconds
    const interval = setInterval(() => {
      loadData(false, selectedDays)
    }, 60000)
    return () => clearInterval(interval)
  }, [loadData, selectedDays])

  const frames = useMemo(() => data?.frames || [], [data])
  const currentFrame: LascoFrame | undefined = frames[currentFrameIdx]

  // Dynamic time boundaries for live data
  const { minTime, maxTime } = useMemo(() => {
    if (!frames.length) {
      const now = Date.now()
      return { minTime: now - 86400000, maxTime: now }
    }
    const tStart = new Date(frames[0].timestamp).getTime()
    const tEnd = new Date(frames[frames.length - 1].timestamp).getTime()
    return { minTime: tStart, maxTime: tEnd }
  }, [frames])

  // Synchronous GPU Canvas Frame Rendering
  const drawFrame = useCallback(
    (idx: number) => {
      if (!frames.length || idx < 0 || idx >= frames.length) return
      const frame = frames[idx]
      if (!frame) return

      // --- Draw C2 Canvas ---
      const c2Canvas = c2CanvasRef.current
      if (c2Canvas && frame.c2_url) {
        let img = c2CacheRef.current.get(idx)
        if (!img) {
          img = new Image()
          img.src = frame.c2_url
          c2CacheRef.current.set(idx, img)
        }
        if (img.complete && img.naturalWidth > 0) {
          const ctx = c2Canvas.getContext('2d')
          if (ctx) ctx.drawImage(img, 0, 0, 512, 512)
        } else {
          img.onload = () => {
            if (currentFrameIdxRef.current === idx && c2CanvasRef.current) {
              const ctx = c2CanvasRef.current.getContext('2d')
              if (ctx) ctx.drawImage(img!, 0, 0, 512, 512)
            }
          }
        }
      }

      // --- Draw C3 Canvas ---
      const c3Canvas = c3CanvasRef.current
      if (c3Canvas && frame.c3_url) {
        let img = c3CacheRef.current.get(idx)
        if (!img) {
          img = new Image()
          img.src = frame.c3_url
          c3CacheRef.current.set(idx, img)
        }
        if (img.complete && img.naturalWidth > 0) {
          const ctx = c3Canvas.getContext('2d')
          if (ctx) ctx.drawImage(img, 0, 0, 512, 512)
        } else {
          img.onload = () => {
            if (currentFrameIdxRef.current === idx && c3CanvasRef.current) {
              const ctx = c3CanvasRef.current.getContext('2d')
              if (ctx) ctx.drawImage(img!, 0, 0, 512, 512)
            }
          }
        }
      }
    },
    [frames]
  )

  useEffect(() => {
    drawFrame(currentFrameIdx)
  }, [currentFrameIdx, drawFrame])

  // Forward Preload Buffer
  useEffect(() => {
    if (!frames.length) return
    const forwardCount = isPlaying ? 35 : 20
    const start = Math.max(0, currentFrameIdx - 2)
    const end = Math.min(frames.length, currentFrameIdx + forwardCount)

    for (let i = start; i < end; i++) {
      const f = frames[i]
      if (f?.c2_url && !c2CacheRef.current.has(i)) {
        const img = new Image()
        img.src = f.c2_url
        c2CacheRef.current.set(i, img)
      }
      if (f?.c3_url && !c3CacheRef.current.has(i)) {
        const img = new Image()
        img.src = f.c3_url
        c3CacheRef.current.set(i, img)
      }
    }
  }, [currentFrameIdx, frames, isPlaying])

  const currentTimestampMs = useMemo(() => {
    if (!currentFrame) return maxTime
    return new Date(currentFrame.timestamp).getTime()
  }, [currentFrame, maxTime])

  // Fast percentage across dynamic time axis for 60 FPS CSS cursor
  const timeRatio = useMemo(() => {
    if (maxTime <= minTime) return 0
    return Math.max(0, Math.min(1, (currentTimestampMs - minTime) / (maxTime - minTime)))
  }, [currentTimestampMs, minTime, maxTime])

  // Playback loop (0.5x=200ms, 1x=100ms, 2x=50ms, 5x=28ms)
  useEffect(() => {
    if (isPlaying && frames.length > 0) {
      const intervalMs =
        playbackSpeed === 0.5 ? 200 :
        playbackSpeed === 1 ? 100 :
        playbackSpeed === 2 ? 50 : 28

      timerRef.current = setInterval(() => {
        setCurrentFrameIdx((prev) => (prev + 1 >= frames.length ? 0 : prev + 1))
      }, intervalMs)
    } else if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current)
        timerRef.current = null
      }
    }
  }, [isPlaying, frames.length, playbackSpeed])

  // Keyboard navigation (Space: Play/Pause, Left/Right: Frame step)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return
      if (e.code === 'Space') {
        e.preventDefault()
        setIsPlaying((p) => !p)
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault()
        setIsPlaying(false)
        setCurrentFrameIdx((prev) => Math.max(0, prev - 1))
      } else if (e.code === 'ArrowRight') {
        e.preventDefault()
        setIsPlaying(false)
        setCurrentFrameIdx((prev) => Math.min(frames.length - 1, prev + 1))
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [frames.length])

  // Seek to closest frame by timestamp (for 2-way sync from charts)
  const seekToTimestamp = useCallback(
    (timestampMs: number) => {
      if (!frames.length) return
      let closestIdx = 0
      let minDiff = Infinity
      for (let i = 0; i < frames.length; i++) {
        const diff = Math.abs(new Date(frames[i].timestamp).getTime() - timestampMs)
        if (diff < minDiff) {
          minDiff = diff
          closestIdx = i
        }
      }
      setCurrentFrameIdx(closestIdx)
    },
    [frames]
  )

  // Chart click handler to seek frame
  const handleChartClick = useCallback(
    (params: any) => {
      let clickedTime: number | null = null
      if (params && params.value) {
        if (Array.isArray(params.value)) {
          clickedTime = new Date(params.value[0]).getTime()
        } else if (typeof params.value === 'string' || typeof params.value === 'number') {
          clickedTime = new Date(params.value).getTime()
        }
      }
      if (clickedTime && !isNaN(clickedTime)) {
        seekToTimestamp(clickedTime)
      }
    },
    [seekToTimestamp]
  )

  // Interactive Dragging on the Pink Timeline Line
  useEffect(() => {
    if (!isDraggingCursor) return

    const handlePointerMove = (e: PointerEvent) => {
      if (!chartContainerRef.current) return
      const rect = chartContainerRef.current.getBoundingClientRect()
      const mouseX = e.clientX - rect.left
      const gridLeft = 88
      const gridRight = 55
      const gridWidth = rect.width - gridLeft - gridRight
      if (gridWidth <= 0) return

      const ratio = Math.max(0, Math.min(1, (mouseX - gridLeft) / gridWidth))
      const targetTime = minTime + ratio * (maxTime - minTime)
      seekToTimestamp(targetTime)
    }

    const handlePointerUp = () => {
      setIsDraggingCursor(false)
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
    }
  }, [isDraggingCursor, seekToTimestamp, minTime, maxTime])

  // Fullscreen toggle for entire dashboard
  const toggleFullscreen = () => {
    if (!dashboardWrapperRef.current) return
    if (!document.fullscreenElement) {
      dashboardWrapperRef.current.requestFullscreen().catch((err) => console.error(err))
      setIsFullscreen(true)
    } else {
      document.exitFullscreen().catch((err) => console.error(err))
      setIsFullscreen(false)
    }
  }

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement))
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  if (loading || !data) {
    return (
      <div style={{ padding: '60px 20px', textAlign: 'center' }}>
        <LoadingSpinner text="Fetching Live SOHO LASCO & Real-time Space Weather..." />
      </div>
    )
  }

  return (
    <div
      ref={dashboardWrapperRef}
      style={{
        maxWidth: isFullscreen ? '100%' : 1800,
        height: isFullscreen ? '100vh' : undefined,
        margin: '0 auto',
        padding: isFullscreen ? '8px 16px 8px' : '10px 18px 12px',
        color: isLight ? '#0F172A' : '#F8FAFC',
        fontFamily: 'var(--font-sans, system-ui, sans-serif)',
        background: isFullscreen ? (isLight ? '#F1F5F9' : '#060B18') : 'transparent',
        overflow: isFullscreen ? 'hidden' : undefined,
        boxSizing: 'border-box',
        display: isFullscreen ? 'flex' : undefined,
        flexDirection: isFullscreen ? 'column' : undefined,
      }}
    >
      {/* Page Header (Compact) with Event / Real-time Switcher */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          marginBottom: isFullscreen ? 4 : 10,
          paddingBottom: isFullscreen ? 4 : 8,
          borderBottom: isLight ? '1px solid rgba(99, 102, 241, 0.15)' : '1px solid rgba(255, 255, 255, 0.08)',
          flexShrink: 0,
        }}
      >
        {/* Title */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <h1
            style={{
              fontFamily: "'Orbitron', var(--font-sans), monospace",
              fontSize: isFullscreen ? 16 : 18,
              fontWeight: 800,
              color: isLight ? '#0C1E35' : '#F8FAFC',
              margin: 0,
              letterSpacing: '0.4px',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span
              style={{
                display: 'inline-block',
                width: 4,
                height: isFullscreen ? 15 : 18,
                background: 'linear-gradient(to bottom, #10B981, #06B6D4)',
                borderRadius: 2,
              }}
            />
            {isThai ? 'เหตุการณ์สุริยะเรียลไทม์: SOHO LASCO & ไทม์ไลน์หลายเครื่องมือ' : 'SOLAR EVENT: REAL-TIME SOHO LASCO & MULTI-INSTRUMENT TIMELINE'}
          </h1>

          {/* Live pulsing badge */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              background: 'rgba(16, 185, 129, 0.15)',
              border: '1px solid rgba(16, 185, 129, 0.4)',
              color: '#34D399',
              padding: '2px 8px',
              borderRadius: 4,
              fontSize: 10,
              fontFamily: 'var(--font-mono)',
              fontWeight: 800,
              letterSpacing: '0.6px',
            }}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: '#10B981',
                boxShadow: '0 0 8px #10B981',
                animation: 'pulse 1.5s infinite',
              }}
            />
            {isThai ? 'ถ่ายทอดสดแบบเรียลไทม์' : 'LIVE REAL-TIME'}
          </div>

          {/* Cadence & Frame Info Badge */}
          {data?.event_meta?.cadence && (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                background: isLight ? 'rgba(2, 132, 199, 0.08)' : 'rgba(56, 189, 248, 0.12)',
                border: isLight ? '1px solid rgba(2, 132, 199, 0.25)' : '1px solid rgba(56, 189, 248, 0.25)',
                color: isLight ? '#0284C7' : '#38BDF8',
                padding: '2px 8px',
                borderRadius: 4,
                fontSize: 10,
                fontFamily: 'var(--font-mono)',
                fontWeight: 700,
                letterSpacing: '0.4px',
              }}
              title={isThai ? 'อัตราความถี่และการสุ่มจำนวนเฟรมภาพ LASCO เพื่อความสมูทในการแสดงผล' : 'LASCO frame rate and sampling frequency'}
            >
              <span>⏱ {data.event_meta.cadence} STEP</span>
              <span style={{ opacity: 0.5 }}>·</span>
              <span>{frames.length} {isThai ? 'เฟรม' : 'FRAMES'}</span>
            </div>
          )}
        </div>

        {/* Right Header: 1D/3D/7D Range + Mode Switcher + Refresh Button */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {/* Time Range Selector: 1D | 3D | 7D */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: isLight ? '#E2E8F0' : 'rgba(15, 23, 42, 0.85)',
              padding: '2px',
              borderRadius: '6px',
              border: isLight ? '1px solid #CBD5E1' : '1px solid rgba(255, 255, 255, 0.12)',
              gap: '2px',
              boxShadow: '0 2px 6px rgba(0,0,0,0.12)',
            }}
          >
            {([1, 3, 7] as const).map((d) => {
              const active = selectedDays === d
              return (
                <button
                  key={d}
                  onClick={() => {
                    if (selectedDays !== d) {
                      setRefreshing(true)
                      setSelectedDays(d)
                    }
                  }}
                  disabled={refreshing}
                  style={{
                    border: 'none',
                    borderRadius: '4px',
                    padding: '3px 9px',
                    fontSize: '11px',
                    fontWeight: active ? 800 : 700,
                    fontFamily: 'var(--font-mono)',
                    cursor: refreshing ? 'not-allowed' : 'pointer',
                    background: active
                      ? (isLight ? '#0284C7' : 'linear-gradient(135deg, #0284C7, #0EA5E9)')
                      : 'transparent',
                    color: active ? '#FFFFFF' : (isLight ? '#475569' : '#94A3B8'),
                    boxShadow: active ? '0 1px 6px rgba(14, 165, 233, 0.45)' : 'none',
                    transition: 'all 0.15s ease',
                  }}
                  title={isThai ? `ดูข้อมูลย้อนหลัง ${d} วัน (Step ~${d === 1 ? '15 นาที' : (d === 3 ? '45 นาที' : '2 ชั่วโมง')})` : `View past ${d} days data`}
                >
                  {d}{isThai ? 'วัน' : 'D'}
                </button>
              )
            })}
          </div>

          {/* Mode Switcher Tabs */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: isLight ? '#E2E8F0' : 'rgba(15, 23, 42, 0.85)',
              padding: '3px',
              borderRadius: '6px',
              border: isLight ? '1px solid #CBD5E1' : '1px solid rgba(255, 255, 255, 0.12)',
              boxShadow: '0 2px 6px rgba(0,0,0,0.15)',
            }}
          >
            <Link
              to="/events/jan-2026"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                padding: '4px 10px',
                borderRadius: '4px',
                textDecoration: 'none',
                fontSize: '11px',
                fontWeight: 700,
                fontFamily: 'var(--font-mono)',
                color: isLight ? '#64748B' : '#94A3B8',
                background: 'transparent',
                transition: 'all 0.15s ease',
              }}
              title={isThai ? 'สลับไปยังหน้าวิเคราะห์เหตุการณ์ประวัติศาสตร์ (January 2026 GLE Event)' : 'Switch to Historical Event Analysis Mode (January 2026 GLE Event)'}
            >
              <span>{isThai ? 'เหตุการณ์' : 'EVENT'}</span>
            </Link>

            <Link
              to="/events/realtime"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                padding: '4px 10px',
                borderRadius: '4px',
                textDecoration: 'none',
                fontSize: '11px',
                fontWeight: 800,
                fontFamily: 'var(--font-mono)',
                background: 'linear-gradient(135deg, #0284C7, #0EA5E9)',
                color: '#FFFFFF',
                boxShadow: '0 2px 8px rgba(14, 165, 233, 0.45)',
                transition: 'all 0.15s ease',
              }}
              title={isThai ? 'โหมด Real-time สดจากดาวเทียม SOHO LASCO & GOES' : 'Real-time live mode from SOHO LASCO & GOES satellites'}
            >
              <span>{isThai ? 'สด (REALTIME)' : 'REALTIME (LIVE)'}</span>
            </Link>
          </div>

          {/* Manual Refresh Button */}
          <button
            onClick={() => loadData(true)}
            disabled={refreshing}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              background: isLight ? '#F1F5F9' : 'rgba(30, 41, 59, 0.8)',
              border: isLight ? '1px solid #CBD5E1' : '1px solid rgba(255, 255, 255, 0.15)',
              color: isLight ? '#0F172A' : '#F8FAFC',
              borderRadius: 4,
              padding: '4px 8px',
              fontSize: 11,
              fontFamily: 'var(--font-mono)',
              fontWeight: 600,
              cursor: refreshing ? 'not-allowed' : 'pointer',
              opacity: refreshing ? 0.6 : 1,
              transition: 'all 0.15s ease',
            }}
            title={isThai ? 'อัปเดตข้อมูลภาพ LASCO และกราฟล่าสุดทันที' : 'Update LASCO images and charts now'}
          >
            <RefreshCw size={12} style={{ animation: refreshing ? 'spin 1s linear infinite' : undefined }} />
            <span>{refreshing ? (isThai ? 'กำลังรีเฟรช...' : 'REFRESHING...') : (isThai ? 'รีเฟรช' : 'REFRESH')}</span>
          </button>
        </div>
      </div>

      {/* Main 2-Column Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isFullscreen ? 'minmax(420px, 490px) 1fr' : 'minmax(330px, 355px) 1fr',
          gap: 12,
          alignItems: 'stretch',
          flex: isFullscreen ? 1 : undefined,
          minHeight: isFullscreen ? 0 : undefined,
        }}
      >
        {/* ================= LEFT COLUMN: LASCO C2 + C3 VISUALS ================= */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            height: '100%',
            position: 'sticky',
            top: 70,
            zIndex: 20,
          }}
        >
          {/* SOHO LASCO C2 Image View (Top) */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              background: '#000000',
              borderRadius: 6,
              border: isLight ? '1px solid #E2E8F0' : '1px solid rgba(239, 68, 68, 0.35)',
              overflow: 'hidden',
              position: 'relative',
              boxShadow: '0 4px 16px rgba(0,0,0,0.6)',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 6,
                left: 6,
                zIndex: 10,
                background: 'rgba(0,0,0,0.75)',
                backdropFilter: 'blur(8px)',
                border: '1px solid rgba(239, 68, 68, 0.5)',
                color: '#EF4444',
                padding: '2px 6px',
                borderRadius: 4,
                fontSize: 10,
                fontWeight: 700,
                fontFamily: 'var(--font-mono)',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: '#EF4444',
                  boxShadow: '0 0 6px #EF4444',
                }}
              />
              SOHO LASCO C2 (Red · 2–6 R☉)
            </div>

            <div style={{ flex: 1, minHeight: 0, width: '100%', background: '#050505', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <canvas
                ref={c2CanvasRef}
                width={512}
                height={512}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'contain',
                  display: 'block',
                  background: '#000000',
                  cursor: 'pointer',
                }}
                onClick={() => {
                  if (currentFrame?.c2_url) {
                    setSelectedImgModal({ url: currentFrame.c2_url, title: `SOHO LASCO C2 - ${currentFrame.date_str}` })
                  }
                }}
              />
            </div>
          </div>

          {/* SOHO LASCO C3 Image View (Bottom) */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              background: '#000000',
              borderRadius: 6,
              border: isLight ? '1px solid #E2E8F0' : '1px solid rgba(59, 130, 246, 0.35)',
              overflow: 'hidden',
              position: 'relative',
              boxShadow: '0 4px 16px rgba(0,0,0,0.6)',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 6,
                left: 6,
                zIndex: 10,
                background: 'rgba(0,0,0,0.75)',
                backdropFilter: 'blur(8px)',
                border: '1px solid rgba(59, 130, 246, 0.5)',
                color: '#38BDF8',
                padding: '2px 6px',
                borderRadius: 4,
                fontSize: 10,
                fontWeight: 700,
                fontFamily: 'var(--font-mono)',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: '#38BDF8',
                  boxShadow: '0 0 6px #38BDF8',
                }}
              />
              SOHO LASCO C3 (Blue · 3.7–32 R☉)
            </div>

            <div style={{ flex: 1, minHeight: 0, width: '100%', background: '#050505', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <canvas
                ref={c3CanvasRef}
                width={512}
                height={512}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'contain',
                  display: 'block',
                  background: '#000000',
                  cursor: 'pointer',
                }}
                onClick={() => {
                  if (currentFrame?.c3_url) {
                    setSelectedImgModal({ url: currentFrame.c3_url, title: `SOHO LASCO C3 - ${currentFrame.date_str}` })
                  }
                }}
              />
            </div>
          </div>
        </div>

        {/* ================= RIGHT COLUMN: UNIFIED MULTI-GRID CHART ================= */}
        <div
          style={{
            background: isLight ? '#FFFFFF' : '#0B132B',
            borderRadius: 8,
            border: isLight ? '1px solid #E2E8F0' : '1px solid rgba(255,255,255,0.08)',
            padding: isFullscreen ? '6px 14px 6px' : '10px 14px 8px',
            boxShadow: isLight ? '0 4px 14px rgba(0,0,0,0.05)' : '0 8px 30px rgba(0,0,0,0.6)',
            position: 'relative',
            display: isFullscreen ? 'flex' : undefined,
            flexDirection: isFullscreen ? 'column' : undefined,
            height: isFullscreen ? '100%' : undefined,
            boxSizing: 'border-box',
          }}
        >
          {/* Top Status & Controls Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingBottom: 8,
              marginBottom: 6,
              borderBottom: isLight ? '1px solid #E2E8F0' : '1px solid rgba(255,255,255,0.08)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: isPlaying ? '#EF4444' : '#10B981',
                  boxShadow: isPlaying ? '0 0 10px #EF4444' : '0 0 8px #10B981',
                  transition: 'all 0.3s ease',
                }}
              />
              <span
                style={{
                  fontSize: 12.5,
                  fontWeight: 700,
                  fontFamily: "'Orbitron', var(--font-sans), monospace",
                  color: isLight ? '#0C1E35' : '#FFFFFF',
                  letterSpacing: '0.4px',
                }}
              >
                REALTIME TIMELINE
              </span>
              <span
                style={{
                  fontSize: 11,
                  fontFamily: 'var(--font-mono)',
                  color: '#38BDF8',
                  background: isLight ? 'rgba(2, 132, 199, 0.08)' : 'rgba(56, 189, 248, 0.12)',
                  padding: '2px 7px',
                  borderRadius: 4,
                  border: isLight ? '1px solid rgba(2, 132, 199, 0.2)' : '1px solid rgba(56, 189, 248, 0.25)',
                }}
              >
                ⏱ {currentFrame ? currentFrame.date_str : '---'}
              </span>

              {/* Range Slider */}
              <input
                type="range"
                min={0}
                max={Math.max(0, frames.length - 1)}
                value={currentFrameIdx}
                onChange={(e) => {
                  setIsPlaying(false)
                  setCurrentFrameIdx(parseInt(e.target.value, 10))
                }}
                style={{
                  width: 150,
                  accentColor: isLight ? '#0284C7' : '#38BDF8',
                  background: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)',
                  borderRadius: 6,
                  height: 4,
                  cursor: 'pointer',
                  outline: 'none',
                  border: isLight ? '1px solid rgba(0,0,0,0.08)' : '1px solid rgba(255,255,255,0.12)',
                  transition: 'all 0.15s ease',
                }}
                title="ลากเลื่อนช่วงเวลา Real-time Timeline"
              />
            </div>

            {/* Right: Playback Controls */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {/* Speed Pills */}
              <div
                style={{
                  display: 'flex',
                  gap: 2,
                  background: isLight ? '#F1F5F9' : 'rgba(15, 23, 42, 0.7)',
                  padding: 2,
                  borderRadius: 4,
                  border: isLight ? '1px solid #CBD5E1' : '1px solid rgba(255,255,255,0.1)',
                }}
              >
                {[0.5, 1, 2, 5].map((spd) => (
                  <button
                    key={spd}
                    onClick={() => setPlaybackSpeed(spd)}
                    style={{
                      background: playbackSpeed === spd ? '#0284C7' : 'transparent',
                      color: playbackSpeed === spd ? '#FFFFFF' : isLight ? '#64748B' : '#94A3B8',
                      border: 'none',
                      borderRadius: 3,
                      padding: '2px 5px',
                      fontSize: 10,
                      fontFamily: 'var(--font-mono)',
                      fontWeight: 700,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {spd}x
                  </button>
                ))}
              </div>

              {/* Step Back -1 */}
              <button
                onClick={() => {
                  setIsPlaying(false)
                  setCurrentFrameIdx((prev) => Math.max(0, prev - 1))
                }}
                style={{
                  background: isLight ? '#F1F5F9' : 'rgba(30, 41, 59, 0.7)',
                  border: isLight ? '1px solid #CBD5E1' : '1px solid rgba(255,255,255,0.12)',
                  color: isLight ? '#334155' : '#E2E8F0',
                  borderRadius: 4,
                  padding: '4px 7px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  fontSize: 11,
                  fontFamily: 'var(--font-mono)',
                  transition: 'all 0.15s ease',
                }}
                title="ย้อนหลัง 1 เฟรม (ลูกศรซ้าย)"
              >
                <SkipBack size={12} />
              </button>

              {/* Glowing Play / Pause Button */}
              <button
                onClick={() => setIsPlaying((p) => !p)}
                style={{
                  background: isPlaying
                    ? 'linear-gradient(135deg, #EF4444, #DC2626)'
                    : 'linear-gradient(135deg, #0284C7, #0EA5E9)',
                  border: 'none',
                  color: '#FFFFFF',
                  borderRadius: 4,
                  padding: '4px 11px',
                  cursor: 'pointer',
                  fontWeight: 700,
                  fontSize: 11,
                  fontFamily: "'Orbitron', var(--font-mono), monospace",
                  letterSpacing: '0.5px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  boxShadow: isPlaying
                    ? '0 0 10px rgba(239, 68, 68, 0.55)'
                    : '0 0 10px rgba(14, 165, 233, 0.45)',
                  transition: 'all 0.2s ease',
                }}
                title="กด Spacebar เพื่อ Play / Pause"
              >
                {isPlaying ? <Pause size={12} /> : <Play size={12} />}
                <span>{isPlaying ? 'PAUSE' : 'PLAY'}</span>
              </button>

              {/* Step Forward +1 */}
              <button
                onClick={() => {
                  setIsPlaying(false)
                  setCurrentFrameIdx((prev) => Math.min(frames.length - 1, prev + 1))
                }}
                style={{
                  background: isLight ? '#F1F5F9' : 'rgba(30, 41, 59, 0.7)',
                  border: isLight ? '1px solid #CBD5E1' : '1px solid rgba(255,255,255,0.12)',
                  color: isLight ? '#334155' : '#E2E8F0',
                  borderRadius: 4,
                  padding: '4px 7px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  fontSize: 11,
                  fontFamily: 'var(--font-mono)',
                  transition: 'all 0.15s ease',
                }}
                title="เดินหน้า 1 เฟรม (ลูกศรขวา)"
              >
                <SkipForward size={12} />
              </button>

              {/* Reset to Start / Go to Latest */}
              <button
                onClick={() => {
                  setIsPlaying(false)
                  setCurrentFrameIdx(frames.length - 1)
                }}
                style={{
                  background: isLight ? '#F1F5F9' : 'rgba(30, 41, 59, 0.7)',
                  border: isLight ? '1px solid #CBD5E1' : '1px solid rgba(255,255,255,0.12)',
                  color: isLight ? '#64748B' : '#94A3B8',
                  borderRadius: 4,
                  padding: '4px 6px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  transition: 'all 0.15s ease',
                }}
                title="ไปยังเฟรมล่าสุด (Live Latest)"
              >
                <RotateCcw size={12} />
              </button>

              {/* Fullscreen Button */}
              <button
                onClick={toggleFullscreen}
                style={{
                  background: isLight ? '#F1F5F9' : 'rgba(30, 41, 59, 0.7)',
                  border: isLight ? '1px solid #CBD5E1' : '1px solid rgba(255,255,255,0.12)',
                  color: isLight ? '#0F172A' : '#FFFFFF',
                  borderRadius: 4,
                  padding: '4px 7px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: 11,
                  fontFamily: 'var(--font-mono)',
                  transition: 'all 0.15s ease',
                }}
                title="Fullscreen Toggle"
              >
                {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
              </button>
            </div>
          </div>

          {/* Single Unified ECharts Canvas with Hardware-Accelerated 60 FPS Cursor */}
          <div
            ref={chartContainerRef}
            style={{
              height: chartHeight,
              width: '100%',
              position: 'relative',
              flex: isFullscreen ? 1 : undefined,
              minHeight: isFullscreen ? 0 : undefined,
            }}
          >
            <TimelineChart
              data={data}
              isLight={isLight}
              onChartClick={handleChartClick}
              chartHeight={chartHeight}
              minTime={minTime}
              maxTime={maxTime}
            />

            {/* Draggable Hardware-Accelerated Vertical Sync Line */}
            <div
              style={{
                position: 'absolute',
                top: 26,
                bottom: 25,
                left: `calc(88px + (100% - 143px) * ${timeRatio})`,
                width: 24,
                transform: 'translateX(-50%)',
                zIndex: 30,
                cursor: isDraggingCursor ? 'grabbing' : 'ew-resize',
                userSelect: 'none',
                touchAction: 'none',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
              }}
              onPointerDown={(e) => {
                e.preventDefault()
                setIsPlaying(false)
                setIsDraggingCursor(true)
              }}
              title="คลิกลากซ้าย-ขวา เพื่อเลื่อนดูภาพ LASCO C2/C3 ตามเวลา"
            >
              {/* Drag Handle Tag (Top) */}
              <div
                style={{
                  background: isDraggingCursor ? '#0284C7' : '#0EA5E9',
                  color: '#FFFFFF',
                  fontSize: 9.5,
                  fontWeight: 700,
                  fontFamily: 'monospace',
                  padding: '2px 6px',
                  borderRadius: 4,
                  whiteSpace: 'nowrap',
                  boxShadow: isDraggingCursor
                    ? '0 0 14px rgba(14, 165, 233, 0.95), 0 2px 6px rgba(0,0,0,0.6)'
                    : '0 2px 8px rgba(0,0,0,0.5)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 3,
                  cursor: isDraggingCursor ? 'grabbing' : 'grab',
                  border: '1px solid rgba(255,255,255,0.4)',
                  transition: 'background 0.15s ease, box-shadow 0.15s ease',
                  marginTop: -22,
                }}
              >
                <span style={{ fontSize: 9, opacity: 0.85 }}>◀</span>
                <span>⏱ {currentFrame?.date_str || ''}</span>
                <span style={{ fontSize: 9, opacity: 0.85 }}>▶</span>
              </div>

              {/* Glowing vertical line */}
              <div
                style={{
                  width: 2,
                  height: '100%',
                  background: isDraggingCursor ? '#38BDF8' : '#0EA5E9',
                  boxShadow: isDraggingCursor
                    ? '0 0 16px rgba(14, 165, 233, 1), 0 0 5px #FFFFFF'
                    : '0 0 10px rgba(14, 165, 233, 0.9)',
                  pointerEvents: 'none',
                }}
              />
            </div>
          </div>

          {/* Bottom Footnote & Navigation Hint */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginTop: isFullscreen ? 4 : 10,
              paddingTop: isFullscreen ? 4 : 10,
              borderTop: isLight ? '1px solid #E2E8F0' : '1px solid rgba(255,255,255,0.06)',
              fontSize: 11,
              fontFamily: 'var(--font-mono)',
              color: isLight ? '#64748B' : '#94A3B8',
              flexShrink: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span>DATA SOURCES: NOAA SWPC · NASA SOHO/SDO ARCHIVES · GOES-18 SGPS/XRS · ACE SWEPAM/MAG · NMDB OULU</span>
              <span style={{ opacity: 0.6 }}>·</span>
              <span>RANGE: {selectedDays}D ({data?.event_meta?.cadence || '15m'} STEP)</span>
              <span style={{ opacity: 0.6 }}>·</span>
              <span>AUTO-REFRESH: 60s (Last: {lastRefreshedAt.toLocaleTimeString()})</span>
            </div>
            <div>
              <span style={{ color: '#10B981', fontWeight: 700 }}>● REAL-TIME SYNCHRONIZED</span>
            </div>
          </div>
        </div>
      </div>

      {/* Fullscreen Image Preview Modal */}
      {selectedImgModal && (
        <div
          onClick={() => setSelectedImgModal(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(0,0,0,0.85)',
            backdropFilter: 'blur(10px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#0B132B',
              borderRadius: 8,
              padding: 16,
              maxWidth: 720,
              width: '100%',
              border: '1px solid rgba(56, 189, 248, 0.3)',
              boxShadow: '0 20px 50px rgba(0,0,0,0.8)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 12,
                color: '#FFFFFF',
                fontFamily: 'var(--font-mono)',
              }}
            >
              <h3 style={{ margin: 0, fontSize: 15, color: '#38BDF8' }}>{selectedImgModal.title}</h3>
              <button
                onClick={() => setSelectedImgModal(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#94A3B8',
                  fontSize: 18,
                  cursor: 'pointer',
                }}
              >
                ✕
              </button>
            </div>
            <img
              src={selectedImgModal.url}
              alt={selectedImgModal.title}
              style={{ width: '100%', height: 'auto', display: 'block', borderRadius: 4 }}
            />
          </div>
        </div>
      )}
    </div>
  )
}
