/**
 * Utilities for exporting space weather charts and datasets.
 * Includes Clean White Publication Export (NOAA / SWPC scientific style).
 */

import * as echarts from 'echarts'
import { formatPowerOf10 } from './formatters'

export interface ExportColumn {
  key: string
  label: string
  width?: number
  formatter?: (val: any, row?: any) => string
  format?: (val: any, row?: any) => string
}

export interface ExportMetadata {
  station: string
  viewTitle: string
  description?: string
  timeRangeText?: string
  totalRecords?: number
}

/**
 * Trigger browser file download from a Blob.
 */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Export data array to CSV format.
 */
export function exportToCsv(data: any[], columns: ExportColumn[], filename: string) {
  if (!data || !data.length) return

  const header = columns.map(c => `"${c.label.replace(/"/g, '""')}"`).join(',')
  const rows = data.map(row => {
    return columns.map(c => {
      let val = row[c.key]
      const fmt = c.formatter || c.format
      if (fmt) {
        val = fmt(val, row)
      } else if (val === null || val === undefined || Number.isNaN(val)) {
        val = ''
      }
      return typeof val === 'string' && (val.includes(',') || val.includes('"') || val.includes('\n'))
        ? `"${val.replace(/"/g, '""')}"`
        : val
    }).join(',')
  })

  const csvContent = '\uFEFF' + [header, ...rows].join('\r\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  downloadBlob(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`)
}

/**
 * Export data array to Fixed-Width TXT format with Metadata Header.
 */
export function exportToTxt(data: any[], columns: ExportColumn[], metadata: ExportMetadata = {} as any, filename: string) {
  if (!data || !data.length) return

  const meta = metadata || ({} as ExportMetadata)
  const nowUTC = new Date().toISOString().replace('T', ' ').substring(0, 19) + ' UTC'
  const timeRange = meta.timeRangeText || (
    data.length > 0 && data[0].time_tag
      ? `${data[0].time_tag} to ${data[data.length - 1].time_tag} UTC`
      : 'N/A'
  )

  const colWidths = columns.map(c => Math.max(c.width || 12, c.label.length + 2))
  const totalWidth = Math.max(80, colWidths.reduce((a, b) => a + b, 0))

  const lines: string[] = []
  lines.push('='.repeat(totalWidth))
  lines.push(`SPACE WEATHER MONITORING SYSTEM - DATA EXPORT`)
  lines.push(`Station / Source : ${(meta.station || 'SPACE WEATHER').toUpperCase()}`)
  lines.push(`View / Channel   : ${meta.viewTitle || 'DATA EXPORT'}`)
  if (meta.description) {
    lines.push(`Description      : ${meta.description}`)
  }
  lines.push(`Time Range (UTC) : ${timeRange}`)
  lines.push(`Exported At (UTC): ${nowUTC}`)
  lines.push(`Total Records    : ${data.length.toLocaleString()}`)
  lines.push('='.repeat(totalWidth))

  const headerStr = columns.map((c, i) => c.label.padEnd(colWidths[i])).join('')
  lines.push(headerStr)
  lines.push('-'.repeat(totalWidth))

  for (const row of data) {
    const rowStr = columns.map((c, i) => {
      let val = row[c.key]
      const fmt = c.formatter || c.format
      if (fmt) {
        val = fmt(val, row)
      } else if (val === null || val === undefined || Number.isNaN(val)) {
        val = 'NaN'
      } else if (typeof val === 'number') {
        val = val.toFixed(1)
      } else {
        val = String(val)
      }
      return String(val).padEnd(colWidths[i])
    }).join('')
    lines.push(rowStr)
  }

  const txtContent = lines.join('\r\n')
  const blob = new Blob([txtContent], { type: 'text/plain;charset=utf-8;' })
  downloadBlob(blob, filename.endsWith('.txt') ? filename : `${filename}.txt`)
}

/**
 * Adapt light/pastel colors (originally designed for dark glowing themes) into
 * deep, vibrant, high-contrast colors suitable for crisp white publication print.
 */
function adaptColorForWhiteBg(color: string): string {
  if (!color || typeof color !== 'string') return color
  const lower = color.toLowerCase().trim()

  // Greens & Teals (e.g. SW Speed, Mawson B/NM):
  if (['#6ee7b7', '#a7f3d0', '#5eead4', '#34d399', '#2dd4bf', '#4ade80', '#86efac', '#10b981', '#14b8a6', '#059669'].includes(lower)) {
    return '#047857' // Deep Emerald
  }

  // Blues & Cyans (e.g. PSNM NM, Bz, CRaTER D12):
  if (['#38bdf8', '#60a5fa', '#7dd3fc', '#93c5fd', '#bfdbfe', '#bae6fd', '#67e8f9', '#22d3ee', '#00e5ff', '#0284c7'].includes(lower)) {
    return '#0369A1' // Deep Cobalt / Blue
  }

  // Purples & Violets (e.g. Bt, Leader, >=500 MeV):
  if (['#c084fc', '#a855f7', '#d8b4fe', '#e9d5ff', '#c4b5fd', '#ddd6fe', '#a78bfa', '#a5b4fc', '#7c3aed'].includes(lower)) {
    return '#5B21B6' // Rich Deep Purple
  }

  // Yellows, Golds & Ambers (e.g. >=10 MeV, CRaTER D56):
  if (['#fbbf24', '#facc15', '#fed7aa', '#fde047', '#fef08a', '#f59e0b', '#eab308', '#d97706'].includes(lower)) {
    return '#B45309' // Rich Ochre / Amber
  }

  // Oranges (e.g. Mawson NM, Mawson Leader, >=30 MeV, >=60 MeV):
  if (['#fb923c', '#f97316', '#fdba74', '#ea580c'].includes(lower)) {
    return '#C2410C' // Vivid Rust Orange
  }

  // Reds & Pinks (e.g. 1-8 A X-Ray, Mawson B/NM, >=100 MeV):
  if (['#f87171', '#f472b6', '#fb7185', '#fca5a5', '#ec4899', '#db2777', '#ef4444', '#dc2626'].includes(lower)) {
    return '#B91C1C' // Strong Crimson
  }

  // Faint grays:
  if (['#94a3b8', '#cbd5e1', '#e2e8f0'].includes(lower)) {
    return '#475569'
  }

  // Transparent / rgba handling
  if (lower.startsWith('rgba')) {
    const match = lower.match(/rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)/)
    if (match) {
      const [, r, g, b] = match
      return `rgb(${r}, ${g}, ${b})`
    }
  }

  return color
}

