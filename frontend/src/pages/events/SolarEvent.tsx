import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import ReactECharts from 'echarts-for-react'
import { useTheme } from '../../context/ThemeContext'
import {
  fetchJan2026Event,
  Jan2026EventData,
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
  Radio
} from 'lucide-react'


const EVENT_MIN_TIME = new Date('2026-01-15T00:00:00Z').getTime()
const EVENT_MAX_TIME = new Date('2026-01-25T23:59:59Z').getTime()

// 8 Integral Proton channels matching StandardOverview.tsx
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
  data: Jan2026EventData
  isLight: boolean
  onChartClick: (params: any) => void
  chartHeight: number
}

const TimelineChart = React.memo(function TimelineChart({
  data,
  isLight,
  onChartClick,
  chartHeight,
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
      min: EVENT_MIN_TIME,
      max: EVENT_MAX_TIME,
      axisLine: { lineStyle: { color: isLight ? '#94A3B8' : '#334155' } },
      axisTick: { show: showLabel },
      axisLabel: showLabel
        ? createTimeAxisLabel(isLight, true)
        : { show: false },
      splitLine: commonSplitLine,
    })

    // Data series arrays
    const xrayLong = data.xray.map((d) => [new Date(d.time).getTime(), safeLog(d.xrs_long)])
    const xrayShort = data.xray.map((d) => [new Date(d.time).getTime(), safeLog(d.xrs_short)])

    // Data series arrays with spike filtering for isolated sensor glitches
    const swSpeed = data.solar_wind.map((d, i, arr) => {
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
        // Detect sudden single-sample glitch (drop/jump > 80 with consistent neighbors)
        if (Math.abs(curr - prev) > 80 && Math.abs(curr - next) > 80 && Math.abs(prev - next) < 30) {
          return [t, Number(((prev + next) / 2).toFixed(1))]
        }
      }
      return [t, curr]
    })

    const swDensity = data.solar_wind.map((d, i, arr) => {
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
        // Detect isolated single-sample needle spike (jumping > 15 above both neighbors)
        if (curr - prev > 15 && curr - next > 15) {
          return [t, Number(((prev + next) / 2).toFixed(2))]
        }
      }
      return [t, curr]
    })

    const magBt = data.mag.map((d) => [new Date(d.time).getTime(), d.bt])
    const magBz = data.mag.map((d) => [new Date(d.time).getTime(), d.bz])

    const psnmRate = data.neutron_monitor
      .filter((d) => d.station.includes('PSNM') || d.station.includes('Doi Inthanon'))
      .map((d) => {
        const raw = d.relative_percent
        const val =
          raw !== null && raw !== undefined
            ? raw >= 50
              ? raw - 100
              : raw
            : null
        return [new Date(d.time).getTime(), val !== null ? Number(val.toFixed(2)) : null]
      })

    const mawsonRate = data.neutron_monitor
      .filter((d) => d.station.includes('Mawson') || d.station.includes('MAW'))
      .map((d) => {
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

            const isNm = p.seriesName.includes('Cosmic') || p.seriesName.includes('Neutron') || p.seriesName.includes('NM') || p.seriesName.includes('PSNM') || p.seriesName.includes('Mawson')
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
            else if (p.seriesName.includes('Cosmic') || p.seriesName.includes('Neutron') || p.seriesName.includes('PSNM') || p.seriesName.includes('Mawson') || p.seriesName.includes('Thule') || p.seriesName.includes('NM')) nmHtml += line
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
          itemGap: 12,
          itemWidth: 8,
          itemHeight: 3,
          textStyle: { color: isLight ? '#475569' : '#CBD5E1', fontSize: 9, fontFamily: 'var(--font-mono)' },
          data: ['PSNM (Thailand · 16.8 GV)', 'Mawson (Antarctica · 0.2 GV)'],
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
          data: data.proton.map((d) => [new Date(d.time).getTime(), safeLog(d[ch.key])]),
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
          name: 'PSNM (Thailand · 16.8 GV)',
          type: 'line',
          xAxisIndex: 4,
          yAxisIndex: 5,
          showSymbol: false,
          connectNulls: true,
          data: psnmRate,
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
                { offset: 0, color: 'rgba(129, 140, 248, 0.22)' },
                { offset: 1, color: 'rgba(129, 140, 248, 0.01)' },
              ],
            },
          },
        },
        {
          name: 'Mawson (Antarctica · 0.2 GV)',
          type: 'line',
          xAxisIndex: 4,
          yAxisIndex: 5,
          showSymbol: false,
          connectNulls: true,
          data: mawsonRate,
          lineStyle: { color: '#F59E0B', width: 2.2 },
          itemStyle: { color: '#F59E0B' },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(245, 158, 11, 0.18)' },
                { offset: 1, color: 'rgba(245, 158, 11, 0.01)' },
              ],
            },
          },
        },
      ],
    }
  }, [data, isLight, chartHeight])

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

