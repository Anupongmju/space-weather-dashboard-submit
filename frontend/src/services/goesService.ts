import API_BASE from '../config'
import { safeJson } from '../utils/safeFetch'
const BASE = `${API_BASE}/goes`

// ── Fetch & Save ──
export const fetchAndSaveXray     = (): Promise<any> => fetch(`${BASE}/fetch/xray`, { method: 'POST' }).then(safeJson)
export const fetchAndSaveProton   = (): Promise<any> => fetch(`${BASE}/fetch/proton`, { method: 'POST' }).then(safeJson)
export const fetchAndSaveElectron = (): Promise<any> => fetch(`${BASE}/fetch/electron`, { method: 'POST' }).then(safeJson)
export const fetchAndSaveGosMag   = (): Promise<any> => fetch(`${BASE}/fetch/mag`, { method: 'POST' }).then(safeJson)
export const fetchAndSaveGoesMag  = fetchAndSaveGosMag
export const fetchAndSaveGoesWind = (): Promise<any> => fetch(`${BASE}/fetch/wind`, { method: 'POST' }).then(safeJson)

export const fetchAllGOES = (): Promise<any> => fetch(`${BASE}/fetch`, { method: 'POST' }).then(safeJson)

// ── Load from SQLite ──
export const loadXray = (limit = 1440, startDate?: string, endDate?: string): Promise<any[]> => {
  const url = (startDate && endDate)
    ? `${BASE}/xray?start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}`
    : `${BASE}/xray?limit=${limit}`
  return fetch(url).then(safeJson)
}

export const loadProton = (
  limit = 1440,
  startDate?: string,
  endDate?: string,
  fluxType?: string,
  telescope?: string
): Promise<any[]> => {
  const params = new URLSearchParams()
  if (startDate && endDate) {
    params.set('start_date', startDate)
    params.set('end_date', endDate)
  } else {
    params.set('limit', String(limit))
  }
  if (fluxType) params.set('flux_type', fluxType)
  if (telescope) params.set('telescope', telescope)

  return fetch(`${BASE}/proton?${params.toString()}`).then(safeJson)
}

export const loadElectron = (limit = 1440, startDate?: string, endDate?: string): Promise<any[]> => {
  const url = (startDate && endDate)
    ? `${BASE}/electron?start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}`
    : `${BASE}/electron?limit=${limit}`
  return fetch(url).then(safeJson)
}

export const loadGoesMag = (limit = 1440, startDate?: string, endDate?: string): Promise<any[]> => {
  const url = (startDate && endDate)
    ? `${BASE}/mag?start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}`
    : `${BASE}/mag?limit=${limit}`
  return fetch(url).then(safeJson)
}

export const loadGoesWind = (limit = 1440, startDate?: string, endDate?: string): Promise<any[]> => {
  const url = (startDate && endDate)
    ? `${BASE}/wind?start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}`
    : `${BASE}/wind?limit=${limit}`
  return fetch(url).then(safeJson)
}

export const loadSuviLoop = (wavelength: string, limit = 40): Promise<{ urls: string[]; error?: string }> =>
  fetch(`${BASE}/suvi-loop/${wavelength}?limit=${limit}`).then(r => safeJson(r, { urls: [] }))

export const loadLascoLoop = (coronagraph: string, limit = 40): Promise<{ urls: string[]; error?: string }> =>
  fetch(`${BASE}/lasco-loop/${coronagraph}?limit=${limit}`).then(r => safeJson(r, { urls: [] }))

