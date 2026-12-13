# FarmVeda Information Architecture & UX Specification

## 1. Core Architecture Principles

1. **One Feature, One Home**:
   Every feature lives at exactly one primary screen. Elsewhere, it appears only as a compact summary widget rendered by the **same shared component**, using the **same data hook**, linking to its home.
2. **Single Source of Truth**:
   - `useFarmRecommendations(farmId)` is the **only** hook that fetches irrigation recommendations across the entire application.
   - `useWeather(farmId)` is the **only** hook that fetches weather data.
   - Any number shown in two places (e.g. current moisture, 6h need probability, temperature) is strictly identical.
3. **URL-Mirrored Global Farm/Field Context**:
   The active farm and field are stored in a centralized `FarmContext` synchronized with the URL path:
   `https://.../farms/:farmId/fields/:fieldId/:screen` (with query parameters e.g. `?tab=simulate` or `?field=:fieldId`).
   Deep links, page reloads, and browser Back/Forward navigation preserve and update the active selection globally.
4. **Canonical Badge & Vocabulary System**:
   - Statuses: `Irrigate now`, `Irrigate soon`, `Not needed`, `Limited data`, `No recent data`.
   - Freshness: Unified format `Updated X ago` (e.g. `Updated 12m ago`, `Updated 2h ago`).
   - Method Chips: `ML model`, `Rule fallback`, `Safety override`, `Demo data`.
5. **Persistent Shell**:
   - Top Bar: Farm picker, field picker, freshness pill, "Recommend" drawer action, and (for demo accounts) the "Demo data" pill + "Reset demo" trigger.
   - Desktop: Left navigation rail/sidebar.
   - Mobile: Persistent bottom bar and accessible navigation sheet.

---

## 2. Screen Specifications & The "One Question" Framework

### Screen 1: Overview (Dashboard)
- **Primary Question Answered**: *"Does any field need water today?"*
- **The 3–6 Key Numbers (KPIs)**:
  1. *Fields Needing Action*: Count of fields marked `Irrigate now` or `Irrigate soon`.
  2. *Fields with Fresh Data*: Count of fields with valid readings within 24 hours.
  3. *Soonest Action*: Earliest suggested watering duration (e.g. `45 min`) or `None needed`.
  4. *Farm Ambient Temperature*: Live weather/sensor temp in °C (e.g. `31°C`).
  5. *Relative Humidity*: Live humidity in % (e.g. `56%`).
  6. *Rainfall Past 24h*: Accumulated rain in mm (e.g. `0.0 mm`).
- **Problem Rules & Explicit Actions**:
  - *Problem*: Soil moisture is below the crop threshold.
    - *Rule*: Highlight row with red `Irrigate now` badge.
    - *Action*: Button links directly to Irrigation screen: `/farms/:farmId/fields/:fieldId/irrigation`.
  - *Problem*: Sensor reading is >24h old or missing.
    - *Rule*: Render row in hatched grey pattern with `No recent data`.
    - *Action*: "Add manual reading" shortcut navigating to `/farms/:farmId/sensors?action=add-reading&field=:fieldId`.
  - *Problem*: Missing features prevent full ML inference.
    - *Rule*: Amber border with `Limited data` (Rule fallback).
    - *Action*: "Test in Simulator" shortcut pre-filling that field's latest readings.

### Screen 2: Fields (Registry & Field Detail)
- **Primary Question Answered**: *"What are the agronomic conditions and telemetry of each field?"*
- **The 3–6 Key Numbers**:
  1. *Current Soil Moisture* (vs crop threshold tick).
  2. *24h Moisture Change* (±X.X%).
  3. *Field Area & Unit* (e.g. `3.5 Acres`).
  4. *Active Sensor Count & Status*.
- **Structure**:
  - List View: All fields belonging to the active farm.
  - Detail View Tabs:
    - `Overview`: General agronomic info, crop stage, soil type.
    - `Moisture history`: High-resolution historical trend chart (Recharts).
    - `Sensors`: Direct sensor association and recent telemetry.
    - `Irrigation`: Embeds the canonical `RecommendationExplanationPanel`.

### Screen 3: Irrigation (The Authoritative Home for Watering Guidance)
- **Primary Question Answered**: *"When, how much, and why should each field be watered?"*
- **The 3–6 Key Numbers**:
  1. *6h Need Probability* (%).
  2. *Suggested Watering Run Time* (minutes).
  3. *Hours Since Last Irrigation* (hours).
  4. *Recent Irrigation Volume* (min past 24h).
