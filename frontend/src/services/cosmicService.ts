import API_BASE from '../config'
const BASE = `${API_BASE}/cosmic`

export interface Station {
  id: string;
  label: string;
  country: string;
}

export const STATIONS: Station[] = [
  { id: 'PSNM',  label: 'Doi Inthanon', country: 'Thailand' },
  { id: 'OULU',  label: 'Oulu',         country: 'Finland' },
  { id: 'SOPO',  label: 'South Pole',   country: 'Antarctica (USA)' },
  { id: 'AATB',  label: 'Alma-Ata',     country: 'Kazakhstan' },
  { id: 'APTY',  label: 'Apatity',      country: 'Russia' },
  { id: 'ATHN',  label: 'Athens',       country: 'Greece' },
  { id: 'BKSN',  label: 'Baksan',       country: 'Russia' },
  { id: 'BRBG',  label: 'Barentsburg',  country: 'Norway' },
  { id: 'CALG',  label: 'Calgary',      country: 'Canada' },
  { id: 'CALM',  label: 'Castilla-La Mancha', country: 'Spain' },
  { id: 'CAPS',  label: 'Cape Schmidt', country: 'Russia' },
  { id: 'CHAC',  label: 'Chacaltaya',   country: 'Bolivia' },
  { id: 'DRBS',  label: 'Dourbes',      country: 'Belgium' },
  { id: 'EREV',  label: 'Erevan',       country: 'Armenia' },
  { id: 'FSMT',  label: 'Fort Smith',   country: 'Canada' },
  { id: 'HERM',  label: 'Hermanus',     country: 'South Africa' },
  { id: 'HLKL',  label: 'Haleakala',    country: 'USA (Hawaii)' },
  { id: 'INVK',  label: 'Inuvik',       country: 'Canada' },
  { id: 'IRKT',  label: 'Irkutsk',      country: 'Russia' },
  { id: 'JBGO',  label: 'Jang Bogo',    country: 'South Korea' },
  { id: 'JUAN',  label: 'Juan Carlos I',country: 'Spain' },
  { id: 'JUNG',  label: 'Jungfraujoch', country: 'Switzerland' },
  { id: 'JUNG1', label: 'Jungfraujoch 1', country: 'Switzerland' },
  { id: 'KERG',  label: 'Kerguelen',    country: 'Antarctica (France)' },
  { id: 'KGN2',  label: 'King George',  country: 'Chile' },
  { id: 'KIEL2', label: 'Kiel',         country: 'Germany' },
  { id: 'KIEV',  label: 'Kiev',         country: 'Ukraine' },
  { id: 'LDVL',  label: 'Leadville',    country: 'USA' },
  { id: 'LMKS',  label: 'Lomnicky Stit',country: 'Slovakia' },
  { id: 'MGDN',  label: 'Magadan',      country: 'Russia' },
  { id: 'MOSC',  label: 'Moscow',       country: 'Russia' },
  { id: 'MTHM',  label: 'Mt Hermon',    country: 'Israel' },
  { id: 'MWSN',  label: 'Mawson',       country: 'Antarctica (Australia)' },
  { id: 'MXCO',  label: 'Mexico City',  country: 'Mexico' },
  { id: 'NAIN',  label: 'Nain',         country: 'Canada' },
  { id: 'NEWK',  label: 'Newark',       country: 'USA' },
  { id: 'NRLK',  label: 'Norilsk',      country: 'Russia' },
  { id: 'NVBK',  label: 'Novosibirsk',  country: 'Russia' },
  { id: 'POTC',  label: 'Potchefstroom',country: 'South Africa' },
  { id: 'PWNK',  label: 'Peawanuck',    country: 'Canada' },
  { id: 'ROME',  label: 'Rome',         country: 'Italy' },
  { id: 'SNAE',  label: 'SANAE IV',     country: 'South Africa' },
  { id: 'TBLS',  label: 'Tbilisi',      country: 'Georgia' },
  { id: 'TERA',  label: 'Terre Adelie', country: 'Antarctica (France)' },
  { id: 'THUL',  label: 'Thule',        country: 'Greenland' },
  { id: 'TIBT',  label: 'Tibet',        country: 'China' },
  { id: 'TSMB',  label: 'Tsumeb',       country: 'Namibia' },
  { id: 'TURK',  label: 'Turku',        country: 'Finland' },
  { id: 'TXBY',  label: 'Tixie Bay',    country: 'Russia' },
  { id: 'YKTK',  label: 'Yakutsk',      country: 'Russia' }
]

