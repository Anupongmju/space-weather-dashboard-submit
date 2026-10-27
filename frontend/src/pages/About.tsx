import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import OrbitBackground from '../components/space/OrbitBackground'

// ── Animated Counter Hook ──────────────────────────────────────────────────
function useCounter(target: number, duration = 1800, start = false) {
  const [value, setValue] = useState(0)
  useEffect(() => {
    if (!start) return
    let startTime: number | null = null
    const step = (timestamp: number) => {
      if (!startTime) startTime = timestamp
      const progress = Math.min((timestamp - startTime) / duration, 1)
      const eased = 1 - Math.pow(1 - progress, 3)
      setValue(Math.round(eased * target))
      if (progress < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }, [target, duration, start])
  return value
}

// ── Data ───────────────────────────────────────────────────────────────────
const DATA_SOURCES_EN = [
  {
    name: 'NOAA SWPC',
    full: 'Space Weather Prediction Center',
    desc: 'Primary source for geomagnetic storm alerts, solar flare data, and 3-day outlooks.',
    url: 'https://www.swpc.noaa.gov/',
    color: '#3498DB',
    tags: ['Kp Index', 'Alerts', 'Forecasts'],
  },
  {
    name: 'ACE / DSCOVR',
    full: 'Advanced Composition Explorer · Deep Space Climate Observatory',
    desc: 'Real-time solar wind plasma, magnetic field, and energetic particle measurements from L1.',
    url: 'https://www.swpc.noaa.gov/products/ace-real-time-solar-wind',
    color: '#3b82f6',
    tags: ['SWEPAM', 'MAG', 'EPAM', 'SIS'],
  },
  {
    name: 'GOES Network',
    full: 'Geostationary Operational Environmental Satellites',
    desc: 'X-ray flux, proton/electron fluxes, magnetometer readings from GOES-16 & GOES-18.',
    url: 'https://www.swpc.noaa.gov/products/goes-x-ray-flux',
    color: '#22c55e',
    tags: ['XRS', 'Proton', 'Electron', 'Magnetometer'],
  },
  {
    name: 'NASA JPL Horizons',
    full: 'Jet Propulsion Laboratory Solar System Dynamics',
    desc: 'High-precision ephemeris data for real-time Moon position and orbital mechanics visualization.',
    url: 'https://ssd.jpl.nasa.gov/horizons/',
    color: '#a78bfa',
    tags: ['Ephemeris', 'Moon RA', 'Orbital'],
  },
  {
    name: 'Cosmic Ray Stations',
    full: 'MAW Ground-Based Neutron Monitor Network',
    desc: 'Ground-based neutron monitor counts, pressure, and tube data tracking galactic cosmic rays.',
    url: '#',
    color: '#06b6d4',
    tags: ['NM Counts', 'Pressure', 'Scatter'],
  },
  {
    name: 'NASA SDO',
    full: 'Solar Dynamics Observatory',
    desc: 'Real-time 304Å EUV solar imagery revealing coronal structures and solar activity.',
    url: 'https://sdo.gsfc.nasa.gov/',
    color: '#f59e0b',
    tags: ['EUV 304Å', 'Imagery', 'Coronal'],
  },
]

const DATA_SOURCES_TH = [
  {
    name: 'NOAA SWPC',
    full: 'ศูนย์พยากรณ์สภาพอวกาศ สหรัฐอเมริกา',
    desc: 'แหล่งข้อมูลหลักสำหรับเตือนภัยพายุแม่เหล็กโลก ข้อมูลการปะทุของดวงอาทิตย์ และพยากรณ์ล่วงหน้า 3 วัน',
    url: 'https://www.swpc.noaa.gov/',
    color: '#3498DB',
    tags: ['ดัชนี Kp', 'เตือนภัย', 'พยากรณ์'],
  },
  {
    name: 'ACE / DSCOVR',
    full: 'ดาวเทียมสำรวจส่วนประกอบขั้นสูง และ DSCOVR',
    desc: 'การวัดค่าพลาสมาลมสุริยะ สนามแม่เหล็กระหว่างดาวเคราะห์ และอนุภาคพลังงานสูงแบบสด ณ จุด L1',
    url: 'https://www.swpc.noaa.gov/products/ace-real-time-solar-wind',
    color: '#3b82f6',
    tags: ['SWEPAM', 'MAG', 'EPAM', 'SIS'],
  },
  {
    name: 'GOES Network',
    full: 'เครือข่ายดาวเทียมอุตุนิยมวิทยาวงโคจรค้างฟ้า',
    desc: 'ฟลักซ์รังสีเอ็กซ์ ฟลักซ์โปรตอนและอิเล็กตรอน และสนามแม่เหล็กระดับวงโคจรค้างฟ้า (GOES-16/18)',
    url: 'https://www.swpc.noaa.gov/products/goes-x-ray-flux',
    color: '#22c55e',
    tags: ['XRS', 'โปรตอน', 'อิเล็กตรอน', 'แมกนีโตมิเตอร์'],
  },
  {
    name: 'NASA JPL Horizons',
    full: 'ระบบพลวัตระบบสุริยะ ห้องปฏิบัติการขับเคลื่อนไอพ่น NASA',
    desc: 'ข้อมูลเอเฟเมอริสความแม่นยำสูง สำหรับคำนวณตำแหน่งดวงจันทร์และกลศาสตร์วงโคจรแบบเรียลไทม์',
    url: 'https://ssd.jpl.nasa.gov/horizons/',
    color: '#a78bfa',
    tags: ['เอเฟเมอริส', 'พิกัดดวงจันทร์', 'วงโคจร'],
  },
  {
    name: 'สถานีรังสีคอสมิก',
    full: 'เครือข่ายสถานีตรวจวัดนิวตรอนภาคพื้นดิน (NMDB)',
    desc: 'อัตราการนับอนุภาคนิวตรอนภาคพื้นดิน ความกดอากาศ และการติดตามรังสีคอสมิกจากกาแล็กซี',
    url: '#',
    color: '#06b6d4',
    tags: ['อัตรานับนิวตรอน', 'ความกดอากาศ', 'การกระเจิง'],
  },
  {
    name: 'NASA SDO',
    full: 'หอสังเกตการณ์พลวัตสุริยะ (Solar Dynamics Observatory)',
    desc: 'ภาพถ่ายดวงอาทิตย์ความยาวคลื่น 304Å EUV แสดงโครงสร้างโคโรนาและกิจกรรมบนชั้นบรรยากาศดวงอาทิตย์',
    url: 'https://sdo.gsfc.nasa.gov/',
    color: '#f59e0b',
    tags: ['EUV 304Å', 'ภาพถ่ายสด', 'โคโรนา'],
  },
]

const TECH_STACK_EN = [
  { name: 'React + Vite', role: 'Frontend Framework', icon: '⚛' },
  { name: 'TypeScript', role: 'Type Safety', icon: '🔷' },
  { name: 'SVG Canvas', role: 'Orbit Visualization', icon: '🌐' },
  { name: 'ECharts & Recharts', role: 'Data Visualization', icon: '📊' },
  { name: 'React Router', role: 'Client Routing', icon: '🔗' },
  { name: 'FastAPI + Postgres', role: 'Backend & Timeseries DB', icon: '⚡' },
]

const TECH_STACK_TH = [
  { name: 'React + Vite', role: 'เฟรมเวิร์กส่วนหน้า', icon: '⚛' },
  { name: 'TypeScript', role: 'ความปลอดภัยของชนิดข้อมูล', icon: '🔷' },
  { name: 'SVG Canvas', role: 'การจำลองวงโคจร 3D', icon: '🌐' },
  { name: 'ECharts & Recharts', role: 'กราฟวิเคราะห์ข้อมูลทางวิทยาศาสตร์', icon: '📊' },
  { name: 'React Router', role: 'ระบบนำทางเส้นทาง', icon: '🔗' },
  { name: 'FastAPI + Postgres', role: 'แบ็กเอนด์และฐานข้อมูลอนุกรมเวลา', icon: '⚡' },
]

const TEAM_EN = [
  {
    role: 'Lead Developer',
    icon: '🚀',
    desc: 'Full-stack development, API integration, and system architecture.',
  },
  {
    role: 'Space Physics',
    icon: '🌞',
    desc: 'Scientific accuracy of space weather data interpretation and visualizations.',
  },
  {
    role: 'UI/UX Design',
    icon: '🎨',
    desc: 'Dashboard design, information hierarchy, and user experience.',
  },
]

const TEAM_TH = [
  {
    role: 'หัวหน้าทีมนักพัฒนา',
    icon: '🚀',
    desc: 'การพัฒนาระบบฟูลสแต็ก เชื่อมต่อ API วิทยาศาสตร์ และวางสถาปัตยกรรมระบบ',
  },
  {
    role: 'ฟิสิกส์อวกาศ',
    icon: '🌞',
    desc: 'ความถูกต้องทางวิทยาศาสตร์ การตีความข้อมูลสภาพอวกาศ และการจำลองข้อมูล',
  },
  {
    role: 'ออกแบบ UI/UX',
    icon: '🎨',
    desc: 'การออกแบบแดชบอร์ด ลำดับชั้นข้อมูล และประสบการณ์การใช้งาน',
  },
]

const STATS_EN = [
  { label: 'Data Sources', value: 6, suffix: '' },
  { label: 'Instruments', value: 14, suffix: '+' },
  { label: 'Update Rate', value: 60, suffix: 's' },
  { label: 'Years of Data', value: 10, suffix: '+' },
]

const STATS_TH = [
  { label: 'แหล่งข้อมูลดาวเทียม', value: 6, suffix: '' },
  { label: 'เครื่องมือตรวจวัด', value: 14, suffix: '+' },
  { label: 'ความถี่การอัปเดต', value: 60, suffix: ' วิ' },
  { label: 'ปีข้อมูลสะสม', value: 10, suffix: '+' },
]

// ── Component ──────────────────────────────────────────────────────────────
export default function About() {
  const { i18n } = useTranslation()
  const isThai = i18n.language.startsWith('th')
  const [statsVisible, setStatsVisible] = useState(false)
  const statsRef = useRef<HTMLDivElement>(null)

  const stats = isThai ? STATS_TH : STATS_EN
  const dataSources = isThai ? DATA_SOURCES_TH : DATA_SOURCES_EN
  const techStack = isThai ? TECH_STACK_TH : TECH_STACK_EN
  const team = isThai ? TEAM_TH : TEAM_EN

  // Intersection observer to trigger counter animation
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) setStatsVisible(true) },
      { threshold: 0.3 }
    )
    if (statsRef.current) observer.observe(statsRef.current)
    return () => observer.disconnect()
  }, [])

  const counters = stats.map(s => useCounter(s.value, 1600, statsVisible))

  return (
    <div style={{ position: 'relative', minHeight: 'calc(100vh - 120px)', boxSizing: 'border-box' }}>
      {/* ── Orbit Background ── */}
      <div style={{ position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none', opacity: 0.45 }}>
        <OrbitBackground />
      </div>

      {/* ── Page Content ── */}
      <div style={{ position: 'relative', zIndex: 1 }}>

        {/* ═══════════════════════════════════════════════════════════
            HERO SECTION
        ═══════════════════════════════════════════════════════════ */}
        <section style={{
          padding: '80px 40px 60px',
          textAlign: 'center',
          borderBottom: '1px solid rgba(255,255,255,0.06)',
        }}>
          {/* Eyebrow label */}
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            fontFamily: 'var(--font-mono)',
            fontSize: '13px',
            letterSpacing: '3px',
            textTransform: 'uppercase',
            color: '#3498DB',
            marginBottom: '24px',
            padding: '6px 16px',
            border: '1px solid rgba(52,152,219,0.3)',
            background: 'rgba(52,152,219,0.06)',
          }}>
            <span style={{ width: '6px', height: '6px', background: '#3498DB', borderRadius: '50%', boxShadow: '0 0 8px #3498DB' }} />
            {isThai ? 'เกี่ยวกับ SPACE WEATHER HUB' : 'ABOUT SPACE WEATHER HUB'}
          </div>

          <h1 style={{
            fontSize: '52px',
            fontWeight: '700',
            letterSpacing: '-1.5px',
            margin: '0 0 24px',
            fontFamily: 'var(--font-sans)',
            background: 'linear-gradient(135deg, #ffffff 0%, rgba(255,255,255,0.7) 100%)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            lineHeight: '1.2',
          }}>
            {isThai ? (
              <>ติดตามความเชื่อมโยงระหว่างดวงอาทิตย์กับโลก<br />แบบเรียลไทม์</>
            ) : (
              <>Monitoring the Sun–Earth<br />Connection in Real Time</>
            )}
          </h1>

          <p style={{
            maxWidth: '620px',
            margin: '0 auto 40px',
            color: 'rgba(255,255,255,0.6)',
            lineHeight: '1.7',
            fontSize: '15px',
            fontFamily: 'var(--font-sans)',
          }}>
            {isThai
              ? 'Space Weather Hub รวบรวมข้อมูลสังเกตการณ์เกือบเรียลไทม์จากดาวเทียมในอวกาศ สถานีตรวจวัดภาคพื้นดิน และหน่วยงานอวกาศชั้นนำทั่วโลก นำเสนอความสัมพันธ์อันเปลี่ยนแปลงตลอดเวลาระหว่างกิจกรรมสุริยะและสภาพแวดล้อมแม่เหล็กโลกผ่านแดชบอร์ดข้อมูลเชิงลึก'
              : "Space Weather Hub aggregates near-real-time data from orbiting satellites, ground-based monitors, and space agencies worldwide — presenting the dynamic relationship between solar activity and Earth's geomagnetic environment through an immersive, data-driven interface."}
          </p>

          <div style={{ display: 'flex', justifyContent: 'center', gap: '16px', flexWrap: 'wrap' }}>
            <Link to="/" style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '12px 28px',
              background: '#3498DB',
              color: '#000',
              fontFamily: 'var(--font-mono)',
              fontSize: '14px',
              letterSpacing: '2px',
              textTransform: 'uppercase',
              textDecoration: 'none',
              fontWeight: '700',
              transition: 'opacity 0.2s',
            }}
              onMouseEnter={e => e.currentTarget.style.opacity = '0.85'}
              onMouseLeave={e => e.currentTarget.style.opacity = '1'}
            >
              {isThai ? '↗ เปิดแดชบอร์ด' : '↗ Open Dashboard'}
            </Link>
            <a href="https://www.swpc.noaa.gov/" target="_blank" rel="noreferrer" style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '12px 28px',
              background: 'transparent',
              color: 'rgba(255,255,255,0.7)',
              fontFamily: 'var(--font-mono)',
              fontSize: '14px',
              letterSpacing: '2px',
              textTransform: 'uppercase',
              textDecoration: 'none',
              border: '1px solid rgba(255,255,255,0.2)',
              transition: 'all 0.2s',
            }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.5)'; e.currentTarget.style.color = '#fff' }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.2)'; e.currentTarget.style.color = 'rgba(255,255,255,0.7)' }}
            >
              ↗ NOAA SWPC
            </a>
          </div>
        </section>

        {/* ═══════════════════════════════════════════════════════════
            STATS SECTION
        ═══════════════════════════════════════════════════════════ */}
        <section
          ref={statsRef}
          style={{
            padding: '60px 40px',
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            gap: '1px',
            background: 'rgba(255,255,255,0.06)',
            borderBottom: '1px solid rgba(255,255,255,0.06)',
          }}
        >
          {stats.map((stat, i) => (
            <div key={stat.label} style={{
              padding: '40px 20px',
              textAlign: 'center',
              background: 'rgba(5,7,13,0.9)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '8px',
            }}>
              <div style={{
                fontSize: '48px',
                fontWeight: '700',
                fontFamily: 'var(--font-mono)',
                color: '#ffffff',
                letterSpacing: '-2px',
                lineHeight: '1',
              }}>
                <span style={{ color: '#3498DB' }}>{counters[i]}</span>
                <span style={{ fontSize: '28px', color: 'rgba(255,255,255,0.5)' }}>{stat.suffix}</span>
              </div>
              <div style={{
                fontSize: '14px',
                fontFamily: 'var(--font-mono)',
                letterSpacing: '2px',
                textTransform: 'uppercase',
                color: 'rgba(255,255,255,0.4)',
              }}>
                {stat.label}
              </div>
            </div>
          ))}
        </section>

        {/* ═══════════════════════════════════════════════════════════
            MISSION SECTION
        ═══════════════════════════════════════════════════════════ */}
        <section style={{ padding: '80px 40px', maxWidth: '1000px', margin: '0 auto' }}>
          <SectionLabel label={isThai ? 'พันธกิจของเรา' : 'Our Mission'} />
          <div style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '48px',
            alignItems: 'start',
          }}>
            <div style={{ textAlign: 'left' }}>
              <h2 style={{
                fontSize: '36px',
                fontWeight: '600',
                color: '#ffffff',
                letterSpacing: '-1px',
                lineHeight: '1.2',
                margin: '0 0 20px',
              }}>
                {isThai ? (
                  <>ทำให้ข้อมูลสภาพอวกาศ<br /><span style={{ color: '#3498DB' }}>เข้าถึงได้สำหรับทุกคน</span></>
                ) : (
                  <>Making Space Weather<br /><span style={{ color: '#3498DB' }}>Accessible to Everyone</span></>
                )}
              </h2>
              <p style={{ color: 'rgba(255,255,255,0.6)', lineHeight: '1.7', fontSize: '14px', marginBottom: '16px' }}>
                {isThai
                  ? 'ปรากฏการณ์สภาพอวกาศ เช่น การลุกจ้าของดวงอาทิตย์ การปลดปล่อยมวลโคโรนา (CME) และพายุแม่เหล็กโลก สามารถส่งผลกระทบต่อดาวเทียม โครงข่ายไฟฟ้า การบินพาณิชย์ และระบบนำทาง GPS การทำความเข้าใจปรากฏการณ์เหล่านี้จึงมีความสำคัญยิ่งต่อโครงสร้างพื้นฐานยุคใหม่'
                  : 'Space weather events — solar flares, coronal mass ejections, geomagnetic storms — can impact satellites, power grids, aviation, and GPS systems. Understanding these phenomena is critical for modern infrastructure.'}
              </p>
              <p style={{ color: 'rgba(255,255,255,0.6)', lineHeight: '1.7', fontSize: '14px' }}>
                {isThai
                  ? 'แพลตฟอร์มของเราประมวลผลข้อมูลจากเครื่องมือวิทยาศาสตร์หลากหลายชนิดให้ออกมาเป็นกราฟและการจำลองภาพที่เข้าใจง่าย เชื่อมโยงข้อมูลโทรมาตรดิบสู่ความเข้าใจของประชาชนและผู้สนใจด้านสภาพแวดล้อมอวกาศ'
                  : 'Our platform synthesizes data from multiple scientific instruments into clear, actionable visualizations — bridging the gap between raw telemetry and public understanding of the space environment.'}
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {(isThai ? [
                { icon: '🛰', title: 'โทรมาตรสดเรียลไทม์', desc: 'รีเฟรชข้อมูลอัตโนมัติทุก 60 วินาทีจากดาวเทียมในอวกาศและเครือข่ายสถานีภาคพื้น' },
                { icon: '📡', title: 'ผสานข้อมูลหลายแหล่ง', desc: 'รวมข้อมูลจาก ACE, GOES, DSCOVR และสถานีภาคพื้นดินเข้าสู่แดชบอร์ดเดียว' },
                { icon: '🌏', title: 'มุมมองสำหรับประเทศไทย', desc: 'การจำลองวงโคจรและข้อมูลประสานเวลาท้องถิ่นกรุงเทพฯ และพิกัดภูมิศาสตร์ไทย' },
              ] : [
                { icon: '🛰', title: 'Real-Time Telemetry', desc: 'Data refreshed every 60 seconds from operational satellites and ground networks.' },
                { icon: '📡', title: 'Multi-Source Fusion', desc: 'ACE, GOES, DSCOVR, and ground-based stations combined into a unified view.' },
                { icon: '🌏', title: 'Thailand Perspective', desc: 'Orbital animations synchronized with Bangkok local time and geographic position.' },
              ]).map(item => (
                <FeatureCard key={item.title} icon={item.icon} title={item.title} desc={item.desc} />
              ))}
            </div>
          </div>
        </section>

        {/* ═══════════════════════════════════════════════════════════
            DATA SOURCES SECTION
        ═══════════════════════════════════════════════════════════ */}
        <section style={{
          padding: '80px 40px',
          background: 'rgba(5,7,13,0.6)',
          borderTop: '1px solid rgba(255,255,255,0.06)',
          borderBottom: '1px solid rgba(255,255,255,0.06)',
        }}>
          <div style={{ maxWidth: '1000px', margin: '0 auto' }}>
            <SectionLabel label={isThai ? 'แหล่งข้อมูล' : 'Data Sources'} />
            <h2 style={{
              fontSize: '32px',
              color: '#ffffff',
              letterSpacing: '-0.5px',
              margin: '0 0 8px',
              textAlign: 'center',
            }}>
              {isThai ? 'เครื่องมือและเครือข่ายสังเกตการณ์ทางวิทยาศาสตร์' : 'Scientific Instruments & Networks'}
            </h2>
            <p style={{ textAlign: 'center', color: 'rgba(255,255,255,0.4)', fontSize: '13px', fontFamily: 'var(--font-mono)', marginBottom: '48px', letterSpacing: '1px' }}>
              {isThai ? 'ข้อมูลทั้งหมดนำมาจาก API ทางวิทยาศาสตร์สาธารณะที่เปิดกว้าง' : 'ALL DATA IS SOURCED FROM PUBLICLY ACCESSIBLE SCIENTIFIC APIs'}
            </p>

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
              gap: '16px',
            }}>
              {dataSources.map(src => (
                <DataSourceCard key={src.name} source={src} />
              ))}
            </div>
          </div>
        </section>

        {/* ═══════════════════════════════════════════════════════════
            TECH STACK SECTION
        ═══════════════════════════════════════════════════════════ */}
        <section style={{ padding: '80px 40px', maxWidth: '1000px', margin: '0 auto' }}>
          <SectionLabel label={isThai ? 'เทคโนโลยี' : 'Technology'} />
          <h2 style={{
            fontSize: '32px',
            color: '#ffffff',
            letterSpacing: '-0.5px',
            margin: '0 0 48px',
            textAlign: 'center',
          }}>
            {isThai ? 'พัฒนาด้วยเทคโนโลยีเว็บสมัยใหม่' : 'Built With Modern Web Technologies'}
          </h2>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: '16px',
          }}>
            {techStack.map(tech => (
              <TechCard key={tech.name} tech={tech} />
            ))}
          </div>
        </section>

        {/* ═══════════════════════════════════════════════════════════
            TEAM SECTION
        ═══════════════════════════════════════════════════════════ */}
        <section style={{
          padding: '80px 40px',
          background: 'rgba(5,7,13,0.6)',
          borderTop: '1px solid rgba(255,255,255,0.06)',
          borderBottom: '1px solid rgba(255,255,255,0.06)',
        }}>
          <div style={{ maxWidth: '1000px', margin: '0 auto' }}>
            <SectionLabel label={isThai ? 'ทีมงาน' : 'The Team'} />
            <h2 style={{ fontSize: '32px', color: '#ffffff', letterSpacing: '-0.5px', margin: '0 0 48px', textAlign: 'center' }}>
              {isThai ? 'เบื้องหลัง Space Weather Hub' : 'Behind Space Weather Hub'}
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px' }}>
              {team.map(member => (
                <div key={member.role} style={{
                  padding: '32px 24px',
                  background: 'rgba(255,255,255,0.02)',
                  border: '1px solid rgba(255,255,255,0.07)',
                  textAlign: 'center',
                  transition: 'border-color 0.2s, background 0.2s',
                }}
                  onMouseEnter={e => {
                    (e.currentTarget as HTMLDivElement).style.borderColor = 'rgba(52,152,219,0.3)'
                    ;(e.currentTarget as HTMLDivElement).style.background = 'rgba(52,152,219,0.04)'
                  }}
                  onMouseLeave={e => {
                    (e.currentTarget as HTMLDivElement).style.borderColor = 'rgba(255,255,255,0.07)'
                    ;(e.currentTarget as HTMLDivElement).style.background = 'rgba(255,255,255,0.02)'
                  }}
                >
                  <div style={{ fontSize: '40px', marginBottom: '16px' }}>{member.icon}</div>
                  <div style={{ color: '#3498DB', fontFamily: 'var(--font-mono)', fontSize: '13px', letterSpacing: '2px', textTransform: 'uppercase', marginBottom: '8px' }}>
                    {member.role}
                  </div>
                  <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: '13px', lineHeight: '1.6', margin: 0 }}>
                    {member.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ═══════════════════════════════════════════════════════════
            DISCLAIMER SECTION
        ═══════════════════════════════════════════════════════════ */}
        <section style={{ padding: '60px 40px', maxWidth: '800px', margin: '0 auto', textAlign: 'center' }}>
          <SectionLabel label={isThai ? 'ข้อจำกัดความรับผิดชอบ' : 'Disclaimer'} />
          <p style={{
            color: 'rgba(255,255,255,0.4)',
            fontSize: '15px',
            lineHeight: '1.8',
            fontFamily: 'var(--font-mono)',
            borderLeft: '2px solid rgba(52,152,219,0.4)',
            padding: '20px 24px',
            background: 'rgba(52,152,219,0.04)',
            textAlign: 'left',
            margin: '0 auto',
          }}>
            {isThai ? (
              <>
                // ข้อมูลที่นำเสนอบนแพลตฟอร์มนี้มาจากแหล่งข้อมูลทางวิทยาศาสตร์ที่เข้าถึงได้โดยสาธารณะ เช่น NOAA, NASA และเครือข่ายพันธมิตร SPACE WEATHER HUB พัฒนาขึ้นเพื่อการศึกษาและการเผยแพร่ข้อมูล หากต้องการประกาศเตือนภัยหรือคำแนะนำอย่างเป็นทางการ โปรดอ้างอิงโดยตรงจาก{' '}
                <a href="https://www.swpc.noaa.gov/" target="_blank" rel="noreferrer"
                  style={{ color: '#3498DB', textDecoration: 'none' }}>
                  NOAA SWPC
                </a>
              </>
            ) : (
              <>
                // DATA PRESENTED ON THIS PLATFORM IS DERIVED FROM PUBLICLY ACCESSIBLE SCIENTIFIC
                SOURCES INCLUDING NOAA, NASA, AND ASSOCIATED NETWORKS. SPACE WEATHER HUB IS AN
                EDUCATIONAL AND INFORMATIONAL RESOURCE. FOR OFFICIAL SPACE WEATHER ADVISORIES,
                WARNINGS, AND WATCHES, PLEASE REFER DIRECTLY TO{' '}
                <a href="https://www.swpc.noaa.gov/" target="_blank" rel="noreferrer"
                  style={{ color: '#3498DB', textDecoration: 'none' }}>
                  NOAA SWPC
                </a>.
              </>
            )}
          </p>

          <div style={{ marginTop: '40px', display: 'flex', justifyContent: 'center', gap: '24px', flexWrap: 'wrap' }}>
            {[
              { label: isThai ? 'แดชบอร์ด' : 'Dashboard', to: '/' },
              { label: isThai ? 'สภาวะปัจจุบัน' : 'Current Conditions', to: '/conditions' },
              { label: isThai ? 'ข่าวสาร' : 'News', to: '/news' },
              { label: isThai ? 'รายงานสรุป' : 'Report', to: '/report' },
            ].map(link => (
              <Link key={link.to} to={link.to} style={{
                color: 'rgba(255,255,255,0.5)',
                fontFamily: 'var(--font-mono)',
                fontSize: '14px',
                letterSpacing: '1px',
                textTransform: 'uppercase',
                textDecoration: 'none',
                transition: 'color 0.15s',
              }}
                onMouseEnter={e => e.currentTarget.style.color = '#ffffff'}
                onMouseLeave={e => e.currentTarget.style.color = 'rgba(255,255,255,0.5)'}
              >
                {link.label}
              </Link>
            ))}
          </div>
        </section>

      </div>
    </div>
  )
}

