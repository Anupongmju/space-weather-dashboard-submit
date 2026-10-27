import { useEffect, useState, useRef, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams, useLocation } from 'react-router-dom'
import ReactECharts from 'echarts-for-react'
import { fetchAndSaveProton, loadProton } from '../../services/goesService'
import StatusBadge from '../../components/ui/StatusBadge'
import LoadingSpinner from '../../components/ui/LoadingSpinner'
import Card from '../../components/ui/Card'
import { useAutoFetch } from '../../hooks/useAutoFetch'
import { useChartPan } from '../../hooks/useChartPan'
import InstrumentInfoGuide from '../../components/ui/InstrumentInfoGuide'
import DateRangeToolbar, { TimeRange } from '../../components/ui/DateRangeToolbar'
import ExportChartMenu from '../../components/ui/ExportChartMenu'
import { ExportColumn } from '../../utils/exportHelpers'
import { createTimeAxisLabel, getMidnightTimestamps, getMidnightDividerMarkLines, combineMarkLines, getTimeDomain, cleanProtonDropouts } from '../../utils/chartHelpers'
import { formatPowerOf10, formatUTCTime } from '../../utils/formatters'
import { useTheme } from '../../context/ThemeContext'

const INTEGRAL_COLORS: Record<string, string> = {
  '>=1 MeV': '#3B82F6',
  '>=5 MeV': '#22C55E',
  '>=10 MeV': '#F59E0B',
  '>=30 MeV': '#EAB308',
  '>=50 MeV': '#3498DB',
  '>=60 MeV': '#F97316',
  '>=100 MeV': '#EF4444',
  '>=500 MeV': '#A855F7'
}

const DIFFERENTIAL_PALETTE = [
  '#EC4899', // Pink
  '#F43F5E', // Rose
  '#FB923C', // Orange
  '#F59E0B', // Amber
  '#EAB308', // Yellow
  '#84CC16', // Lime
  '#10B981', // Emerald
  '#06B6D4', // Cyan
  '#38BDF8', // Sky
  '#3B82F6', // Blue
  '#6366F1', // Indigo
  '#8B5CF6', // Violet
  '#A855F7', // Purple
  '#D946EF', // Fuchsia
]

function getEnergyColor(energy: string, fluxType: 'integral' | 'differential', index: number = 0): string {
  const isEast = energy.includes('East')
  const isWest = energy.includes('West')
  const cleanKey = energy.replace(/ East| West/g, '').trim()

  if (isEast) {
    if (cleanKey === 'P1' || cleanKey === '>=1 MeV') return '#EA580C'
    if (cleanKey === 'P2A' || cleanKey === '>=5 MeV') return '#D97706'
    if (cleanKey === 'P5' || cleanKey === '>=10 MeV') return '#DC2626'
    if (cleanKey === 'P7' || cleanKey === '>=30 MeV') return '#B91C1C'
    if (cleanKey === 'P10' || cleanKey === '>=50 MeV') return '#9333EA'
    if (cleanKey === '>=60 MeV') return '#C2410C'
    if (cleanKey === '>=100 MeV') return '#C026D3'
    if (cleanKey === '>=500 MeV') return '#E11D48'
    return DIFFERENTIAL_PALETTE[index % DIFFERENTIAL_PALETTE.length]
  }

  if (isWest) {
    if (cleanKey === 'P1' || cleanKey === '>=1 MeV') return '#0284C7'
    if (cleanKey === 'P2A' || cleanKey === '>=5 MeV') return '#0D9488'
    if (cleanKey === 'P5' || cleanKey === '>=10 MeV') return '#2563EB'
    if (cleanKey === 'P7' || cleanKey === '>=30 MeV') return '#4F46E5'
    if (cleanKey === 'P10' || cleanKey === '>=50 MeV') return '#7C3AED'
    if (cleanKey === '>=60 MeV') return '#0891B2'
    if (cleanKey === '>=100 MeV') return '#059669'
    if (cleanKey === '>=500 MeV') return '#3B82F6'
    return DIFFERENTIAL_PALETTE[(index + 4) % DIFFERENTIAL_PALETTE.length]
  }

  if (fluxType === 'integral') {
    return INTEGRAL_COLORS[energy] || '#A855F7'
  }
  return DIFFERENTIAL_PALETTE[index % DIFFERENTIAL_PALETTE.length]
}

export interface ProtonEventPreset {
  id: string
  title: string
  badge: string
  startDate: string
  endDate: string
  desc: string
}

export const PROTON_EVENT_PRESETS: ProtonEventPreset[] = [
  {
    id: 'jan-2026-event-core',
    title: '2026-01-18 12:00 ~ 2026-01-21 00:00 (Jan 2026 Event Core Window)',
    badge: 'Core Event',
    startDate: '2026-01-18 12:00',
    endDate: '2026-01-21 00:00',
    desc: 'GOES-18 SGPS Event Window: Onset phase through major peak (~189 pfu) and initial recovery.'
  },
  {
    id: 'jan-2026-stacked',
    title: '2026-01-18 ~ 2026-01-24 (Jan 2026 Full Week & Decay Tail)',
    badge: '10 Subpanels',
    startDate: '2026-01-18',
    endDate: '2026-01-24',
    desc: 'GOES-18 SGPS East vs West 5 Energy Groups Stacked Subpanels with differential flux and Je/Jw ratio.'
  },
  {
    id: 'jan-2026',
    title: '2026-01-15 ~ 2026-01-26 (Jan 2026 Major SEP)',
    badge: 'Peak ~189 pfu',
    startDate: '2026-01-15',
    endDate: '2026-01-26',
    desc: 'Intense Solar Proton Event with dramatic East vs West sensor divergence.'
  },
  {
    id: 'may-2024',
    title: '2024-05-11 (Superstorm GLE#77)',
    badge: 'Peak ~80 pfu',
    startDate: '2024-05-08',
    endDate: '2024-05-15',
    desc: 'Historic 20-year superstorm; Eastward sensor registered up to 2.5x higher flux than Westward.'
  },
  {
    id: 'nov-2025',
    title: '2025-11-11 (S3 Proton Storm)',
    badge: 'Peak ~29 pfu',
    startDate: '2025-11-09',
    endDate: '2025-11-16',
    desc: 'S3 Solar Radiation Storm with multi-day high-energy particle elevation.'
  },
  {
    id: 'jun-2024',
    title: '2024-06-08 (June 2024 Event)',
    badge: 'Peak Event',
    startDate: '2024-06-06',
    endDate: '2024-06-11',
    desc: 'Secondary solar particle enhancement following May 2024 activity.'
  },
  {
    id: 'nov-2024',
    title: '2024-11-21 (Nov 2024 Event)',
    badge: 'Peak Event',
    startDate: '2024-11-19',
    endDate: '2024-11-24',
    desc: 'Late autumn space weather particle disturbance.'
  },
  {
    id: 'oct-2024',
    title: '2024-10-10 (Severe Flare & Storm)',
    badge: 'Peak ~142 pfu',
    startDate: '2024-10-07',
    endDate: '2024-10-14',
    desc: 'Severe geomagnetic storm & particle enhancement triggered by X-class flare.'
  },
  {
    id: 'jun-2025',
    title: '2025-06-01 (Jun 2025 Storm)',
    badge: 'Peak ~123 pfu',
    startDate: '2025-05-30',
    endDate: '2025-06-05',
    desc: 'Intense high-energy particle injection event.'
  },
  {
    id: 'mar-2024',
    title: '2024-03-24 (March 2024 CME)',
    badge: 'Peak ~78 pfu',
    startDate: '2024-03-22',
    endDate: '2024-03-27',
    desc: 'Coronal Mass Ejection shock front proton surge.'
  },
  {
    id: 'sep-2025',
    title: '2025-09-01 (Sept 2025 Surge)',
    badge: 'Peak ~75 pfu',
    startDate: '2025-08-30',
    endDate: '2025-09-05',
    desc: 'Late summer high-energy particle acceleration.'
  },
  {
    id: 'late-oct-2024',
    title: '2024-10-28 (Late Oct 2024 Event)',
    badge: 'Peak ~60 pfu',
    startDate: '2024-10-26',
    endDate: '2024-10-31',
    desc: 'Consecutive autumn solar flare active region sequence.'
  }
]

export interface StackedGroupDef {
  id: number
  title: string
  shortLabel: string
  channels: string[]
  channelEnergyBands: Record<string, string>
  ylim_flux: [number, number]
  ylim_ratio: [number, number]
  isIntegral?: boolean
}

export const STACKED_GROUPS: StackedGroupDef[] = [
  {
    id: 0,
    title: 'Group 1: Low Energy (P1 - P3: 1.0 - 6.5 MeV)',
    shortLabel: 'G1: Low (1.0-6.5 MeV)',
    channels: ['P1', 'P2A', 'P2B', 'P3'],
    channelEnergyBands: {
      P1: '(1.0-1.9 MeV)',
      P2A: '(1.9-2.3 MeV)',
      P2B: '(2.3-3.3 MeV)',
      P3: '(3.4-6.5 MeV)',
    },
    ylim_flux: [1e-5, 500],
    ylim_ratio: [0.02, 50.0],
  },
  {
    id: 1,
    title: 'Group 2: Intermediate Energy (P4 - P7: 5.8 - 68.2 MeV)',
    shortLabel: 'G2: Inter (5.8-68.2 MeV)',
    channels: ['P4', 'P5', 'P6', 'P7'],
    channelEnergyBands: {
      P4: '(5.8-11.0 MeV)',
      P5: '(11.6-23.3 MeV)',
      P6: '(25.9-38.1 MeV)',
      P7: '(41.0-68.2 MeV)',
    },
    ylim_flux: [1e-7, 50],
    ylim_ratio: [0.02, 50.0],
  },
  {
    id: 2,
    title: 'Group 3: High Energy (P8A - P8C: 81.7 - 138.1 MeV)',
    shortLabel: 'G3: High (81.7-138.1 MeV)',
    channels: ['P8A', 'P8B', 'P8C'],
    channelEnergyBands: {
      P8A: '(81.7-101.2 MeV)',
      P8B: '(96.8-124.6 MeV)',
      P8C: '(112.6-138.1 MeV)',
    },
    ylim_flux: [5e-8, 1e-3],
    ylim_ratio: [0.02, 50.0],
  },
  {
    id: 3,
    title: 'Group 4: Very High Energy (P9 - P10: 151.6 - 390.0 MeV)',
    shortLabel: 'G4: V.High (151.6-390.0 MeV)',
    channels: ['P9', 'P10'],
    channelEnergyBands: {
      P9: '(151.6-230.0 MeV)',
      P10: '(267.0-390.0 MeV)',
    },
    ylim_flux: [1e-8, 2e-6],
    ylim_ratio: [0.02, 50.0],
  },
  {
    id: 4,
    title: 'Group 5: Integral Flux (P11: >500.0 MeV)',
    shortLabel: 'G5: Integral (>500 MeV)',
    channels: ['P11'],
    channelEnergyBands: {
      P11: '(>500 MeV, Int)',
    },
    ylim_flux: [0.03, 0.3],
    ylim_ratio: [0.5, 2.0],
    isIntegral: true,
  },
]

export const STACKED_COLORS_EAST: Record<string, string> = {
  P1: '#8B0000',
  P2A: '#B34700',
  P2B: '#8C5300',
  P3: '#735900',
  P4: '#1B6622',
  P5: '#005522',
  P6: '#004D40',
  P7: '#004F7A',
  P8A: '#0B3880',
  P8B: '#451280',
  P8C: '#7A0043',
  P9: '#551A55',
  P10: '#5A3825',
  P11: '#111827',
}

export const STACKED_COLORS_WEST: Record<string, string> = {
  P1: '#FF2A2A',
  P2A: '#FF8000',
  P2B: '#FFAE19',
  P3: '#ECC200',
  P4: '#4CD964',
  P5: '#00D055',
  P6: '#00BFA5',
  P7: '#00A6FF',
  P8A: '#3388FF',
  P8B: '#9B59B6',
  P8C: '#E91E63',
  P9: '#E040FB',
  P10: '#E67E22',
  P11: '#777777',
}

export function getChannelFlux(row: any, ch: string, dir: 'East' | 'West'): number | null {
  if (!row) return null
  let val: any = null
  if (ch === 'P11') {
    val = row[`P11 ${dir}`] ?? row[`>=500 MeV ${dir}`]
  } else {
    val = row[`${ch} ${dir}`]
  }
  if (val === null || val === undefined || isNaN(Number(val)) || Number(val) <= 0) {
    return null
  }
  return Number(val)
}

export function getChannelRatio(row: any, ch: string): number | null {
  const e = getChannelFlux(row, ch, 'East')
  const w = getChannelFlux(row, ch, 'West')
  if (e !== null && w !== null && w > 0 && e > 0) {
    return e / w
  }
  return null
}

function formatEnergyKey(k: string): string {
  if (k.startsWith('>=')) {
    const val = k.replace('>=', '').trim()
    return `≥ ${val}`
  }
  return k.replace(/_/g, ' ')
}

function parseEnergyToMeV(eKey: string): number {
  const clean = eKey.replace('>=', '').trim()
  const match = clean.match(/^([\d.]+)\s*(keV|MeV|GeV)?/i)
  if (!match) return 10
  const num = parseFloat(match[1])
  const unit = (match[2] || 'MeV').toUpperCase()
  if (unit === 'KEV') return num / 1000
  if (unit === 'GEV') return num * 1000
  return num
}