// ── Fetch & Save ──
export const fetchAndSaveNeutron = (station = 'OULU', hours = 24): Promise<any> =>
  fetch(`${BASE}/fetch/${station}?hours=${hours}`, { method: 'POST' }).then(r => r.json())

export const fetchAllCosmic = (): Promise<any> =>
  fetch(`${BASE}/fetch`, { method: 'POST' }).then(r => r.json())

export const normalizeNeutronTimeTag = (timeTag: string): string => {
  if (!timeTag) return timeTag
  if (timeTag.endsWith('Z')) return timeTag
  const t = timeTag.includes('T') ? timeTag : timeTag.replace(' ', 'T')
  return t.endsWith('Z') ? t : `${t}Z`
}

// ── Load from SQLite / PostgreSQL ──
export const loadNeutron = async (station = 'OULU', limit = 1440, startDate?: string, endDate?: string): Promise<any[]> => {
  const url = (startDate && endDate)
    ? `${BASE}/neutron?station=${encodeURIComponent(station)}&start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}`
    : `${BASE}/neutron?station=${encodeURIComponent(station)}&limit=${limit}`
  const r = await fetch(url)
  if (!r.ok) {
    const text = await r.text().catch(() => '')
    throw new Error(`HTTP ${r.status}: ${text || r.statusText}`)
  }
  const data = await r.json()
  if (!Array.isArray(data)) return []
  return data.map((d: any) => {
    if (d && d.time_tag) {
      return { ...d, time_tag: normalizeNeutronTimeTag(d.time_tag) }
    }
    return d
  })
}


export const loadNeutronWithFallback = async (
  stations = ['OULU', 'SOPO', 'JUNG1', 'THUL', 'MOSC', 'KIEL2'],
  limit = 1440
): Promise<{ station: string; data: any[] }> => {
  for (const st of stations) {
    try {
      const data = await loadNeutron(st, limit)
      const validData = data.filter((d: any) => d && d.count_rate > 0)
      if (validData.length > 0) {
        return { station: st, data: validData }
      }
    } catch (e) {
      console.warn(`Failed to load neutron data for station ${st}:`, e)
    }
  }
  return { station: stations[0], data: [] }
}

export interface GLE77TimelinePayload {
  window: number;
  stations: string[];
  timestamps: string[];
  data: number[][];
  stats: {
    totalFrames: number;
    startTime: string;
    endTime: string;
    peakTime: string;
    peakStation: string;
    peakValue: number;
    peakFrame: number;
  };
}

export const loadGLE77Timeline = async (window: 10 | 20 | 30 = 10): Promise<GLE77TimelinePayload> => {
  // First attempt backend API
  try {
    const res = await fetch(`${BASE}/gle77/timeline?window=${window}`)
    if (res.ok) {
      return await res.json()
    }
  } catch (err) {
    console.warn(`[cosmicService] Backend timeline fetch failed, falling back to static json:`, err)
  }

  // Fallback to precomputed static file
  const fallbackRes = await fetch(`/data/gle77_${window}m.json`)
  if (!fallbackRes.ok) {
    throw new Error(`Failed to load GLE77 timeline for window ${window}m`)
  }
  return fallbackRes.json()
}

export const loadForbushTimeline = async (): Promise<GLE77TimelinePayload> => {
  const fallbackRes = await fetch(`/data/forbush_timeline.json`)
  if (!fallbackRes.ok) {
    throw new Error(`Failed to load Forbush timeline`)
  }
  return fallbackRes.json()
}

export interface MonthlyNeutronRecord {
  ym: string;
  count_rate: number;
}

export const loadMonthlyNeutron = async (station: string = 'THUL'): Promise<MonthlyNeutronRecord[]> => {
  const res = await fetch(`${BASE}/monthly?station=${encodeURIComponent(station)}`)
  if (!res.ok) {
    throw new Error(`Failed to load monthly neutron data: ${res.statusText}`)
  }
  return res.json()
}