// ── Main Page Component ──
export default function SolarEvent() {
  const { theme } = useTheme()
  const isLight = theme === 'light'
  const { i18n } = useTranslation()
  const isThai = i18n.language.startsWith('th')

  const [data, setData] = useState<Jan2026EventData | null>(null)
  const [loading, setLoading] = useState(true)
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
  const rightColRef = useRef<HTMLDivElement>(null)
  const [rightColHeight, setRightColHeight] = useState<number | null>(null)

  useEffect(() => {
    const el = rightColRef.current
    if (!el) return
    const updateHeight = () => {
      const h = el.getBoundingClientRect().height
      if (h > 0) setRightColHeight(h)
    }
    updateHeight()
    const ro = new ResizeObserver(updateHeight)
    ro.observe(el)
    return () => ro.disconnect()
  }, [chartHeight, isFullscreen])

  // Hardware-accelerated canvas refs & in-memory image caches
  const sdoCanvasRef = useRef<HTMLCanvasElement>(null)
  const compositeCanvasRef = useRef<HTMLCanvasElement>(null)
  const c3CanvasRef = useRef<HTMLCanvasElement>(null)
  const c2CacheRef = useRef<Map<number, HTMLImageElement>>(new Map())
  const c3CacheRef = useRef<Map<number, HTMLImageElement>>(new Map())
  const sdoCacheRef = useRef<Map<number, HTMLImageElement>>(new Map())
  const sdo171CacheRef = useRef<Map<number, HTMLImageElement>>(new Map())
  const currentFrameIdxRef = useRef(currentFrameIdx)
  currentFrameIdxRef.current = currentFrameIdx

  // Load event dataset
  useEffect(() => {
    let mounted = true
    fetchJan2026Event()
      .then((res) => {
        if (mounted) {
          setData(res)
          // Find index near peak
          const peakIdx = res.frames.findIndex((f) => f.timestamp.startsWith('2026-01-19T08'))
          if (peakIdx >= 0) {
            setCurrentFrameIdx(peakIdx)
          }
          setLoading(false)
        }
      })
      .catch((err) => {
        console.error('Failed to load event data:', err)
        if (mounted) setLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [])

  const frames = useMemo(() => data?.frames || [], [data])
  const currentFrame: LascoFrame | undefined = frames[currentFrameIdx]

  // Synchronous GPU Canvas Frame Rendering (Zero flicker, zero decode cancellation)
  const drawFrame = useCallback(
    (idx: number) => {
      if (!frames.length || idx < 0 || idx >= frames.length) return
      const frame = frames[idx]
      if (!frame) return

      // --- Helper to render 1. Pure SDO 171Å (Top Canvas) ---
      const renderPureSdo = () => {
        const sdoCanvas = sdoCanvasRef.current
        if (!sdoCanvas) return
        const ctx = sdoCanvas.getContext('2d')
        if (!ctx) return

        const sdoImg = sdo171CacheRef.current.get(idx) || sdoCacheRef.current.get(idx)
        if (!sdoImg || !sdoImg.complete || sdoImg.naturalWidth <= 0) return
        ctx.clearRect(0, 0, 512, 512)
        ctx.drawImage(sdoImg, 0, 0, 512, 512)
      }

      // --- Helper to render 2. C2 + Center SDO Composite (Middle Canvas) ---
      const renderComposite = () => {
        const compositeCanvas = compositeCanvasRef.current
        if (!compositeCanvas) return
        const ctx = compositeCanvas.getContext('2d')
        if (!ctx) return

        const c2Img = c2CacheRef.current.get(idx)
        if (!c2Img || !c2Img.complete || c2Img.naturalWidth <= 0) return

        // 1. Draw base LASCO C2 frame
        ctx.drawImage(c2Img, 0, 0, 512, 512)

        // 2. Composite SDO AIA 131 solar disk in center occulting disk
        const currentSdo = sdoCacheRef.current.get(idx)
        if (currentSdo && currentSdo.complete && currentSdo.naturalWidth > 0) {
          ctx.save()
          const cx = 256
          const cy = 256
          const r = 85
          ctx.beginPath()
          ctx.arc(cx, cy, r, 0, Math.PI * 2)
          ctx.clip()
          ctx.drawImage(currentSdo, cx - r, cy - r, 2 * r, 2 * r)
          ctx.restore()

          // Subtle cyan border
          ctx.beginPath()
          ctx.arc(cx, cy, r, 0, Math.PI * 2)
          ctx.strokeStyle = '#06B6D4'
          ctx.lineWidth = 1.5
          ctx.stroke()
        }
      }

      // --- Helper to render 3. C3 + Center C2 Composite (Bottom Canvas) ---
      const renderC3WithC2 = () => {
        const c3Canvas = c3CanvasRef.current
        if (!c3Canvas) return
        const ctx = c3Canvas.getContext('2d')
        if (!ctx) return

        const c3Img = c3CacheRef.current.get(idx)
        if (!c3Img || !c3Img.complete || c3Img.naturalWidth <= 0) return

        // 1. Draw base LASCO C3 (Blue)
        ctx.drawImage(c3Img, 0, 0, 512, 512)

        // 2. Composite LASCO C2 in center occulting disk (r=62px)
        const c2Img = c2CacheRef.current.get(idx)
        if (c2Img && c2Img.complete && c2Img.naturalWidth > 0) {
          ctx.save()
          const cx = 256
          const cy = 256
          const r = 62
          ctx.beginPath()
          ctx.arc(cx, cy, r, 0, Math.PI * 2)
          ctx.clip()
          ctx.drawImage(c2Img, cx - r, cy - r, 2 * r, 2 * r)
          ctx.restore()

          // Subtle red border separating C2 from C3
          ctx.beginPath()
          ctx.arc(cx, cy, r, 0, Math.PI * 2)
          ctx.strokeStyle = '#EF4444'
          ctx.lineWidth = 1.5
          ctx.stroke()
        }
      }

      // --- Fetch / Preload SDO 171Å Image (Used for Pure SDO Top Canvas) ---
      const targetSdo171 = frame.sdo171_url || frame.sdo_url
      if (targetSdo171) {
        let sdo171Img = sdo171CacheRef.current.get(idx)
        if (!sdo171Img) {
          sdo171Img = new Image()
          sdo171Img.src = targetSdo171
          sdo171CacheRef.current.set(idx, sdo171Img)
        }
        if (sdo171Img.complete && sdo171Img.naturalWidth > 0) {
          renderPureSdo()
        } else {
          sdo171Img.onload = () => {
            if (currentFrameIdxRef.current === idx) {
              renderPureSdo()
            }
          }
        }
      }

      // --- Fetch / Preload SDO 131Å Image (Used for Middle C2+SDO Composite) ---
      if (frame.sdo_url) {
        let sdoImg = sdoCacheRef.current.get(idx)
        if (!sdoImg) {
          sdoImg = new Image()
          sdoImg.src = frame.sdo_url
          sdoCacheRef.current.set(idx, sdoImg)
        }
        if (sdoImg.complete && sdoImg.naturalWidth > 0) {
          renderComposite()
        } else {
          sdoImg.onload = () => {
            if (currentFrameIdxRef.current === idx) {
              renderComposite()
            }
          }
        }
      }

      // --- Fetch / Preload C2 Image (Used for Middle C2+SDO and Bottom C3+C2) ---
      if (frame.c2_url) {
        let img = c2CacheRef.current.get(idx)
        if (!img) {
          img = new Image()
          img.src = frame.c2_url
          c2CacheRef.current.set(idx, img)
        }
        if (img.complete && img.naturalWidth > 0) {
          renderComposite()
          renderC3WithC2()
        } else {
          img.onload = () => {
            if (currentFrameIdxRef.current === idx) {
              renderComposite()
              renderC3WithC2()
            }
          }
        }
      }

      // --- Fetch / Preload C3 Image (Used for Bottom C3+C2 Composite) ---
      if (frame.c3_url) {
        let img = c3CacheRef.current.get(idx)
        if (!img) {
          img = new Image()
          img.src = frame.c3_url
          c3CacheRef.current.set(idx, img)
        }
        if (img.complete && img.naturalWidth > 0) {
          renderC3WithC2()
        } else {
          img.onload = () => {
            if (currentFrameIdxRef.current === idx) {
              renderC3WithC2()
            }
          }
        }
      }
    },
    [frames]
  )

  // Draw current frame immediately whenever currentFrameIdx changes
  useEffect(() => {
    drawFrame(currentFrameIdx)
  }, [currentFrameIdx, drawFrame])

  // Priority Forward Preload Buffer: Always keep frames ahead of playhead loaded in memory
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
      if (f?.sdo171_url && !sdo171CacheRef.current.has(i)) {
        const img = new Image()
        img.src = f.sdo171_url
        sdo171CacheRef.current.set(i, img)
      }
      if (f?.sdo_url && !sdoCacheRef.current.has(i)) {
        const img = new Image()
        img.src = f.sdo_url
        sdoCacheRef.current.set(i, img)
      }
    }
  }, [currentFrameIdx, frames, isPlaying])

  // Background Idle Preload: Smoothly cache remaining frames without clogging HTTP connections
  useEffect(() => {
    if (!frames.length) return
    let cancelled = false
    let idleTimer: any = null

    const preloadAllIdle = (startIdx: number) => {
      if (cancelled || startIdx >= frames.length) return
      const batchEnd = Math.min(startIdx + 8, frames.length)
      for (let i = startIdx; i < batchEnd; i++) {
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
        if (f?.sdo171_url && !sdo171CacheRef.current.has(i)) {
          const img = new Image()
          img.src = f.sdo171_url
          sdo171CacheRef.current.set(i, img)
        }
        if (f?.sdo_url && !sdoCacheRef.current.has(i)) {
          const img = new Image()
          img.src = f.sdo_url
          sdoCacheRef.current.set(i, img)
        }
      }
      if (batchEnd < frames.length) {
        idleTimer = setTimeout(() => preloadAllIdle(batchEnd), 250)
      }
    }

    idleTimer = setTimeout(() => preloadAllIdle(0), 1200)

    return () => {
      cancelled = true
      if (idleTimer) clearTimeout(idleTimer)
    }
  }, [frames])

  const currentTimestampMs = useMemo(() => {
    if (!currentFrame) return new Date('2026-01-19T00:00:00Z').getTime()
    return new Date(currentFrame.timestamp).getTime()
  }, [currentFrame])


  // Fast percentage across time axis for 60 FPS CSS cursor without re-rendering ECharts
  const timeRatio = useMemo(() => {
    if (EVENT_MAX_TIME <= EVENT_MIN_TIME) return 0
    return Math.max(0, Math.min(1, (currentTimestampMs - EVENT_MIN_TIME) / (EVENT_MAX_TIME - EVENT_MIN_TIME)))
  }, [currentTimestampMs])

  // Rock-solid playback loop (0.5x=5fps, 1x=10fps, 2x=20fps, 5x=35fps)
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

  // Interactive Dragging on the Pink Timeline Line (Forward & Backward in real time)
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
      const targetTime = EVENT_MIN_TIME + ratio * (EVENT_MAX_TIME - EVENT_MIN_TIME)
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
  }, [isDraggingCursor, seekToTimestamp])

  // Fullscreen toggle for entire dashboard (both LASCO C2/C3 and Timeline together)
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
        <LoadingSpinner text="Loading Space Weather Event..." />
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
                background: 'linear-gradient(to bottom, #EF4444, #38BDF8)',
                borderRadius: 2,
              }}
            />
            {isThai ? 'เหตุการณ์สุริยะ: ไทม์ไลน์ภาพ SOHO LASCO และเซนเซอร์หลายระบบ' : 'SOLAR EVENT: SOHO LASCO & MULTI-INSTRUMENT TIMELINE'}
          </h1>

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              background: 'rgba(239, 68, 68, 0.15)',
              border: '1px solid rgba(239, 68, 68, 0.4)',
              color: '#F87171',
              padding: '2px 8px',
              borderRadius: 4,
              fontSize: 10,
              fontFamily: 'var(--font-mono)',
              fontWeight: 800,
              letterSpacing: '0.6px',
            }}
          >
            {isThai ? 'การศึกษาประวัติศาสตร์' : 'HISTORICAL STUDY'}
          </div>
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
              fontWeight: 800,
              fontFamily: 'var(--font-mono)',
              background: 'linear-gradient(135deg, #EF4444, #DC2626)',
              color: '#FFFFFF',
              boxShadow: '0 2px 8px rgba(239, 68, 68, 0.45)',
              transition: 'all 0.15s ease',
            }}
            title={isThai ? 'โหมดวิเคราะห์เหตุการณ์ประวัติศาสตร์ (January 2026 GLE Event)' : 'Historical Event Analysis Mode (January 2026 GLE Event)'}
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
              fontWeight: 700,
              fontFamily: 'var(--font-mono)',
              color: isLight ? '#64748B' : '#94A3B8',
              background: 'transparent',
              transition: 'all 0.15s ease',
            }}
            title={isThai ? 'สลับไปยังโหมด Real-time สดจากดาวเทียม SOHO LASCO & GOES' : 'Switch to Real-time live SOHO LASCO & GOES mode'}
          >
            <span>{isThai ? 'สด (REALTIME)' : 'REALTIME (LIVE)'}</span>
          </Link>
        </div>
      </div>


      {/* Main 2-Column Grid (Compact 100vh fit) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isFullscreen ? 'minmax(260px, 320px) 1fr' : 'minmax(210px, 230px) 1fr',
          gap: 12,
          alignItems: 'stretch',
          flex: isFullscreen ? 1 : undefined,
          minHeight: isFullscreen ? 0 : undefined,
        }}
      >
        {/* ================= LEFT COLUMN: LASCO C2 + C3 + C2+SDO COMPOSITE ================= */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
            height: rightColHeight || '100%',
            maxHeight: rightColHeight || '100%',
            minHeight: 0,
            boxSizing: 'border-box',
          }}
        >
          {/* 1. SDO AIA 171Å Image View (Top - Pure SDO Solar Corona) */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              background: '#000000',
              borderRadius: 6,
              border: isLight ? '1px solid #E2E8F0' : '1px solid rgba(245, 158, 11, 0.45)',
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
                top: 4,
                left: 5,
                zIndex: 10,
                background: 'rgba(0,0,0,0.75)',
                backdropFilter: 'blur(8px)',
                border: '1px solid rgba(245, 158, 11, 0.5)',
                color: '#FBBF24',
                padding: '1px 5px',
                borderRadius: 4,
                fontSize: 9,
                fontWeight: 700,
                fontFamily: 'var(--font-mono)',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                pointerEvents: 'none',
              }}
            >
              <span
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: '50%',
                  background: '#F59E0B',
                  boxShadow: '0 0 6px #F59E0B',
                }}
              />
              SDO AIA 171Å
              {currentFrame?.timestamp &&
                currentFrame.timestamp >= '2026-01-19T03:14:00Z' &&
                currentFrame.timestamp < '2026-01-20T02:47:00Z' && (
                  <span
                    style={{
                      fontSize: 8,
                      color: '#F87171',
                      background: 'rgba(239, 68, 68, 0.2)',
                      padding: '0 3px',
                      borderRadius: 2,
                    }}
                  >
                    Radiation Gap
                  </span>
                )}
            </div>

            <div
              style={{
                flex: 1,
                minHeight: 0,
                width: '100%',
                background: '#050505',
                position: 'relative',
                overflow: 'hidden',
              }}
            >
              <canvas
                ref={sdoCanvasRef}
                width={512}
                height={512}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'contain',
                  display: 'block',
                  background: '#000000',
                  cursor: 'pointer',
                }}
                onClick={() => {
                  const url = currentFrame?.sdo171_url || currentFrame?.sdo_url
                  if (url) {
                    setSelectedImgModal({ url, title: `SDO AIA 171Å - ${currentFrame.date_str}` })
                  }
                }}
                title="คลิกเพื่อขยายดูภาพ SDO AIA 171Å ขนาดใหญ่"
              />
            </div>
          </div>

          {/* 2. SOHO LASCO C2 + SDO Composite Image View (Middle) */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              background: '#000000',
              borderRadius: 6,
              border: isLight ? '1px solid #E2E8F0' : '1px solid rgba(239, 68, 68, 0.45)',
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
                top: 4,
                left: 5,
                zIndex: 10,
                background: 'rgba(0,0,0,0.75)',
                backdropFilter: 'blur(8px)',
                border: '1px solid rgba(239, 68, 68, 0.55)',
                color: '#F87171',
                padding: '1px 5px',
                borderRadius: 4,
                fontSize: 9,
                fontWeight: 700,
                fontFamily: 'var(--font-mono)',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                pointerEvents: 'none',
              }}
            >
              <span
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: '50%',
                  background: '#EF4444',
                  boxShadow: '0 0 5px #EF4444',
                }}
              />
              <span
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: '50%',
                  background: '#06B6D4',
                  boxShadow: '0 0 5px #06B6D4',
                }}
              />
              SOHO LASCO C2 + SDO
            </div>

            <div
              style={{
                flex: 1,
                minHeight: 0,
                width: '100%',
                background: '#050505',
                position: 'relative',
                overflow: 'hidden',
              }}
            >
              <canvas
                ref={compositeCanvasRef}
                width={512}
                height={512}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'contain',
                  display: 'block',
                  background: '#000000',
                  cursor: 'pointer',
                }}
                onClick={() => {
                  if (compositeCanvasRef.current) {
                    try {
                      const dataUrl = compositeCanvasRef.current.toDataURL('image/jpeg', 0.95)
                      setSelectedImgModal({
                        url: dataUrl,
                        title: `SOHO LASCO C2 + SDO Composite - ${currentFrame?.date_str || ''}`,
                      })
                    } catch {
                      if (currentFrame?.c2_url) {
                        setSelectedImgModal({ url: currentFrame.c2_url, title: `SOHO LASCO C2 - ${currentFrame.date_str}` })
                      }
                    }
                  }
                }}
                title="คลิกเพื่อขยายดูภาพ C2 + SDO Composite ขนาดใหญ่"
              />
            </div>
          </div>

          {/* 3. SOHO LASCO C3 Image View (Bottom - Blue + C2 Composite) */}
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
                top: 4,
                left: 5,
                zIndex: 10,
                background: 'rgba(0,0,0,0.75)',
                backdropFilter: 'blur(8px)',
                border: '1px solid rgba(59, 130, 246, 0.5)',
                color: '#38BDF8',
                padding: '1px 5px',
                borderRadius: 4,
                fontSize: 9,
                fontWeight: 700,
                fontFamily: 'var(--font-mono)',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                pointerEvents: 'none',
              }}
            >
              <span
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: '50%',
                  background: '#38BDF8',
                  boxShadow: '0 0 5px #38BDF8',
                }}
              />
              <span
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: '50%',
                  background: '#EF4444',
                  boxShadow: '0 0 5px #EF4444',
                }}
              />
              SOHO LASCO C3
            </div>

            <div
              style={{
                flex: 1,
                minHeight: 0,
                width: '100%',
                background: '#050505',
                position: 'relative',
                overflow: 'hidden',
              }}
            >
              <canvas
                ref={c3CanvasRef}
                width={512}
                height={512}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'contain',
                  display: 'block',
                  background: '#000000',
                  cursor: 'pointer',
                }}
                onClick={() => {
                  if (c3CanvasRef.current) {
                    try {
                      const dataUrl = c3CanvasRef.current.toDataURL('image/jpeg', 0.95)
                      setSelectedImgModal({
                        url: dataUrl,
                        title: `SOHO LASCO C3 + C2 Composite - ${currentFrame?.date_str || ''}`,
                      })
                    } catch {
                      if (currentFrame?.c3_url) {
                        setSelectedImgModal({ url: currentFrame.c3_url, title: `SOHO LASCO C3 - ${currentFrame.date_str}` })
                      }
                    }
                  }
                }}
                title="คลิกเพื่อขยายดูภาพ LASCO C3 + C2 Composite ขนาดใหญ่"
              />
            </div>
          </div>
        </div>

        {/* ================= RIGHT COLUMN: UNIFIED MULTI-GRID CHART ================= */}
        <div
          ref={rightColRef}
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
                TIMELINE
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

              {/* Translucent Clean Timeline Range Slider */}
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
                title="ลากเลื่อนช่วงเวลา Timeline"
              />
            </div>

            {/* Right: Compact Sci-Fi Playback Controls */}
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

              {/* Compact Sci-Fi Glowing Play / Pause Button */}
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

              {/* Reset to Start */}
              <button
                onClick={() => {
                  setIsPlaying(false)
                  setCurrentFrameIdx(0)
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
                title="กลับไปเริ่มต้น"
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
            />

            {/* Draggable Hardware-Accelerated Vertical Sync Line (Zero ECharts re-render overhead!) */}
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
                  background: isDraggingCursor ? '#BE123C' : '#E11D48',
                  color: '#FFFFFF',
                  fontSize: 9.5,
                  fontWeight: 700,
                  fontFamily: 'monospace',
                  padding: '2px 6px',
                  borderRadius: 4,
                  whiteSpace: 'nowrap',
                  boxShadow: isDraggingCursor
                    ? '0 0 14px rgba(244, 63, 94, 0.95), 0 2px 6px rgba(0,0,0,0.6)'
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

              {/* Glowing pink vertical line */}
              <div
                style={{
                  width: 2,
                  height: '100%',
                  background: isDraggingCursor ? '#FDA4AF' : '#F43F5E',
                  boxShadow: isDraggingCursor
                    ? '0 0 16px rgba(244, 63, 94, 1), 0 0 5px #FFFFFF'
                    : '0 0 10px rgba(244, 63, 94, 0.9)',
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
            
            <span>DATA SOURCES: NOAA GOES-18 · ACE SWEPAM/MAG · PSNM NMDB</span>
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
