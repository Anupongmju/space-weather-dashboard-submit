// frontend/src/components/studio/StudioFloatingButton.tsx
import React, { useState, useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Pencil } from 'lucide-react'
import { useTheme } from '../../context/ThemeContext'
import { prefetchRoute } from '../../utils/routePrefetch'

const STORAGE_KEY = 'space_weather_custom_studio_state_v2'

export default function StudioFloatingButton() {
  const { theme } = useTheme()
  const isLight = theme === 'light'
  const location = useLocation()
  const isStudioPage = location.pathname === '/custom-studio'

  const [cardCount, setCardCount] = useState<number>(4)
  const [isHovered, setIsHovered] = useState(false)

  // Listen to localStorage updates to display dynamic count of active cards
  useEffect(() => {
    const updateCount = () => {
      try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed.cards)) {
            setCardCount(parsed.cards.length)
          }
        }
      } catch (e) {}
    }

    updateCount()
    const interval = setInterval(updateCount, 2000)
    return () => clearInterval(interval)
  }, [])

  // Do not render floating button on the Studio page itself to keep it ultra clean
  if (isStudioPage) return null

  return (
    <Link
      to="/custom-studio"
      title="Custom Studio: จัดหน้าแดชบอร์ดและเปรียบเทียบกราฟตามต้องการ"
      onMouseEnter={() => {
        setIsHovered(true)
        prefetchRoute('/custom-studio')
      }}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        position: 'fixed',
        bottom: 24,
        right: 24,
        zIndex: 990,
        display: 'flex',
        alignItems: 'center',
        gap: isHovered ? 8 : 0,
        height: 38,
        minWidth: 38,
        padding: isHovered ? '0 14px 0 11px' : '0 10px',
        borderRadius: 20,
        background: isLight
          ? (isHovered ? 'rgba(255, 255, 255, 0.96)' : 'rgba(248, 250, 252, 0.88)')
          : (isHovered ? 'rgba(15, 23, 42, 0.94)' : 'rgba(15, 23, 42, 0.78)'),
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        border: isLight
          ? (isHovered ? '1px solid rgba(2, 132, 199, 0.45)' : '1px solid rgba(0, 0, 0, 0.12)')
          : (isHovered ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid rgba(255, 255, 255, 0.12)'),
        color: isLight
          ? (isHovered ? '#0284C7' : '#475569')
          : (isHovered ? '#38BDF8' : '#94A3B8'),
        boxShadow: isLight
          ? (isHovered
              ? '0 6px 20px rgba(0, 0, 0, 0.12), 0 0 10px rgba(2, 132, 199, 0.18)'
              : '0 3px 10px rgba(0, 0, 0, 0.08)')
          : (isHovered
              ? '0 8px 24px rgba(0, 0, 0, 0.5), 0 0 14px rgba(56, 189, 248, 0.22)'
              : '0 4px 14px rgba(0, 0, 0, 0.35)'),
        textDecoration: 'none',
        cursor: 'pointer',
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        transition: 'all 0.26s cubic-bezier(0.16, 1, 0.3, 1)',
        fontFamily: 'var(--font-mono), monospace',
        boxSizing: 'border-box',
      }}
    >
      {/* Pencil Icon & Collapsed Badge */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          position: 'relative',
        }}
      >
        <Pencil
          size={16}
          style={{
            transform: isHovered ? 'rotate(-10deg) scale(1.05)' : 'rotate(0deg)',
            transition: 'transform 0.25s ease',
            color: isHovered
              ? (isLight ? '#0284C7' : '#38BDF8')
              : (isLight ? '#475569' : '#94A3B8'),
          }}
        />
        
        {/* Subtle pill count when collapsed */}
        {!isHovered && cardCount > 0 && (
          <span
            style={{
              position: 'absolute',
              top: -6,
              right: -7,
              minWidth: 13,
              height: 13,
              borderRadius: 7,
              fontSize: 8.5,
              fontWeight: 800,
              background: isLight ? '#0284C7' : '#0284C7',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '0 2px',
              lineHeight: 1,
              boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
            }}
          >
            {cardCount}
          </span>
        )}
      </div>

      {/* Expanding Label & Badge on Hover */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          maxWidth: isHovered ? 160 : 0,
          opacity: isHovered ? 1 : 0,
          transform: isHovered ? 'translateX(0)' : 'translateX(-4px)',
          transition: 'max-width 0.26s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease, transform 0.2s ease',
          pointerEvents: 'none',
        }}
      >
        <span
          style={{
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: '0.4px',
            color: isLight ? '#0F172A' : '#F8FAFC',
          }}
        >
          Custom Studio
        </span>

        {cardCount > 0 && (
          <span
            style={{
              fontSize: 10,
              fontWeight: 800,
              background: isLight ? 'rgba(2, 132, 199, 0.12)' : 'rgba(56, 189, 248, 0.18)',
              color: isLight ? '#0284C7' : '#38BDF8',
              padding: '1px 6px',
              borderRadius: 10,
              border: isLight ? '1px solid rgba(2, 132, 199, 0.2)' : '1px solid rgba(56, 189, 248, 0.25)',
            }}
          >
            {cardCount}
          </span>
        )}
      </div>
    </Link>
  )
}