// ── Sub-components ─────────────────────────────────────────────────────────

function SectionLabel({ label }: { label: string }) {
  return (
    <div style={{
      display: 'flex',
      justifyContent: 'center',
      marginBottom: '24px',
    }}>
      <span style={{
        fontFamily: 'var(--font-mono)',
        fontSize: '13px',
        letterSpacing: '3px',
        textTransform: 'uppercase',
        color: '#3498DB',
        padding: '4px 12px',
        border: '1px solid rgba(52,152,219,0.3)',
      }}>
        // {label}
      </span>
    </div>
  )
}

function FeatureCard({ icon, title, desc }: { icon: string; title: string; desc: string }) {
  return (
    <div style={{
      display: 'flex',
      gap: '16px',
      alignItems: 'flex-start',
      padding: '20px',
      background: 'rgba(255,255,255,0.02)',
      border: '1px solid rgba(255,255,255,0.07)',
      transition: 'border-color 0.2s',
    }}
      onMouseEnter={e => (e.currentTarget as HTMLDivElement).style.borderColor = 'rgba(52,152,219,0.3)'}
      onMouseLeave={e => (e.currentTarget as HTMLDivElement).style.borderColor = 'rgba(255,255,255,0.07)'}
    >
      <div style={{ fontSize: '24px', flexShrink: 0 }}>{icon}</div>
      <div style={{ textAlign: 'left' }}>
        <div style={{ color: '#ffffff', fontWeight: '600', fontSize: '14px', marginBottom: '4px' }}>{title}</div>
        <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: '15px', lineHeight: '1.5' }}>{desc}</div>
      </div>
    </div>
  )
}

