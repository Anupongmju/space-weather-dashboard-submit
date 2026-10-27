import { useState, useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import ReactECharts from 'echarts-for-react'
import { loadMonthlySunspot, triggerFetchSunspot, SunspotRecord } from '../../services/sunspotService'
import { loadMonthlyNeutron, loadNeutron } from '../../services/cosmicService'
import StatusBadge from '../../components/ui/StatusBadge'
import LoadingSpinner from '../../components/ui/LoadingSpinner'
import Card from '../../components/ui/Card'
import InstrumentInfoGuide from '../../components/ui/InstrumentInfoGuide'
import ExportChartMenu from '../../components/ui/ExportChartMenu'
import { ExportColumn } from '../../utils/exportHelpers'
import { useAutoFetch } from '../../hooks/useAutoFetch'
import { useTheme } from '../../context/ThemeContext'
import { formatPowerOf10 } from '../../utils/formatters'
import { RefreshCw, SplitSquareVertical } from 'lucide-react'

export interface PolarityEpoch {
  polarity: '+' | '-'
  sign: 'A > 0' | 'A < 0'
  cycleText: string
  start: string // YYYY-MM
  end: string   // YYYY-MM
  color: string
}

// Standard Solar Magnetic Dipole Reversal Epochs (Wilcox Solar Observatory / Hale 22-Year Cycle)
export const SOLAR_POLARITY_EPOCHS: PolarityEpoch[] = [
  { polarity: '+', sign: 'A > 0', cycleText: 'Cycle 16-17', start: '1927-01', end: '1936-12', color: '#0284C7' },
  { polarity: '-', sign: 'A < 0', cycleText: 'Cycle 17-18', start: '1937-01', end: '1946-12', color: '#EA580C' },
  { polarity: '+', sign: 'A > 0', cycleText: 'Cycle 18-19', start: '1947-01', end: '1957-12', color: '#0284C7' },
  { polarity: '-', sign: 'A < 0', cycleText: 'Cycle 19-20', start: '1958-01', end: '1970-12', color: '#EA580C' },
  { polarity: '+', sign: 'A > 0', cycleText: 'Cycle 20-21', start: '1971-01', end: '1980-06', color: '#0284C7' },
  { polarity: '-', sign: 'A < 0', cycleText: 'Cycle 21-22', start: '1980-07', end: '1991-03', color: '#EA580C' },
  { polarity: '+', sign: 'A > 0', cycleText: 'Cycle 22-23', start: '1991-04', end: '2000-12', color: '#0284C7' },
  { polarity: '-', sign: 'A < 0', cycleText: 'Cycle 23-24', start: '2001-01', end: '2013-12', color: '#EA580C' },
  { polarity: '+', sign: 'A > 0', cycleText: 'Cycle 24-25', start: '2014-01', end: '2024-06', color: '#0284C7' },
  { polarity: '-', sign: 'A < 0', cycleText: 'Cycle 25',    start: '2024-07', end: '2035-12', color: '#EA580C' },
]

export function getPolarityEpoch(ym: string): PolarityEpoch | null {
  for (const ep of SOLAR_POLARITY_EPOCHS) {
    if (ym >= ep.start && ym <= ep.end) return ep
  }
  return null
}

export default function SunspotNumber() {
  const { t, i18n } = useTranslation()
  const isThai = i18n.language.startsWith('th')
  const { theme } = useTheme()
  const isLight = theme === 'light'

  const [data, setData] = useState<SunspotRecord[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [fetching, setFetching] = useState<boolean>(false)
  const [timeRange, setTimeRange] = useState<'10Y' | '50Y' | '100Y' | 'ALL'>('50Y')
  const [scaleType, setScaleType] = useState<'value' | 'log'>('value')
  const [showSmooth, setShowSmooth] = useState<boolean>(true)
  const [showDualTier, setShowDualTier] = useState<boolean>(false)
  const [thuleMonthlyMap, setThuleMonthlyMap] = useState<Record<string, number>>({})
  const [cosmicLoading, setCosmicLoading] = useState<boolean>(false)
  const [activeTab, setActiveTab] = useState<string>('usage')
  const chartRef = useRef<any>(null)

  // Fetch Thule monthly cosmic ray data when dual-tier mode is enabled
  useEffect(() => {
    if (!showDualTier) return
    if (Object.keys(thuleMonthlyMap).length > 0) return

    setCosmicLoading(true)
    loadMonthlyNeutron('THUL')
      .then(rows => {
        const map: Record<string, number> = {}
        rows.forEach(r => {
          if (r.ym && r.count_rate > 0) {
            map[r.ym] = Number(r.count_rate)
          }
        })
        setThuleMonthlyMap(map)
      })
      .catch(err => {
        console.warn('Fast monthly endpoint fallback to full scan:', err)
        loadNeutron('THUL', 0).then(rows => {
          const monthlyCounts: Record<string, { sum: number; count: number }> = {}
          rows.forEach((r: any) => {
            if (!r.time_tag || !r.count_rate || r.count_rate <= 0) return
            const ym = r.time_tag.slice(0, 7)
            if (!monthlyCounts[ym]) monthlyCounts[ym] = { sum: 0, count: 0 }
            monthlyCounts[ym].sum += Number(r.count_rate)
            monthlyCounts[ym].count += 1
          })

          const map: Record<string, number> = {}
          Object.keys(monthlyCounts).forEach(ym => {
            const avg = monthlyCounts[ym].sum / monthlyCounts[ym].count
            map[ym] = Math.round(avg * 10) / 10
          })
          setThuleMonthlyMap(map)
        }).catch(e => console.error('Failed to load Thule data:', e))
      })
      .finally(() => setCosmicLoading(false))
  }, [showDualTier, thuleMonthlyMap])

  const loadData = async (showLoading = true) => {
    if (showLoading) setLoading(true)
    let startYear: number | undefined
    const currentYear = new Date().getFullYear()

    if (timeRange === '10Y') startYear = currentYear - 10
    else if (timeRange === '50Y') startYear = currentYear - 50
    else if (timeRange === '100Y') startYear = currentYear - 100
    else startYear = undefined

    try {
      const records = await loadMonthlySunspot({ startYear })
      setData(records)
    } catch (e) {
      console.error('Failed to load sunspot data:', e)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [timeRange])

  useAutoFetch(() => loadData(false), 300000)

  const fetch_ = async () => {
    setFetching(true)
    try {
      await triggerFetchSunspot()
      await loadData(false)
    } catch (e) {
      console.error('Failed to fetch from SILSO:', e)
    } finally {
      setFetching(false)
    }
  }

  // Calculate 13-month smoothed moving average for Sunspot Number
  const smoothedData = useMemo(() => {
    if (!showSmooth || data.length === 0) return []
    const result: (number | null)[] = new Array(data.length).fill(null)

    for (let i = 6; i < data.length - 6; i++) {
      let sum = 0.5 * data[i - 6].sunspot_number + 0.5 * data[i + 6].sunspot_number
      for (let j = i - 5; j <= i + 5; j++) {
        sum += data[j].sunspot_number
      }
      result[i] = Math.round((sum / 12.0) * 10) / 10
    }
    return result
  }, [data, showSmooth])

  // Calculate 13-month smoothed moving average for Thule Cosmic Ray
  const thuleSmoothedMap = useMemo(() => {
    const yms = Object.keys(thuleMonthlyMap).sort()
    const map: Record<string, number> = {}
    for (let i = 6; i < yms.length - 6; i++) {
      const prev6 = thuleMonthlyMap[yms[i - 6]]
      const next6 = thuleMonthlyMap[yms[i + 6]]
      if (prev6 === undefined || next6 === undefined) continue
      let sum = 0.5 * prev6 + 0.5 * next6
      let valid = true
      for (let j = i - 5; j <= i + 5; j++) {
        const v = thuleMonthlyMap[yms[j]]
        if (v === undefined) { valid = false; break }
        sum += v
      }
      if (valid) {
        map[yms[i]] = Math.round((sum / 12.0) * 10) / 10
      }
    }
    return map
  }, [thuleMonthlyMap])

  const exportColumns: ExportColumn[] = useMemo(() => [
    { key: 'time_tag', label: 'Time Tag (YYYY-MM)', width: 18 },
    { key: 'year', label: 'Year', width: 6 },
    { key: 'month', label: 'Month', width: 6 },
    { key: 'polarity', label: 'Magnetic Polarity', width: 16 },
    { key: 'fractional_year', label: 'Frac Year', width: 12, format: (v) => v != null ? Number(v).toFixed(3) : 'N/A' },
    { key: 'sunspot_number', label: 'SSN (Total)', width: 12, format: (v) => v != null ? Number(v).toFixed(1) : 'N/A' },
    { key: 'ssn_smoothed', label: 'SSN (13M Smooth)', width: 16, format: (v) => v != null ? Number(v).toFixed(1) : 'N/A' },
    { key: 'std_dev', label: 'Std Dev', width: 10, format: (v) => v != null && v >= 0 ? Number(v).toFixed(1) : 'N/A' },
    { key: 'obs_count', label: 'Observations', width: 14 },
    { key: 'cosmic_ray_thule', label: 'Thule CR (cts/min)', width: 18, format: (v) => v != null ? Number(v).toFixed(1) : 'N/A' }
  ], [])

  const exportData = useMemo(() => {
    return data.map((d, i) => {
      const ym = `${d.year}-${String(d.month).padStart(2, '0')}`
      const pol = getPolarityEpoch(ym)
      return {
        ...d,
        polarity: pol ? `${pol.polarity} (${pol.sign})` : 'N/A',
        ssn_smoothed: smoothedData[i] ?? null,
        cosmic_ray_thule: thuleMonthlyMap[ym] ?? null,
      }
    })
  }, [data, smoothedData, thuleMonthlyMap])

  const exportMetadata = useMemo(() => ({
    station: 'WDC-SILSO / Royal Observatory of Belgium',
    viewTitle: 'SILSO Monthly Total Sunspot Number Index with Solar Polarity & Cosmic Ray',
    description: 'International Sunspot Number (ISN v2.0) monthly mean values with solar magnetic polarity epochs and Thule neutron monitor overlay.',
    timeRangeText: `${timeRange} (${data.length > 0 ? `${data[0].year}-${String(data[0].month).padStart(2, '0')} to ${data[data.length - 1].year}-${String(data[data.length - 1].month).padStart(2, '0')}` : 'N/A'})`,
    totalRecords: data.length
  }), [timeRange, data])

  const option = useMemo(() => {
    const xCategories = data.map(d => `${d.year}-${String(d.month).padStart(2, '0')}`)
    const firstDate = xCategories[0] || '1749-01'
    const lastDate = xCategories[xCategories.length - 1] || '2030-12'

    // Visible polarity intervals in current timeline
    const visiblePolarity = SOLAR_POLARITY_EPOCHS.filter(ep => ep.end >= firstDate && ep.start <= lastDate)

    const polarityMarkAreaData = visiblePolarity.map(ep => [
      {
        xAxis: ep.start < firstDate ? firstDate : ep.start,
        itemStyle: {
          color: ep.polarity === '+'
            ? (isLight ? 'rgba(2, 132, 199, 0.07)' : 'rgba(56, 189, 248, 0.08)')
            : (isLight ? 'rgba(234, 88, 12, 0.07)' : 'rgba(249, 115, 22, 0.08)')
        }
      },
      { xAxis: ep.end > lastDate ? lastDate : ep.end }
    ])

    const polarityTwoRowMarkAreaData = visiblePolarity.map(ep => [
      {
        xAxis: ep.start < firstDate ? firstDate : ep.start,
        yAxis: ep.polarity === '+' ? 1.08 : 0.08,
        itemStyle: {
          color: ep.polarity === '+'
            ? '#0284C7'
            : '#EA580C',
          borderRadius: 2
        },
        label: {
          show: true,
          position: 'inside',
          formatter: ep.polarity,
          color: '#FFFFFF',
          fontSize: 10,
          fontFamily: 'var(--font-mono)',
          fontWeight: 900,
          textShadowColor: 'rgba(0,0,0,0.8)',
          textShadowBlur: 2
        }
      },
      {
        xAxis: ep.end > lastDate ? lastDate : ep.end,
        yAxis: ep.polarity === '+' ? 1.92 : 0.92
      }
    ])

    return {
      backgroundColor: 'transparent',
      legend: {
        show: true,
        top: 4,
        left: 'center',
        data: showDualTier ? [
          'Monthly Total SSN',
          ...(showSmooth ? ['13-Month Smoothed Trend'] : []),
          'Thule Cosmic Ray',
          ...(showSmooth ? ['Thule 13M Trend'] : [])
        ] : [
          'Monthly Total SSN',
          ...(showSmooth ? ['13-Month Smoothed Trend'] : [])
        ],
        textStyle: { color: isLight ? '#334155' : '#CBD5E1', fontSize: 12, fontFamily: 'var(--font-mono)' }
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: isLight ? '#FFFFFF' : '#0F172A',
        borderColor: isLight ? '#D97706' : 'rgba(230, 126, 34, 0.6)',
        borderWidth: 1.5,
        padding: 12,
        extraCssText: isLight
          ? 'box-shadow: 0 10px 30px rgba(0,0,0,0.1); border-radius: 6px;'
          : 'box-shadow: 0 20px 40px rgba(0,0,0,0.9); border-radius: 6px;',
        textStyle: { color: isLight ? '#0F172A' : '#F8FAFC', fontFamily: 'var(--font-mono)', fontSize: 13 },
        axisPointer: {
          type: 'line',
          lineStyle: { color: isLight ? '#D97706' : '#F59E0B', type: 'dashed', width: 1.5 }
        },
        formatter: (params: any[]) => {
          if (!params || params.length === 0) return ''
          const idx = params[0].dataIndex
          const rec = data[idx]
          if (!rec) return ''
          const ym = `${rec.year}-${String(rec.month).padStart(2, '0')}`
          const pol = getPolarityEpoch(ym)

          let html = `
            <div style="margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid ${isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.1)'};display:flex;justify-content:space-between;align-items:center;gap:12px;">
              <strong style="color:${isLight ? '#D97706' : '#F59E0B'};font-family:var(--font-mono);font-size:13px;">🕒 ${ym}</strong>
              ${pol ? `
                <span style="padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;font-family:var(--font-mono);background:${pol.polarity === '+' ? (isLight ? '#E0F2FE' : 'rgba(2,132,199,0.35)') : (isLight ? '#FFEDD5' : 'rgba(234,88,12,0.35)')};color:${pol.polarity === '+' ? (isLight ? '#0284C7' : '#38BDF8') : (isLight ? '#EA580C' : '#FB923C')};border:1px solid ${pol.polarity === '+' ? '#0284C7' : '#EA580C'};">
                  ${pol.polarity} ${pol.sign} (${pol.cycleText})
                </span>
              ` : ''}
            </div>
            <div style="display:grid;grid-template-columns:auto 1fr;gap:4px 14px;font-size:12px;font-family:var(--font-mono);">
              <span style="color:${isLight ? '#475569' : '#CBD5E1'};">Monthly Sunspot:</span>
              <strong style="color:${isLight ? '#D97706' : '#F59E0B'};">${rec.sunspot_number.toFixed(1)} SSN</strong>
          `
          if (smoothedData[idx] != null) {
            html += `
              <span style="color:${isLight ? '#B45309' : '#FCD34D'};">SSN 13M Trend:</span>
              <strong style="color:${isLight ? '#B45309' : '#FCD34D'};">${smoothedData[idx]?.toFixed(1)} SSN</strong>
            `
          }
          if (rec.std_dev >= 0) {
            html += `
              <span style="color:${isLight ? '#64748B' : '#94A3B8'};">Std Dev:</span>
              <span style="color:${isLight ? '#64748B' : '#94A3B8'};">±${rec.std_dev.toFixed(1)}</span>
            `
          }
          if (thuleMonthlyMap[ym] !== undefined) {
            html += `
              <span style="color:${isLight ? '#0284C7' : '#38BDF8'};">Thule Cosmic Ray:</span>
              <strong style="color:${isLight ? '#0284C7' : '#38BDF8'};">${thuleMonthlyMap[ym]} cts/min</strong>
            `
            if (thuleSmoothedMap[ym] !== undefined) {
              html += `
                <span style="color:${isLight ? '#0369A1' : '#7DD3FC'};">CR 13M Trend:</span>
                <strong style="color:${isLight ? '#0369A1' : '#7DD3FC'};">${thuleSmoothedMap[ym]} cts/min</strong>
              `
            }
          }
          html += `</div>`
          return html
        }
      },
      grid: showDualTier ? [
        { top: 32, left: 85, right: 35, height: '44%' },       // 0: Sunspot (Top)
        { top: '48.8%', left: 85, right: 35, height: 18 },      // 1: 2-Row Polarity Strip (+ on top row, - on bottom row)
        { top: '53.2%', left: 85, right: 35, bottom: 30 }      // 2: Cosmic Ray (Bottom)
      ] : [
        { top: 35, left: 85, right: 35, bottom: 30 }
      ],
      dataZoom: [
        {
          type: 'inside',
          xAxisIndex: showDualTier ? [0, 1, 2] : [0],
          filterMode: 'none',
          zoomOnMouseWheel: true,
          moveOnMouseMove: true,
        }
      ],
      xAxis: showDualTier ? [
        {
          gridIndex: 0,
          type: 'category',
          data: xCategories,
          axisLabel: { show: false },
          axisTick: { show: false },
          splitLine: {
            show: true,
            lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' }
          },
          axisLine: { lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.2)' } }
        },
        {
          gridIndex: 1,
          type: 'category',
          data: xCategories,
          show: false
        },
        {
          gridIndex: 2,
          type: 'category',
          position: 'bottom',
          data: xCategories,
          splitLine: {
            show: true,
            lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' }
          },
          axisLine: { lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.2)' } },
          axisLabel: { color: isLight ? '#475569' : '#CBD5E1', fontSize: 13, fontFamily: 'var(--font-mono)' }
        }
      ] : {
        type: 'category',
        data: xCategories,
        splitLine: {
          show: true,
          lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' }
        },
        axisLine: { lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.2)' } },
        axisLabel: { color: isLight ? '#475569' : '#CBD5E1', fontSize: 13, fontFamily: 'var(--font-mono)' }
      },
      yAxis: showDualTier ? [
        // 0: Sunspot Y-Axis
        {
          gridIndex: 0,
          type: scaleType,
          name: 'SUNSPOT (SSN)',
          nameLocation: 'middle',
          nameGap: 52,
          nameTextStyle: {
            color: isLight ? '#D97706' : '#F59E0B',
            fontSize: 14,
            fontWeight: 800,
            fontFamily: 'var(--font-mono)'
          },
          splitLine: {
            show: true,
            lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' }
          },
          axisLine: { lineStyle: { color: isLight ? 'rgba(217,119,6,0.4)' : 'rgba(245,158,11,0.4)' } },
          axisLabel: {
            color: isLight ? '#475569' : '#CBD5E1',
            fontSize: 12,
            fontFamily: 'var(--font-mono)',
            formatter: scaleType === 'log' ? formatPowerOf10 : undefined
          }
        },
        // 1: 2-Row Polarity Strip Y-Axis (+ Top Row, - Bottom Row)
        {
          gridIndex: 1,
          type: 'value',
          min: 0,
          max: 2,
          interval: 0.5,
          show: true,
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: {
            show: true,
            lineStyle: {
              color: isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)',
              type: 'dashed'
            }
          },
          axisLabel: {
            show: true,
            margin: 8,
            formatter: (val: number) => {
              if (Math.abs(val - 1.5) < 0.1) return '+'
              if (Math.abs(val - 0.5) < 0.1) return '−'
              return ''
            },
            color: (val: number) => Math.abs(val - 1.5) < 0.1 ? (isLight ? '#0284C7' : '#38BDF8') : '#EA580C',
            fontSize: 14,
            fontWeight: 900,
            fontFamily: 'var(--font-mono)'
          }
        },
        // 2: Cosmic Ray Y-Axis
        {
          gridIndex: 2,
          type: 'value',
          scale: true,
          name: 'THULE CR (cts/min)',
          nameLocation: 'middle',
          nameGap: 52,
          nameTextStyle: {
            color: isLight ? '#0284C7' : '#38BDF8',
            fontSize: 13,
            fontWeight: 800,
            fontFamily: 'var(--font-mono)'
          },
          splitLine: {
            show: true,
            lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' }
          },
          axisLine: { lineStyle: { color: isLight ? 'rgba(2,132,199,0.4)' : 'rgba(56,189,248,0.4)' } },
          axisLabel: { color: isLight ? '#0284C7' : '#38BDF8', fontSize: 12, fontFamily: 'var(--font-mono)' }
        }
      ] : {
        type: scaleType,
        name: 'SUNSPOT NUMBER (SSN)',
        nameLocation: 'middle',
        nameGap: 52,
        nameTextStyle: {
          color: isLight ? '#D97706' : '#F59E0B',
          fontSize: 16,
          fontWeight: 800,
          fontFamily: 'var(--font-mono)'
        },
        splitLine: {
          show: true,
          lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' }
        },
        axisLine: { lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.2)' } },
        axisLabel: {
          color: isLight ? '#475569' : '#CBD5E1',
          fontSize: 13,
          fontFamily: 'var(--font-mono)',
          formatter: scaleType === 'log' ? formatPowerOf10 : undefined
        }
      },
      series: showDualTier ? [
        // --- TIER 0: SUNSPOT ---
        {
          name: 'Monthly Total SSN',
          type: 'line',
          xAxisIndex: 0,
          yAxisIndex: 0,
          showSymbol: false,
          connectNulls: true,
          data: data.map(d => d.sunspot_number),
          itemStyle: { color: isLight ? '#D97706' : '#F59E0B' },
          lineStyle: { width: 2.2 },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: isLight ? 'rgba(217, 119, 6, 0.22)' : 'rgba(245, 158, 11, 0.25)' },
                { offset: 1, color: isLight ? 'rgba(217, 119, 6, 0.0)' : 'rgba(245, 158, 11, 0.0)' }
              ]
            }
          },
          markArea: {
            silent: true,
            data: polarityMarkAreaData
          }
        },
        ...(showSmooth ? [{
          name: '13-Month Smoothed Trend',
          type: 'line',
          xAxisIndex: 0,
          yAxisIndex: 0,
          showSymbol: false,
          connectNulls: true,
          data: smoothedData,
          itemStyle: { color: isLight ? '#B45309' : '#FCD34D' },
          lineStyle: { width: 3.0 }
        }] : []),

        // --- TIER 1: 2-ROW POLARITY STRIP (+ ON TOP ROW, - ON BOTTOM ROW) ---
        {
          name: '',
          type: 'line',
          xAxisIndex: 1,
          yAxisIndex: 1,
          showSymbol: false,
          lineStyle: { opacity: 0 },
          data: xCategories.map(() => 1),
          silent: true,
          markArea: {
            silent: true,
            data: polarityTwoRowMarkAreaData
          }
        },

        // --- TIER 2: THULE COSMIC RAY ---
        {
          name: 'Thule Cosmic Ray',
          type: 'line',
          xAxisIndex: 2,
          yAxisIndex: 2,
          showSymbol: false,
          connectNulls: true,
          data: data.map(d => {
            const ym = `${d.year}-${String(d.month).padStart(2, '0')}`
            return thuleMonthlyMap[ym] ?? null
          }),
          itemStyle: { color: isLight ? '#0284C7' : '#38BDF8' },
          lineStyle: { width: 1.8 },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: isLight ? 'rgba(2, 132, 199, 0.18)' : 'rgba(56, 189, 248, 0.22)' },
                { offset: 1, color: isLight ? 'rgba(2, 132, 199, 0.0)' : 'rgba(56, 189, 248, 0.0)' }
              ]
            }
          },
          markArea: {
            silent: true,
            data: polarityMarkAreaData
          }
        },
        ...(showSmooth ? [{
          name: 'Thule 13M Trend',
          type: 'line',
          xAxisIndex: 2,
          yAxisIndex: 2,
          showSymbol: false,
          connectNulls: true,
          data: data.map(d => {
            const ym = `${d.year}-${String(d.month).padStart(2, '0')}`
            return thuleSmoothedMap[ym] ?? null
          }),
          itemStyle: { color: isLight ? '#0369A1' : '#7DD3FC' },
          lineStyle: { width: 2.8 }
        }] : [])
      ] : [
        // --- SINGLE TIER SUNSPOT ---
        {
          name: 'Monthly Total SSN',
          type: 'line',
          showSymbol: false,
          connectNulls: true,
          data: data.map(d => d.sunspot_number),
          itemStyle: { color: isLight ? '#D97706' : '#F59E0B' },
          lineStyle: { width: 2.2 },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: isLight ? 'rgba(217, 119, 6, 0.25)' : 'rgba(245, 158, 11, 0.3)' },
                { offset: 1, color: isLight ? 'rgba(217, 119, 6, 0.0)' : 'rgba(245, 158, 11, 0.0)' }
              ]
            }
          }
        },
        ...(showSmooth ? [{
          name: '13-Month Smoothed Trend',
          type: 'line',
          showSymbol: false,
          connectNulls: true,
          data: smoothedData,
          itemStyle: { color: isLight ? '#B45309' : '#FCD34D' },
          lineStyle: { width: 3.0 }
        }] : [])
      ]
    }
  }, [data, smoothedData, scaleType, showSmooth, showDualTier, thuleMonthlyMap, thuleSmoothedMap, isLight])

  return (
    <div style={{ maxWidth: 'min(96%, 1640px)', margin: '0 auto', padding: '24px 20px 60px', width: '100%', boxSizing: 'border-box' }}>
      {/* Header Bar */}
      <div style={{
        display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between',
        marginBottom: 24, flexWrap: 'wrap', gap: 16,
        paddingBottom: 16,
        borderBottom: isLight ? '1px solid rgba(217, 119, 6, 0.15)' : '1px solid rgba(255,255,255,0.08)'
      }}>
        <div>
          <h1 style={{
            fontFamily: "'Orbitron', var(--font-sans), monospace",
            fontSize: 26,
            fontWeight: 700,
            color: isLight ? '#B45309' : '#F59E0B',
            margin: 0,
            letterSpacing: -0.5
          }}>
            {isThai ? 'ดัชนีจุดดับบนดวงอาทิตย์ (SUNSPOT NUMBER INDEX)' : 'SOLAR / SUNSPOT NUMBER INDEX'}
          </h1>
          <p style={{
            color: isLight ? '#475569' : '#CBD5E1',
            fontSize: 13,
            margin: '6px 0 0',
            fontFamily: 'var(--font-mono)'
          }}>
            {isThai
              ? 'ชุดข้อมูลจำนวนจุดดับดวงอาทิตย์รายเดือน (SILSO SIDC เบลเยียม: 1749–ปัจจุบัน) · การติดตามวัฏจักรสุริยะและสภาพขั้วแม่เหล็กเฮล'
              : 'Monthly Total Sunspot Number Dataset (SILSO SIDC Belgium: 1749–Present) · Solar Cycle & Hale Polarity Tracking'}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <StatusBadge status="normal" label={isThai ? 'SILSO สด' : 'SILSO LIVE'} />
          <button
            onClick={fetch_}
            disabled={fetching}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '6px 12px', background: 'transparent', border: 'none',
              color: isLight ? '#D97706' : '#F59E0B', fontFamily: 'var(--font-mono)', fontSize: 14, fontWeight: 600,
              cursor: fetching ? 'not-allowed' : 'pointer', opacity: fetching ? 0.6 : 1
            }}
          >
            <RefreshCw size={14} className={fetching ? 'animate-spin' : ''} />
            <span>{fetching ? (isThai ? 'กำลังดึง SILSO...' : 'FETCHING SILSO...') : (isThai ? 'รีเฟรช' : 'REFRESH')}</span>
          </button>
        </div>
      </div>

      {/* Main Chart Card */}
      {loading ? <LoadingSpinner /> : (
        <Card
          title={showDualTier 
            ? (isThai ? "การเปรียบเทียบสองระดับ: จุดดับ SILSO และรังสีคอสมิก THULE" : "SILSO SUNSPOT & THULE COSMIC RAY DUAL-TIER COMPARISON") 
            : (isThai ? "ชุดข้อมูลจำนวนจุดดับดวงอาทิตย์รายเดือน SILSO" : "SILSO MONTHLY SUNSPOT NUMBER DATASET")}
          subtitle={showDualTier 
            ? (isThai ? "การวิเคราะห์สองระดับแบบซิงโครไนซ์ · แถบขั้วแม่เหล็กเฮล 22 ปี (+ / -) · การปรับแต่งการเคลื่อนที่ดริฟต์" : "SYNCHRONIZED DUAL-TIER ANALYSIS · HALE 22-YR POLARITY STRIP (+ / -) · DRIFT MODULATION") 
            : (isThai ? "แนวโน้มวัฏจักรสุริยะในอดีต (1749 – ปัจจุบัน) · การปรับสภาพวัฏจักรสุริยะ 11 ปี" : "HISTORICAL SOLAR CYCLE TRENDS (1749 – PRESENT) · 11-YEAR SOLAR CYCLE MODULATION")}
          style={{
            marginBottom: 24,
            background: isLight ? '#FFFFFF' : undefined,
            boxShadow: isLight ? '0 4px 20px rgba(0,0,0,0.06)' : undefined,
            border: isLight ? '1px solid rgba(217, 119, 6, 0.18)' : undefined,
          }}
          extra={
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14 }}>
              {/* Preset Buttons */}
              <div style={{
                display: 'flex', gap: 4,
                background: isLight ? '#F1F5F9' : 'rgba(15, 23, 42, 0.75)',
                padding: '3px',
                border: isLight ? '1px solid rgba(217, 119, 6, 0.2)' : '1px solid rgba(255, 255, 255, 0.12)',
                borderRadius: 6
              }}>
                {(['10Y', '50Y', '100Y', 'ALL'] as const).map(range => (
                  <button
                    key={range}
                    onClick={() => setTimeRange(range)}
                    style={{
                      padding: '5px 12px',
                      background: timeRange === range ? (isLight ? '#FFFFFF' : 'rgba(245, 158, 11, 0.25)') : 'transparent',
                      border: 'none',
                      borderBottom: timeRange === range ? `2px solid ${isLight ? '#D97706' : '#F59E0B'}` : '2px solid transparent',
                      color: timeRange === range ? (isLight ? '#0C1E35' : '#F8FAFC') : (isLight ? '#64748B' : '#94A3B8'),
                      fontFamily: 'var(--font-mono)',
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: 'pointer',
                      borderRadius: 4,
                      boxShadow: isLight && timeRange === range ? '0 1px 4px rgba(0,0,0,0.05)' : undefined,
                      transition: 'all 0.15s ease'
                    }}
                  >
                    {range === 'ALL' ? (isThai ? 'ทุกช่วงเวลา (1749-ปัจจุบัน)' : 'ALL TIME (1749-NOW)') : range}
                  </button>
                ))}
              </div>

              {/* Toggles */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, fontFamily: 'var(--font-mono)', color: isLight ? '#475569' : '#CBD5E1' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={showSmooth}
                    onChange={e => setShowSmooth(e.target.checked)}
                    style={{ cursor: 'pointer' }}
                  />
                  <span>{isThai ? 'ความราบเรียบ 13 เดือน' : '13M Smooth'}</span>
                </label>

                {/* Dual-Tier Mode Switch */}
                <button
                  onClick={() => setShowDualTier(prev => !prev)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 7,
                    padding: '5px 12px',
                    borderRadius: 6,
                    background: showDualTier 
                      ? (isLight ? '#0284C7' : 'linear-gradient(135deg, rgba(2, 132, 199, 0.5), rgba(56, 189, 248, 0.25))')
                      : (isLight ? '#F1F5F9' : 'rgba(255, 255, 255, 0.06)'),
                    border: showDualTier 
                      ? (isLight ? '1px solid #0284C7' : '1px solid #38BDF8')
                      : (isLight ? '1px solid #CBD5E1' : '1px solid rgba(255, 255, 255, 0.12)'),
                    color: showDualTier ? '#FFFFFF' : (isLight ? '#334155' : '#CBD5E1'),
                    fontWeight: 700,
                    fontFamily: 'var(--font-mono)',
                    fontSize: 12,
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    boxShadow: showDualTier ? '0 2px 8px rgba(2, 132, 199, 0.25)' : undefined
                  }}
                  title="Toggle Dual-Tier synchronized view of Sunspot and Thule Cosmic Ray with Hale Polarity Strip (+/-)"
                >
                  <SplitSquareVertical size={14} />
                  <span>{isThai ? 'สองระดับ: รังสีคอสมิก & ขั้วแม่เหล็ก (+ / -)' : 'DUAL-TIER: COSMIC RAY & POLARITY (+ / -)'}</span>
                  {cosmicLoading && <RefreshCw size={12} className="animate-spin" />}
                </button>

                <button
                  onClick={() => setScaleType(prev => prev === 'value' ? 'log' : 'value')}
                  style={{
                    padding: '4px 10px',
                    background: scaleType === 'log' ? (isLight ? '#FEF3C7' : 'rgba(245, 158, 11, 0.2)') : (isLight ? '#F1F5F9' : 'rgba(255, 255, 255, 0.05)'),
                    border: `1px solid ${scaleType === 'log' ? (isLight ? '#D97706' : '#F59E0B') : (isLight ? '#CBD5E1' : 'rgba(255, 255, 255, 0.1)')}`,
                    borderRadius: 4,
                    color: scaleType === 'log' ? (isLight ? '#B45309' : '#F59E0B') : (isLight ? '#475569' : '#94A3B8'),
                    fontFamily: 'var(--font-mono)',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  {scaleType === 'log' ? (isThai ? 'สเกล LOG' : 'LOG SCALE') : (isThai ? 'สเกลเชิงเส้น' : 'VALUE SCALE')}
                </button>

                <ExportChartMenu
                  chartRef={chartRef}
                  data={exportData}
                  columns={exportColumns}
                  metadata={exportMetadata}
                  filenameBase={`sunspot_number_${showDualTier ? 'polarity_cosmic_' : ''}${timeRange.toLowerCase()}`}
                  accentColor={isLight ? '#D97706' : '#F59E0B'}
                />
              </div>
            </div>
          }
        >
          {/* Informative Polarity Banner when Dual-Tier is active */}
          {showDualTier && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
              padding: '6px 12px',
              marginBottom: 8,
              borderRadius: 6,
              background: isLight ? 'rgba(241, 245, 249, 0.85)' : 'rgba(15, 23, 42, 0.65)',
              border: isLight ? '1px solid rgba(2, 132, 199, 0.2)' : '1px solid rgba(56, 189, 248, 0.2)',
              fontFamily: 'var(--font-mono)',
              fontSize: 11,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 800, color: isLight ? '#0F172A' : '#F8FAFC', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span>🧲</span>
                  <span>{isThai ? 'ขั้วแม่เหล็ก (เฮล 22 ปี):' : 'POLARITY (HALE 22-YR):'}</span>
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    width: 17, height: 17, borderRadius: 3,
                    background: '#0284C7', color: '#FFF', fontWeight: 900, fontSize: 11
                  }}>+</span>
                  <strong style={{ color: isLight ? '#0284C7' : '#38BDF8' }}>{isThai ? 'บวก (A > 0)' : 'Positive (A > 0)'}</strong>
                  <span style={{ color: isLight ? '#64748B' : '#94A3B8' }}>{isThai ? '(ยอดคอสมิกแบบราบ)' : '(Flat-top CR recovery)'}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    width: 17, height: 17, borderRadius: 3,
                    background: '#EA580C', color: '#FFF', fontWeight: 900, fontSize: 11
                  }}>-</span>
                  <strong style={{ color: isLight ? '#EA580C' : '#FB923C' }}>{isThai ? 'ลบ (A < 0)' : 'Negative (A < 0)'}</strong>
                  <span style={{ color: isLight ? '#64748B' : '#94A3B8' }}>{isThai ? '(ยอดคอสมิกแบบแหลม)' : '(Peaked CR recovery)'}</span>
                </div>
              </div>
              <div style={{ color: isLight ? '#64748B' : '#94A3B8', fontSize: 10.5 }}>
                {isThai ? 'หอดูดาววิลคอกซ์ · ซูม/เลื่อนแบบซิงโครไนซ์' : 'Wilcox Solar Observatory · Zoom/Pan Synced'}
              </div>
            </div>
          )}

          <ReactECharts
            ref={chartRef}
            option={option}
            style={{ height: showDualTier ? 560 : 520, width: '100%' }}
            notMerge={true}
          />
        </Card>
      )}

      {/* Refined Instrument Info Guide */}
      <InstrumentInfoGuide
        activeTab={activeTab}
        onTabChange={setActiveTab}
        accentColor={isLight ? '#D97706' : '#F59E0B'}
        tabs={[
          { id: 'usage', label: t('guide_tabs.usage') },
          { id: 'polarity', label: isThai ? '02. ขั้วแม่เหล็กดวงอาทิตย์ (+ / -)' : '02. SOLAR POLARITY (+ / -)' },
          { id: 'impacts', label: t('guide_tabs.impacts') },
          { id: 'details', label: t('guide_tabs.details') },
          { id: 'credits', label: t('guide_tabs.credits') }
        ]}
      >
        {activeTab === 'usage' && (
          <div>
            <h4 style={{
              color: isLight ? '#0C1E35' : '#F8FAFC',
              margin: '0 0 14px 0',
              fontSize: 15,
              fontFamily: "'Orbitron', var(--font-sans), monospace",
              fontWeight: 700
            }}>
              ดัชนีจำนวนจุดมืดดวงอาทิตย์ (Sunspot Number - SSN) & รังสีคอสมิก
            </h4>
            <p style={{ color: isLight ? '#334155' : '#CBD5E1', fontSize: 13, margin: '0 0 16px 0', lineHeight: '1.7' }}>
              จำนวนจุดมืดบนดวงอาทิตย์ (SSN) เป็นตัวชี้วัดวัฏจักรสุริยะ (Solar Cycle) ที่มีประวัติศาสตร์การบันทึกต่อเนื่องยาวนานที่สุดในวิทยาศาสตร์ โดยมีคาบเฉลี่ยประมาณ 11 ปี:
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{
                borderLeft: `3px solid ${isLight ? '#D97706' : '#F59E0B'}`,
                paddingLeft: 12, fontSize: 13, color: isLight ? '#334155' : '#CBD5E1'
              }}>
                <strong style={{ color: isLight ? '#0F172A' : '#F8FAFC' }}>Solar Maximum vs Solar Minimum: </strong>
                ช่วง Solar Maximum มีจุดมืดจำนวนมาก บ่งชี้สนามแม่เหล็กบนดวงอาทิตย์กำลังแปรปรวนสูง มีโอกาสเกิดโซลาร์แฟลร์และ CME บ่อยครั้งที่สุด
              </div>
              <div style={{
                borderLeft: `3px solid ${isLight ? '#0284C7' : '#38BDF8'}`,
                paddingLeft: 12, fontSize: 13, color: isLight ? '#334155' : '#CBD5E1'
              }}>
                <strong style={{ color: isLight ? '#0F172A' : '#F8FAFC' }}>ความสัมพันธ์ผกผันกับรังสีคอสมิก (Anti-correlation): </strong>
                เมื่อเปิดโหมด Dual-Tier จะเห็นได้ชัดเจนว่าในช่วงที่ SSN สูง รังสีคอสมิก (Thule NM) จะลดลงอย่างมาก และจะพุ่งขึ้นสูงสุดในช่วง Solar Minimum
              </div>
            </div>
          </div>
        )}

        {activeTab === 'polarity' && (
          <div>
            <h4 style={{
              color: isLight ? '#0C1E35' : '#F8FAFC',
              margin: '0 0 14px 0',
              fontSize: 15,
              fontFamily: "'Orbitron', var(--font-sans), monospace",
              fontWeight: 700
            }}>
              วัฏจักรขั้วแม่เหล็กของดวงอาทิตย์ (Hale 22-Year Magnetic Cycle)
            </h4>
            <p style={{ color: isLight ? '#334155' : '#CBD5E1', fontSize: 13, margin: '0 0 14px 0', lineHeight: '1.7' }}>
              ทุกๆ Solar Maximum สนามแม่เหล็กขั้วคู่ (Dipole) ของดวงอาทิตย์จะสลับทิศทาง ทำให้เกิดวัฏจักรแม่เหล็กสมบูรณ์ทุกๆ ~22 ปี แบ่งออกเป็นช่วง <strong>A &gt; 0 (Positive)</strong> และ <strong>A &lt; 0 (Negative)</strong>:
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
              <div style={{
                padding: '12px 14px', borderRadius: 6,
                background: isLight ? 'rgba(2, 132, 199, 0.08)' : 'rgba(2, 132, 199, 0.15)',
                border: isLight ? '1px solid rgba(2, 132, 199, 0.3)' : '1px solid rgba(56, 189, 248, 0.3)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                  <span style={{ background: '#0284C7', color: '#FFF', padding: '1px 6px', borderRadius: 3, fontWeight: 900, fontSize: 12 }}>+</span>
                  <strong style={{ color: isLight ? '#0284C7' : '#38BDF8', fontSize: 14 }}>ช่วง Positive Polarity (A &gt; 0)</strong>
                </div>
                <p style={{ margin: 0, fontSize: 12.5, color: isLight ? '#334155' : '#CBD5E1', lineHeight: '1.6' }}>
                  สนามแม่เหล็กชี้ออกจากขั้วเหนือ อนุภาคคอสมิกประจุบวกจะพุ่งเข้าสู่ระบบสุริยะจากบริเวณขั้วสุริยะ และเคลื่อนที่ออกตาม Heliospheric Current Sheet (HCS) ทำให้ยอดคลื่นรังสีคอสมิกช่วง Solar Minimum มีลักษณะเป็น <strong>ที่ราบกว้าง (Flat-topped / Plateau)</strong>
                </p>
              </div>

              <div style={{
                padding: '12px 14px', borderRadius: 6,
                background: isLight ? 'rgba(234, 88, 12, 0.08)' : 'rgba(234, 88, 12, 0.15)',
                border: isLight ? '1px solid rgba(234, 88, 12, 0.3)' : '1px solid rgba(249, 115, 22, 0.3)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                  <span style={{ background: '#EA580C', color: '#FFF', padding: '1px 6px', borderRadius: 3, fontWeight: 900, fontSize: 12 }}>-</span>
                  <strong style={{ color: isLight ? '#EA580C' : '#FB923C', fontSize: 14 }}>ช่วง Negative Polarity (A &lt; 0)</strong>
                </div>
                <p style={{ margin: 0, fontSize: 12.5, color: isLight ? '#334155' : '#CBD5E1', lineHeight: '1.6' }}>
                  สนามแม่เหล็กชี้เข้าหาขั้วเหนือ อนุภาคคอสมิกจะเคลื่อนที่เลียบเข้ามาตามแผ่นคลื่นกระแสอนุภาคสุริยะ (HCS) ทำให้ยอดคลื่นรังสีคอสมิกช่วง Solar Minimum มีลักษณะเป็น <strong>ยอดแหลมสูงคม (Peaked / Triangular)</strong>
                </p>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'impacts' && (
          <div>
            <h4 style={{
              color: isLight ? '#0C1E35' : '#F8FAFC',
              margin: '0 0 14px 0',
              fontSize: 15,
              fontFamily: "'Orbitron', var(--font-sans), monospace",
              fontWeight: 700
            }}>
              ผลกระทบต่อโลกและสภาพอวกาศ
            </h4>
            <p style={{ color: isLight ? '#334155' : '#CBD5E1', fontSize: 13, margin: 0, lineHeight: '1.7' }}>
              จุดมืดเป็นแหล่งกำเนิดของสนามแม่เหล็กเข้มข้น เมื่อสนามแม่เหล็กบิดตัวและปลดปล่อยพลังงาน จะส่งผลให้บรรยากาศชั้นไอโอโนสเฟียร์ถูกรบกวน กระทบต่อการสื่อสารความถี่สูง (HF Radio Blackout) ระบบนำทาง GPS และสร้างกระแสไฟฟ้ารบกวนโครงข่ายสายส่งบนพื้นโลก
            </p>
          </div>
        )}

        {activeTab === 'details' && (
          <div>
            <h4 style={{
              color: isLight ? '#0C1E35' : '#F8FAFC',
              margin: '0 0 14px 0',
              fontSize: 15,
              fontFamily: "'Orbitron', var(--font-sans), monospace",
              fontWeight: 700
            }}>
              สูตรคำนวณและประวัติข้อมูล SILSO & Thule NM
            </h4>
            <p style={{ color: isLight ? '#334155' : '#CBD5E1', fontSize: 13, margin: '0 0 10px 0', lineHeight: '1.7' }}>
              สูตรมาตรฐาน Wolf Number: $R = k (10g + s)$ โดย $g$ คือจำนวนกลุ่มจุดมืด, $s$ คือจำนวนจุดมืดเดี่ยว และ $k$ คือตัวคูณปรับเทียบของหอดูดาว
            </p>
            <p style={{ color: isLight ? '#334155' : '#CBD5E1', fontSize: 13, margin: '0 0 10px 0', lineHeight: '1.7' }}>
              สูตร 13-Month Smoothed Moving Average: S_i = (1/12) * [0.5*x_(i-6) + Σ x_j + 0.5*x_(i+6)]
            </p>
          </div>
        )}

        {activeTab === 'credits' && (
          <div>
            <h4 style={{
              color: isLight ? '#0C1E35' : '#F8FAFC',
              margin: '0 0 14px 0',
              fontSize: 15,
              fontFamily: "'Orbitron', var(--font-sans), monospace",
              fontWeight: 700
            }}>
              แหล่งที่มาของข้อมูล & เครดิต
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
              <div style={{
                borderLeft: `3px solid ${isLight ? '#D97706' : '#F59E0B'}`,
                paddingLeft: 12, color: isLight ? '#475569' : '#CBD5E1'
              }}>
                <strong style={{ color: isLight ? '#0F172A' : '#F8FAFC' }}>SILSO: </strong>
                Sunspot Index and Long-term Solar Observations, Royal Observatory of Belgium, Brussels
              </div>
              <div style={{
                borderLeft: `3px solid ${isLight ? '#0284C7' : '#38BDF8'}`,
                paddingLeft: 12, color: isLight ? '#475569' : '#CBD5E1'
              }}>
                <strong style={{ color: isLight ? '#0F172A' : '#F8FAFC' }}>Thule Neutron Monitor: </strong>
                Bartol Research Institute, University of Delaware / NMDB (Neutron Monitor Database)
              </div>
            </div>
          </div>
        )}
      </InstrumentInfoGuide>
    </div>
  )
}
