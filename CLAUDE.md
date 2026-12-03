# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Vue 3 SPA frontend for the auth API in `../api`. Vite + `vue-router`, PWA via `vite-plugin-pwa`. **No Pinia/Vuex** — state lives in hand-rolled store classes under `src/store/` (`accountStore`, `userStore`, `themeStore`).

- Dev server: `http://localhost:5201`.
- Backend URL comes from `VITE_API_BASE_URL` in `.env` (currently `http://localhost:5101`).
- `@` resolves to `src/`.

## Commands

```sh
npm run dev            # dev server on http://localhost:5201 (alias: npm start)
npm run build
npm run test:e2e       # Playwright e2e (auto-starts the dev server)
npm run test:e2e:ui    # Playwright UI mode
npm run test:coverage  # e2e with istanbul instrumentation (COVERAGE=true)
npx playwright test tests/register.spec.js        # single spec
npx playwright test -g "test name"                # single test by title
```

E2e tests hit the real backend, so Postgres, Mailpit, and the API on 5101 must be running (see `../api/CLAUDE.md`).

## Architecture

- `src/lib/apiClient.js` — fetch wrapper (get/post/put/delete) that attaches the Bearer token from `storage` and pushes errors to the toaster; exported as a singleton built from `VITE_API_BASE_URL`.
- `src/lib/storage.js` — token/local persistence; `src/lib/toasterStore.js` — notifications rendered by `components/Toaster.vue`.
- `src/store/` — store classes take `apiClient` in their constructor and expose reactive state to views.
- `src/views/` — routed pages: `account/` (Login, Register, Account, VerifyEmail, SsoCallback), `Dashboard.vue`, `Users.vue`, `Index.vue`.
- `src/components/` — small in-house UI kit (Button, Card, Table, Text, Password, PieChart, Toaster); no external component library. `main.js` auto-registers every `components/*.vue` globally, so unused files still ship — delete them rather than leaving them around.

## Styling

`src/style.css` is the whole design system, ported from `../../Demo/Web/src/style.css`:

- A `:root` block of **shared tokens** (gaps, margins, radii, font sizes, `--focus-ring`, toast colors, `--on-primary-*` for content sitting on the primary color). These do not vary by theme.
- One block per theme defining the **palette** (`--background-color`, `--surface-color`, `--page-bg`, `--primary-color`, `--text-primary`, `--text-muted`, `--control-bg`, `--control-border-color`, `--success-*`, `--danger-*`, `--shadow-card`, `--shadow-popup`, `--surface-border`, `--radius`, `--font-family`).
- Global `.field` rules that style `> input` / `> select` / `> textarea`. `Text.vue` and `Password.vue` use `class="field text"` / `class="field password"` and carry no scoped CSS of their own.

Component and view styles must consume tokens — no raw hex, `rgba()`, or `px` shadows/borders. Every token defined in `style.css` is used somewhere; if you add one, use it.

The theme ids are **fixed**: the API persists the choice per user and accepts only `light | dark` (`api/internal/account/handler.go`), the DB column is `varchar(10)` (`db/auth/users.sql`), and `index.html` inlines `light` as the pre-boot default to avoid a flash. Adding, renaming, or removing a theme is a full-stack change — keep `THEMES` in `store/themeStore.js` and the `themes` slice in the API in sync. `setTheme` falls back to `THEMES[0]` for an unknown id, so a user row still holding a retired theme renders as light instead of unstyled. The palettes behind the ids track Demo's `bootstrap5` and `bootstrap5-dark`.

## Tests

Playwright specs in `tests/` use page-object models from `tests/pages/` (`LoginPage`, `RegisterPage`, `AccountPage`, `UsersPage`) plus shared `fixtures.js`, `random.js` (unique test data), and `totp.js` (generates authenticator codes for 2FA flows). Only the chromium project is enabled in `playwright.config.js`. Coverage runs use `vite-plugin-istanbul` + `nyc`, collected by `tests/global-teardown.js`.
