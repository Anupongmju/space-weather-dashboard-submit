---
name: Space Weather Dashboard
description: Real-time orbital space weather monitoring and deep scientific telemetry dashboard
colors:
  primary: "#3498DB"
  primary-dark: "#2980B9"
  primary-light: "#89CFF0"
  primary-glow: "rgba(52, 152, 219, 0.35)"
  accent-cyan: "#38BDF8"
  bg-base: "#03060C"
  bg-surface: "#050A14"
  bg-card: "#060E1A"
  bg-card-hover: "#0A1628"
  border: "rgba(52, 152, 219, 0.15)"
  border-active: "rgba(93, 173, 226, 0.4)"
  text-primary: "#F8F8FF"
  text-secondary: "#A0B4CC"
  text-muted: "#526A8A"
  text-accent: "#5DADE2"
  status-normal: "#22C55E"
  status-warning: "#F59E0B"
  status-danger: "#EF4444"
  status-info: "#3B82F6"
typography:
  display:
    fontFamily: "'Orbitron', monospace"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "0.125em"
  body:
    fontFamily: "'Rajdhani', sans-serif"
    fontSize: "1rem"
    fontWeight: 500
    lineHeight: 1.6
  mono:
    fontFamily: "'Share Tech Mono', monospace"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0.03em"
rounded:
  none: "0px"
  sm: "2px"
  md: "6px"
  pill: "20px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "20px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.sm}"
    padding: "6px 14px"
  card-hud:
    backgroundColor: "{colors.bg-surface}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.none}"
    padding: "20px"
---

# Design System: Space Weather Dashboard

## Overview

**Creative North Star: "Orbital Mission Control"**

The visual language of the Space Weather Dashboard is inspired by state-of-the-art orbital command centers and deep-space telemetry consoles. The interface balances high-density scientific instrumentation with cinematic clarity: sharp, zero-radius HUD cards bounded by technical bracket corners, set against a deep cosmic void (`#03060C`) with subtle cyan and electric-blue ion atmospheric glows.

The aesthetic philosophy prioritizes **signal-to-noise ratio** and **scientific precision**. Telemetry curves and ECharts data series are the hero of every view; decoration is strictly functional, framing the data with mission-control telemetry typography and crisp status indicators.

**Key Characteristics:**
- **High-Contrast Void:** Pure midnight black backgrounds (`#03060C`) that eliminate glare and let data streams shine with high contrast.
- **HUD Geometry:** Sharp rectangular cards with 4-corner mechanical bracket notches (`2px` border lines) echoing aerospace targeting displays.
- **Three-Tier Typography Hierarchy:** `Orbitron` for uppercase operational titles, `Share Tech Mono` for real-time telemetry numbers and status codes, and `Rajdhani` for readable technical prose.
- **Dual Lighting Reality:** Dark Mode represents the orbital operations console, while the clean Light Mode (White + Royal Navy `#1A6DB5`) ensures clear presentation under daylight laboratory conditions.

---

## Colors

The palette is tuned around deep cosmic dark matter, ionized oxygen blues, solar warning ambers, and geomagnetic aurora greens.

### Primary
- **Electric Ion Blue** (`#3498DB` / dark mode, `#1A6DB5` / light mode): The signature operational color. Used for active widget borders, card header accent bars, primary action buttons, and active route indicators.
- **Ion Glow** (`rgba(52, 152, 219, 0.35)`): Ambient optical flare used behind active badges, key metrics, and hover states.

### Secondary & Accents
- **Cyan Flare** (`#38BDF8` / `#5DADE2`): Secondary telemetry series (e.g., GOES Long X-ray, solar wind speed), tooltips, and active crosshairs.
- **Aurora Green (Status Normal)** (`#22C55E`): Nominal satellite telemetry, normal planetary geomagnetic index ($Kp < 4$).
- **Solar Flare Amber (Status Warning)** (`#F59E0B`): Moderate geomagnetic storm ($Kp \ge 4$), elevated flux threshold, or maintenance advisory.
- **Coronal Shock Red (Status Danger)** (`#EF4444`): Severe geomagnetic storm ($Kp \ge 7$), active CME alert, high radiation storm ($S \ge 3$).
- **Telemetry Info Blue** (`#3B82F6`): Non-critical advisory messages and informational badges.

