import React, { useEffect, useState, useRef, useCallback } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, RotateCcw, ChevronDown } from 'lucide-react'
import MoonOrbitBackground from '../../components/moon/MoonOrbitBackground'
import MoonChartSection from '../../components/moon/MoonChartSection'
import {
  loadMoonEventPositions,
  loadMoonEventDetail,
  MoonEventPosition,
  PRESET_EVENT_DATES,
  computeMoonPositionClient,
} from '../../services/moonService'
import { useTheme } from '../../context/ThemeContext'

export default function MoonDashboard() {
  const { theme } = useTheme()
  const isLight = theme === 'light'
  const { i18n } = useTranslation()
  const isThai = i18n.language.startsWith('th')

  const navigate = useNavigate()
  const location = useLocation()
  const orbitRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<HTMLDivElement>(null)

  const [events, setEvents] = useState<MoonEventPosition[]>(() =>
    PRESET_EVENT_DATES.map((dateStr, idx) => computeMoonPositionClient(dateStr, idx + 1))
  )
  const [selectedEvent, setSelectedEvent] = useState<MoonEventPosition | null>(null)
  const [hoveredEvent, setHoveredEvent]   = useState<MoonEventPosition | null>(null)
  const [replayIntroTrigger, setReplayIntroTrigger] = useState(0)

  // Responsive portrait detection & optional manual split toggle for screenshotting
  const [isPortrait, setIsPortrait] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  )
  const [forceSplitView, setForceSplitView] = useState(false)
  const isSplitLayout = isPortrait || forceSplitView

  useEffect(() => {
    const handleResize = () => {
      setIsPortrait(window.innerHeight > window.innerWidth)
    }
    window.addEventListener('resize', handleResize)
    window.addEventListener('orientationchange', handleResize)
    return () => {
      window.removeEventListener('resize', handleResize)
      window.removeEventListener('orientationchange', handleResize)
    }
  }, [])

  useEffect(() => {
    loadMoonEventPositions()
      .then(data => { if (data?.length) setEvents(data) })
      .catch(err => console.warn('Backend fallback active:', err))
  }, [])

  const handleSelectEvent = useCallback((evt: MoonEventPosition) => {
    if (!evt?.id) { setSelectedEvent(null); return }
    setSelectedEvent(prev => prev?.id === evt.id ? null : evt)

    // If event has lightweight/sampled series, fetch the full 13-channel dataset on demand
    if (evt && (!evt.goes_proton?.series || evt.goes_proton.series.length < 500)) {
      loadMoonEventDetail(evt.id).then(fullEvt => {
        if (fullEvt) {
          setSelectedEvent(prev => (prev?.id === evt.id ? fullEvt : prev))
          setEvents(prev => prev.map(e => (e.id === evt.id ? fullEvt : e)))
        }
      })
    }
  }, [])


  const scrollToCharts = useCallback(() => chartRef.current?.scrollIntoView({ behavior: 'smooth' }), [])
  const scrollToOrbit  = useCallback(() => orbitRef.current?.scrollIntoView({ behavior: 'smooth' }), [])

  const activeDisplayId = hoveredEvent?.id ?? selectedEvent?.id
  const activeDisplay = activeDisplayId ? events.find(e => e.id === activeDisplayId) || null : null

  const formatDose = (val: number | null | undefined) => {
    if (val === null || val === undefined || isNaN(val)) return 'N/A'
    if (val >= 1) return val.toFixed(3)
    if (val < 0.0001) return val.toExponential(2)
    return val.toFixed(4)
  }

  return (
    <div style={{ width: '100vw', overflowY: 'auto', overflowX: 'hidden', background: isLight ? '#F1F5F9' : '#000' }}>
      <style>{`
        @keyframes moonFadeInHeader {
          from { opacity: 0; transform: translateY(-14px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes chevronBounce {
          0%,100% { transform: translateX(-50%) translateY(0); }
          50%      { transform: translateX(-50%) translateY(7px); }
        }
        .moon-anim-header { animation: moonFadeInHeader 0.7s cubic-bezier(0.16,1,0.3,1) 0.1s both; }
        .chevron-bounce { animation: chevronBounce 2.4s ease-in-out infinite; }
        .chevron-bounce:hover { animation-play-state: paused; }
      `}</style>

      {/* ═══════════════════════ SECTION 1 — ORBIT VIEW ═══════════════════════ */}
      <div
        ref={orbitRef}
        style={{
          position: 'relative',
          width: '100vw',
          height: isSplitLayout ? '50vh' : '100vh',
          minHeight: isSplitLayout ? 420 : '100vh',
          overflow: 'hidden',
          transition: 'height 0.25s ease',
        }}
      >

        {/* Orbit 3-D canvas (absolute-fills parent) */}
        <MoonOrbitBackground
          events={events}
          selectedEvent={selectedEvent}
          hoveredEvent={hoveredEvent}
          onSelectEvent={handleSelectEvent}
          onHoverEvent={setHoveredEvent}
          initialPosition={(location.state as any)?.startPos || 'dashboard'}
          replayIntroTrigger={replayIntroTrigger}
          isPortrait={isSplitLayout}
        />

        {/* ── TOP HEADER OVERLAY ── */}
        <div className="moon-anim-header" style={{
          position: 'relative', zIndex: 10, pointerEvents: 'none',
          display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
          padding: isSplitLayout ? '10px 16px' : '24px 36px', flexWrap: 'wrap', gap: 10,
        }}>
          {/* LEFT */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, pointerEvents: 'auto', flexWrap: 'wrap' }}>
            <button
              onClick={() => navigate('/')}
              style={{
                background: 'rgba(5,10,24,0.75)',
                backdropFilter: 'blur(10px)',
                border: '1px solid rgba(255,255,255,0.2)',
                color: '#CBD5E1',
                padding: isSplitLayout ? '6px 12px' : '8px 14px', borderRadius: 3, cursor: 'pointer',
                fontFamily: 'var(--font-mono)', fontSize: 13,
                display: 'inline-flex', alignItems: 'center', gap: 6, transition: 'all 0.2s',
              }}
              onMouseEnter={e => {
                e.currentTarget.style.color = '#FFF'
                e.currentTarget.style.borderColor = 'rgba(56,189,248,0.8)'
                e.currentTarget.style.background = 'rgba(56,189,248,0.2)'
              }}
              onMouseLeave={e => {
                e.currentTarget.style.color = '#CBD5E1'
                e.currentTarget.style.borderColor = 'rgba(255,255,255,0.2)'
                e.currentTarget.style.background = 'rgba(5,10,24,0.75)'
              }}
            >
              <ArrowLeft size={14} /><span>{isThai ? 'หน้าหลัก' : 'HOME'}</span>
            </button>

            <button
              onClick={() => setReplayIntroTrigger(p => p + 1)}
              title={isThai ? 'เล่นซ้ำแอนิเมชันวงโคจร' : 'Replay 1-Round Orbit Sweep'}
              style={{
                background: 'rgba(5,10,24,0.75)',
                backdropFilter: 'blur(10px)',
                border: '1px solid rgba(251,191,36,0.5)',
                color: '#FDE68A',
                padding: isSplitLayout ? '6px 12px' : '8px 12px', borderRadius: 3, cursor: 'pointer',
                fontFamily: 'var(--font-mono)', fontSize: 13, fontWeight: 700,
                display: 'inline-flex', alignItems: 'center', gap: 6, transition: 'all 0.2s',
              }}
              onMouseEnter={e => {
                e.currentTarget.style.borderColor = '#FFF'
                e.currentTarget.style.background = 'rgba(251,191,36,0.25)'
              }}
              onMouseLeave={e => {
                e.currentTarget.style.borderColor = 'rgba(251,191,36,0.5)'
                e.currentTarget.style.background = 'rgba(5,10,24,0.75)'
              }}
            >
              <RotateCcw size={13} /><span>{isThai ? 'เล่นซ้ำ' : 'REPLAY'}</span>
            </button>

            {/* Split View Toggle for Screenshots */}
            <button
              onClick={() => setForceSplitView(p => !p)}
              title={isThai ? 'สลับโหมดแบ่งหน้าจอเพื่อดูทั้งวงโคจรและกราฟ' : 'Toggle Vertical Split Mode (view Moon Orbit & Charts together)'}
              style={{
                background: isSplitLayout ? 'rgba(56,189,248,0.22)' : 'rgba(5,10,24,0.75)',
                backdropFilter: 'blur(10px)',
                border: `1px solid ${isSplitLayout ? '#38BDF8' : 'rgba(255,255,255,0.2)'}`,
                color: isSplitLayout ? '#38BDF8' : '#CBD5E1',
                padding: isSplitLayout ? '6px 12px' : '8px 12px', borderRadius: 3, cursor: 'pointer',
                fontFamily: 'var(--font-mono)', fontSize: 13, fontWeight: 700,
                display: 'inline-flex', alignItems: 'center', gap: 6, transition: 'all 0.2s',
              }}
              onMouseEnter={e => {
                e.currentTarget.style.borderColor = '#38BDF8'
                e.currentTarget.style.background = 'rgba(56,189,248,0.3)'
              }}
              onMouseLeave={e => {
                e.currentTarget.style.borderColor = isSplitLayout ? '#38BDF8' : 'rgba(255,255,255,0.2)'
                e.currentTarget.style.background = isSplitLayout ? 'rgba(56,189,248,0.22)' : 'rgba(5,10,24,0.75)'
              }}
            >
              <span>{isSplitLayout ? (isThai ? '📱 โหมดแยก: เปิด' : '📱 SPLIT: ON') : (isThai ? '📱 แยกหน้าจอ' : '📱 SPLIT VIEW')}</span>
            </button>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#FBBF24', boxShadow: '0 0 12px #FBBF24' }} />
                <span style={{ fontSize: isSplitLayout ? 11 : 13, letterSpacing: isSplitLayout ? 1.5 : 3, color: '#FDE68A', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                  {isThai ? 'การวัดรังสีดวงจันทร์ CRaTER · วิถีวงโคจร' : 'CRaTER LUNAR DOSIMETRY · ORBIT TRAJECTORY'}
                </span>
              </div>
              <h1 style={{
                fontSize: isSplitLayout ? 'clamp(16px, 2.2vw, 22px)' : 'clamp(20px,2.2vw,28px)',
                fontWeight: 800,
                letterSpacing: '-0.02em',
                color: '#FFFFFF',
                margin: 0,
                fontFamily: 'var(--font-sans)',
                textShadow: '0 2px 10px rgba(0,0,0,0.8)'
              }}>
                {isThai ? (
                  <>วงโคจรดวงจันทร์ <span style={{ color: '#FBBF24' }}>& ปริมาณรังสี CRaTER</span></>
                ) : (
                  <>MOON ORBIT <span style={{ color: '#FBBF24' }}>& CRaTER DOSERATES</span></>
                )}
              </h1>
            </div>
          </div>

          {/* RIGHT — status badges */}
          {activeDisplay ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: isSplitLayout ? 'flex-start' : 'flex-end', gap: 4, pointerEvents: 'auto' }}>
              <div style={{
                background: 'rgba(5,10,24,0.88)',
                backdropFilter: 'blur(10px)',
                border: '1px solid rgba(251,191,36,0.5)',
                padding: '4px 12px', borderRadius: 3, fontFamily: 'var(--font-mono)', fontSize: isSplitLayout ? 12 : 14,
                boxShadow: '0 4px 15px rgba(0,0,0,0.5)'
              }}>
                <span style={{ color: '#94A3B8' }}>{hoveredEvent ? (isThai ? 'ชี้เมาส์: ' : 'HOVER: ') : (isThai ? 'เลือกแล้ว: ' : 'SELECTED: ')}</span>
                <strong style={{ color: '#FBBF24' }}>#{activeDisplay.id} ({activeDisplay.date})</strong>
                <span style={{ color: '#64748B' }}> · </span>
                <span style={{ color: '#38BDF8' }}>{activeDisplay.phase_name} ({activeDisplay.illumination_pct}%)</span>
                {!isSplitLayout && (
                  <>
                    <span style={{ color: '#64748B' }}> · </span>
                    <span style={{ color: '#CBD5E1' }}>{activeDisplay.distance_km?.toLocaleString()} km</span>
                  </>
                )}
              </div>
              <div style={{
                background: 'rgba(5,10,24,0.88)',
                backdropFilter: 'blur(10px)',
                border: '1px solid rgba(244,114,182,0.5)',
                padding: '4px 12px', borderRadius: 3, fontFamily: 'var(--font-mono)', fontSize: isSplitLayout ? 12 : 14,
                boxShadow: '0 4px 15px rgba(0,0,0,0.5)'
              }}>
                <span style={{ color: '#94A3B8' }}>{isThai ? 'ปริมาณรังสี CRaTER: ' : 'CRaTER DOSE: '}</span>
                {activeDisplay.doserate?.status === 'VALID' && activeDisplay.doserate?.d56 !== null ? (
                  <>
                    {!isSplitLayout && (
                      <>
                        <span style={{ color: '#4ADE80' }}>D12={formatDose(activeDisplay.doserate?.d12)}</span>
                        <span style={{ color: '#64748B' }}> · </span>
                        <span style={{ color: '#38BDF8' }}>D34={formatDose(activeDisplay.doserate?.d34)}</span>
                        <span style={{ color: '#64748B' }}> · </span>
                      </>
                    )}
                    <strong style={{ color: '#F472B6' }}>D56={formatDose(activeDisplay.doserate?.d56)} cGy/yr</strong>
                  </>
                ) : <span style={{ color: '#EF4444' }}>{isThai ? 'ข้อมูลขาดหาย' : 'DATA GAP'}</span>}
              </div>
            </div>
          ) : !isSplitLayout ? (
            <div style={{ display:'flex', flexDirection:'column', alignItems:'flex-end', gap:6, pointerEvents:'auto' }}>
              <div style={{
                background: 'rgba(5,10,24,0.85)',
                backdropFilter: 'blur(10px)',
                border: '1px solid rgba(251,191,36,0.5)',
                padding: '5px 14px', borderRadius: 3, fontFamily: 'var(--font-mono)', fontSize: 14,
                color: '#FBBF24',
                boxShadow: '0 4px 15px rgba(0,0,0,0.4)',
                fontWeight: 700
              }}>
                {isThai ? '💡 สำรวจตำแหน่งดวงจันทร์ (26 เหตุการณ์)' : '💡 LUNAR POSITION EXPLORER (26 DATES)'}
              </div>
              <div style={{
                background: 'rgba(5,10,24,0.85)',
                backdropFilter: 'blur(10px)',
                border: '1px solid rgba(255,255,255,0.15)',
                padding: '5px 14px', borderRadius: 3, fontFamily: 'var(--font-mono)', fontSize: 14,
                color: '#E2E8F0',
                boxShadow: '0 4px 15px rgba(0,0,0,0.4)'
              }}>
                <span style={{ color: '#94A3B8' }}>{isThai ? 'ชี้เมาส์: ' : 'HOVER: '}</span>
                <span>{isThai ? 'ชี้เมาส์ที่จุดตำแหน่งใดก็ได้เพื่อดูกราฟ CRaTER & GOES' : 'Hover any of the 26 positions to view CRaTER & GOES graphs'}</span>
              </div>
              <div style={{
                background: 'rgba(5,10,24,0.85)',
                backdropFilter: 'blur(10px)',
                border: '1px solid rgba(255,255,255,0.12)',
                padding: '5px 14px', borderRadius: 3, fontFamily: 'var(--font-mono)', fontSize: 10.5,
                color: '#94A3B8',
                boxShadow: '0 4px 15px rgba(0,0,0,0.4)'
              }}>
                <span style={{ color: '#38BDF8' }}>{isThai ? 'เลื่อนลง: ' : 'SCROLL: '}</span>
                <span>{isThai ? 'เลื่อนลงเพื่อดูกราฟสเปกตรัมรังสี 24 ชม. เต็ม' : 'Scroll down for full 24H radiation spectrum charts'}</span>
              </div>
            </div>
          ) : (
            <div style={{
              background: 'rgba(5,10,24,0.85)',
              backdropFilter: 'blur(10px)',
              border: '1px solid rgba(251,191,36,0.5)',
              padding: '4px 10px', borderRadius: 3, fontFamily: 'var(--font-mono)', fontSize: 12,
              color: '#FBBF24', fontWeight: 700, pointerEvents: 'auto'
            }}>
              💡 {isThai ? 'ตำแหน่งดวงจันทร์ #1..#26' : '#1..#26 LUNAR POSITIONS'}
            </div>
          )}
        </div>

        {/* ── BOTTOM FADE: orbit stars fade DOWN into pure black (40px) ── */}
        <div style={{
          position: 'absolute', bottom: 0, left: 0, right: 0,
          height: 30, pointerEvents: 'none', zIndex: 5,
          background: 'linear-gradient(to bottom, transparent 0%, #000000 100%)',
        }} />

        {/* ── SCROLL DOWN BUTTON (Only in full landscape mode) ── */}
        {!isSplitLayout && (
          <button
            onClick={scrollToCharts}
            className="chevron-bounce"
            style={{
              position: 'absolute', bottom: 20, left: '50%', zIndex: 25,
              background: 'rgba(6,12,28,0.88)',
              backdropFilter: 'blur(12px)',
              border: '1px solid rgba(244,114,182,0.5)',
              color: '#F472B6',
              padding: '9px 24px', borderRadius: 24,
              fontFamily: 'var(--font-mono)', fontSize: 14, fontWeight: 800,
              cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 9,
              boxShadow: '0 4px 24px rgba(244,114,182,0.2)',
              transition: 'all 0.25s ease',
            }}
            onMouseEnter={e => {
              e.currentTarget.style.borderColor = '#F472B6'
              e.currentTarget.style.background = 'rgba(244,114,182,0.18)'
            }}
            onMouseLeave={e => {
              e.currentTarget.style.borderColor = 'rgba(244,114,182,0.5)'
              e.currentTarget.style.background = 'rgba(6,12,28,0.88)'
            }}
          >
            <span>{isThai ? 'กราฟสเปกตรัมรังสี 24 ชั่วโมง' : '24H RADIATION SPECTRUM CHARTS'}</span>
            <ChevronDown size={14} />
          </button>
        )}
      </div>

      {/* ═══════════════════════ SECTION 2 — CHARTS ═══════════════════════ */}
      <div ref={chartRef}>
        <MoonChartSection
          events={events}
          selectedEvent={selectedEvent}
          onSelectEvent={handleSelectEvent}
          onScrollToOrbit={scrollToOrbit}
          isPortrait={isSplitLayout}
        />
      </div>
    </div>
  )
}
