# FarmVeda Landing Page Recovery Plan

**Date**: 2026-11-23  
**Current Branch**: `main` (commit 38b25fd)  
**Backup Branch**: `backup/farmveda-before-reset` (read-only)

---

## Executive Summary

The original FarmVeda public landing page **can be recovered independently** while retaining all current backend integration, authentication, and application functionality. The recovery requires restoring ~5 files from backup, adding 2 missing assets, and modifying `App.tsx` to restore the routing logic that shows the landing page for unauthenticated visitors at `/`.

---

## 1. Files to Recover from Backup Branch

| File | Status in Main | Action |
|------|----------------|--------|
| `src/components/landing/PublicLandingPage.tsx` | Missing (entire folder gone) | **Restore** |
| `src/components/landing/landing.css` | Missing | **Restore** |
| `src/components/landing/InfoPages.tsx` | Missing | **Restore** |
| `src/components/auth/AuthLayout.tsx` | Exists (different design) | **Keep current** |
| `src/components/auth/LoginForm.tsx` | Exists (different design) | **Keep current** |
| `src/components/auth/SignUpForm.tsx` | Exists (different design) | **Keep current** |
| `src/components/auth/ForgotPasswordForm.tsx` | Exists (assumed) | **Keep current** |
| `src/context/AuthContext.tsx` | Exists (missing `navigateAuth`, `openWorkspace`) | **Patch** — add two functions |
| `src/index.css` | Exists (different design system) | **Patch** — add landing CSS variables |
| `index.html` | Exists (missing Manrope font, OG tags) | **Patch** — add font preconnect, OG meta |
| `public/farmveda-hero.png` | Missing | **Restore** from backup |
| `public/previews/*.png` (4 files) | Missing | **Restore** from backup |

**Total**: 5 new files + 3 patched files + 5 assets restored

---

## 2. Dependencies & Supporting Styles

### CSS Variables Required (add to `src/index.css` `:root`)
```css
--fv-ivory: #f7f6f0;
--fv-forest: #183d2b;
--fv-forest-deep: #10291d;
--fv-emerald: #347b4c;
--fv-sage: #e4ebe1;
--fv-earth: #917953;
--fv-line: #d9ddd4;
--fv-paper: #eeeee6;
```
These are used exclusively by `landing.css` (scoped to `.public-site`).

### Fonts (add to `index.html`)
```html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&family=Noto+Sans+Devanagari:wght@400;500;600;700&family=Noto+Sans+Kannada:wght@400;500;600;700&display=swap" rel="stylesheet">
```
**Note**: Current main uses `Inter`; backup uses `Manrope` for landing. Both can coexist — landing page uses Manrope via CSS, app uses Inter via Tailwind.

### Assets to Restore
| Asset | Size | Purpose |
|-------|------|---------|
| `public/farmveda-hero.png` | ~200KB | Hero background image (landing + auth pages) |
| `public/previews/dashboard.png` | ~150KB | Landing page screenshot carousel |
| `public/previews/sensors.png` | ~150KB | Landing page screenshot carousel |
| `public/previews/moisture-history.png` | ~150KB | Landing page screenshot carousel |
| `public/previews/irrigation.png` | ~150KB | Landing page screenshot carousel |

---

## 3. Required Changes to Current `App.tsx`

### A. Restore Imports
```tsx
import { PublicLandingPage } from './components/landing/PublicLandingPage';
import { InfoPage } from './components/landing/InfoPages';
```

### B. Restore `App` Component Routing Logic
Replace the current `App` component (lines ~780-835) with logic that:
1. Handles `/privacy` → `<InfoPage kind="privacy" />`
2. Handles `/terms` → `<InfoPage kind="terms" />`
3. Handles `/login`, `/register`, `/forgot-password` → `<AuthPage />`
4. Handles `/` (root) for unauthenticated → `<PublicLandingPage onOpenAuth={openAuth} />`
5. Handles authenticated → `<AppContent />`