### Neutral
- **Cosmic Void Base** (`#03060C`): The root application canvas. Darker than typical `#111827` to simulate the darkness of outer space.
- **Console Surface** (`#050A14`): Card container surface with `backdrop-filter: blur(8px)`.
- **Card Sub-surface** (`#060E1A`): Nested chart containers, table rows, and secondary widgets.
- **Hover Deck** (`#0A1628`): Active and hover state for interactive cards and toolbar buttons.
- **HUD Border** (`rgba(52, 152, 219, 0.15)`): Crisp 1px outline defining panels without visually competing with data.
- **Starlight White** (`#F8F8FF`): Primary header and numerical text for high legibility.
- **Muted Steel** (`#A0B4CC`): Secondary labels, axis units, and descriptive timestamps.
- **Deep Muted Telemetry** (`#526A8A`): Disabled elements, chart gridlines, and subtle metadata.

### Named Rules
**The Signal-to-Noise Rule.** Saturated alarm colors (`#EF4444`, `#F59E0B`, `#22C55E`) are strictly reserved for real physical status and active telemetry thresholds. They must never be used for purely ornamental branding or arbitrary UI decoration.

---

## Typography

The dashboard uses a distinctive three-font technical stack loaded from Google Fonts:

- **Display Font:** `'Orbitron', monospace` (Fallback: `sans-serif`)
- **Body Font:** `'Rajdhani', sans-serif` (Fallback: `'Helvetica Neue', Arial, sans-serif`)
- **Telemetry / Mono Font:** `'Share Tech Mono', monospace` (Fallback: `'Courier New', monospace`)

**Character:** Technical, confident, and aerospace-certified. `Orbitron` provides immediate sci-fi mission control identity, while `Share Tech Mono` delivers fixed-width alignment for fluctuating real-time scientific timestamps and numerical exponents.

### Hierarchy
- **Display / Page Title:** `Orbitron`, `600` weight, `18px - 22px`, uppercase, `letter-spacing: 2px`. Used for navbar brand, top-level screen titles, and section headers.
- **Card Header (Title):** `Orbitron`, `600` weight, `14px - 16px`, `line-height: 1.2`, `letter-spacing: 2px`, uppercase. Always accompanied by a vertical `4px × 12px` primary-blue accent bar.
- **Telemetry Metric / Stat:** `Share Tech Mono`, `500` weight, `20px - 32px`, `letter-spacing: 1px`. For live flux readouts, $Kp$ index integers, and particle densities.
- **Body & Explanations:** `Rajdhani`, `500 - 600` weight, `15px - 16px`, `line-height: 1.6`. Used for scientific guide drawers, news articles, and help panels.
- **Label & Timestamp:** `Share Tech Mono`, `400` weight, `12px - 14px`, `color: var(--text-secondary)`. For chart axes, UTC indicators, and status pill badges.

### Named Rules
**The UTC Temporal Rule.** All time representations on telemetry charts, data tables, and event logs must default to UTC with explicit `UTC` labeling in `Share Tech Mono`.

---

## Layout

The spatial model is organized around continuous monitoring grids and dual-tier scientific workflows:

- **Navigation Header:** Fixed `64px` navbar (`--navbar-height: 64px`) with `backdrop-filter: blur(12px)`.
- **Telemetry Pair Grid (`.telemetry-grid`):** Two equal columns on desktop (`grid-template-columns: repeat(2, minmax(0, 1fr))`, `gap: 20px`), collapsing gracefully to single-column on viewport `< 640px`.
- **Neutron Split Layout (`.neutron-split-layout`):** 30% control column (min 280px, max 360px) paired with 70% primary chart/world map canvas.
- **Density:** High density. Margins and paddings stay compact (`16px - 20px`) to maximize data viewport without horizontal scrolling.