function parseEnergyNum(energyStr: string): number {
  const match = energyStr.match(/[\d.]+/)
  return match ? parseFloat(match[0]) : 0
}

export interface ProtonFluxProps {
  defaultMode?: 'timeSeries' | 'spectrum' | 'eastWest'
}

export default function ProtonFlux({ defaultMode }: ProtonFluxProps = {}) {
  const { t, i18n } = useTranslation()
  const isThai = i18n.language.startsWith('th')
  const { theme } = useTheme()
  const isLight = theme === 'light'
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()

  const initialMode = useMemo(() => {
    if (defaultMode) return defaultMode
    const modeParam = searchParams.get('mode') || searchParams.get('view')
    if (modeParam === 'eastWest' || modeParam === 'east-west' || location.pathname.includes('east-west')) {
      return 'eastWest'
    }
    if (modeParam === 'spectrum') return 'spectrum'
    return 'timeSeries'
  }, [defaultMode, searchParams, location.pathname])

  const [data, setData] = useState<any[]>([])
  const [raw, setRaw] = useState<any[]>([])
  const [energies, setEnergies] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [fetching, setFetching] = useState(false)
  const [limit, setLimit] = useState<TimeRange>(1440)
  const [fluxType, setFluxType] = useState<'integral' | 'differential'>('integral')
  const [viewMode, setViewMode] = useState<'timeSeries' | 'spectrum' | 'eastWest'>(initialMode)
  const [eastWestLayout, setEastWestLayout] = useState<'stacked' | 'dual'>('stacked')
  const [telescopeMode, setTelescopeMode] = useState<'unified' | 'east' | 'west' | 'compare'>(
    initialMode === 'eastWest' ? 'compare' : 'unified'
  )
  const [selectedEventId, setSelectedEventId] = useState<string | null>(
    initialMode === 'eastWest' ? PROTON_EVENT_PRESETS[0].id : null
  )
  const [appliedRange, setAppliedRange] = useState<{ startDate: string; endDate: string } | null>(
    initialMode === 'eastWest'
      ? { startDate: PROTON_EVENT_PRESETS[0].startDate, endDate: PROTON_EVENT_PRESETS[0].endDate }
      : null
  )
  const [spectrumInterval, setSpectrumInterval] = useState<number>(1)
  const [activeTab, setActiveTab] = useState('usage')
  const chartComponentRef = useRef<any>(null)
  const chartInstanceRef = useRef<any>(null)

  // Listen to URL search param changes
  useEffect(() => {
    const modeParam = searchParams.get('mode') || searchParams.get('view')
    if ((modeParam === 'eastWest' || modeParam === 'east-west' || location.pathname.includes('east-west')) && viewMode !== 'eastWest') {
      setViewMode('eastWest')
      setTelescopeMode('compare')
      if (!appliedRange) {
        const def = PROTON_EVENT_PRESETS[0]
        setSelectedEventId(def.id)
        setAppliedRange({ startDate: def.startDate, endDate: def.endDate })
      }
    }
  }, [searchParams, location.pathname])

  const selectedEventTitle = useMemo(() => {
    const found = PROTON_EVENT_PRESETS.find(p => p.id === selectedEventId)
    if (found) return found.title
    if (appliedRange) {
      if (appliedRange.startDate === appliedRange.endDate) {
        return `Day: ${appliedRange.startDate}`
      }
      return `${appliedRange.startDate} ~ ${appliedRange.endDate}`
    }
    return '2024-05-11 (Superstorm GLE#77)'
  }, [selectedEventId, appliedRange])

  const pivot = (d: any[]) => {
    const map: Record<string, any> = {}
    d.forEach(r => {
      if (!map[r.time_tag]) map[r.time_tag] = { time_tag: r.time_tag }
      map[r.time_tag][r.energy] = r.flux
    })
    const sorted = Object.values(map).sort((a: any, b: any) => new Date(a.time_tag).getTime() - new Date(b.time_tag).getTime())
    return cleanProtonDropouts(sorted)
  }

  const { onDataZoom, panLoading, resetPan, zoomRange, onChartReady } = useChartPan({
    data,
    setData: (newPivoted: any[]) => setData(newPivoted),
    loadHistorical: async (start, end) => {
      const older = await loadProton(0, start, end, 'all', 'all')
      return pivot(older)
    },
    windowMinutes: 1440,
    initialWindowMinutes: appliedRange ? 0 : limit,
  })

  const load = async (showLoading = true) => {
    if (showLoading) setLoading(true)
    try {
      const sDate = appliedRange ? appliedRange.startDate : undefined
      const eDate = appliedRange ? appliedRange.endDate : undefined
      const d = await loadProton(limit, sDate, eDate, 'all', 'all')
      if (Array.isArray(d)) {
        setRaw(d)
        const keys = [...new Set(d.map(r => r.energy))].filter(Boolean) as string[]
        setData(pivot(d))
        setEnergies(keys)
      } else {
        setData([])
        setEnergies([])
        setRaw([])
      }
    } catch (e) {
      console.error(e)
    } finally {
      if (showLoading) setLoading(false)
    }
  }

  const fetch_ = async () => {
    setFetching(true)
    try {
      await fetchAndSaveProton()
    } catch (e) { }
    await load(false)
    setFetching(false)
  }

  useEffect(() => {
    resetPan()
    load(true)
  }, [limit, appliedRange])

  useAutoFetch(async () => {
    await load(false)
  }, 60000, !appliedRange)

  const activeEnergies = useMemo(() => {
    let list = energies

    if (telescopeMode === 'unified') {
      list = list.filter(e => !e.includes('East') && !e.includes('West'))
    } else if (telescopeMode === 'east') {
      list = list.filter(e => e.includes('East'))
    } else if (telescopeMode === 'west') {
      list = list.filter(e => e.includes('West'))
    } else if (telescopeMode === 'compare') {
      list = list.filter(e => e.includes('East') || e.includes('West'))
    }

    const intList = list.filter(e => e.startsWith('>='))
    const diffList = list.filter(e => !e.startsWith('>='))

    if (fluxType === 'integral') {
      const res = intList.length > 0 ? intList : (telescopeMode === 'unified' ? list : [])
      return res.slice().sort((a, b) => parseEnergyNum(a) - parseEnergyNum(b))
    } else {
      const res = diffList.length > 0 ? diffList : (telescopeMode === 'unified' ? list : [])
      return res.slice().sort((a, b) => parseEnergyNum(a) - parseEnergyNum(b))
    }
  }, [energies, fluxType, telescopeMode])

  const baseEnergyKeys = useMemo(() => {
    const list = fluxType === 'integral'
      ? energies.filter(e => e.startsWith('>='))
      : energies.filter(e => !e.startsWith('>='))
    const bases = new Set<string>()
    list.forEach(e => {
      bases.add(e.replace(/ East| West/g, '').trim())
    })
    return Array.from(bases).sort((a, b) => parseEnergyNum(a) - parseEnergyNum(b))
  }, [energies, fluxType])

  const { minTs, maxTs } = getTimeDomain(data)
  const midnightDividers = getMidnightDividerMarkLines(getMidnightTimestamps(minTs, maxTs), isLight)

  const option = {
    useUTC: true,
    backgroundColor: 'transparent',
    animation: false,
    animationDurationUpdate: 0,
    tooltip: {
      trigger: 'axis',
      backgroundColor: isLight ? '#FFFFFF' : '#0F172A',
      borderColor: isLight ? '#93C5FD' : (fluxType === 'integral' ? 'rgba(52,152,219,0.5)' : 'rgba(245,158,11,0.5)'),
      borderWidth: 1.5,
      padding: 14,
      textStyle: { color: isLight ? '#0F172A' : '#FFF', fontFamily: 'var(--font-mono)', fontSize: 13 },
      extraCssText: isLight ? 'box-shadow: 0 10px 30px rgba(0,0,0,0.1); border-radius: 8px;' : 'box-shadow: 0 20px 40px rgba(0,0,0,0.9); border-radius: 8px;',
      axisPointer: { type: 'line', lineStyle: { color: isLight ? '#1A6DB5' : '#38BDF8', type: 'dashed', width: 1.5 } },
      formatter: (params: any) => {
        if (!params || !Array.isArray(params) || params.length === 0) return ''
        const rawTime = params[0]?.data?.[0] || params[0]?.axisValue
        const dateStr = formatUTCTime(rawTime, true)
        let res = `<div style="font-family:var(--font-mono);font-size:13px;color: ${isLight ? '#0C1E35' : (fluxType === 'integral' ? '#38BDF8' : '#F59E0B')}; margin-bottom: 6px; font-weight: 700">🕒 ${dateStr}</div>`
        
        const eastMap: Record<string, number> = {}
        const westMap: Record<string, number> = {}

        params.forEach((item: any) => {
          if (!item || item.value === undefined || item.value === null) return
          const rawVal = Array.isArray(item.value) ? item.value[1] : item.value
          const sName = item.seriesName || ''
          if (rawVal !== null && rawVal !== undefined && !isNaN(Number(rawVal))) {
            const num = Number(rawVal)
            if (sName.includes('East')) {
              eastMap[sName.replace(/ East/g, '').trim()] = num
            } else if (sName.includes('West')) {
              westMap[sName.replace(/ West/g, '').trim()] = num
            }
          }
          const val = (rawVal !== null && rawVal !== undefined && !isNaN(Number(rawVal)))
            ? Number(rawVal).toExponential(2)
            : 'N/A'
          const dispName = formatEnergyKey(sName)
          const isWest = sName.includes('West')
          const isEast = sName.includes('East')
          const tag = isWest ? ' ╌ W' : isEast ? ' ─ E' : ''
          res += `<div style="display:flex; justify-content:space-between; gap:16px; margin-top:3px; font-family:var(--font-mono); font-size:12px;">
                    <span style="color:${item.color}">${dispName}<span style="font-size:10px;opacity:0.8;font-weight:700">${tag}</span>:</span>
                    <span style="font-weight:bold; color:${isLight ? '#0F172A' : '#F8FAFC'}">${val} pfu</span>
                  </div>`
        })

        // East vs West Ratio & Anisotropy analysis in tooltip
        const commonChannels = Object.keys(eastMap).filter(k => westMap[k] !== undefined)
        if (commonChannels.length > 0) {
          res += `<div style="margin-top:8px; padding-top:6px; border-top:1px dashed ${isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.15)'}; font-family:var(--font-mono); font-size:11px;">`
          res += `<div style="color:${isLight ? '#64748B' : '#94A3B8'}; font-weight:700; margin-bottom:2px;">EAST / WEST DUAL-TELESCOPE RATIO:</div>`
          commonChannels.forEach(ch => {
            const eVal = eastMap[ch]
            const wVal = westMap[ch]
            const ratio = wVal > 0 ? (eVal / wVal).toFixed(2) : 'N/A'
            const sum = eVal + wVal
            const anis = sum > 0 ? ((eVal - wVal) / sum).toFixed(3) : '0'
            res += `<div style="display:flex; justify-content:space-between; color:${isLight ? '#334155' : '#CBD5E1'}">
                      <span>${ch} E/W: <strong style="color:${isLight ? '#EA580C' : '#F97316'}">${ratio}x</strong></span>
                      <span>Anisotropy: <strong style="color:${Number(anis) >= 0 ? '#10B981' : '#F59E0B'}">${anis}</strong></span>
                    </div>`
          })
          res += `</div>`
        }

        return res
      }
    },
    grid: { top: 35, right: 20, bottom: 45, left: 85 },
    dataZoom: [
      {
        type: 'inside',
        xAxisIndex: 0,
        filterMode: 'none',
        rangeMode: ['value', 'value'],
        zoomOnMouseWheel: true,
        moveOnMouseMove: true,
        ...(zoomRange ? { startValue: zoomRange.startValue, endValue: zoomRange.endValue } : {})
      }
    ],
    xAxis: {
      type: 'time',
      splitLine: { show: true, lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' } },
      axisLine: { lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.2)' } },
      axisLabel: createTimeAxisLabel(isLight, limit > 1440 || !!appliedRange)
    },
    yAxis: {
      type: 'log',
      name: 'Proton Flux (pfu)',
      nameLocation: 'middle',
      nameGap: 56,
      nameTextStyle: {
        color: isLight ? '#0284C7' : '#38BDF8',
        fontSize: 14.5,
        fontWeight: 700,
        fontFamily: 'sans-serif'
      },
      splitLine: { show: true, lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' } },
      axisLine: { lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.2)' } },
      axisLabel: { color: isLight ? '#475569' : '#E2E8F0', fontSize: 13, fontFamily: 'monospace, sans-serif', formatter: formatPowerOf10 }
    },
    series: activeEnergies.map((e, idx) => {
      const color = getEnergyColor(e, fluxType, idx)
      const dispName = formatEnergyKey(e)
      const isWest = e.includes('West')
      return {
        name: dispName,
        type: 'line',
        showSymbol: false,
        connectNulls: true,
        sampling: 'lttb',
        large: true,
        largeThreshold: 800,
        lineStyle: {
          width: isWest ? 2.0 : 2.5,
          type: isWest ? 'dashed' : 'solid',
          color
        },
        itemStyle: { color },
        emphasis: {
          lineStyle: { width: 3.0 }
        },
        data: data.map(d => [d.time_tag, d[e]]),
        markLine: combineMarkLines(
          idx === 0 ? midnightDividers : [],
          undefined,
          (fluxType === 'integral' && (e === '>=10 MeV' || e === '>=10MeV' || e === '>=10 MeV East' || e === '>=10 MeV West')) ? [{
            yAxis: 10,
            lineStyle: { color: '#EF4444', type: 'dashed', opacity: 0.85, width: 1.8 },
            label: { formatter: 'S1 Warning (10 pfu)', position: 'end', color: '#EF4444', fontSize: 13, fontWeight: 'bold' }
          }] : []
        )
      }
    })
  }

  const eastEnergies = useMemo(() => {
    return activeEnergies.filter(e => e.includes('East'))
  }, [activeEnergies])

  const westEnergies = useMemo(() => {
    return activeEnergies.filter(e => e.includes('West'))
  }, [activeEnergies])

  // Dual-grid split option for Event East vs West mode (Top = East +X, Bottom = West -X)
  const eastWestOption = useMemo(() => {
    return {
      useUTC: true,
      backgroundColor: 'transparent',
      animation: false,
      animationDurationUpdate: 0,
      tooltip: {
        trigger: 'axis',
        backgroundColor: isLight ? '#FFFFFF' : '#0F172A',
        borderColor: isLight ? '#93C5FD' : '#38BDF8',
        borderWidth: 1.5,
        padding: 10,
        textStyle: { color: isLight ? '#0F172A' : '#FFF', fontFamily: 'var(--font-mono)', fontSize: 12 },
        axisPointer: { type: 'line', lineStyle: { color: isLight ? '#1A6DB5' : '#38BDF8', type: 'dashed', width: 1.5 } },
        formatter: (params: any) => {
          if (!params || !Array.isArray(params) || params.length === 0) return ''
          const rawTime = params[0]?.data?.[0] || params[0]?.axisValue
          const dateStr = formatUTCTime(rawTime, true)
          let res = `<div style="font-family:var(--font-mono);font-size:12px;color: ${isLight ? '#0C1E35' : '#38BDF8'}; margin-bottom: 6px; font-weight: 700">🕒 ${dateStr}</div>`

          params.forEach((item: any) => {
            if (!item || item.value === undefined || item.value === null) return
            const rawVal = Array.isArray(item.value) ? item.value[1] : item.value
            if (rawVal !== null && rawVal !== undefined && !isNaN(Number(rawVal))) {
              const val = Number(rawVal).toExponential(2)
              const sName = item.seriesName || ''
              res += `<div style="display:flex; justify-content:space-between; gap:14px; font-family:var(--font-mono); font-size:11px; margin-top:2px;">
                        <span style="color:${item.color}">${sName}:</span>
                        <span style="font-weight:bold; color:${isLight ? '#0F172A' : '#F8FAFC'}">${val} pfu</span>
                      </div>`
            }
          })

          return res
        }
      },
      axisPointer: {
        link: [{ xAxisIndex: 'all' }]
      },
      grid: [
        { top: 40, left: 85, right: 30, height: '39%' },   // Grid 0: East (Top panel)
        { top: '56%', left: 85, right: 30, height: '38%' } // Grid 1: West (Bottom panel)
      ],
      title: [
        {
          text: 'EAST (+X)',
          left: 85,
          top: 12,
          textStyle: {
            fontSize: 13,
            fontFamily: "'Orbitron', var(--font-mono), monospace",
            fontWeight: 700,
            color: isLight ? '#0C1E35' : '#F8FAFC'
          }
        },
        {
          text: 'WEST (-X)',
          left: 85,
          top: '51%',
          textStyle: {
            fontSize: 13,
            fontFamily: "'Orbitron', var(--font-mono), monospace",
            fontWeight: 700,
            color: isLight ? '#0C1E35' : '#F8FAFC'
          }
        }
      ],
      dataZoom: [
        {
          type: 'inside',
          xAxisIndex: [0, 1],
          filterMode: 'none',
          rangeMode: ['value', 'value'],
          zoomOnMouseWheel: true,
          moveOnMouseMove: true,
          ...(zoomRange ? { startValue: zoomRange.startValue, endValue: zoomRange.endValue } : {})
        }
      ],
      xAxis: [
        {
          gridIndex: 0,
          type: 'time',
          axisLabel: { show: false },
          axisTick: { show: true },
          splitLine: { show: true, lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' } },
          axisLine: { lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.2)' } }
        },
        {
          gridIndex: 1,
          type: 'time',
          axisLabel: createTimeAxisLabel(isLight, limit > 1440 || !!appliedRange),
          splitLine: { show: true, lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' } },
          axisLine: { lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.2)' } }
        }
      ],
      yAxis: [
        {
          gridIndex: 0,
          type: 'log',
          name: 'Proton Flux (pfu)',
          nameLocation: 'middle',
          nameGap: 56,
          nameTextStyle: {
            color: isLight ? '#0284C7' : '#38BDF8',
            fontSize: 13,
            fontWeight: 700,
            fontFamily: 'sans-serif'
          },
          splitLine: { show: true, lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' } },
          axisLine: { lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.2)' } },
          axisLabel: { color: isLight ? '#475569' : '#E2E8F0', fontSize: 12, fontFamily: 'monospace, sans-serif', formatter: formatPowerOf10 }
        },
        {
          gridIndex: 1,
          type: 'log',
          name: 'Proton Flux (pfu)',
          nameLocation: 'middle',
          nameGap: 56,
          nameTextStyle: {
            color: isLight ? '#0284C7' : '#38BDF8',
            fontSize: 13,
            fontWeight: 700,
            fontFamily: 'sans-serif'
          },
          splitLine: { show: true, lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' } },
          axisLine: { lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.2)' } },
          axisLabel: { color: isLight ? '#475569' : '#E2E8F0', fontSize: 12, fontFamily: 'monospace, sans-serif', formatter: formatPowerOf10 }
        }
      ],
      series: [
        // Top: East (+X) Series on gridIndex 0
        ...eastEnergies.map((e, idx) => {
          const cleanKey = e.replace(/ East| West/g, '').trim()
          const color = fluxType === 'integral'
            ? (INTEGRAL_COLORS[cleanKey] || '#A855F7')
            : DIFFERENTIAL_PALETTE[idx % DIFFERENTIAL_PALETTE.length]
          const dispName = `${formatEnergyKey(cleanKey)} East`
          return {
            name: dispName,
            type: 'line',
            xAxisIndex: 0,
            yAxisIndex: 0,
            showSymbol: false,
            connectNulls: true,
            sampling: 'lttb',
            large: true,
            largeThreshold: 800,
            lineStyle: { width: 2.2, color },
            itemStyle: { color },
            emphasis: { lineStyle: { width: 2.6 } },
            data: data.map(d => [d.time_tag, d[e]]),
            markLine: combineMarkLines(
              idx === 0 ? midnightDividers : [],
              undefined,
              (fluxType === 'integral' && (e === '>=10 MeV' || e === '>=10MeV' || e.includes('>=10 MeV'))) ? [{
                yAxis: 10,
                lineStyle: { color: '#EF4444', type: 'dashed', opacity: 0.85, width: 1.8 },
                label: { formatter: 'S1 Warning (10 pfu)', position: 'end', color: '#EF4444', fontSize: 11, fontWeight: 'bold' }
              }] : []
            )
          }
        }),
        // Bottom: West (-X) Series on gridIndex 1
        ...westEnergies.map((e, idx) => {
          const cleanKey = e.replace(/ East| West/g, '').trim()
          const color = fluxType === 'integral'
            ? (INTEGRAL_COLORS[cleanKey] || '#A855F7')
            : DIFFERENTIAL_PALETTE[idx % DIFFERENTIAL_PALETTE.length]
          const dispName = `${formatEnergyKey(cleanKey)} West`
          return {
            name: dispName,
            type: 'line',
            xAxisIndex: 1,
            yAxisIndex: 1,
            showSymbol: false,
            connectNulls: true,
            sampling: 'lttb',
            large: true,
            largeThreshold: 800,
            lineStyle: { width: 2.2, color },
            itemStyle: { color },
            emphasis: { lineStyle: { width: 2.6 } },
            data: data.map(d => [d.time_tag, d[e]]),
            markLine: combineMarkLines(
              idx === 0 ? midnightDividers : [],
              undefined,
              (fluxType === 'integral' && (e === '>=10 MeV' || e === '>=10MeV' || e.includes('>=10 MeV'))) ? [{
                yAxis: 10,
                lineStyle: { color: '#EF4444', type: 'dashed', opacity: 0.85, width: 1.8 },
                label: { formatter: 'S1 Warning (10 pfu)', position: 'end', color: '#EF4444', fontSize: 11, fontWeight: 'bold' }
              }] : []
            )
          }
        })
      ]
    }
  }, [eastEnergies, westEnergies, isLight, fluxType, data, midnightDividers, limit, appliedRange, zoomRange])

  // 10-Subpanel Stacked Flux & Je/Jw Ratio Option (GOES-18 SGPS 5 Energy Groups Stacked)
  const stackedEastWestOption = useMemo(() => {
    if (!data || data.length === 0) return {}

    const activeGroups = STACKED_GROUPS
    const totalPanels = activeGroups.length * 2
    const hr: number[] = []
    activeGroups.forEach(grp => {
      hr.push(grp.isIntegral ? 1 : 2) // Flux weight
      hr.push(1)                      // Ratio weight
    })

    const chartHeight = 1420
    const topMargin = 28
    const bottomMargin = 40
    const gap = 10
    const totalGap = (totalPanels - 1) * gap
    const usableHeight = chartHeight - topMargin - bottomMargin - totalGap
    const sumHr = hr.reduce((a, b) => a + b, 0)
    const unitHeight = usableHeight / sumHr

    interface PanelMeta {
      pIdx: number
      isFlux: boolean
      top: number
      height: number
      grp: StackedGroupDef
    }

    const panelsMeta: PanelMeta[] = []
    let curTop = topMargin
    activeGroups.forEach(grp => {
      const fWeight = grp.isIntegral ? 1 : 2
      const fHeight = fWeight * unitHeight
      panelsMeta.push({
        pIdx: panelsMeta.length,
        isFlux: true,
        top: curTop,
        height: fHeight,
        grp
      })
      curTop += fHeight + gap

      const rHeight = 1 * unitHeight
      panelsMeta.push({
        pIdx: panelsMeta.length,
        isFlux: false,
        top: curTop,
        height: rHeight,
        grp
      })
      curTop += rHeight + gap
    })

    const grids = panelsMeta.map(p => ({
      top: p.top,
      height: p.height,
      left: 85,
      right: 30
    }))

    const xAxes = panelsMeta.map(p => {
      const isBottom = p.pIdx === totalPanels - 1
      return {
        gridIndex: p.pIdx,
        type: 'time',
        axisLabel: isBottom ? createTimeAxisLabel(isLight, limit > 1440 || !!appliedRange) : { show: false },
        axisTick: { show: true },
        axisLine: { lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.2)' } },
        splitLine: { show: true, lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' } }
      }
    })

    const yAxes = panelsMeta.map(p => {
      if (p.isFlux) {
        return {
          gridIndex: p.pIdx,
          type: 'log',
          min: p.grp.ylim_flux[0],
          max: p.grp.ylim_flux[1],
          name: p.grp.isIntegral ? 'Proton Flux\n(Integral)' : 'Proton flux',
          nameLocation: 'middle',
          nameGap: 56,
          nameTextStyle: {
            color: isLight ? '#0284C7' : '#38BDF8',
            fontSize: 12,
            fontWeight: 700,
            fontFamily: 'sans-serif'
          },
          splitLine: { show: true, lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' } },
          axisLine: { lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.2)' } },
          axisLabel: {
            color: isLight ? '#475569' : '#E2E8F0',
            fontSize: 11,
            fontFamily: 'monospace, sans-serif',
            formatter: formatPowerOf10
          }
        }
      } else {
        return {
          gridIndex: p.pIdx,
          type: 'log',
          min: p.grp.ylim_ratio[0],
          max: p.grp.ylim_ratio[1],
          name: 'Je / Jw',
          nameLocation: 'middle',
          nameGap: 56,
          nameTextStyle: {
            color: isLight ? '#D97706' : '#F59E0B',
            fontSize: 12,
            fontWeight: 700,
            fontFamily: 'sans-serif'
          },
          splitLine: { show: true, lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' } },
          axisLine: { lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.2)' } },
          axisLabel: {
            color: isLight ? '#475569' : '#E2E8F0',
            fontSize: 11,
            fontFamily: 'monospace, sans-serif',
            formatter: (val: number) => {
              if (p.grp.isIntegral) {
                if (Math.abs(val - 0.5) < 0.05) return '0.5'
                if (Math.abs(val - 1.0) < 0.05) return '10⁰'
                if (Math.abs(val - 2.0) < 0.05) return '2.0'
                return ''
              }
              if (Math.abs(val - 0.1) < 0.02) return '10⁻¹'
              if (Math.abs(val - 1.0) < 0.05) return '10⁰'
              if (Math.abs(val - 10.0) < 0.5) return '10¹'
              return ''
            }
          }
        }
      }
    })

    const titles: any[] = []
    activeGroups.forEach((grp, gIdx) => {
      const fPanel = panelsMeta[gIdx * 2]
      titles.push({
        text: grp.title.toUpperCase(),
        left: 85,
        top: fPanel.top + 3,
        textStyle: {
          fontSize: 11,
          fontFamily: "'Orbitron', var(--font-mono), monospace",
          fontWeight: 700,
          color: isLight ? '#0C1E35' : '#F8FAFC'
        }
      })
    })

    const legends = panelsMeta.map(p => {
      let seriesNames: string[] = []
      if (p.isFlux) {
        const east = p.grp.channels.map(ch => ch === 'P11' ? 'P11 East (>500 MeV, Int)' : `${ch} East ${p.grp.channelEnergyBands[ch]}`)
        const west = p.grp.channels.map(ch => `${ch} West`)
        if (east.length > 1) {
          const mid = Math.ceil(east.length / 2)
          const leftEast = east.slice(0, mid)
          const rightEast = east.slice(mid)
          const leftWest = west.slice(0, mid)
          const rightWest = west.slice(mid)
          const maxL = Math.max(leftEast.length, rightEast.length)
          for (let i = 0; i < maxL; i++) {
            if (leftEast[i]) seriesNames.push(leftEast[i])
            if (rightEast[i]) seriesNames.push(rightEast[i])
            if (leftWest[i]) seriesNames.push(leftWest[i])
            if (rightWest[i]) seriesNames.push(rightWest[i])
          }
        } else {
          seriesNames = [...east, ...west]
        }
      } else {
        seriesNames = p.grp.channels.map(ch => `${ch}`)
      }

      const isMultiCol = p.isFlux && seriesNames.length > 2

      return {
        top: p.top + 3,
        right: 32,
        orient: 'horizontal',
        width: isMultiCol ? (seriesNames.length >= 8 ? 390 : 310) : undefined,
        data: seriesNames,
        textStyle: {
          fontSize: 9.5,
          fontFamily: 'var(--font-mono)',
          color: isLight ? '#334155' : '#CBD5E1'
        },
        backgroundColor: isLight ? 'rgba(255, 255, 255, 0.88)' : 'rgba(15, 23, 42, 0.82)',
        borderColor: isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.1)',
        borderWidth: 1,
        borderRadius: 3,
        padding: [2, 6],
        itemWidth: 16,
        itemHeight: 3,
        itemGap: 8
      }
    })

    const series: any[] = []

    panelsMeta.forEach(p => {
      if (p.isFlux) {
        // Flux series (East solid + West dashed)
        p.grp.channels.forEach(ch => {
          const eName = ch === 'P11' ? 'P11 East (>500 MeV, Int)' : `${ch} East ${p.grp.channelEnergyBands[ch]}`
          const wName = `${ch} West`
          const eastColor = (ch === 'P11' && !isLight) ? '#F8FAFC' : STACKED_COLORS_EAST[ch]
          const westColor = (ch === 'P11' && !isLight) ? '#94A3B8' : STACKED_COLORS_WEST[ch]

          // East: Solid
          series.push({
            name: eName,
            type: 'line',
            xAxisIndex: p.pIdx,
            yAxisIndex: p.pIdx,
            showSymbol: false,
            connectNulls: true,
            sampling: 'lttb',
            large: true,
            largeThreshold: 800,
            lineStyle: { width: 2.0, color: eastColor },
            itemStyle: { color: eastColor },
            data: data.map(d => [d.time_tag, getChannelFlux(d, ch, 'East')]),
            markLine: p.pIdx === 0 && ch === p.grp.channels[0] ? combineMarkLines(midnightDividers) : undefined
          })

          // West: Dashed
          series.push({
            name: wName,
            type: 'line',
            xAxisIndex: p.pIdx,
            yAxisIndex: p.pIdx,
            showSymbol: false,
            connectNulls: true,
            sampling: 'lttb',
            large: true,
            largeThreshold: 800,
            lineStyle: { width: 1.8, type: [5, 3], color: westColor },
            itemStyle: { color: westColor },
            data: data.map(d => [d.time_tag, getChannelFlux(d, ch, 'West')])
          })
        })
      } else {
        // Ratio series (Je / Jw)
        p.grp.channels.forEach((ch, cIdx) => {
          const color = (ch === 'P11' && !isLight) ? '#94A3B8' : STACKED_COLORS_WEST[ch]
          series.push({
            name: `${ch}`,
            type: 'line',
            xAxisIndex: p.pIdx,
            yAxisIndex: p.pIdx,
            showSymbol: false,
            connectNulls: true,
            sampling: 'lttb',
            large: true,
            largeThreshold: 800,
            lineStyle: { width: 1.8, color },
            itemStyle: { color },
            data: data.map(d => [d.time_tag, getChannelRatio(d, ch)]),
            markLine: cIdx === 0 ? {
              symbol: 'none',
              silent: true,
              data: [
                {
                  yAxis: 1.0,
                  lineStyle: {
                    color: '#EF4444',
                    type: 'dashed',
                    width: 1.5,
                    opacity: 0.85
                  },
                  label: {
                    show: false
                  }
                }
              ]
            } : undefined
          })
        })
      }
    })

    const dataByTime = new Map<string, any>()
    data.forEach(d => dataByTime.set(d.time_tag, d))

    return {
      useUTC: true,
      backgroundColor: 'transparent',
      animation: false,
      animationDurationUpdate: 0,
      tooltip: {
        trigger: 'axis',
        backgroundColor: isLight ? '#FFFFFF' : '#0F172A',
        borderColor: isLight ? '#93C5FD' : '#38BDF8',
        borderWidth: 1.5,
        padding: 12,
        textStyle: { color: isLight ? '#0F172A' : '#FFF', fontFamily: 'var(--font-mono)', fontSize: 11 },
        extraCssText: isLight
          ? 'box-shadow: 0 10px 30px rgba(0,0,0,0.1); border-radius: 8px;'
          : 'box-shadow: 0 20px 40px rgba(0,0,0,0.9); border-radius: 8px;',
        axisPointer: { type: 'line', lineStyle: { color: isLight ? '#1A6DB5' : '#38BDF8', type: 'dashed', width: 1.5 } },
        formatter: (params: any) => {
          if (!params || !Array.isArray(params) || params.length === 0) return ''
          const rawTime = params[0]?.data?.[0] || params[0]?.axisValue
          const dateStr = formatUTCTime(rawTime, true)
          const row = dataByTime.get(rawTime) || {}

          let res = `<div style="font-family:var(--font-mono);font-size:12px;color:${isLight ? '#0C1E35' : '#38BDF8'};margin-bottom:6px;font-weight:700;border-bottom:1px solid ${isLight ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.1)'};padding-bottom:3px;">
            🕒 ${dateStr} <span style="font-size:10px;opacity:0.8;font-weight:normal">(GOES-18 SGPS)</span>
          </div>`

          res += `<div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(220px, 1fr));gap:8px;font-family:var(--font-mono);font-size:11px;">`

          activeGroups.forEach(grp => {
            res += `<div style="background:${isLight ? 'rgba(0,0,0,0.03)' : 'rgba(255,255,255,0.04)'};padding:5px 7px;border-radius:4px;border-left:3px solid ${STACKED_COLORS_WEST[grp.channels[0]]};">`
            res += `<div style="font-weight:700;color:${isLight ? '#0C1E35' : '#E2E8F0'};font-size:10.5px;margin-bottom:3px;">${grp.shortLabel}</div>`

            grp.channels.forEach(ch => {
              const e = getChannelFlux(row, ch, 'East')
              const w = getChannelFlux(row, ch, 'West')
              const r = getChannelRatio(row, ch)

              const eStr = e !== null ? Number(e).toExponential(2) : '—'
              const wStr = w !== null ? Number(w).toExponential(2) : '—'
              const rStr = r !== null ? r.toFixed(2) + 'x' : '—'
              const rColor = r !== null ? (r > 1.2 ? '#EA580C' : r < 0.8 ? '#0284C7' : '#10B981') : (isLight ? '#64748B' : '#94A3B8')

              res += `<div style="display:flex;justify-content:space-between;gap:6px;margin-top:1px;">
                <span style="color:${STACKED_COLORS_WEST[ch]};font-weight:600;">${ch}:</span>
                <span style="color:${isLight ? '#334155' : '#CBD5E1'}">E: ${eStr} | W: ${wStr}</span>
                <span style="color:${rColor};font-weight:700;">${rStr}</span>
              </div>`
            })

            res += `</div>`
          })

          res += `</div>`
          return res
        }
      },
      axisPointer: {
        link: [{ xAxisIndex: 'all' }]
      },
      title: titles,
      grid: grids,
      xAxis: xAxes,
      yAxis: yAxes,
      legend: legends,
      dataZoom: [
        {
          type: 'inside',
          xAxisIndex: Array.from({ length: totalPanels }, (_, idx) => idx),
          filterMode: 'filter',
          rangeMode: ['value', 'value'],
          zoomOnMouseWheel: true,
          moveOnMouseMove: true,
          preventDefaultMouseMove: true,
          ...(zoomRange ? { startValue: zoomRange.startValue, endValue: zoomRange.endValue } : {})
        }
      ],
      series
    }
  }, [data, isLight, midnightDividers, limit, appliedRange, zoomRange])

  const hourlySpectrumData = useMemo(() => {
    if (!raw || raw.length === 0) return []

    const filteredRaw = raw.filter(r => {
      if (!r.energy || r.flux === null || r.flux === undefined || r.flux <= 0) return false
      if (fluxType === 'integral') return r.energy.startsWith('>=')
      return !r.energy.startsWith('>=')
    })

    const hourBuckets: Record<number, Record<string, { sum: number; count: number }>> = {}
    const hourSampleTimes: Record<number, string> = {}
    for (let h = 0; h < 24; h++) hourBuckets[h] = {}

    filteredRaw.forEach(r => {
      const dt = new Date(r.time_tag)
      if (isNaN(dt.getTime())) return
      const h = dt.getUTCHours()
      if (!hourSampleTimes[h]) {
        hourSampleTimes[h] = r.time_tag
      }
      const eKey = r.energy
      if (!hourBuckets[h][eKey]) hourBuckets[h][eKey] = { sum: 0, count: 0 }
      hourBuckets[h][eKey].sum += Number(r.flux)
      hourBuckets[h][eKey].count += 1
    })

    const result = []
    for (let h = 0; h < 24; h += spectrumInterval) {
      const eMap = hourBuckets[h]
      const validKeys = Object.keys(eMap).filter(k => eMap[k].count > 0)
      if (validKeys.length === 0) continue

      const points = validKeys.map(eKey => {
        const avgFlux = eMap[eKey].sum / eMap[eKey].count
        const mev = parseEnergyToMeV(eKey)
        return { eKey, mev, flux: avgFlux }
      })
        .sort((a, b) => a.mev - b.mev)
        .map(p => [p.mev, p.flux])

      const timeTag = hourSampleTimes[h] || `${String(h).padStart(2, '0')}:00 UTC`

      result.push({ hour: h, timeTag, points })
    }
    return result
  }, [raw, fluxType, spectrumInterval])

  const spectrumOption = useMemo(() => {
    if (viewMode !== 'spectrum') return {}

    const totalLines = hourlySpectrumData.length
    const getHourColor = (idx: number) => {
      const hue = Math.round(210 - (idx / Math.max(1, totalLines - 1)) * 280)
      const normalizedHue = (hue + 360) % 360
      return `hsl(${normalizedHue}, 85%, ${isLight ? '45%' : '60%'})`
    }

    const series = hourlySpectrumData.map((hData, idx) => {
      const color = getHourColor(idx)
      const hourLabel = `${String(hData.hour).padStart(2, '0')}:00 UTC`

      return {
        name: hourLabel,
        type: 'line',
        showSymbol: true,
        symbol: 'circle',
        symbolSize: 11,
        cursor: 'pointer',
        connectNulls: true,
        triggerEvent: true,
        lineStyle: {
          width: 2.2,
          color,
          opacity: isLight ? 0.35 : 0.28,
        },
        emphasis: {
          focus: 'series',
          scale: 2.0,
          lineStyle: {
            width: 5.0,
            color: isLight ? '#D97706' : '#FBBF24',
            opacity: 1,
            shadowBlur: 14,
            shadowColor: isLight ? 'rgba(217, 119, 6, 0.5)' : '#FBBF24'
          },
          itemStyle: {
            color: isLight ? '#D97706' : '#FBBF24',
            borderWidth: 2.5,
            borderColor: '#FFF',
            opacity: 1,
            shadowBlur: 14,
            shadowColor: isLight ? 'rgba(217, 119, 6, 0.6)' : '#FBBF24'
          }
        },
        blur: {
          lineStyle: {
            opacity: isLight ? 0.08 : 0.06
          },
          itemStyle: {
            opacity: 0.05
          }
        },
        itemStyle: {
          color,
          opacity: isLight ? 0.75 : 0.65,
          borderWidth: 1.5,
          borderColor: isLight ? '#FFFFFF' : '#0F172A'
        },
        data: hData.points.map(pt => ({
          value: pt,
          timeTag: hData.timeTag,
          hourLabel
        }))
      }
    })

    return {
      backgroundColor: 'transparent',
      legend: {
        show: true,
        type: 'scroll',
        top: 0,
        right: 20,
        textStyle: { color: isLight ? '#334155' : '#CBD5E1', fontSize: 13, fontFamily: 'var(--font-mono)' }
      },
      tooltip: {
        trigger: 'item',
        transitionDuration: 0.05,
        confine: true,
        backgroundColor: isLight ? '#FFFFFF' : '#0F172A',
        borderColor: isLight ? '#C084FC' : 'rgba(168, 85, 247, 0.6)',
        borderWidth: 1.5,
        padding: 12,
        extraCssText: isLight ? 'box-shadow: 0 10px 30px rgba(0,0,0,0.1); border-radius: 6px;' : 'box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.5); border-radius: 6px;',
        textStyle: { color: isLight ? '#0F172A' : '#F8FAFC', fontFamily: 'var(--font-mono)', fontSize: 13 },
        formatter: (params: any) => {
          if (!params) return ''
          const color = params.color || '#A855F7'
          const seriesName = params.seriesName || ''
          const dataObj = params.data || {}
          const val = dataObj.value || params.value
          const timeTag = dataObj.timeTag ? new Date(dataObj.timeTag).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : seriesName

          if (Array.isArray(val) && val.length >= 2) {
            const mev = val[0]
            const flux = val[1]
            const fluxStr = (typeof flux === 'number' && flux > 0) ? flux.toExponential(2) : 'N/A'
            return `
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid ${isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.12)'};">
                <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${color};"></span>
                <strong style="color:${isLight ? '#7C3AED' : '#38BDF8'};font-family:var(--font-mono);font-size:14px;">🕒 ${timeTag}</strong>
              </div>
              <div style="display:grid;grid-template-columns:auto 1fr;gap:6px 16px;color:${isLight ? '#475569' : '#CBD5E1'};font-size:13px;">
                <span>Energy:</span><strong style="color:${isLight ? '#0F172A' : '#FFF'}">${mev} MeV</strong>
                <span>Proton Flux:</span><strong style="color:${isLight ? '#D97706' : '#FBBF24'}">${fluxStr} pfu</strong>
              </div>
            `
          }

          return `
            <div style="display:flex;align-items:center;gap:8px;">
              <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${color};"></span>
              <strong style="color:${isLight ? '#7C3AED' : '#38BDF8'};font-family:var(--font-mono);font-size:14px;">🕒 ${seriesName}</strong>
            </div>
          `
        }
      },
      grid: { top: 35, right: 30, bottom: 40, left: 85 },
      xAxis: {
        type: 'log',
        scale: true,
        name: 'Energy (MeV)',
        nameLocation: 'middle',
        nameGap: 30,
        nameTextStyle: { color: isLight ? '#475569' : '#CBD5E1', fontSize: 13, fontFamily: 'var(--font-mono)', fontWeight: 600 },
        splitLine: { show: true, lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' } },
        axisLine: { lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.2)' } },
        axisLabel: { color: isLight ? '#475569' : '#CBD5E1', fontSize: 13, fontFamily: 'var(--font-mono)' }
      },
      yAxis: {
        type: 'log',
        scale: true,
        name: 'Proton Flux (pfu)',
        nameLocation: 'middle',
        nameGap: 56,
        nameTextStyle: {
          color: isLight ? '#7C3AED' : '#A855F7',
          fontSize: 14.5,
          fontWeight: 700,
          fontFamily: 'sans-serif'
        },
        splitLine: { show: true, lineStyle: { color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)', type: 'dashed' } },
        axisLine: { lineStyle: { color: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.2)' } },
        axisLabel: { color: isLight ? '#475569' : '#CBD5E1', fontSize: 13, fontFamily: 'monospace, sans-serif', formatter: formatPowerOf10 }
      },
      series,
    }
  }, [viewMode, hourlySpectrumData, isLight])

  // Custom 2D Cursor-Anchored Zoom & Pan in Log-Log Space for Spectrum Mode
  useEffect(() => {
    if (viewMode !== 'spectrum') return
    const chart = chartInstanceRef.current || chartComponentRef.current?.getEchartsInstance()
    if (!chart || (typeof chart.isDisposed === 'function' && chart.isDisposed())) return

    const zr = chart.getZr()
    if (!zr) return

    let initialXMin = 0.5
    let initialXMax = 600
    let initialYMin = 1e-4
    let initialYMax = 1e5

    const allPoints = hourlySpectrumData.flatMap(h => h.points)
    if (allPoints.length > 0) {
      const allMev = allPoints.map(p => p[0]).filter(v => typeof v === 'number' && v > 0)
      const allFlux = allPoints.map(p => p[1]).filter(v => typeof v === 'number' && v > 0)
      if (allMev.length > 0) {
        initialXMin = Math.max(0.01, Math.min(...allMev) * 0.7)
        initialXMax = Math.max(...allMev) * 1.5
      }
      if (allFlux.length > 0) {
        initialYMin = Math.max(1e-5, Math.min(...allFlux) * 0.4)
        initialYMax = Math.max(...allFlux) * 3.0
      }
    }

    let currentXMin = initialXMin
    let currentXMax = initialXMax
    let currentYMin = initialYMin
    let currentYMax = initialYMax

    const resetView = () => {
      currentXMin = initialXMin
      currentXMax = initialXMax
      currentYMin = initialYMin
      currentYMax = initialYMax
      chart.setOption({
        xAxis: { min: initialXMin, max: initialXMax },
        yAxis: { min: initialYMin, max: initialYMax }
      })
    }

    const handleMouseWheel = (e: any) => {
      const rawEvt = e.event
      if (!rawEvt) return

      if (!chart.containPixel('grid', [e.offsetX, e.offsetY])) return
      rawEvt.preventDefault()
      rawEvt.stopPropagation()

      const dataCoord = chart.convertFromPixel({ gridIndex: 0 }, [e.offsetX, e.offsetY])
      if (!dataCoord || dataCoord[0] <= 0 || dataCoord[1] <= 0) return

      const mouseX = dataCoord[0]
      const mouseY = dataCoord[1]

      const delta = e.wheelDelta || -rawEvt.deltaY
      const factor = delta > 0 ? 0.75 : 1.33

      const logCurXMin = Math.log10(currentXMin)
      const logCurXMax = Math.log10(currentXMax)
      const logCurYMin = Math.log10(currentYMin)
      const logCurYMax = Math.log10(currentYMax)

      const logMouseX = Math.log10(mouseX)
      const logMouseY = Math.log10(mouseY)

      const xSpan = logCurXMax - logCurXMin
      const ySpan = logCurYMax - logCurYMin

      const xRatio = (logMouseX - logCurXMin) / xSpan
      const yRatio = (logMouseY - logCurYMin) / ySpan

      const newXSpan = Math.max(0.08, Math.min(xSpan * factor, 4))
      const newYSpan = Math.max(0.15, Math.min(ySpan * factor, 12))

      const newLogXMin = logMouseX - xRatio * newXSpan
      const newLogXMax = logMouseX + (1 - xRatio) * newXSpan
      const newLogYMin = logMouseY - yRatio * newYSpan
      const newLogYMax = logMouseY + (1 - yRatio) * newYSpan

      currentXMin = Math.pow(10, newLogXMin)
      currentXMax = Math.pow(10, newLogXMax)
      currentYMin = Math.pow(10, newLogYMin)
      currentYMax = Math.pow(10, newLogYMax)

      chart.setOption({
        xAxis: { min: currentXMin, max: currentXMax },
        yAxis: { min: currentYMin, max: currentYMax }
      })
    }

    let isDragging = false
    let lastX = 0
    let lastY = 0

    const handleMouseDown = (e: any) => {
      if (chart.containPixel('grid', [e.offsetX, e.offsetY])) {
        isDragging = true
        lastX = e.offsetX
        lastY = e.offsetY
      }
    }

    const handleMouseMove = (e: any) => {
      if (!isDragging) return
      const dx = e.offsetX - lastX
      const dy = e.offsetY - lastY
      lastX = e.offsetX
      lastY = e.offsetY

      const gridModel = chart.getModel().getComponent('grid', 0)
      const rect = gridModel?.coordinateSystem?.getRect()
      if (!rect) return

      const logCurXMin = Math.log10(currentXMin)
      const logCurXMax = Math.log10(currentXMax)
      const logCurYMin = Math.log10(currentYMin)
      const logCurYMax = Math.log10(currentYMax)

      const xSpan = logCurXMax - logCurXMin
      const ySpan = logCurYMax - logCurYMin

      const dLogX = -(dx / rect.width) * xSpan
      const dLogY = (dy / rect.height) * ySpan

      currentXMin = Math.pow(10, logCurXMin + dLogX)
      currentXMax = Math.pow(10, logCurXMax + dLogX)
      currentYMin = Math.pow(10, logCurYMin + dLogY)
      currentYMax = Math.pow(10, logCurYMax + dLogY)

      chart.setOption({
        xAxis: { min: currentXMin, max: currentXMax },
        yAxis: { min: currentYMin, max: currentYMax }
      })
    }

    const handleMouseUp = () => {
      isDragging = false
    }

    const handleDblClick = () => {
      resetView()
    }

    zr.on('mousewheel', handleMouseWheel)
    zr.on('mousedown', handleMouseDown)
    zr.on('mousemove', handleMouseMove)
    zr.on('mouseup', handleMouseUp)
    zr.on('globalout', handleMouseUp)
    zr.on('dblclick', handleDblClick)

    return () => {
      try {
        if (zr && (!chart || typeof chart.isDisposed !== 'function' || !chart.isDisposed())) {
          zr.off('mousewheel', handleMouseWheel)
          zr.off('mousedown', handleMouseDown)
          zr.off('mousemove', handleMouseMove)
          zr.off('mouseup', handleMouseUp)
          zr.off('globalout', handleMouseUp)
          zr.off('dblclick', handleDblClick)
        }
      } catch {
        // Ignore errors if instance was already disposed
      }
    }
  }, [viewMode, hourlySpectrumData])

  const exportColumns = useMemo((): ExportColumn[] => {
    const base: ExportColumn[] = [
      { key: 'date', label: 'Date_UTC', width: 12, formatter: (_: any, r?: any) => (r && r.time_tag ? r.time_tag.substring(0, 10) : '') },
      { key: 'time', label: 'Time_UTC', width: 10, formatter: (_: any, r?: any) => (r && r.time_tag ? r.time_tag.substring(11, 19) : '') }
    ]

    if (viewMode === 'eastWest' && eastWestLayout === 'stacked') {
      const stackedCols: ExportColumn[] = []
      STACKED_GROUPS.forEach(grp => {
        grp.channels.forEach(ch => {
          const eBand = grp.channelEnergyBands[ch].replace(/[\(\)\s]/g, '_')
          stackedCols.push({
            key: ch === 'P11' ? '>=500 MeV East' : `${ch} East`,
            label: `${ch}_East_${eBand}`,
            width: 14,
            formatter: (_: any, r?: any) => {
              const v = getChannelFlux(r, ch, 'East')
              return v !== null ? v.toExponential(4) : 'NaN'
            }
          })
          stackedCols.push({
            key: ch === 'P11' ? '>=500 MeV West' : `${ch} West`,
            label: `${ch}_West_${eBand}`,
            width: 14,
            formatter: (_: any, r?: any) => {
              const v = getChannelFlux(r, ch, 'West')
              return v !== null ? v.toExponential(4) : 'NaN'
            }
          })
          stackedCols.push({
            key: `${ch}_Ratio`,
            label: `${ch}_Je_div_Jw`,
            width: 14,
            formatter: (_: any, r?: any) => {
              const ratio = getChannelRatio(r, ch)
              return ratio !== null ? ratio.toFixed(6) : 'NaN'
            }
          })
        })
      })
      return [...base, ...stackedCols]
    }

    const energyCols = energies.map(e => ({
      key: e,
      label: e.replace(/\s+/g, '_').replace(/>=/g, 'ge_'),
      width: 14
    }))
    return [...base, ...energyCols]
  }, [energies, viewMode, eastWestLayout])

  const exportTimeRange = appliedRange
    ? `${appliedRange.startDate} to ${appliedRange.endDate}`
    : `Past ${limit / 1440} Day(s)`

  return (
    <div style={{ maxWidth: 'min(96%, 1640px)', margin: '0 auto', padding: '24px 20px 60px', width: '100%', boxSizing: 'border-box' }}>
      {/* Header Bar */}
      <div style={{
        display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between',
        marginBottom: 26, flexWrap: 'wrap', gap: 16,
        paddingBottom: 16,
        borderBottom: isLight ? '1px solid rgba(26, 109, 181, 0.15)' : '1px solid rgba(255,255,255,0.08)'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <h1 style={{
              fontFamily: "'Orbitron', var(--font-sans), monospace",
              fontSize: 26,
              fontWeight: 700,
              color: isLight ? '#0C1E35' : (viewMode === 'eastWest' ? '#FB923C' : '#38BDF8'),
              margin: 0,
              letterSpacing: -0.5
            }}>
              {viewMode === 'eastWest' 
                ? (isThai ? 'เหตุการณ์สุริยะ SGPS ตะวันออก / ตะวันตก' : 'EVENT EAST / WEST') 
                : (isThai ? 'ฟลักซ์โปรตอนพลังงานสูง (GOES PROTON)' : 'GOES / PROTON FLUX')}
            </h1>
            {viewMode === 'eastWest' && (
              <span style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 11,
                fontWeight: 700,
                padding: '3px 9px',
                borderRadius: 4,
                background: isLight ? '#FFF7ED' : 'rgba(234, 88, 12, 0.25)',
                border: isLight ? '1px solid #EA580C' : '1px solid #F97316',
                color: isLight ? '#C2410C' : '#FB923C',
                letterSpacing: 0.5
              }}>
                {isThai ? 'GOES SGPS ทิศตะวันออก vs ตะวันตก' : 'GOES SGPS EAST vs WEST'}
              </span>
            )}
          </div>
          
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          {panLoading && (
            <span style={{ fontSize: 14, color: isLight ? '#1A6DB5' : '#38BDF8', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
              {isThai ? '◀ กำลังโหลดข้อมูลย้อนหลัง...' : '◀ LOADING HISTORICAL DATA...'}
            </span>
          )}
          <StatusBadge status={data.length ? 'normal' : 'offline'} />
          <button
            onClick={fetch_}
            disabled={fetching}
            style={{
              padding: '4px 10px', background: 'transparent', border: 'none',
              color: isLight ? '#1A6DB5' : '#38BDF8', fontFamily: 'var(--font-mono)', fontSize: 14, fontWeight: 600,
              cursor: fetching ? 'not-allowed' : 'pointer', opacity: fetching ? 0.6 : 1
            }}
          >
            {fetching ? (isThai ? 'กำลังดึง...' : 'FETCHING...') : (isThai ? 'รีเฟรช' : 'REFRESH')}
          </button>
        </div>
      </div>

      {/* Row 2 Toolbar: View Mode Selector & Date Range */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {/* View Mode Toggle: Time Series vs Spectrum vs Event East/West */}
          <div style={{
            display: 'flex', gap: 4,
            background: isLight ? '#F1F5F9' : 'rgba(15, 23, 42, 0.75)',
            padding: '3px',
            border: isLight ? '1px solid rgba(26, 109, 181, 0.2)' : '1px solid rgba(255, 255, 255, 0.12)',
            borderRadius: 6
          }}>
            <button
              onClick={() => {
                setViewMode('timeSeries')
                setTelescopeMode('unified')
                setLimit(1440)
                setAppliedRange(null)
                setSelectedEventId(null)
                setSearchParams({})
              }}
              style={{
                padding: '6px 14px',
                background: viewMode === 'timeSeries' ? (isLight ? '#FFFFFF' : 'rgba(56, 189, 248, 0.25)') : 'transparent',
                border: 'none',
                borderBottom: viewMode === 'timeSeries' ? `2px solid ${isLight ? '#1A6DB5' : '#38BDF8'}` : '2px solid transparent',
                color: viewMode === 'timeSeries' ? (isLight ? '#0C1E35' : '#F8FAFC') : (isLight ? '#64748B' : '#94A3B8'),
                fontFamily: "'Orbitron', var(--font-sans), monospace",
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                borderRadius: 4,
                boxShadow: isLight && viewMode === 'timeSeries' ? '0 1px 4px rgba(0,0,0,0.05)' : undefined,
                transition: 'all 0.2s ease'
              }}
            >
              {isThai ? 'อนุกรมเวลา' : 'TIME SERIES'}
            </button>
            <button
              onClick={() => {
                setViewMode('spectrum')
                setLimit(1440)
                setSearchParams({ mode: 'spectrum' })
              }}
              style={{
                padding: '6px 14px',
                background: viewMode === 'spectrum' ? (isLight ? '#FFFFFF' : 'rgba(168, 85, 247, 0.25)') : 'transparent',
                border: 'none',
                borderBottom: viewMode === 'spectrum' ? `2px solid ${isLight ? '#7C3AED' : '#A855F7'}` : '2px solid transparent',
                color: viewMode === 'spectrum' ? (isLight ? '#0C1E35' : '#F8FAFC') : (isLight ? '#64748B' : '#94A3B8'),
                fontFamily: "'Orbitron', var(--font-sans), monospace",
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                borderRadius: 4,
                boxShadow: isLight && viewMode === 'spectrum' ? '0 1px 4px rgba(0,0,0,0.05)' : undefined,
                transition: 'all 0.2s ease'
              }}
            >
              {isThai ? 'สเปกตรัม (24ชม.)' : 'SPECTRUM (24H)'}
            </button>
            <button
              onClick={() => {
                setViewMode('eastWest')
                setTelescopeMode('compare')
                setSearchParams({ mode: 'eastWest' })
                if (!appliedRange && !selectedEventId) {
                  const defaultEvt = PROTON_EVENT_PRESETS[0]
                  setSelectedEventId(defaultEvt.id)
                  setAppliedRange({ startDate: defaultEvt.startDate, endDate: defaultEvt.endDate })
                }
              }}
              style={{
                padding: '6px 14px',
                background: viewMode === 'eastWest' ? (isLight ? '#FFFFFF' : 'rgba(234, 88, 12, 0.25)') : 'transparent',
                border: 'none',
                borderBottom: viewMode === 'eastWest' ? `2px solid #EA580C` : '2px solid transparent',
                color: viewMode === 'eastWest' ? (isLight ? '#C2410C' : '#FB923C') : (isLight ? '#64748B' : '#94A3B8'),
                fontFamily: "'Orbitron', var(--font-sans), monospace",
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                borderRadius: 4,
                boxShadow: isLight && viewMode === 'eastWest' ? '0 1px 4px rgba(0,0,0,0.05)' : undefined,
                transition: 'all 0.2s ease',
                display: 'flex',
                alignItems: 'center',
                gap: 6
              }}
            >
              <span>{isThai ? 'เหตุการณ์ ตะวันออก / ตะวันตก' : 'EVENT EAST / WEST'}</span>
            </button>
          </div>

          {/* Layout & Data Type Switches */}
          {viewMode === 'eastWest' ? (
            <div style={{
              display: 'flex', gap: 4,
              background: isLight ? '#F1F5F9' : 'rgba(15, 23, 42, 0.65)',
              padding: '3px',
              border: isLight ? '1px solid rgba(234, 88, 12, 0.2)' : '1px solid rgba(249, 115, 22, 0.3)',
              borderRadius: 6
            }}>
              <button
                onClick={() => setEastWestLayout('stacked')}
                style={{
                  padding: '6px 12px',
                  background: eastWestLayout === 'stacked' ? (isLight ? '#FFFFFF' : 'rgba(234, 88, 12, 0.25)') : 'transparent',
                  border: 'none',
                  borderBottom: eastWestLayout === 'stacked' ? `2px solid #EA580C` : '2px solid transparent',
                  color: eastWestLayout === 'stacked' ? (isLight ? '#C2410C' : '#FB923C') : (isLight ? '#64748B' : '#94A3B8'),
                  fontFamily: "'Orbitron', var(--font-mono), monospace",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  borderRadius: 4,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5
                }}
              >
                <span>{isThai ? 'แบบเรียงแถว (ฟลักซ์ & อัตราส่วน)' : 'STACKED (FLUX & RATIO)'}</span>
              </button>
              <button
                onClick={() => setEastWestLayout('dual')}
                style={{
                  padding: '6px 12px',
                  background: eastWestLayout === 'dual' ? (isLight ? '#FFFFFF' : 'rgba(56, 189, 248, 0.2)') : 'transparent',
                  border: 'none',
                  borderBottom: eastWestLayout === 'dual' ? `2px solid ${isLight ? '#1A6DB5' : '#38BDF8'}` : '2px solid transparent',
                  color: eastWestLayout === 'dual' ? (isLight ? '#0C1E35' : '#F8FAFC') : (isLight ? '#64748B' : '#94A3B8'),
                  fontFamily: "'Orbitron', var(--font-mono), monospace",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  borderRadius: 4,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5
                }}
              >
                <span>{isThai ? 'แยกสองจอ (ตะวันออก vs ตะวันตก)' : 'DUAL SPLIT (EAST vs WEST)'}</span>
              </button>
            </div>
          ) : (
            /* Data Type Selector Toggle */
            <div style={{
              display: 'flex', gap: 4,
              background: isLight ? '#F1F5F9' : 'rgba(15, 23, 42, 0.65)',
              padding: '3px',
              border: isLight ? '1px solid rgba(26, 109, 181, 0.2)' : '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: 6
            }}>
              <button
                onClick={() => setFluxType('integral')}
                style={{
                  padding: '6px 12px',
                  background: fluxType === 'integral' ? (isLight ? '#FFFFFF' : 'rgba(56, 189, 248, 0.2)') : 'transparent',
                  border: 'none',
                  borderBottom: fluxType === 'integral' ? `2px solid ${isLight ? '#1A6DB5' : '#38BDF8'}` : '2px solid transparent',
                  color: fluxType === 'integral' ? (isLight ? '#0C1E35' : '#F8FAFC') : (isLight ? '#64748B' : '#94A3B8'),
                  fontFamily: 'var(--font-mono)',
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                  borderRadius: 4,
                  boxShadow: isLight && fluxType === 'integral' ? '0 1px 4px rgba(0,0,0,0.05)' : undefined,
                  transition: 'all 0.2s ease'
                }}
              >
                {isThai ? 'อินทิกรัล' : 'INTEGRAL'}
              </button>
              <button
                onClick={() => setFluxType('differential')}
                style={{
                  padding: '6px 12px',
                  background: fluxType === 'differential' ? (isLight ? '#FFFFFF' : 'rgba(245, 158, 11, 0.2)') : 'transparent',
                  border: 'none',
                  borderBottom: fluxType === 'differential' ? `2px solid ${isLight ? '#D97706' : '#F59E0B'}` : '2px solid transparent',
                  color: fluxType === 'differential' ? (isLight ? '#0C1E35' : '#F8FAFC') : (isLight ? '#64748B' : '#94A3B8'),
                  fontFamily: 'var(--font-mono)',
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                  borderRadius: 4,
                  boxShadow: isLight && fluxType === 'differential' ? '0 1px 4px rgba(0,0,0,0.05)' : undefined,
                  transition: 'all 0.2s ease'
                }}
              >
                {isThai ? 'ดิฟเฟอเรนเชียล' : 'DIFFERENTIAL'}
              </button>
            </div>
          )}

          {/* Dual Split Flux Type Toggle when in eastWest dual mode */}
          {viewMode === 'eastWest' && eastWestLayout === 'dual' && (
            <div style={{
              display: 'flex', gap: 4,
              background: isLight ? '#F1F5F9' : 'rgba(15, 23, 42, 0.65)',
              padding: '3px',
              border: isLight ? '1px solid rgba(26, 109, 181, 0.2)' : '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: 6
            }}>
              <button
                onClick={() => setFluxType('integral')}
                style={{
                  padding: '4px 10px',
                  background: fluxType === 'integral' ? (isLight ? '#FFFFFF' : 'rgba(56, 189, 248, 0.2)') : 'transparent',
                  border: 'none',
                  color: fluxType === 'integral' ? (isLight ? '#0C1E35' : '#F8FAFC') : (isLight ? '#64748B' : '#94A3B8'),
                  fontFamily: 'var(--font-mono)',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                  borderRadius: 4
                }}
              >
                {isThai ? 'อินทิกรัล' : 'INTEGRAL'}
              </button>
              <button
                onClick={() => setFluxType('differential')}
                style={{
                  padding: '4px 10px',
                  background: fluxType === 'differential' ? (isLight ? '#FFFFFF' : 'rgba(245, 158, 11, 0.2)') : 'transparent',
                  border: 'none',
                  color: fluxType === 'differential' ? (isLight ? '#0C1E35' : '#F8FAFC') : (isLight ? '#64748B' : '#94A3B8'),
                  fontFamily: 'var(--font-mono)',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                  borderRadius: 4
                }}
              >
                {isThai ? 'ดิฟเฟอเรนเชียล' : 'DIFFERENTIAL'}
              </button>
            </div>
          )}
        </div>

        {/* DateRangeToolbar (only for standard timeSeries and spectrum modes; hidden in East/West Event mode) */}
        {viewMode !== 'eastWest' && (
          <DateRangeToolbar
            limit={limit}
            onLimitChange={setLimit}
            appliedRange={appliedRange}
            onApplyRange={(range) => {
              setAppliedRange(range)
              setSelectedEventId(null)
            }}
            accentColor={
              viewMode === 'spectrum'
                ? (isLight ? '#7C3AED' : '#A855F7')
                : (fluxType === 'integral' ? (isLight ? '#1A6DB5' : '#38BDF8') : (isLight ? '#D97706' : '#F59E0B'))
            }
            loading={loading}
          />
        )}
      </div>

      {/* DEDICATED EVENT EAST / WEST: EVENT SELECTOR */}
      {viewMode === 'eastWest' && (
        <div style={{
          background: isLight ? '#FFFFFF' : 'rgba(15, 23, 42, 0.75)',
          border: isLight ? '1px solid rgba(234, 88, 12, 0.3)' : '1px solid rgba(249, 115, 22, 0.35)',
          borderRadius: 8,
          padding: '10px 16px',
          marginBottom: 16,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{
              fontFamily: "'Orbitron', var(--font-sans), monospace",
              fontSize: 13,
              fontWeight: 700,
              color: isLight ? '#C2410C' : '#FB923C'
            }}>
              {isThai ? 'คลังเหตุการณ์ย้อนหลัง:' : 'EVENT ARCHIVE:'}
            </span>
            <select
              value={selectedEventId || ''}
              onChange={(e) => {
                const found = PROTON_EVENT_PRESETS.find(p => p.id === e.target.value)
                if (found) {
                  setSelectedEventId(found.id)
                  setAppliedRange({ startDate: found.startDate, endDate: found.endDate })
                }
              }}
              style={{
                padding: '6px 12px',
                borderRadius: 6,
                border: isLight ? '1px solid #CBD5E1' : '1px solid rgba(249, 115, 22, 0.4)',
                background: isLight ? '#F8FAFC' : '#1E293B',
                color: isLight ? '#0C1E35' : '#F8FAFC',
                fontFamily: 'var(--font-mono)',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                minWidth: 340
              }}
            >
              <option value="" disabled>{isThai ? '-- เลือกเหตุการณ์ประวัติศาสตร์ --' : '-- SELECT HISTORICAL EVENT --'}</option>
              {PROTON_EVENT_PRESETS.map(p => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>

          <div style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 11,
            color: isLight ? '#64748B' : '#94A3B8',
            display: 'flex',
            alignItems: 'center',
            gap: 10
          }}>
            <span>{isThai ? 'ช่วงเวลา: ' : 'TIME RANGE: '}<strong style={{ color: isLight ? '#C2410C' : '#FB923C' }}>{exportTimeRange}</strong></span>
          </div>
        </div>
      )}

      {loading ? <LoadingSpinner /> : (
        <Card
          title={
            viewMode === 'spectrum'
              ? (isThai ? `สเปกตรัมพลังงานโปรตอน (เปรียบเทียบซ้อนทับ 24 ชม. — ${fluxType.toUpperCase()})` : `PROTON ENERGY SPECTRUM (24H OVERLAY — ${fluxType.toUpperCase()})`)
              : (viewMode === 'eastWest'
                  ? (eastWestLayout === 'stacked'
                      ? (isThai ? `GOES-18 SGPS ตะวันออก เทียบ ตะวันตก: ฟลักซ์ 5 กลุ่มพลังงาน & อัตราส่วน Je/Jw — ${selectedEventTitle}` : `GOES-18 SGPS EAST vs WEST: 5 ENERGY GROUPS FLUX & Je/Jw RATIO — ${selectedEventTitle}`)
                      : (isThai ? `เหตุการณ์ ตะวันออก vs ตะวันตก: ${selectedEventTitle} (${fluxType.toUpperCase()})` : `EVENT EAST vs WEST: ${selectedEventTitle} (${fluxType.toUpperCase()})`))
                  : (telescopeMode === 'compare'
                      ? (isThai ? `ฟลักซ์โปรตอน — เปรียบเทียบสองกล้องโทรทรรศน์ ทิศตะวันออก (+X) เทียบ ตะวันตก (-X) (${fluxType.toUpperCase()})` : `PROTON FLUX — EAST (+X) vs WEST (-X) DUAL TELESCOPE COMPARISON (${fluxType.toUpperCase()})`)
                      : (telescopeMode === 'east'
                          ? (isThai ? `ฟลักซ์โปรตอน — หัววัดทิศตะวันออก (+X) (${fluxType.toUpperCase()})` : `PROTON FLUX — EASTWARD (+X) SENSOR (${fluxType.toUpperCase()})`)
                          : (telescopeMode === 'west'
                              ? (isThai ? `ฟลักซ์โปรตอน — หัววัดทิศตะวันตก (-X) (${fluxType.toUpperCase()})` : `PROTON FLUX — WESTWARD (-X) SENSOR (${fluxType.toUpperCase()})`)
                              : (fluxType === 'integral' ? (isThai ? 'ฟลักซ์โปรตอนแบบอินทิกรัล' : 'INTEGRAL PROTON FLUX') : (isThai ? 'ฟลักซ์โปรตอนแบบดิฟเฟอเรนเชียล' : 'DIFFERENTIAL PROTON FLUX'))))))
          }
          subtitle={
            viewMode === 'eastWest' && eastWestLayout === 'stacked'
              ? (isThai ? 'การแอนไอโซโทรปีของโปรตอนและอัตราส่วนสอบเทียบข้ามหัววัด (10 พาเนลย่อยประสานเวลา)' : 'DUAL-TELESCOPE PROTON ANISOTROPY & CROSS-CALIBRATED RATIOS (10 SYNCHRONIZED SUBPANELS — REPLICATING PYTHON SCRIPT)')
              : (viewMode === 'spectrum'
                  ? (isThai ? 'การขึ้นกับพลังงาน J(E) เทียบกับ E (สเกล Log-Log)' : 'ENERGY DEPENDENCE J(E) VS E (LOG-LOG SCALE)')
                  : undefined)
          }
          style={{
            marginBottom: 20,
            background: isLight ? '#FFFFFF' : undefined,
            boxShadow: isLight ? '0 4px 20px rgba(0,0,0,0.06)' : undefined,
            border: isLight ? '1px solid rgba(26, 109, 181, 0.18)' : undefined,
          }}
          extra={
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {panLoading && (
                <span style={{ fontSize: 13, color: isLight ? '#1A6DB5' : '#38BDF8', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                  {isThai ? '◀ กำลังโหลดข้อมูลย้อนหลัง...' : '◀ LOADING HISTORICAL DATA...'}
                </span>
              )}
              <ExportChartMenu
                chartRef={chartComponentRef}
                data={data}
                columns={exportColumns}
                metadata={{
                  station: 'GOES-18 (GEOSTATIONARY ORBIT)',
                  viewTitle: viewMode === 'eastWest'
                    ? `GOES-18 SGPS EAST vs WEST FLUX & RATIO STACKED (${exportTimeRange})`
                    : `GOES PROTON FLUX (${fluxType.toUpperCase()}${telescopeMode !== 'unified' ? ` - ${telescopeMode.toUpperCase()}` : ''})`,
                  description: 'High-Energy Solar Energetic Protons (SEPs) Flux across Multiple Energy Thresholds with Je/Jw Ratios',
                  timeRangeText: exportTimeRange,
                  totalRecords: data.length
                }}
                filenameBase={
                  viewMode === 'eastWest'
                    ? `GOES18_SGPS_Flux_and_Ratio_Stacked_${appliedRange ? `${appliedRange.startDate}_${appliedRange.endDate}` : `${limit / 1440}D`}`
                    : `GOES_PROTON_${fluxType.toUpperCase()}_${telescopeMode}_${appliedRange ? `${appliedRange.startDate}_to_${appliedRange.endDate}` : `${limit / 1440}D`}`
                }
                accentColor={isLight ? '#1A6DB5' : '#38BDF8'}
              />
            </div>
          }
        >
          {/* Standard Energy Badges Row for standard time series and dual split modes */}
          {viewMode !== 'spectrum' && (viewMode !== 'eastWest' || eastWestLayout === 'dual') && (
            <div style={{ display: 'flex', gap: 14, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
              {baseEnergyKeys.map((e, idx) => {
                const color = fluxType === 'integral'
                  ? (INTEGRAL_COLORS[e] || '#A855F7')
                  : DIFFERENTIAL_PALETTE[idx % DIFFERENTIAL_PALETTE.length]
                return (
                  <div key={e} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontFamily: 'var(--font-mono)', color, fontWeight: 600 }}>
                    <div style={{
                      width: 20,
                      height: 3,
                      background: color,
                      borderRadius: 2
                    }} />
                    <span>{formatEnergyKey(e)}</span>
                  </div>
                )
              })}
            </div>
          )}

          <ReactECharts
            key={`${viewMode}-${viewMode === 'eastWest' ? eastWestLayout : fluxType}-${isLight ? 'light' : 'dark'}`}
            ref={chartComponentRef}
            option={
              viewMode === 'spectrum'
                ? spectrumOption
                : (viewMode === 'eastWest'
                    ? (eastWestLayout === 'stacked' ? stackedEastWestOption : eastWestOption)
                    : option)
            }
            notMerge={true}
            lazyUpdate={true}
            opts={{ renderer: 'canvas' }}
            style={{
              height: viewMode === 'eastWest'
                ? (eastWestLayout === 'stacked' ? 1420 : 700)
                : 560,
              width: '100%'
            }}
            onChartReady={(instance) => {
              if (instance && (typeof instance.isDisposed !== 'function' || !instance.isDisposed())) {
                onChartReady(instance)
                chartInstanceRef.current = instance
              }
            }}
            onEvents={viewMode === 'timeSeries' ? { datazoom: onDataZoom, dataZoom: onDataZoom } : undefined}
          />
        </Card>
      )}

      {/* Refined Instrument Info Guide */}
      <InstrumentInfoGuide
        activeTab={activeTab}
        onTabChange={setActiveTab}
        accentColor={isLight ? '#1A6DB5' : '#38BDF8'}
        tabs={[
          { id: 'usage', label: t('guide_tabs.usage') },
          { id: 'impacts', label: t('guide_tabs.impacts') },
          { id: 'details', label: t('guide_tabs.details') },
          { id: 'eastwest', label: isThai ? '04. การตรวจวัด SGPS ตะวันออก / ตะวันตก' : '04. SGPS EAST / WEST' },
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
              {isThai ? 'ย่านพลังงานฟลักซ์โปรตอนและเกณฑ์เตือนภัย' : 'Proton Flux Energy Bands & Thresholds'}
            </h4>
            <p style={{
              color: isLight ? '#334155' : '#CBD5E1',
              fontSize: 13,
              margin: '0 0 16px 0',
              textAlign: 'justify',
              lineHeight: '1.7'
            }}>
              {isThai ? (
                <><strong>ฟลักซ์โปรตอน (Proton Flux)</strong> ตรวจวัดความหนาแน่นของอนุภาคโปรตอนพลังงานสูงจากดาวเทียม GOES ในวงโคจรค้างฟ้า (GEO) แยกตามเกณฑ์พลังงาน (MeV):</>
              ) : (
                <><strong>Proton Flux</strong> measures high-energy proton particle density from GOES satellites in geostationary orbit across distinct energy thresholds (MeV):</>
              )}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{
                borderLeft: '4px solid #FBBF24',
                padding: isLight ? '8px 12px' : '0 0 0 14px',
                background: isLight ? '#FEFCE8' : 'transparent',
                borderRadius: isLight ? '0 6px 6px 0' : 0
              }}>
                <span style={{ color: isLight ? '#0C1E35' : '#F8FAFC', fontWeight: 700, fontSize: 13 }}>&gt;10 MeV:</span>
                <span style={{ color: isLight ? '#475569' : '#94A3B8', fontSize: 13, marginLeft: 6 }}>
                  {isThai ? 'เกณฑ์มาตรฐานสำหรับการเกิดพายุรังสีสุริยะ (เหตุการณ์ SEP/SPE)' : 'Standard threshold for Solar Radiation Storms (SPE Event)'}
                </span>
              </div>
              <div style={{
                borderLeft: '4px solid #FB923C',
                padding: isLight ? '8px 12px' : '0 0 0 14px',
                background: isLight ? '#FFF7ED' : 'transparent',
                borderRadius: isLight ? '0 6px 6px 0' : 0
              }}>
                <span style={{ color: isLight ? '#0C1E35' : '#F8FAFC', fontWeight: 700, fontSize: 13 }}>&gt;50 MeV:</span>
                <span style={{ color: isLight ? '#475569' : '#94A3B8', fontSize: 13, marginLeft: 6 }}>
                  {isThai ? 'โปรตอนพลังงานสูงที่มีความสามารถในการทะลุผ่านอุปกรณ์อิเล็กทรอนิกส์และแผงเซลล์แสงอาทิตย์ของยานอวกาศ' : 'High energy protons capable of penetrating spacecraft electronics and solar arrays'}
                </span>
              </div>
              <div style={{
                borderLeft: '4px solid #F87171',
                padding: isLight ? '8px 12px' : '0 0 0 14px',
                background: isLight ? '#FEF2F2' : 'transparent',
                borderRadius: isLight ? '0 6px 6px 0' : 0
              }}>
                <span style={{ color: isLight ? '#0C1E35' : '#F8FAFC', fontWeight: 700, fontSize: 13 }}>&gt;100 MeV:</span>
                <span style={{ color: isLight ? '#475569' : '#94A3B8', fontSize: 13, marginLeft: 6 }}>
                  {isThai ? 'ระดับพลังงานวิกฤตที่สามารถทะลวงเข้าสู่ชั้นบรรยากาศชั้นบนและเพิ่มปริมาณรังสีสะสมต่อนักบินและผู้โดยสารเส้นทางบินขั้วโลก' : 'Critical energy level penetrating upper atmosphere and increasing polar route aviation dose'}
                </span>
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
              {isThai ? 'ผลกระทบจากพายุรังสีสุริยะ' : 'Solar Radiation Storm Impacts'}
            </h4>
            <p style={{
              color: isLight ? '#334155' : '#CBD5E1',
              fontSize: 13,
              margin: '0 0 16px 0',
              textAlign: 'justify',
              lineHeight: '1.7'
            }}>
              {isThai
                ? 'พายุรังสีสุริยะเดินทางมาถึงโลกภายในเวลาสิบนาทีถึงสองสามชั่วโมงหลังเกิดการลุกจ้าของดวงอาทิตย์หรือ CME โดยส่งผลกระทบโดยตรงต่อ:'
                : 'Solar radiation storms reach Earth within tens of minutes to hours after a solar flare or CME, directly impacting:'}
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
              <div style={{
                background: isLight ? '#FEF2F2' : 'rgba(255,255,255,0.02)',
                padding: 16,
                borderRadius: 6,
                border: isLight ? '1px solid #FECACA' : '1px solid rgba(255,255,255,0.06)'
              }}>
                <h5 style={{ color: '#DC2626', margin: '0 0 6px 0', fontSize: 14, fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                  {isThai ? 'นักบินอวกาศและภารกิจอวกาศ' : 'Astronauts & Space Operations'}
                </h5>
                <p style={{ color: isLight ? '#991B1B' : '#94A3B8', fontSize: 13, margin: 0, lineHeight: '1.6' }}>
                  {isThai
                    ? 'เป็นอันตรายต่อสุขภาพอย่างร้ายแรงสำหรับนักบินอวกาศที่ปฏิบัติภารกิจนอกยาน (EVA) จากรังสีของอนุภาคก่อประจุพลังงานสูง'
                    : 'Severe health hazard for astronauts performing Extravehicular Activities (EVA) due to intense ionizing particle radiation.'}
                </p>
              </div>
              <div style={{
                background: isLight ? '#FFF7ED' : 'rgba(255,255,255,0.02)',
                padding: 16,
                borderRadius: 6,
                border: isLight ? '1px solid #FED7AA' : '1px solid rgba(255,255,255,0.06)'
              }}>
                <h5 style={{ color: '#EA580C', margin: '0 0 6px 0', fontSize: 14, fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                  {isThai ? 'การบินพาณิชย์และดาวเทียม' : 'Commercial Aviation & Satellites'}
                </h5>
                <p style={{ color: isLight ? '#9A3412' : '#94A3B8', fontSize: 13, margin: 0, lineHeight: '1.6' }}>
                  {isThai
                    ? 'อาจจำเป็นต้องเปลี่ยนเส้นทางเที่ยวบินข้ามขั้วโลก และปรับเซ็นเซอร์ดาวเทียมที่ละเอียดอ่อนเข้าสู่โหมดปลอดภัย (Safe mode)'
                    : 'May require rerouting flights away from polar routes and placing sensitive satellite sensors into safe mode.'}
                </p>
              </div>
            </div>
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
              {isThai ? 'ข้อมูลจำเพาะทางเทคนิคของระบบวัดฟลักซ์โปรตอน' : 'Technical Specifications of Proton Flux System'}
            </h4>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, color: isLight ? '#334155' : '#94A3B8', fontFamily: 'var(--font-mono)' }}>
              <tbody>
                <tr style={{ borderBottom: isLight ? '1px solid rgba(0,0,0,0.06)' : '1px solid rgba(255,255,255,0.06)' }}>
                  <td style={{ padding: '10px 0', color: isLight ? '#64748B' : '#64748B', width: '35%', fontWeight: 600 }}>{isThai ? 'แพลตฟอร์มยานอวกาศ' : 'Spacecraft Platform'}</td>
                  <td style={{ padding: '10px 0', color: isLight ? '#0C1E35' : '#F8FAFC', fontWeight: 600 }}>GOES (Geostationary Operational Environmental Satellite) — NOAA</td>
                </tr>
                <tr style={{ borderBottom: isLight ? '1px solid rgba(0,0,0,0.06)' : '1px solid rgba(255,255,255,0.06)' }}>
                  <td style={{ padding: '10px 0', color: isLight ? '#64748B' : '#64748B', fontWeight: 600 }}>{isThai ? 'ตำแหน่งวงโคจร' : 'Orbit Location'}</td>
                  <td style={{ padding: '10px 0', color: isLight ? '#0C1E35' : '#F8FAFC' }}>{isThai ? 'วงโคจรค้างฟ้า (GEO)' : 'Geostationary Orbit (GEO)'}</td>
                </tr>
                <tr style={{ borderBottom: isLight ? '1px solid rgba(0,0,0,0.06)' : '1px solid rgba(255,255,255,0.06)' }}>
                  <td style={{ padding: '10px 0', color: isLight ? '#64748B' : '#64748B', fontWeight: 600 }}>{isThai ? 'หน่วยวัดหลัก' : 'Primary Unit'}</td>
                  <td style={{ padding: '10px 0', color: isLight ? '#0C1E35' : '#F8FAFC' }}>pfu (Particle Flux Unit: particles/cm²·s·sr)</td>
                </tr>
                <tr>
                  <td style={{ padding: '10px 0', color: isLight ? '#64748B' : '#64748B', fontWeight: 600 }}>{isThai ? 'เกณฑ์ระดับพายุ' : 'Storm Threshold'}</td>
                  <td style={{ padding: '10px 0', color: isLight ? '#0C1E35' : '#F8FAFC' }}>{isThai ? 'เกณฑ์เริ่มต้นพายุระดับ S1 (เล็กน้อย) ที่ >= 10 pfu สำหรับแถบ >= 10 MeV' : 'S1 (Minor) threshold begins at >= 10 pfu for >= 10 MeV band'}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'eastwest' && (
          <div>
            <h4 style={{
              color: isLight ? '#0C1E35' : '#F8FAFC',
              margin: '0 0 14px 0',
              fontSize: 15,
              fontFamily: "'Orbitron', var(--font-sans), monospace",
              fontWeight: 700
            }}>
              {isThai ? 'ทิศทางการมองและการแอนไอโซโทรปีของกล้องโทรทรรศน์คู่ GOES-18 SGPS ตะวันออก เทียบ ตะวันตก' : 'GOES-18 SGPS East vs West Dual-Telescope Orientation & Anisotropy'}
            </h4>
            <p style={{
              color: isLight ? '#334155' : '#CBD5E1',
              fontSize: 13,
              margin: '0 0 16px 0',
              textAlign: 'justify',
              lineHeight: '1.7'
            }}>
              {isThai ? (
                <>เครื่องมือ <strong>Solar and Galactic Proton Sensor (SGPS)</strong> บนดาวเทียมชุด GOES-R (GOES-16/18) มีหัววัดกล้องโทรทรรศน์คู่ที่ชี้ไปในทิศทางตรงกันข้ามกันตลอดแนววงโคจรค้างฟ้า (GEO):</>
              ) : (
                <>The <strong>Solar and Galactic Proton Sensor (SGPS)</strong> instrument onboard the GOES-R series (GOES-16/18) features dual telescope sensor heads looking in opposite directions along geostationary orbit (GEO):</>
              )}
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16, marginBottom: 16 }}>
              <div style={{
                background: isLight ? '#FFF7ED' : 'rgba(234, 88, 12, 0.08)',
                padding: 16,
                borderRadius: 6,
                border: isLight ? '1px solid #FED7AA' : '1px solid rgba(234, 88, 12, 0.25)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#EA580C' }} />
                  <h5 style={{ color: '#EA580C', margin: 0, fontSize: 14, fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                    {isThai ? 'Unit 1 (+X) — ชี้ไปทางทิศตะวันออก' : 'Unit 1 (+X) — Looking Eastward'}
                  </h5>
                </div>
                <p style={{ color: isLight ? '#9A3412' : '#CBD5E1', fontSize: 13, margin: 0, lineHeight: '1.6' }}>
                  {isThai
                    ? 'หันหน้าไปทางทิศตะวันออกตามเวกเตอร์ความเร็วโคจรของยานอวกาศ เหมาะสำหรับการตรวจจับอนุภาคที่มีการเคลื่อนที่แบบไจโรและการเคลื่อนที่ขนานกับสนามแม่เหล็กที่มาจากทิศตะวันออก'
                    : 'Aimed eastward along the spacecraft orbital velocity vector. Ideal for detecting particles with gyromotion and magnetic field-aligned transport arriving from the east.'}
                </p>
              </div>

              <div style={{
                background: isLight ? '#F0F9FF' : 'rgba(2, 132, 199, 0.08)',
                padding: 16,
                borderRadius: 6,
                border: isLight ? '1px solid #BAE6FD' : '1px solid rgba(2, 132, 199, 0.25)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#0284C7' }} />
                  <h5 style={{ color: '#0284C7', margin: 0, fontSize: 14, fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                    {isThai ? 'Unit 0 (-X) — ชี้ไปทางทิศตะวันตก' : 'Unit 0 (-X) — Looking Westward'}
                  </h5>
                </div>
                <p style={{ color: isLight ? '#075985' : '#CBD5E1', fontSize: 13, margin: 0, lineHeight: '1.6' }}>
                  {isThai
                    ? 'หันไปทางทิศตะวันตกตรงข้ามกับเวกเตอร์ความเร็วของยานอวกาศ ตรวจวัดกระแสอนุภาคที่แพร่กระจายมาจากทิศตะวันตก'
                    : 'Aimed westward opposite the spacecraft velocity vector. Measures particle streams propagating from the west.'}
                </p>
              </div>
            </div>

            <div style={{
              background: isLight ? '#F8FAFC' : 'rgba(255,255,255,0.02)',
              borderLeft: `4px solid ${isLight ? '#7C3AED' : '#A855F7'}`,
              padding: '12px 16px',
              borderRadius: '0 6px 6px 0',
              fontSize: 13,
              color: isLight ? '#334155' : '#CBD5E1',
              lineHeight: '1.7'
            }}>
              <strong style={{ color: isLight ? '#6B21A8' : '#C084FC' }}>
                {isThai ? 'ความสำคัญทางฟิสิกส์ดาราศาสตร์ (แอนไอโซโทรปีและการกระจายมุมพิทช์):' : 'Astrophysical Significance (Anisotropy & Pitch-Angle Distribution):'}
              </strong><br />
              {isThai
                ? 'ในระหว่างเหตุการณ์อนุภาคพลังงานสูงจากดวงอาทิตย์ (SEP) ครั้งใหญ่ (เช่น ม.ค. 2026 หรือ พ.ค. 2024 GLE#77) อนุภาคที่ถูกนำทางไปตามเส้นแรงสนามแม่เหล็กระหว่างดาวเคราะห์ (Parker Spiral) จะเข้าชนโลกโดยมีทิศทางเฉพาะอย่างเด่นชัด หัววัดทิศตะวันออกและทิศตะวันตกจะบันทึกระดับฟลักซ์ที่แตกต่างกันอย่างมีนัยสำคัญ (อัตราส่วน Je/Jw สูงถึง 2–5 เท่า หรือลดลงต่ำกว่า 0.2) ช่วยให้นักวิทยาศาสตร์ระบุทิศทางการมาถึงของอนุภาค การกระจายมุมพิทช์ และการวางตัวของคลื่นกระแทก CME ได้อย่างแม่นยำ'
                : 'During major Solar Energetic Particle (SEP) events (e.g., Jan 2026 or May 2024 GLE#77), particles guided along interplanetary magnetic field lines (Parker Spiral) strike Earth with strong directional preference. The East and West sensors record significantly different flux levels (Je/Jw ratio reaching 2–5x or dropping < 0.2), enabling precise determination of particle arrival direction, pitch-angle anisotropy, and CME shock orientation.'}
            </div>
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
              {isThai ? 'แหล่งข้อมูลและการอ้างอิง' : 'Data Source & Credits'}
            </h4>
            <p style={{
              color: isLight ? '#334155' : '#CBD5E1',
              fontSize: 13,
              margin: '0 0 14px 0',
              lineHeight: '1.7'
            }}>
              {isThai ? 'ข้อมูลการสังเกตการณ์แบบเรียลไทม์จัดทำโดยเครือข่ายเฝ้าระวังสภาพอวกาศระดับสากล:' : 'Real-time observational data provided by international space weather monitoring networks:'}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13, color: isLight ? '#334155' : '#94A3B8' }}>
              <div style={{ borderLeft: `2px solid ${isLight ? '#1A6DB5' : 'rgba(255,255,255,0.2)'}`, paddingLeft: 12 }}>
                <strong style={{ color: isLight ? '#0C1E35' : '#F8FAFC' }}>Space Weather Prediction Center (SWPC):</strong> National Oceanic and Atmospheric Administration (NOAA)
              </div>
              <div style={{ borderLeft: `2px solid ${isLight ? '#1A6DB5' : 'rgba(255,255,255,0.2)'}`, paddingLeft: 12 }}>
                <strong style={{ color: isLight ? '#0C1E35' : '#F8FAFC' }}>GOES Satellite Network:</strong> Space Environment In-Situ Suite (SEISS)
              </div>
            </div>
            <div style={{
              marginTop: 16,
              padding: '10px 14px',
              background: isLight ? '#F8FAFC' : 'rgba(255,255,255,0.02)',
              border: isLight ? '1px solid rgba(26, 109, 181, 0.18)' : '1px solid rgba(255,255,255,0.06)',
              borderRadius: 6,
              fontSize: 13,
              color: isLight ? '#475569' : '#FBBF24',
              fontFamily: 'var(--font-mono)'
            }}>
              {isThai ? 'การเชื่อมต่อ API: นำเข้าข้อมูลผ่าน ' : 'API Reference: Data ingested via '}<a href="https://services.swpc.noaa.gov/" target="_blank" rel="noopener noreferrer" style={{ color: isLight ? '#1A6DB5' : '#38BDF8', textDecoration: 'underline' }}>NOAA SWPC JSON Services</a> ({isThai ? 'อัปเดตทุก 1 นาที' : 'Updated every 1 minute'})
            </div>
          </div>
        )}
      </InstrumentInfoGuide>
    </div>
  )
}