function DataSourceCard({ source }: { source: typeof DATA_SOURCES[0] }) {
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noreferrer"
      style={{
        display: 'block',
        padding: '24px',
        background: 'rgba(255,255,255,0.02)',
        border: '1px solid rgba(255,255,255,0.07)',
        textDecoration: 'none',
        transition: 'all 0.2s',
        position: 'relative',
        overflow: 'hidden',
      }}
      onMouseEnter={e => {
        const el = e.currentTarget as HTMLAnchorElement
        el.style.borderColor = source.color + '55'
        el.style.background = source.color + '0a'
        el.style.transform = 'translateY(-2px)'
      }}
      onMouseLeave={e => {
        const el = e.currentTarget as HTMLAnchorElement
        el.style.borderColor = 'rgba(255,255,255,0.07)'
        el.style.background = 'rgba(255,255,255,0.02)'
        el.style.transform = 'translateY(0)'
      }}
    >
      {/* Accent line */}
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '2px', background: source.color }} />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
        <div style={{ color: '#ffffff', fontWeight: '700', fontSize: '14px' }}>{source.name}</div>
        <span style={{ color: source.color, fontSize: '15px', opacity: 0.8 }}>↗</span>
      </div>
      <div style={{ color: 'rgba(255,255,255,0.35)', fontSize: '13px', fontFamily: 'var(--font-mono)', letterSpacing: '0.5px', marginBottom: '12px' }}>
        {source.full}
      </div>
      <p style={{ color: 'rgba(255,255,255,0.55)', fontSize: '15px', lineHeight: '1.6', margin: '0 0 16px' }}>
        {source.desc}
      </p>
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {source.tags.map(tag => (
          <span key={tag} style={{
            padding: '2px 8px',
            fontSize: '12px',
            fontFamily: 'var(--font-mono)',
            letterSpacing: '1px',
            color: source.color,
            border: `1px solid ${source.color}44`,
            background: source.color + '11',
          }}>
            {tag}
          </span>
        ))}
      </div>
    </a>
  )
}