---

## Elevation & Depth

Depth is conveyed through **tonal stratification** and **optical glow**, never through heavy drop shadows:

- **Layer 0 (Base Canvas):** `#03060C` with astronomical particle / orbit canvas animation on Dashboard home.
- **Layer 1 (HUD Panels):** `#050A14` with `border: 1px solid rgba(52, 152, 219, 0.15)` and `backdrop-filter: blur(8px)`.
- **Layer 2 (Hover & Active Surfaces):** `#0A1628` with subtle edge luminescence (`0 0 20px rgba(52, 152, 219, 0.2)`).
- **Layer 3 (Overlays & Fullscreen):** High-z-index dark scrim with tactical HUD headers (`SciFiFullscreenOverlay`).

### Shadow Vocabulary
- **Card Glow (Ambient):** `box-shadow: 0 0 20px rgba(52, 152, 219, 0.15)` (Active or hovered telemetry card).
- **Deep Card (Resting):** `box-shadow: 0 4px 24px rgba(0, 0, 0, 0.4)` (Standard dark mode card).
- **Status Pulse Glow:** `box-shadow: 0 0 6px currentColor` (Flashing status dot on alerts).

---

## Shapes

- **HUD Bracket Geometry:** Primary cards have **zero border-radius (`border-radius: 0`)** with four absolute-positioned `10px × 10px` L-shaped bracket lines (`border: 2px solid var(--primary)`) on each corner.
- **Status Pills:** Fully rounded pills (`border-radius: 20px`) with semi-transparent backgrounds (`${color}18`) and matching border (`${color}44`).
- **Toolbar Buttons:** Micro-radius (`border-radius: 2px - 4px`) to reinforce the mechanical instrument panel feel.

---

## Components

### 1. Card Container (`<Card />`)
- Sharp corner bracket accents on all 4 corners.
- Uppercase `Orbitron` header with vertical indicator bar (`4px × 12px`).
- Integrated fullscreen expand button (`F11`-style) launching `<SciFiFullscreenOverlay />` with instant ECharts resize triggers.

### 2. Status Badge (`<StatusBadge />`)
- Pill-shaped chip displaying real-time operational readiness.
- Features a pulsing 6px circular LED indicator (`animation: pulse 2s infinite`).
- Variants: `normal` (Green), `warning` (Amber), `danger` (Red), `info` (Blue), `offline` (Grey).

### 3. ECharts Telemetry Canvas
- Background: Transparent (lets the `#050A14` card surface show through).
- Split lines: Hidden or very faint (`rgba(255,255,255,0.06)`).
- Axis Labels: `12px` font in `Share Tech Mono` / `var(--text-secondary)`.
- Tooltip: Rich dark card (`#16161F` in dark, `#FFFFFF` in light) with 1px border and multi-series color markers.

### 4. Dual Month Date Range Picker (`<DualMonthDatePicker />`)
- High-precision telemetry time-travel control.
- Preset chips (`24H`, `3D`, `7D`, `30D`, `Full Range`) in `Share Tech Mono`.

---

## Do's and Don'ts

### Do:
- **Do** use `Orbitron` strictly for titles and headers, always in uppercase with `letter-spacing: 2px`.
- **Do** format all scientific numbers, flux values, and dates with `Share Tech Mono`.
- **Do** keep card borders sharp with HUD corner brackets when creating major dashboard panels.
- **Do** ensure every ECharts option supports both Dark and Light themes via `useWidgetTheme`.
- **Do** use UTC as the default time axis on all time-series plots.

### Don't:
- **Don't** use generic rounded card corners (`border-radius: 16px - 24px`) on scientific telemetry cards; it destroys the mission-control aesthetic.
- **Don't** use pure saturated blues/greens/reds for large background fills; reserve them for data lines, badges, and glows.
- **Don't** mix non-monospace fonts in telemetry readouts where digits will jitter during real-time updates.
- **Don't** create charts without tooltip formatting or export capabilities.