- **Structure**:
  - Tab 1: `Recommendations`: Farm-wide field cards embedding the comprehensive **Why this recommendation** explanation panel.
  - Tab 2: `Schedule`: Automated/manual schedule planner and past irrigation events.
  - Tab 3: `Simulate`: The single canonical home of the Irrigation Model Simulator. Deep-linkable via `?tab=simulate`. Includes "Start from this field's latest readings".

### Screen 4: Weather (The Authoritative Home for Weather)
- **Primary Question Answered**: *"How is the weather affecting the farm's soil moisture and evapotranspiration?"*
- **The 3–6 Key Numbers**:
  1. *Current Temperature* (°C).
  2. *Current Humidity* (% RH).
  3. *Wind Velocity* (km/h).
  4. *Atmospheric Pressure* (hPa).
  5. *Expected 24h Rain* (mm).
  6. *Coordinates Status* (Lat/Lon or missing coordinate alert).
- **Structure**:
  - Live conditions card with coordinate check.
  - 5-day daily forecast strip.
  - Weather influence advisory for field irrigation.

### Screen 5: Sensors (Hardware & Manual Telemetry Registry)
- **Primary Question Answered**: *"Are all field sensors connected and streaming valid readings?"*
- **The 3–6 Key Numbers**:
  1. *Total Registered Sensors*.
  2. *Online / Active Sensors*.
  3. *Stale Sensors (>24h since reading)*.
  4. *Latest Reading Age*.
- **Structure**:
  - Sensor cards linking directly back to their assigned field.
  - Modal/Drawer for Manual Reading Ingestion.

### Screen 6: Assistant (Survam Agricultural AI)
- **Primary Question Answered**: *"What guidance does Survam have for this farm's current conditions?"*
- Accessible as a dedicated view (`/assistant`) and as a quick floating voice/chat modal. Pre-loaded with the active farm and field context.

---

## 3. Deprecations, Removals & Redirects

1. **Obsolete ML Insights View (`/ml-insights`)**:
   - Removed from sidebar and bottom navigation.
   - Any access or URL pointing to `/ml-insights` automatically redirects to `/farms/:farmId/fields/:fieldId/irrigation`.
2. **Orphan Components Removed**:
   - `NextScheduleCard.tsx` (unused).
   - `MetricsGrid.tsx` (unused).
   - `InsightsList.tsx` (consolidated into Overview alerts).
3. **Duplicated Component Consolidation**:
   - `IrrigationRecommendationCard.tsx` replaced by the shared `RecommendationExplanationPanel.tsx`.
   - `RecommendDrawer.tsx` refactored to consume the single `useFarmRecommendations` hook.

---

## 4. Single Source of Truth Data Hooks

```typescript
// Shared Recommendation Hook
export function useFarmRecommendations(farmId?: string) {
  // Returns { data, loading, error, refresh, isDemo }
  // Backed by a module-level SWR / in-memory cache keyed by `recs:${farmId}`.
}

// Shared Weather Hook
export function useWeather(farmId?: string) {
  // Returns { current, forecast, hasCoordinates, loading, error, refresh }
  // Keyed by `weather:${farmId}` with 5-minute deduplicated caching.
}
```

---

## 5. Design System Tokens (Light & Dark Values)

```css
:root {
  /* Warm Paper & Earth Palette (Default) */
  --fv-canvas: #f7f6f0;
  --fv-paper: #eeeee6;
  --fv-card: #ffffff;
  --fv-line: #d9ddd4;
  --fv-line-subtle: #e8ebe4;
  
  --fv-ink: #202a23;
  --fv-ink-soft: #566259;
  --fv-ink-muted: #839187;
  
  --fv-forest-deep: #10291d;
  --fv-forest: #183d2b;
  --fv-emerald: #347b4c;
  --fv-sage: #e4ebe1;
  --fv-earth: #917953;
  
  --fv-danger-bg: #fff5f5;
  --fv-danger-border: #f8b4b4;
  --fv-danger-text: #b3392a;
  
  --fv-warning-bg: #fff9ee;
  --fv-warning-border: #f0ca65;
  --fv-warning-text: #9a6700;
  
  --fv-healthy-bg: #e4ebe1;
  --fv-healthy-border: #c5d7bf;
  --fv-healthy-text: #245237;
  
  --font-base: 'Manrope', -apple-system, BlinkMacSystemFont, sans-serif;
  --text-base: 14px;
}
```