function TechCard({ tech }: { tech: typeof TECH_STACK[0] }) {
  return (
    <div style={{
      padding: '24px',
      background: 'rgba(255,255,255,0.02)',
      border: '1px solid rgba(255,255,255,0.07)',
      display: 'flex',
      alignItems: 'center',
      gap: '16px',
      transition: 'all 0.2s',
    }}
      onMouseEnter={e => {
        (e.currentTarget as HTMLDivElement).style.borderColor = 'rgba(52,152,219,0.3)'
        ;(e.currentTarget as HTMLDivElement).style.background = 'rgba(52,152,219,0.04)'
      }}
      onMouseLeave={e => {
        (e.currentTarget as HTMLDivElement).style.borderColor = 'rgba(255,255,255,0.07)'
        ;(e.currentTarget as HTMLDivElement).style.background = 'rgba(255,255,255,0.02)'
      }}
    >
      <div style={{ fontSize: '28px', flexShrink: 0 }}>{tech.icon}</div>
      <div>
        <div style={{ color: '#ffffff', fontWeight: '600', fontSize: '14px' }}>{tech.name}</div>
        <div style={{ color: 'rgba(255,255,255,0.4)', fontSize: '14px', fontFamily: 'var(--font-mono)', letterSpacing: '1px', textTransform: 'uppercase', marginTop: '2px' }}>
          {tech.role}
        </div>
      </div>
    </div>
  )
}
