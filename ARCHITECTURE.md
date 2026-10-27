# 🌌 Space Weather Dashboard — System Architecture & Flowchart

เอกสารนี้รวบรวมแผนผังการทำงาน (Flowcharts & Sequence Diagrams) ของระบบ **Space Weather Dashboard** ทั้งในส่วน Backend, Frontend และ Data Pipeline

---

## 1. System Overview Flowchart (ภาพรวมระบบทั้งหมด)

ผังการไหลของข้อมูลตั้งแต่แหล่งข้อมูลภายนอก (NOAA, Cosmic Monitor), การประมวลผลหลังบ้าน (FastAPI & Scheduler), ฐานข้อมูล ไปจนถึงหน้าจอผู้ใช้ (React Frontend):

```mermaid
flowchart TD
    %% External Data Sources
    subgraph DataSources ["📡 External Data Sources (แหล่งข้อมูลภายนอก)"]
        NOAA["NOAA SWPC (ACE, GOES Data)"]
        COSMIC_API["Neutron Monitor DB (Cosmic Rays)"]
        STEREO["STEREO / Solar Wind Data"]
        ENLIL_DATA["WSA-ENLIL Simulation Model"]
        PLANET_DATA["Mars & Moon Radiation Models"]
    end

    %% Backend System
    subgraph Backend ["⚙️ Backend (FastAPI Server)"]
        direction TB
        Scheduler["⏰ Background Scheduler<br/>(ดึงข้อมูลทุก 5 นาที & จัดการคิวงาน)"]
        Fetchers["📥 Data Fetchers<br/>(ace_fetcher, goes_fetcher, cosmic_fetcher ฯลฯ)"]
        DB[(🗄️ Database Storage<br/>PostgreSQL / SQLite)]
        
        subgraph APIRouters ["🛣️ FastAPI REST Endpoints"]
            R_ACE["/ace (SWEPAM, MAG, EPAM, SIS)"]
            R_GOES["/goes (X-ray, Proton, Electron, Mag)"]
            R_RAD["/radiation & /cosmic"]
            R_PLANET["/mars, /moon & /geomag"]
            R_NEWS["/news (Articles & Alert Management)"]
            R_ENLIL["/enlil (CME Enlil Forecasts)"]
        end
    end

    %% Frontend System
    subgraph Frontend ["💻 Frontend (React + Vite + TypeScript)"]
        direction TB
        API_Services["🌐 API Service Layer (Axios / Fetch)"]
        
        subgraph AppPages ["🖥️ Dashboard Views & Pages"]
            P_OVERVIEW["Dashboard & Current Conditions"]
            P_SATELLITE["Satellite Tracking (ACE / GOES)"]
            P_RADIATION["Radiation & Cosmic Ray Monitoring"]
            P_STUDIO["Custom Studio & Chart Catalog"]
            P_NEWS["Space Weather News & Insights"]
        end
    end

    %% Flow Connections
    NOAA -->|HTTP Requests| Fetchers
    COSMIC_API -->|HTTP Requests| Fetchers
    STEREO --> Fetchers
    ENLIL_DATA --> Fetchers
    PLANET_DATA --> Fetchers

    Scheduler -->|Triggers Every 5m| Fetchers
    Fetchers -->|Clean, Parse & Upsert| DB
    
    DB -->|Query Datasets| APIRouters
    APIRouters -->|JSON Response| API_Services
    API_Services --> AppPages

    %% Styling
    classDef source fill:#1e293b,stroke:#38bdf8,stroke-width:2px,color:#fff;
    classDef backend fill:#0f172a,stroke:#818cf8,stroke-width:2px,color:#fff;
    classDef frontend fill:#111827,stroke:#34d399,stroke-width:2px,color:#fff;
    classDef db fill:#312e81,stroke:#c084fc,stroke-width:2px,color:#fff;

    class NOAA,COSMIC_API,STEREO,ENLIL_DATA,PLANET_DATA source;
    class Scheduler,Fetchers,APIRouters backend;
    class DB db;
    class API_Services,AppPages frontend;
```

---

## 2. Realtime Data Ingestion Sequence (การทำงานของ Scheduler)

ขั้นตอนการดึงข้อมูลและบันทึกลงฐานข้อมูลแบบอัตโนมัติ:

```mermaid
sequenceDiagram
    autonumber
    actor Timer as ⏰ Background Scheduler
    participant Fetcher as Ingestion Fetchers
    participant External as NOAA / Space Weather APIs
    participant DB as 🗄️ Database

    Timer->>Fetcher: สั่งเริ่มดึงข้อมูล (ทุก 5 นาที)
    activate Fetcher
    
    par ดึงข้อมูลดาวเทียม ACE & GOES
        Fetcher->>External: GET /data/ace_swepam_realtime.json
        External-->>Fetcher: ส่งข้อมูล Solar Wind & Magnetic
    and ดึงข้อมูลรังสีและอนุภาค Cosmic Rays
        Fetcher->>External: GET Cosmic Neutron Stations
        External-->>Fetcher: ส่งข้อมูล Cosmic Rays
    end

    Fetcher->>Fetcher: กรองข้อมูล (Parse, Validate, Sanitize)
    Fetcher->>DB: INSERT / UPDATE ข้อมูลใหม่ (Upsert)
    DB-->>Fetcher: สำเร็จ (Success)
    deactivate Fetcher
```

---

## 3. Frontend User Request Flow (การดึงข้อมูลมาแสดงผลในหน้าเว็บ)

ขั้นตอนเมื่อผู้ใช้เปิดหน้าจอ Dashboard หรือเลือกดูชาร์ต:

```mermaid
sequenceDiagram
    autonumber
    actor User as 👤 ผู้ใช้งาน
    participant UI as React UI (Dashboard / Studio)
    participant Service as Frontend API Service
    participant API as FastAPI Backend (/routers)
    participant DB as 🗄️ Database

    User->>UI: เปิดหน้าเว็บ หรือเลือกเพิ่มชาร์ตใน Studio
    UI->>Service: เรียกฟังก์ชันดึงข้อมูล (e.g. getAceMagData)
    Service->>API: HTTP GET /ace/mag?range=24h
    API->>DB: SELECT * FROM ace_mag WHERE ... ORDER BY time_tag
    DB-->>API: ข้อมูลสภาพอวกาศ (Row results)
    API-->>Service: 200 OK (JSON Data)
    Service-->>UI: อัปเดต React State / Cache
    UI-->>User: เรนเดอร์กราฟ (Plotly / Recharts) แบบเรียลไทม์
```