/**
 * Transforms an active chart's ECharts options into a clean, publication-ready white theme
 * styled after NOAA / SWPC scientific observation graphs.
 * The title is removed from ECharts so it can be rendered OUTSIDE the chart on the canvas header.
 */
function buildCleanWhiteOption(rawOption: any): { option: any; renderWidth: number; renderHeight: number } {
  const opt = JSON.parse(JSON.stringify(rawOption))
  opt.backgroundColor = '#FFFFFF'
  opt.animation = false

  // Adapt series line thickness and colors to be bold, sharp, and high-contrast on white paper
  if (Array.isArray(opt.series)) {
    opt.series.forEach((s: any) => {
      s.clip = true
      if (!s.lineStyle) s.lineStyle = {}

      // Boost line width for crisp, bold curves (prevent faint hairline appearance)
      const curW = typeof s.lineStyle.width === 'number' ? s.lineStyle.width : 1.5
      s.lineStyle.width = Math.max(2.4, Math.round(curW * 1.5 * 10) / 10)
      s.lineStyle.opacity = 1.0 // 100% solid opacity

      if (s.lineStyle.color) s.lineStyle.color = adaptColorForWhiteBg(s.lineStyle.color)
      if (s.itemStyle?.color) s.itemStyle.color = adaptColorForWhiteBg(s.itemStyle.color)
      if (s.color) s.color = adaptColorForWhiteBg(s.color)
      if (!s.lineStyle.color && s.color) s.lineStyle.color = s.color
      if (!s.itemStyle?.color && s.color) {
        if (!s.itemStyle) s.itemStyle = {}
        s.itemStyle.color = s.color
      }
    })
  }

  // Helper to determine which grid/tier a series belongs to
  const getSeriesGridIndex = (s: any): number => {
    if (typeof s.gridIndex === 'number') return s.gridIndex
    if (typeof s.xAxisIndex === 'number') {
      const x = Array.isArray(opt.xAxis) ? opt.xAxis[s.xAxisIndex] : opt.xAxis
      if (x && typeof x.gridIndex === 'number') return x.gridIndex
      return s.xAxisIndex
    }
    if (typeof s.yAxisIndex === 'number') {
      const y = Array.isArray(opt.yAxis) ? opt.yAxis[s.yAxisIndex] : opt.yAxis
      if (y && typeof y.gridIndex === 'number') return y.gridIndex
      return s.yAxisIndex
    }
    return 0
  }

  // Helper to extract a concise, descriptive title for each grid tier in multi-grid layouts
  const getGridTitle = (idx: number): { title: string; color?: string } => {
    const sanitize = (t: string): string => {
      const s = t.trim()
      if (/^leader(\s*(fraction|\(\s*cts\s*\)))?$/i.test(s)) return 'Leader Fraction'
      return s
    }

    // 1. From rawOption.title if it was an array of titles (like RadiationMonitoring)
    if (Array.isArray(rawOption.title) && rawOption.title[idx]?.text) {
      const rawText = rawOption.title[idx].text.replace(/^[●○■▪\s]+/, '').trim()
      const color = rawOption.title[idx].textStyle?.color
      return { title: sanitize(rawText), color }
    }
    // 2. From rawOption.yAxis name if present
    const y = Array.isArray(rawOption.yAxis) ? rawOption.yAxis[idx] : rawOption.yAxis
    if (y?.name && typeof y.name === 'string' && y.name.trim()) {
      const color = y.nameTextStyle?.color
      return { title: sanitize(y.name), color }
    }
    // 3. From series belonging to this grid
    const allSeries = Array.isArray(rawOption.series) ? rawOption.series : []
    const matchedSeries = allSeries.filter(
      (s: any) => getSeriesGridIndex(s) === idx
    )
    if (matchedSeries.length > 0) {
      const sNames = matchedSeries.map((s: any) => s.name).filter(Boolean)
      if (sNames.length === 1) return { title: sanitize(sNames[0]), color: matchedSeries[0].itemStyle?.color || matchedSeries[0].color }
      const firstWord = sNames[0].split(/[\s(:–-]/)[0]
      if (sNames.length > 1 && sNames.every((n: string) => n.startsWith(firstWord))) {
        return { title: sanitize(sNames[0].split(/[(:–-]/)[0]), color: matchedSeries[0].itemStyle?.color }
      }
      return { title: sanitize(sNames.slice(0, 2).join(' / ')), color: matchedSeries[0].itemStyle?.color }
    }
    return { title: `Tier ${idx + 1}` }
  }

  const renderWidth = 1440
  const rawGrids = Array.isArray(rawOption.grid) ? rawOption.grid : (rawOption.grid ? [rawOption.grid] : [])
  const isMultiGrid = Array.isArray(opt.grid) && opt.grid.length > 1
  const nGrids = isMultiGrid ? opt.grid.length : 1

  const isSlimGrid = (g: any): boolean => {
    if (!g) return false
    if (g.isSlim || g.isRibbon) return true
    if (typeof g.height === 'number' && g.height <= 35) return true
    return false
  }

  const mainGridsCount = rawGrids.filter((g: any) => !isSlimGrid(g)).length || 1

  // In multi-grid layouts, legends are placed locally per tier (right-aligned above each tier grid box)
  // so no giant global legend space is required at the top.
  let topMargin = 52
  if (!isMultiGrid) {
    const seriesNames = Array.isArray(opt.series)
      ? opt.series.map((s: any) => s.name).filter(Boolean)
      : []
    const uniqueSeries = Array.from(new Set(seriesNames))
    const seriesCount = uniqueSeries.length
    const itemsPerRow = 7
    const legendRows = seriesCount > 0 ? Math.ceil(seriesCount / itemsPerRow) : 0
    const legendHeight = legendRows > 0 ? (legendRows * 28 + 10) : 0
    topMargin = Math.max(64, legendHeight + 30)
  }

  const leftMargin = 145
  const rightMargin = 75
  const bottomMargin = 85

  let gridH = 460
  let defaultGap = 40

  if (isMultiGrid) {
    if (mainGridsCount >= 6) {
      gridH = 155
      defaultGap = 54
    } else if (mainGridsCount >= 4) {
      gridH = 175
      defaultGap = 54
    } else if (mainGridsCount === 3) {
      gridH = 200
      defaultGap = 56
    } else {
      // 2 or fewer main data grids
      gridH = 240
      defaultGap = 58
    }
  }

  // 1. Grid Configuration
  let currentTop = topMargin
  if (isMultiGrid) {
    opt.grid.forEach((g: any, idx: number) => {
      const rawG = rawGrids[idx]
      const slim = isSlimGrid(rawG)
      const thisH = slim ? (typeof rawG.height === 'number' ? rawG.height : 22) : gridH

      g.show = !slim
      g.borderColor = '#94A3B8'
      g.borderWidth = 1.4
      g.left = leftMargin
      g.right = rightMargin
      g.top = currentTop
      g.height = thisH

      const nextSlim = idx + 1 < nGrids && isSlimGrid(rawGrids[idx + 1])
      const thisGap = (slim || nextSlim) ? 12 : defaultGap
      currentTop += thisH + thisGap
    })

    // Display clear, bold tier headers above each non-slim grid box (clean publication typography)
    opt.title = opt.grid.map((g: any, idx: number) => {
      if (isSlimGrid(rawGrids[idx])) return null
      const { title, color } = getGridTitle(idx)
      const textColor = color ? adaptColorForWhiteBg(color) : '#0F172A'
      return {
        show: true,
        text: `● ${title}`,
        left: leftMargin,
        top: g.top - 34,
        textStyle: {
          color: textColor,
          fontSize: 25,
          fontWeight: 800,
          fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
          letterSpacing: 0.3
        }
      }
    }).filter(Boolean)

    // Build per-tier local legends on the same single header line (right-aligned above each tier grid box)
    // Completely outside the chart plot area so it never obstructs or blocks graph curves
    const allSeries = Array.isArray(opt.series) ? opt.series : []
    const tierLegends: any[] = []

    opt.grid.forEach((g: any, idx: number) => {
      if (isSlimGrid(rawGrids[idx])) return

      const tierSeriesNames: string[] = []
      const seen = new Set<string>()
      allSeries.forEach((s: any) => {
        if (getSeriesGridIndex(s) === idx) {
          if (s.name && typeof s.name === 'string' && s.name.trim() !== '' && !seen.has(s.name)) {
            seen.add(s.name)
            tierSeriesNames.push(s.name)
          }
        }
      })

      if (tierSeriesNames.length > 0) {
        const isDense = tierSeriesNames.length > 4
        tierLegends.push({
          show: true,
          data: tierSeriesNames,
          right: rightMargin,
          top: g.top - 32,
          itemGap: isDense ? 12 : 18,
          itemWidth: isDense ? 20 : 25,
          itemHeight: 7,
          icon: 'roundRect',
          textStyle: {
            color: '#0F172A',
            fontSize: isDense ? 15 : 17,
            fontWeight: 700,
            fontFamily: "system-ui, -apple-system, 'Inter', 'Share Tech Mono', sans-serif"
          }
        })
      }
    })

    opt.legend = tierLegends.length > 0 ? tierLegends : { show: false }
  } else {
    // Single grid chart has its main title rendered on the outside canvas header
    delete opt.title
    opt.title = { show: false }

    opt.grid = {
      ...(opt.grid || {}),
      show: true,
      borderColor: '#475569',
      borderWidth: 1.5,
      top: topMargin + 10,
      bottom: bottomMargin,
      left: leftMargin,
      right: rightMargin,
      height: undefined
    }

    // Single grid legend placed at top of the chart canvas
    if (opt.legend) {
      opt.legend = {
        ...opt.legend,
        show: true,
        top: 10,
        left: 'center',
        right: 'auto',
        bottom: 'auto',
        itemGap: 20,
        itemWidth: 24,
        itemHeight: 8,
        textStyle: {
          color: '#0F172A',
          fontSize: 16,
          fontWeight: 700,
          fontFamily: "system-ui, -apple-system, 'Inter', sans-serif"
        }
      }
    }
  }

  const renderHeight = isMultiGrid
    ? currentTop + bottomMargin
    : Math.max(580, topMargin + gridH + bottomMargin)

  // 3. X-Axes Styling
  const styleXAxis = (x: any) => {
    x.axisLine = { show: true, lineStyle: { color: '#64748B', width: 1.4 } }
    x.axisTick = { show: true, lineStyle: { color: '#64748B', width: 1.2 }, length: 5 }
    x.splitLine = {
      show: false // No vertical day/grid lines in saved image
    }
  }

  if (Array.isArray(opt.xAxis)) {
    opt.xAxis.forEach((x: any, idx: number) => {
      styleXAxis(x)
      if (idx === opt.xAxis.length - 1) {
        // Bottom-most X-axis gets Universal Time label and date ticks (large for paper readability)
        x.name = 'Universal Time'
        x.nameLocation = 'middle'
        x.nameGap = 38
        x.nameTextStyle = {
          color: '#0F172A',
          fontSize: 20,
          fontWeight: 800,
          fontFamily: "system-ui, -apple-system, 'Inter', sans-serif"
        }
        x.axisLabel = {
          ...(x.axisLabel || {}),
          show: true,
          color: '#0F172A',
          fontSize: 17.5,
          fontWeight: 700,
          fontFamily: "'Share Tech Mono', monospace, sans-serif"
        }
      } else {
        // Upper X-axes in a multi-grid stack do NOT show X-axis name or tick labels (keeps it clean)
        delete x.name
        x.axisLabel = { show: false }
        x.axisTick = { show: false }
      }
    })
  } else if (opt.xAxis) {
    styleXAxis(opt.xAxis)
    opt.xAxis.name = 'Universal Time'
    opt.xAxis.nameLocation = 'middle'
    opt.xAxis.nameGap = 38
    opt.xAxis.nameTextStyle = {
      color: '#0F172A',
      fontSize: 20,
      fontWeight: 800,
      fontFamily: "system-ui, -apple-system, 'Inter', sans-serif"
    }
    opt.xAxis.axisLabel = {
      ...(opt.xAxis.axisLabel || {}),
      show: true,
      color: '#0F172A',
      fontSize: 17.5,
      fontWeight: 700,
      fontFamily: "'Share Tech Mono', monospace, sans-serif"
    }
  }

  // 4. Y-Axes Styling
  const styleYAxis = (y: any, origY?: any, idx?: number) => {
    const rawG = rawGrids[idx || 0]
    if (isSlimGrid(rawG)) {
      delete y.name
      y.splitLine = {
        show: true,
        lineStyle: { color: '#CBD5E1', type: 'dashed' }
      }
      y.axisLine = { show: false }
      y.axisTick = { show: false }
      const origFormatter = origY?.axisLabel?.formatter
      if (typeof origFormatter === 'function') {
        y.axisLabel = {
          show: true,
          margin: 8,
          formatter: origFormatter,
          color: (val: any) => origY?.axisLabel?.color ? (typeof origY.axisLabel.color === 'function' ? origY.axisLabel.color(val) : origY.axisLabel.color) : '#0284C7',
          fontSize: 16,
          fontWeight: 900,
          fontFamily: "'Share Tech Mono', monospace"
        }
      }
      return
    }

    const isRightAxis = y.position === 'right' || origY?.position === 'right'
    y.axisLine = { show: true, lineStyle: { color: '#64748B', width: 1.4 } }
    y.axisTick = { show: true, lineStyle: { color: '#64748B', width: 1.2 }, length: 5 }
    const isLog = y.type === 'log' || origY?.type === 'log'
    const origFormatter = origY?.axisLabel?.formatter

    if (isRightAxis) {
      delete y.name
      y.splitLine = { show: false }

      // Adapt rich text for clean white background print
      const origRich = origY?.axisLabel?.rich || y.axisLabel?.rich
      let adaptedRich = origRich
      if (origRich) {
        adaptedRich = {}
        for (const k of Object.keys(origRich)) {
          adaptedRich[k] = {
            ...origRich[k],
            color: origRich[k].color ? adaptColorForWhiteBg(origRich[k].color) : '#0F172A',
            fontSize: origRich[k].fontSize ? Math.max(origRich[k].fontSize, 18) : 18,
            fontWeight: 900,
            fontFamily: "'Share Tech Mono', 'Inter', monospace, sans-serif"
          }
        }
      }

      y.axisLabel = {
        ...(y.axisLabel || {}),
        show: true,
        margin: 10,
        color: '#0F172A',
        fontSize: 18,
        fontWeight: 900,
        fontFamily: "'Share Tech Mono', 'Inter', monospace, sans-serif",
        rich: adaptedRich,
        formatter: (val: number) => {
          if (typeof origFormatter === 'function') {
            return origFormatter(val)
          }
          const exp = Math.round(Math.log10(val))
          if (exp === -8) return 'A'
          if (exp === -7) return 'B'
          if (exp === -6) return 'C'
          if (exp === -5) return 'M'
          if (exp === -4) return 'X'
          if (exp === -3) return 'X10'
          return ''
        }
      }
      return
    }

    y.axisLabel = {
      ...(y.axisLabel || {}),
      show: true,
      color: '#0F172A',
      fontSize: 16.5,
      fontWeight: 700,
      fontFamily: "'Share Tech Mono', 'Inter', monospace, sans-serif",
      formatter: isLog
        ? (val: number) => {
            if (typeof origFormatter === 'function') {
              const res = origFormatter(val)
              // If the original formatter returned a flare class letter like 'A', 'B', 'M', 'X', keep it
              if (typeof res === 'string' && res !== '' && !res.includes('10')) return res
            }
            return formatPowerOf10(val)
          }
        : (typeof origFormatter === 'function' ? origFormatter : undefined)
    }

    // Ensure Y-axis has a descriptive name in multi-tier layouts
    if (!y.name && typeof idx === 'number') {
      const gridInfo = getGridTitle(idx)
      if (gridInfo?.title) y.name = gridInfo.title
    }
    if (y.name && /^leader(\s*(fraction|\(\s*cts\s*\)))?$/i.test(y.name.trim())) {
      y.name = 'Leader Fraction'
    }

    y.nameTextStyle = {
      color: '#0F172A',
      fontSize: 20,
      fontWeight: 800,
      fontFamily: "system-ui, -apple-system, 'Inter', sans-serif"
    }
    y.nameLocation = 'middle'
    y.nameGap = 78
    y.splitLine = {
      show: true,
      lineStyle: { color: '#E2E8F0', type: 'solid', width: 1 }
    }
  }

  if (Array.isArray(opt.yAxis)) {
    opt.yAxis.forEach((y: any, idx: number) => {
      const origY = Array.isArray(rawOption.yAxis) ? rawOption.yAxis[idx] : rawOption.yAxis
      styleYAxis(y, origY, idx)
    })
  } else if (opt.yAxis) {
    styleYAxis(opt.yAxis, rawOption.yAxis, 0)
  }

  // 5. MarkLine: Filter day dividers and style reference baselines
  if (Array.isArray(opt.series)) {
    opt.series.forEach((s: any) => {
      if (s.markLine) {
        if (Array.isArray(s.markLine.data)) {
          // Remove vertical day divider lines (m.xAxis) from the exported image
          s.markLine.data = s.markLine.data.filter((m: any) => m && m.xAxis === undefined)
        }
        if (!s.markLine.data || s.markLine.data.length === 0) {
          delete s.markLine
        } else {
          s.markLine.lineStyle = { color: '#64748B', type: 'solid', width: 1.4 }
          s.markLine.data.forEach((m: any) => {
            if (m.lineStyle?.color) m.lineStyle.color = adaptColorForWhiteBg(m.lineStyle.color)
          })
        }
      }
    })
  }

  // Remove interactive overlays
  delete opt.tooltip
  delete opt.dataZoom

  return { option: opt, renderWidth, renderHeight }
}

/**
 * Transforms the 10-subpanel Stacked East/West chart into the exact publication figure
 * matching the user's Matplotlib reference (clean stacked layout with height ratios [2,1,2,1,2,1,2,1,1,1],
 * original East/West colors, dashed baseline at 1.0, compact legends inside plot box, dashed gridlines).
 */
function buildStackedEastWestCleanOption(rawOption: any): { option: any; renderWidth: number; renderHeight: number } {
  const opt = JSON.parse(JSON.stringify(rawOption))
  opt.backgroundColor = '#FFFFFF'
  opt.animation = false

  const renderWidth = 1440
  const renderHeight = 2560

  const topMargin = 28
  const bottomMargin = 75
  const leftMargin = 145
  const rightMargin = 40
  const gap = 16

  // 10 panels with height weights: [2, 1, 2, 1, 2, 1, 2, 1, 1, 1]
  const hr = [2, 1, 2, 1, 2, 1, 2, 1, 1, 1]
  const sumHr = hr.reduce((a, b) => a + b, 0) // 14
  const totalGap = (hr.length - 1) * gap
  const usableHeight = renderHeight - topMargin - bottomMargin - totalGap
  const unitHeight = usableHeight / sumHr

  // Grids
  let currentTop = topMargin
  opt.grid = hr.map((weight) => {
    const h = weight * unitHeight
    const g = {
      show: true,
      borderColor: '#374151',
      borderWidth: 1.3,
      left: leftMargin,
      right: rightMargin,
      top: currentTop,
      height: h
    }
    currentTop += h + gap
    return g
  })

  const formatScientificGroupTitle = (rawText: string): string => {
    if (!rawText) return ''
    return rawText.replace(/GROUP\s+(\d+)\s*:\s*([^(]+)(\([^)]+\))/i, (_, num, desc, range) => {
      const cleanDesc = desc.trim().toLowerCase().replace(/\b\w/g, (c: string) => c.toUpperCase())
      const cleanRange = range.replace(/mev/gi, 'MeV')
      return `Group ${num}: ${cleanDesc} ${cleanRange}`
    })
  }

  // Preserve group title texts within each flux panel (on the left side) with clean scientific badge styling
  if (Array.isArray(rawOption.title)) {
    opt.title = rawOption.title.map((t: any, idx: number) => {
      const g = opt.grid[idx * 2]
      if (!g || !t?.text) return null
      const cleanTitle = formatScientificGroupTitle(t.text)
      return {
        show: true,
        text: cleanTitle,
        left: leftMargin + 10,
        top: g.top + 6,
        backgroundColor: 'rgba(255, 255, 255, 0.95)',
        borderColor: '#94A3B8',
        borderWidth: 1,
        borderRadius: 3,
        padding: [4, 10],
        textStyle: {
          fontSize: 18,
          fontWeight: 800,
          fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
          color: '#0F172A'
        }
      }
    }).filter(Boolean)
  }

  // Series line styling - PRESERVE ORIGINAL COLORS with enhanced publication thickness
  if (Array.isArray(opt.series)) {
    opt.series.forEach((s: any) => {
      s.clip = true
      if (!s.lineStyle) s.lineStyle = {}
      const isWest = s.name && s.name.includes('West')
      const isRatio = !s.name?.includes('East') && !s.name?.includes('West')

      if (isWest) {
        s.lineStyle.width = 1.8
        s.lineStyle.type = [6, 4]
      } else if (isRatio) {
        s.lineStyle.width = 1.8
        s.lineStyle.type = 'solid'
      } else {
        // East: solid line
        s.lineStyle.width = 2.0
        s.lineStyle.type = 'solid'
      }
      s.lineStyle.opacity = 1.0

      // In ratio panels, style red dashed baseline at 1.0
      if (s.markLine) {
        if (Array.isArray(s.markLine.data)) {
          s.markLine.data = s.markLine.data.filter((m: any) => m && m.xAxis === undefined)
        }
        if (!s.markLine.data || s.markLine.data.length === 0) {
          delete s.markLine
        } else {
          s.markLine.lineStyle = { color: '#DC2626', type: 'dashed', width: 1.4, opacity: 0.85 }
          s.markLine.symbol = 'none'
          s.markLine.data.forEach((m: any) => {
            if (m.label) m.label.show = false
            m.lineStyle = { color: '#DC2626', type: 'dashed', width: 1.4, opacity: 0.85 }
          })
        }
      }
    })
  }

  // X-Axes
  if (Array.isArray(opt.xAxis)) {
    opt.xAxis.forEach((x: any, idx: number) => {
      x.gridIndex = idx
      x.type = 'time'
      x.axisLine = { show: true, lineStyle: { color: '#374151', width: 1.3 } }
      x.axisTick = { show: true, lineStyle: { color: '#374151', width: 1.2 }, length: 5 }
      x.splitLine = {
        show: true,
        lineStyle: { color: '#E2E8F0', type: 'dashed', width: 1.0 }
      }
      if (idx === opt.xAxis.length - 1) {
        x.name = 'Universal Time'
        x.nameLocation = 'middle'
        x.nameGap = 38
        x.nameTextStyle = {
          color: '#0F172A',
          fontSize: 20,
          fontWeight: 800,
          fontFamily: "system-ui, -apple-system, sans-serif"
        }
        x.axisLabel = {
          show: true,
          color: '#0F172A',
          fontSize: 16.5,
          fontWeight: 700,
          fontFamily: "'Share Tech Mono', 'Inter', monospace, sans-serif",
          interval: 'auto',
          formatter: (val: number) => {
            const d = new Date(val)
            if (isNaN(d.getTime())) return ''
            const month = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
            const day = String(d.getUTCDate()).padStart(2, '0')
            const hour = String(d.getUTCHours()).padStart(2, '0')
            const min = String(d.getUTCMinutes()).padStart(2, '0')
            return `${month} ${day}\n${hour}:${min}`
          }
        }
      } else {
        delete x.name
        x.axisLabel = { show: false }
      }
    })
  }

  // Y-Axes
  if (Array.isArray(opt.yAxis)) {
    opt.yAxis.forEach((y: any, idx: number) => {
      y.gridIndex = idx
      y.axisLine = { show: true, lineStyle: { color: '#374151', width: 1.3 } }
      y.axisTick = { show: true, lineStyle: { color: '#374151', width: 1.2 }, length: 5 }
      y.splitLine = {
        show: true,
        lineStyle: { color: '#E2E8F0', type: 'dashed', width: 1.0 }
      }
      y.nameLocation = 'middle'
      y.nameGap = 78
      y.nameTextStyle = {
        color: '#0F172A',
        fontSize: 19,
        fontWeight: 800,
        fontFamily: "system-ui, -apple-system, 'Inter', sans-serif"
      }

      const isFlux = (idx % 2 === 0)
      const isIntegral = (idx === 8)

      if (isFlux) {
        y.name = isIntegral ? 'Proton Flux\n(Integral)' : 'Proton flux'
        y.type = 'log'
        y.axisLabel = {
          show: true,
          color: '#0F172A',
          fontSize: 16,
          fontWeight: 700,
          fontFamily: "'Share Tech Mono', monospace, sans-serif",
          formatter: formatPowerOf10
        }
      } else {
        const isLastRatio = (idx === 9)
        y.name = 'Je / Jw'
        y.type = 'log'
        y.min = isLastRatio ? 0.5 : 0.02
        y.max = isLastRatio ? 2.0 : 50.0
        y.axisLabel = {
          show: true,
          color: '#0F172A',
          fontSize: 16,
          fontWeight: 700,
          fontFamily: "'Share Tech Mono', monospace, sans-serif",
          formatter: (val: number) => {
            if (isLastRatio) {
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
    })
  }

  // Legends: 10 legends placed inside the upper-right corner of each panel
  const allSeries = Array.isArray(opt.series) ? opt.series : []
  const legendList: any[] = []

  opt.grid.forEach((g: any, idx: number) => {
    const isFlux = (idx % 2 === 0)
    const panelSeries = allSeries.filter((s: any) => s.yAxisIndex === idx || s.gridIndex === idx)
    const rawNames = Array.from(new Set(panelSeries.map((s: any) => s.name).filter(Boolean))) as string[]

    if (rawNames.length === 0) return

    let orderedLegendNames: string[] = []

    if (isFlux) {
      const east = rawNames.filter(n => n.includes('East'))
      const west = rawNames.filter(n => n.includes('West'))

      if (east.length > 1) {
        const mid = Math.ceil(east.length / 2)
        const leftEast = east.slice(0, mid)
        const rightEast = east.slice(mid)
        const leftWest = west.slice(0, mid)
        const rightWest = west.slice(mid)

        const maxL = Math.max(leftEast.length, rightEast.length)
        for (let i = 0; i < maxL; i++) {
          if (leftEast[i]) orderedLegendNames.push(leftEast[i])
          if (rightEast[i]) orderedLegendNames.push(rightEast[i])
          if (leftWest[i]) orderedLegendNames.push(leftWest[i])
          if (rightWest[i]) orderedLegendNames.push(rightWest[i])
        }
      } else {
        orderedLegendNames = [...east, ...west]
      }
    } else {
      orderedLegendNames = rawNames
    }

    const isMultiCol = isFlux && orderedLegendNames.length > 2
    legendList.push({
      show: true,
      data: orderedLegendNames,
      right: rightMargin + 10,
      top: g.top + 6,
      orient: 'horizontal',
      width: isMultiCol ? (orderedLegendNames.length >= 8 ? 530 : 420) : undefined,
      backgroundColor: 'rgba(255, 255, 255, 0.95)',
      borderColor: '#94A3B8',
      borderWidth: 1.1,
      borderRadius: 3,
      padding: [4, 8],
      itemGap: 12,
      itemWidth: 22,
      itemHeight: 6,
      textStyle: {
        color: '#0F172A',
        fontSize: 14.5,
        fontWeight: 600,
        fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
      }
    })
  })

  opt.legend = legendList
  delete opt.tooltip
  delete opt.dataZoom

  return { option: opt, renderWidth, renderHeight }
}

/**
 * Export ECharts instance as High-Resolution PNG with Clean White NOAA / SWPC scientific style.
 * Includes dedicated Metadata Header Banner (station, title, subtitle) and Footer (timestamp, period, branding).
 */
export async function exportChartWithHeader(
  echartsInstance: any,
  metadata: ExportMetadata,
  isLight: boolean,
  filename: string
): Promise<void> {
  if (!echartsInstance) return

  const rawOption = echartsInstance.getOption()
  const isStackedEastWest = (
    (Array.isArray(rawOption.grid) && rawOption.grid.length === 10) ||
    (metadata?.viewTitle && /stacked|east.*west/i.test(metadata.viewTitle))
  )

  // 1. Convert active options to clean publication theme
  const { option: cleanOption, renderWidth, renderHeight } = isStackedEastWest
    ? buildStackedEastWestCleanOption(rawOption)
    : buildCleanWhiteOption(rawOption)

  // 2. Render chart on an offscreen DOM container
  const offscreenDiv = document.createElement('div')
  offscreenDiv.style.width = `${renderWidth}px`
  offscreenDiv.style.height = `${renderHeight}px`
  offscreenDiv.style.position = 'fixed'
  offscreenDiv.style.left = '-99999px'
  offscreenDiv.style.top = '-99999px'
  offscreenDiv.style.zIndex = '-99999'
  document.body.appendChild(offscreenDiv)

  const tempChart = echarts.init(offscreenDiv, null, {
    renderer: 'canvas',
    devicePixelRatio: 2
  })

  tempChart.setOption(cleanOption, true)

  const chartDataUrl = tempChart.getDataURL({
    type: 'png',
    pixelRatio: 2,
    backgroundColor: '#FFFFFF'
  })

  // Dispose offscreen chart
  tempChart.dispose()
  document.body.removeChild(offscreenDiv)

  // 3. Compose final image with Top Header Banner and Bottom Footer
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const headerHeight = 105 // Dedicated space for Title & Subtitle completely outside the chart
        const footerHeight = 52  // Dedicated space for Timestamp, Period & Branding
        const totalLogicalHeight = renderHeight + headerHeight + footerHeight

        const canvas = document.createElement('canvas')
        const scale = 2 // 2x Retina DPI
        canvas.width = renderWidth * scale
        canvas.height = totalLogicalHeight * scale

        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('Canvas 2D context not available'))
          return
        }

        // Scale by 2 for Retina clarity
        ctx.scale(scale, scale)

        // Fill background pure white
        ctx.fillStyle = '#FFFFFF'
        ctx.fillRect(0, 0, renderWidth, totalLogicalHeight)

        // ==========================================
        // A. TOP HEADER BANNER (OUTSIDE CHART)
        // ==========================================
        ctx.textBaseline = 'top'
        ctx.textAlign = 'center'

        const meta = metadata || ({} as ExportMetadata)
        let mainTitle = meta.viewTitle || meta.station || 'SPACE WEATHER CHART'
        if (meta.station && meta.viewTitle) {
          const sNorm = meta.station.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()
          const vNorm = meta.viewTitle.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()
          if (vNorm.includes(sNorm) || sNorm.includes(vNorm)) {
            mainTitle = meta.viewTitle.length >= meta.station.length ? meta.viewTitle : meta.station
          } else {
            mainTitle = `${meta.station} — ${meta.viewTitle}`
          }
        }

        const maxTextWidth = renderWidth - 100 // 50px safe margin on left and right

        // Auto-fitting helper that dynamically scales down font size to prevent any banner overflow
        const drawFittedText = (
          text: string,
          y: number,
          maxFontSize: number,
          minFontSize: number,
          fontFamily: string,
          fontWeight: string = 'bold'
        ) => {
          let size = maxFontSize
          ctx.font = `${fontWeight} ${size}px ${fontFamily}`
          while (size > minFontSize && ctx.measureText(text).width > maxTextWidth) {
            size -= 0.5
            ctx.font = `${fontWeight} ${size}px ${fontFamily}`
          }
          ctx.fillText(text, renderWidth / 2, y)
        }

        ctx.fillStyle = '#0F172A'
        drawFittedText(
          mainTitle.toUpperCase(),
          26,
          28,
          18,
          '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
          'bold'
        )

        ctx.fillStyle = '#475569'
        const subtitle = meta.description || 'Space Weather Observation Telemetry Data'
        drawFittedText(
          subtitle,
          64,
          16.5,
          12,
          '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          '500'
        )

        ctx.fillStyle = '#94A3B8'
        ctx.fillRect(40, headerHeight - 2, renderWidth - 80, 2)

        // ==========================================
        // B. DRAW MAIN CHART
        // ==========================================
        ctx.drawImage(img, 0, headerHeight, renderWidth, renderHeight)

        // ==========================================
        // C. BOTTOM FOOTER (NOAA SWPC STYLE)
        // ==========================================
        const footerY = headerHeight + renderHeight
        ctx.fillStyle = '#94A3B8'
        ctx.fillRect(40, footerY, renderWidth - 80, 2)

        ctx.textBaseline = 'middle'
        const textCenterY = footerY + footerHeight / 2
        const nowUTC = new Date().toISOString().replace('T', ' ').substring(0, 16) + ' UTC'

        ctx.fillStyle = '#0F172A'
        ctx.font = 'bold 16px "Share Tech Mono", monospace, sans-serif'
        ctx.textAlign = 'left'
        ctx.fillText(`Updated ${nowUTC}`, 40, textCenterY)

        if (meta.timeRangeText) {
          ctx.fillStyle = '#475569'
          ctx.font = '600 16px "Inter", system-ui, -apple-system, sans-serif'
          ctx.textAlign = 'center'
          ctx.fillText(`Observation Period: ${meta.timeRangeText}`, renderWidth / 2, textCenterY)
        }

        ctx.fillStyle = '#0284C7'
        ctx.font = 'bold 16px "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
        ctx.textAlign = 'right'
        ctx.fillText('SPACE WEATHER OBSERVATORY', renderWidth - 40, textCenterY)

        // Convert canvas to Blob and download
        canvas.toBlob(blob => {
          if (blob) {
            downloadBlob(blob, filename.endsWith('.png') ? filename : `${filename}.png`)
            resolve()
          } else {
            reject(new Error('Failed to create image blob'))
          }
        }, 'image/png')
      } catch (err) {
        reject(err)
      }
    }
    img.onerror = e => reject(e)
    img.src = chartDataUrl
  })
}