### C. Add `openAuth` Helper (from backup)
```tsx
const openAuth = (screen: 'login' | 'signup') => {
  const nextPath = screen === 'signup' ? '/register' : '/login';
  if (window.location.pathname !== nextPath) navigateAuth(screen);
  else setAuthScreen(screen);
};
```

### D. Sync URL Pathname (from backup)
```tsx
const [pathname, setPathname] = useState(window.location.pathname);
useEffect(() => {
  const syncPath = () => setPathname(window.location.pathname);
  window.addEventListener('popstate', syncPath);
  return () => window.removeEventListener('popstate', syncPath);
}, []);
useEffect(() => {
  if (pathname === '/register') setAuthScreen('signup');
  else if (pathname === '/forgot-password') setAuthScreen('forgot_password');
  else if (pathname === '/login') setAuthScreen('login');
}, [pathname, setAuthScreen]);
```

---

## 4. Authentication Compatibility Issues

### Missing Functions in Current `AuthContext.tsx`
The backup `AuthContext` provides two functions that `PublicLandingPage` and `App.tsx` depend on:

| Function | Purpose | Status in Main |
|----------|---------|----------------|
| `navigateAuth(screen)` | Updates `authScreen` state AND pushes `/login` or `/register` to history | Missing |
| `openWorkspace()` | Replaces history to `/` after successful login/signup | Missing |

**Fix**: Add these two functions to current `AuthContext.tsx` (inside `AuthProvider`):

```tsx
const navigateAuth = useCallback((screen: 'login' | 'signup' | 'forgot_password') => {
  const nextPath = screen === 'signup' ? '/register' : screen === 'forgot_password' ? '/forgot-password' : '/login';
  setAuthScreen(screen);
  if (window.location.pathname !== nextPath) {
    window.history.pushState({}, '', nextPath);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
}, []);

const openWorkspace = () => {
  if (window.location.pathname !== '/') {
    window.history.replaceState({}, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
};
```

Then expose them in the context value:
```tsx
value={{
  // ...existing
  navigateAuth,
  // openWorkspace is used internally by login/signup, not exposed
}}
```

**Critical**: The current `login` and `signup` handlers in `AuthContext` **do not call `openWorkspace()`** on success. They must be updated to call `openWorkspace()` after setting the user, otherwise the URL stays at `/login` or `/register` and the user sees the auth form again.

### AuthLayout Compatibility
- **Current main** `AuthLayout` uses dark theme (`bg-[#06180E]`) with glowing backgrounds
- **Backup** `AuthLayout` uses split-screen with hero image on left, form card on right
- **Decision**: **Keep current main `AuthLayout`** — it's a complete redesign that works with the current `LoginForm`/`SignUpForm`. The backup `AuthLayout` expects the old form components' class names.

**Risk**: The landing page's "Sign in" and "Get started" buttons navigate to `/login` and `/register`, which will show the **current main auth forms** (dark theme). This is acceptable — the landing page is the marketing front door; auth is the workspace entry.

---

## 5. Assets That Must Be Restored

Run these commands to extract from backup branch:
```bash
git show backup/farmveda-before-reset:public/farmveda-hero.png > public/farmveda-hero.png
git show backup/farmveda-before-reset:public/previews/dashboard.png > public/previews/dashboard.png
git show backup/farmveda-before-reset:public/previews/sensors.png > public/previews/sensors.png
git show backup/farmveda-before-reset:public/previews/moisture-history.png > public/previews/moisture-history.png
git show backup/farmveda-before-reset:public/previews/irrigation.png > public/previews/irrigation.png
```

Create `public/previews/` directory first.

---

