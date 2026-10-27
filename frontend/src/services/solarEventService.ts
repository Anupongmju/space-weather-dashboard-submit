import API_BASE from '../config'
import { safeJson } from '../utils/safeFetch'
import localEventData from '../data/jan2026_event_study.json'

export interface LascoFrame {
  timestamp: string
  date_str: string
  c2_url: string
  c3_url: string
  phase: string
  sdo_url?: string
  sdo_remote_url?: string
  sdo171_url?: string
  sdo171_remote_url?: string
}

export interface XrayPoint {
  time: string
  xrs_long: number
  xrs_short: number
}

export interface ProtonPoint {
  time: string
  p1: number | null
  p5: number | null
  p10: number | null
  p30: number | null
  p50: number | null
  p60: number | null
  p100: number | null
  p500: number | null
}

export interface SolarWindPoint {
  time: string
  density: number
  speed: number
  temperature: number
}

export interface MagPoint {
  time: string
  bx: number
  by: number
  bz: number
  bt: number
}

export interface NeutronMonitorPoint {
  time: string
  station: string
  rate: number
  relative_percent: number
}

export interface EventMeta {
  id: string
  title: string
  title_th: string
  start_time: string
  end_time: string
  peak_time: string
  peak_proton_p10: number
  flare_class: string
  forbush_decrease_depth: string
  cme_type: string
  time_range?: string
  cadence?: string
  frame_count?: number
}

export interface Jan2026EventData {
  event_meta: EventMeta
  frames: LascoFrame[]
  xray: XrayPoint[]
  proton: ProtonPoint[]
  solar_wind: SolarWindPoint[]
  mag: MagPoint[]
  neutron_monitor: NeutronMonitorPoint[]
}

export type SolarEventData = Jan2026EventData

export async function fetchJan2026Event(): Promise<Jan2026EventData> {
  try {
    const res = await fetch(`${API_BASE}/events/jan-2026`)
    if (res.ok) {
      const data = await res.json()
      if (data && data.frames && data.frames.length > 0) {
        return data as Jan2026EventData
      }
    }
  } catch (err) {
    console.warn('[eventService] Remote fetch failed, using local bundled dataset:', err)
  }
  return localEventData as unknown as Jan2026EventData
}

export async function fetchRealtimeSolarEvent(days: number = 1): Promise<SolarEventData> {
  try {
    const res = await fetch(`${API_BASE}/events/realtime?days=${days}`)
    if (res.ok) {
      const data = await res.json()
      if (data && data.frames && data.frames.length > 0) {
        return data as SolarEventData
      }
    }
  } catch (err) {
    console.warn('[eventService] Realtime remote fetch failed:', err)
  }
  // If realtime fetch fails completely, fall back to bundled event data
  return localEventData as unknown as SolarEventData
}

