# FarmVeda UI redesign handoff

Use this document as the project brief for any AI or designer redesigning FarmVeda. The goal is to refresh the authenticated product UI while preserving the public landing page and every existing feature, workflow, data connection, and interaction.

## Goal and scope

- Redesign the signed-in application experience: its shell, navigation, dashboard, feature screens, dialogs, forms, cards, charts, empty/loading/error states, and responsive layouts.
- Keep the public landing page visually and behaviorally unchanged. Do not edit `src/components/landing/PublicLandingPage.tsx`, `src/components/landing/landing.css`, or landing content in `src/components/landing/InfoPages.tsx`. Do not apply global CSS changes that alter the landing page.
- Repository observation: `PublicLandingPage` is defined in the landing folder, but a code search found no import/use of it in the current app entry flow; unauthenticated users are currently rendered through `AuthPage`. Clarify with the owner which rendered screen they call the landing page before implementation. Keep both the intended landing component and the existing auth screens safe until that is clear.
- Authentication and onboarding screens may receive a refreshed visual treatment only if that is intended as part of the app redesign; preserve all their current flows and auth state behavior. Ask the project owner if the visual boundary for auth is unclear.
- This is a visual and interaction-presentation redesign, not permission to remove, invent, or change product behavior, data semantics, or claims.

## Project and architecture

- Product: FarmVeda, a responsive, mobile-first farm monitoring and irrigation decision-support PWA for Indian farmers. Survam AI is its multilingual voice assistant.
- Frontend: React 18, TypeScript, Vite, Tailwind CSS, Lucide React, Recharts.
- App entry: `src/main.tsx`; app/auth composition: `src/App.tsx`, `src/context/AuthContext.tsx`.
- The signed-in experience is composed in `AppContent` in `src/App.tsx`. It uses a `currentTab` React state value rather than URL routing. Feature content is conditionally rendered by that state.
- Shared UI is in `src/components/common/`; desktop and mobile navigation are in `src/components/navigation/`; feature components live in the correspondingly named folders under `src/components/`.
- Styling uses Tailwind utility classes, `src/index.css`, and some component-specific CSS. Many existing colors are embedded as Tailwind arbitrary-value classes. Audit selector scope carefully before changing global styles.
- Data is local-first using Dexie/IndexedDB (`src/db/`). An optional FastAPI API is enabled through `VITE_API_BASE_URL` and `src/services/apiClient.ts`. Preserve local fallback and API-mode notices/status.
- User language is persisted in localStorage (`farmveda_language`) and shared through `src/i18n/LanguageContext.tsx`. Supported languages are English, Hindi, and Kannada; translations are in `src/i18n/translations.ts`.
- PWA/offline/install behavior uses `public/manifest.json`, `public/sw.js`, `OfflineBanner`, and `InstallPrompt`.

## Screens and navigation that must remain available

The signed-in tab IDs are set in `src/App.tsx`; do not rename/remove them without updating every caller and navigation surface.

| Tab ID | Current component | Purpose / behavior to retain |
| --- | --- | --- |
| `dashboard` | `dashboard/TreeForgeDashboard`, `NextScheduleCard`, `MetricsGrid` | Farm/field context, live metrics, sensor status, weather/soil snapshots, shortcuts, next activity and dashboard navigation. Empty farm/field state must lead to farm setup. |
| `farms` | `farms/FarmList` | View/register/manage farms and fields; open detail/edit flows and associate crop/soil/location information. |
| `sensors` | `sensors/SensorList` | Review sensor status/readings; register sensors; enter manual readings; trigger the explicit simulated ping where available. |
| `analytics` | `analytics/MoistureChart` | Moisture history with timeframe selection, chart/KPIs, target range, and advisory context. Keep chart axes, legend, units, timeframe controls, and responsive readability. |
| `irrigation` | `irrigation/IrrigationPage` | Field moisture status, recommendations/schedules, manual/automatic mode and pump status controls where implemented; preserve confirmation dialogs and simulation/advisory caveats. |
| `weather` | `weather/WeatherOverview` | Forecast/weather context and crop advisory; keep provider unavailable/loading/error states honest. |
| `schedule` | `schedule/ScheduleTimeline` | View, add, edit, delete, and complete farm activities; maintain timeline status and reminders. |
| `insights` | `insights/InsightsList` | Contextual recommendations and navigation to relevant features. |
| `profile` | `profile/UserProfileView` | Farmer details and farm/profile access. |
| `settings` | `settings/SettingsView` | Preferences, voice configuration, data export/import, demo reset, and local data clearing. Keep destructive actions explicit and confirmations intact. |
| `ml-models` | `ml/ModelComparisonDashboard` | Model comparison dashboard. It is reachable from app state even if not shown in the primary navigation. |
| `ml-versioning` | `ml/ModelVersioningDashboard` | Model versioning dashboard; accessible through the mobile More menu. |
| `alerts` | `notifications/NotificationsDashboard` | Notification/alert dashboard and preferences/report/push subscription flows. |

Desktop sidebar currently surfaces dashboard, farms, sensors, analytics, irrigation, weather, schedule, insights, profile, and settings. Mobile bottom navigation surfaces dashboard, farms, sensors, schedule, and a More sheet containing profile, analytics, irrigation, weather, insights, settings, ML versioning, and alerts. Preserve access to every screen on both form factors, even if navigation is reorganized.

## Global UI and workflows

The following appear outside individual tab content. Keep them reachable and functional after redesign:

- `common/Header`: farm and field selectors; search entry point; notification menu; language selector; settings and profile menus; assistant entry point; connectivity state.
- `common/OfflineBanner`: local/offline and optional backend status.
- API error notice with dismissal in `src/App.tsx`.
- `navigation/Sidebar` including collapse behavior, active tab, profile shortcut, and logout.
- `navigation/BottomNav` including More sheet and all secondary destinations.
- Persistent `assistant/FloatingMicButton` and `SurvamAssistantModal`, including conversation history, voice listening/speaking states, text fallback, quick prompts, language behavior, and navigation callbacks.
- `onboarding/OnboardingWizard`: six-step flow (language, farmer details, farm registration, crop/soil, sensor pairing, dashboard launch), persisted completion.
- `common/InstallPrompt`: installability prompt and dismissal behavior.
- Authentication is handled by `AuthPage`, `AuthLayout`, login, signup, and forgot-password forms. Keep auth screen changes separate from landing visuals.
- All existing dialogs/modals and form state: farm registration/details, fields, sensor registration/manual reading, activity editing, notification preferences, and confirmation dialogs.

## Non-negotiable behavior and data rules

1. Preserve all existing controls, callbacks, tab IDs, prop contracts, and user-visible states. A control that currently works must still work after restyling.
2. Keep data writes and reads connected to the current handlers and services. Do not replace real data with hardcoded mock values, delete records, change model assumptions, or bypass IndexedDB/API logic to make a mockup easier.
3. Preserve farm/field selection context throughout dashboard, sensors, analytics, irrigation, weather, alerts, schedule, assistant, and navigation actions.
4. Preserve confirmations for irrigation-related actions and destructive data operations. Recommendations are decision support; they do not actuate a physical pump.
5. Distinguish simulated/demo data from measured data. The sensor simulator is not a hardware integration; weather and assistant behavior may be local/simulated depending on configuration. Do not present synthetic readings or experimental threshold/trend advice as validated predictions.
6. Preserve offline/local-first operation and graceful optional-backend failure behavior. Do not make the UI assume the API is configured or online.
7. Preserve English, Hindi, and Kannada switching, translated labels, and sensible wrapping/spacing for Devanagari and Kannada scripts. Avoid fixed heights or truncation that hides translated text.
8. Keep semantic controls and accessibility: labels, keyboard navigation, visible focus, dialog semantics, Escape/close behavior, screen-reader names, adequate contrast, reduced-motion support, and touch-friendly targets.
9. Keep responsive desktop, tablet, and phone behavior. Respect mobile safe areas and avoid horizontal page overflow, especially for tables, charts, menus, dialogs, and the bottom navigation.
10. Keep empty, loading, disconnected, unavailable, error, success, and confirmation states, not only the ideal populated state.

## Design direction and current system

The existing product direction is farmer-first: clear hierarchy, large readable controls, warm nature-inspired colors, strong contrast, and mobile touch use. Existing documented palette includes forest/primary greens, sage/light green, earth brown, warm cream, amber warnings, and red critical states. Current CSS also contains newer dark forest surfaces and green accents. A redesign can refine or replace the authenticated app visual system, but should stay practical, calm, legible outdoors, and consistent across features.

Recommended design outputs before implementation:

- A compact app-wide token set for color, typography, spacing, radius, elevation, borders, focus, and status colors.
- Shared specifications for navigation, page headers, cards, buttons, fields, selects, tables/lists, charts, alerts, dialogs, and empty/loading/error states.
- Desktop, tablet, and phone layouts for the global shell and each feature screen.
- At least one populated, empty, and error/disconnected state for data-driven areas.
- A mapping from each existing control/handler to its redesigned UI element so no behavior disappears.

## Files to inspect before changing the UI

- Shell and navigation: `src/App.tsx`, `src/components/common/Header.tsx`, `src/components/common/OfflineBanner.tsx`, `src/components/common/InstallPrompt.tsx`, `src/components/navigation/Sidebar.tsx`, `src/components/navigation/BottomNav.tsx`.
- Main screens: `src/components/dashboard/`, `farms/`, `sensors/`, `analytics/`, `irrigation/`, `weather/`, `schedule/`, `insights/`, `notifications/`, `profile/`, `settings/`, `ml/`.
- Assistant/onboarding/auth: `src/components/assistant/`, `onboarding/`, `auth/`.
- Shared types and behavior: `src/types/index.ts`, `src/db/`, `src/services/`, `src/context/`, `src/i18n/`.
- Styling: `src/index.css`, `tailwind.config.js`, component-specific style files.
- Feature overview and caveats: `README.md`, `backend/README.md`.

## Suggested safe implementation workflow

1. Inventory each current screen and interaction before changing its markup. Record actions, state, empty/error/loading states, and navigation destinations.
2. Establish tokens and reusable visual primitives scoped to the authenticated app shell. Do not rely on broad global selectors that leak into the landing page.
3. Restyle incrementally while keeping existing component responsibilities, props, handlers, IDs, and service calls intact. Refactor logic only when necessary and preserve the original behavior.
4. Review desktop and mobile navigation reachability, long translated labels, touch target sizes, chart/table overflow, focus states, dialogs, and offline/backend states.
5. Compare each screen against this feature inventory and inspect a production build. Add or run checks only when requested by the project owner.

## Completion checklist

- [ ] Public landing visuals and interactions are unchanged.
- [ ] Every tab ID and secondary screen remains reachable on desktop and mobile.
- [ ] All existing actions/forms/modals still invoke their original behavior.
- [ ] Farm/field context, local persistence, and optional API behavior remain intact.
- [ ] English/Hindi/Kannada layouts remain legible.
- [ ] Assistant, onboarding, offline status, notifications, and install prompt remain available.
- [ ] Charts, tables, dialogs, empty states, loading states, and errors work at narrow widths.
- [ ] Accessibility and responsive checks are complete.
- [ ] Any behavior change is explicitly listed for owner review instead of being hidden inside the visual redesign.