## 6. Potential Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| CSS variable conflicts between landing (ivory/forest) and app (dark/emerald) | Low | Medium | Landing CSS is scoped to `.public-site`; app uses `.app-shell` / `.authenticated-shell` — no overlap |
| `AuthContext` missing `navigateAuth` breaks landing page buttons | High | High | Must patch `AuthContext.tsx` before testing |
| `login`/`signup` not calling `openWorkspace()` leaves user on auth URL | High | High | Must patch `AuthContext.tsx` login/signup handlers |
| Missing `farmveda-hero.png` breaks hero image on landing + auth | Medium | Medium | Restore asset from backup |
| Missing preview images break landing page carousel | Low | Low | Restore assets; carousel degrades gracefully (alt text shown) |
| Font loading (Manrope + Inter) increases bundle | Low | Low | Both preloaded via `<link rel="preconnect">`; acceptable |
| `PublicLandingPage` references `onOpenAuth` callback that expects `navigateAuth` | High | High | Covered by AuthContext patch above |

---

## 7. Verification Steps

After implementation, verify:

1. **Landing Page Loads**: Visit `http://localhost:3000/` unauthenticated → see full landing page
2. **Navigation Works**: 
   - Click "Sign in" → URL becomes `/login`, shows current auth form
   - Click "Get started" → URL becomes `/register`, shows signup form
   - Click nav links (Features, How it works, About) → smooth scroll
3. **Auth Flow Completes**:
   - Sign up with demo data → redirects to `/` (dashboard), authenticated
   - Login with demo account → redirects to `/` (dashboard), authenticated
4. **Privacy/Terms Pages**: Visit `/privacy` and `/terms` → show `InfoPage` content
5. **Assets Load**: Hero image displays; screenshot carousel switches tabs
6. **No Console Errors**: Check browser devtools
7. **Build Passes**: `npm run build` → 0 TypeScript errors
8. **Existing App Works**: Login → full dashboard, sensors, irrigation, etc. all functional

---

## 8. Files Changed Summary

### New Files (from backup)
- `src/components/landing/PublicLandingPage.tsx`
- `src/components/landing/landing.css`
- `src/components/landing/InfoPages.tsx`
- `public/farmveda-hero.png`
- `public/previews/dashboard.png`
- `public/previews/sensors.png`
- `public/previews/moisture-history.png`
- `public/previews/irrigation.png`

### Modified Files (current main)
- `src/App.tsx` — restore routing, imports, `openAuth`, pathname sync
- `src/context/AuthContext.tsx` — add `navigateAuth`, `openWorkspace`; call `openWorkspace()` in `login`/`signup`
- `src/index.css` — add landing CSS variables to `:root`
- `index.html` — add Manrope font preconnect, Open Graph meta tags

---

## 9. Items Needing Your Decision

1. **AuthLayout Design**: Keep current main (dark, full-screen) or restore backup (split-screen with hero)?  
   → *Recommendation: Keep current — it's a deliberate redesign consistent with current auth forms.*

2. **Landing Page Copy Updates**: The task mentions updating specific texts (ML disclaimer, technology pills, screenshot refresh).  
   → *These are content edits to `PublicLandingPage.tsx` after recovery. Do you want them in this recovery, or a separate pass?*

3. **Screenshot Refresh**: The landing page carousel uses old dashboard screenshots.  
   → *Requires running the app, logging into demo account, capturing new screenshots at 360/768/1280/1920. Separate task?*

4. **Font Choice**: Landing uses Manrope; app uses Inter.  
   → *Both loaded — acceptable. Or unify to one font family?*

---

## Conclusion

✅ **The original landing page CAN be recovered independently** without affecting:
- Backend API integration (`apiClient`, FastAPI, PostgreSQL)
- Authentication persistence (sessionStorage, localStorage, JWT)
- Database functionality (Dexie/IndexedDB, migrations)
- All authenticated app screens and features

The recovery is surgical: 5 files restored, 3 files patched, 5 assets added. No backend changes, no database changes, no auth system replacement.

**Estimated effort**: 2-3 hours implementation + 1 hour verification.

---

*Prepared for review. Awaiting approval to proceed with implementation.*
