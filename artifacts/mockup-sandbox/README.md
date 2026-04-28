# Mockup Sandbox — Design Lab

> **Status:** Design-only sandbox. Not the runtime admin shell.

This Vite project is the isolated preview environment used to iterate on
mockup components in fast feedback loops, without booting the full main app.
It is **not** part of the production runtime and is **not** consumed by
`/admin` in the main app anymore.

## Where the admin shell lives now

As of task #164 ("Endelig flytting INN i hovedappen") the entire admin shell
lives inside the main app:

| Concern              | Location                                             |
| -------------------- | ---------------------------------------------------- |
| Shell + pages        | `client/src/pages/admin/_shell/`                     |
| Hub-aware routing    | `client/src/pages/admin/_routes.ts`                  |
| Page renderer        | `client/src/pages/admin/Page.tsx`                    |
| API hook             | `client/src/hooks/useAdminApi.ts`                    |
| Tailwind source scan | `@source` in `client/src/index.css`                  |
| URL pattern          | `/admin`, `/admin/:hub`, `/admin/:hub/:page`         |

The main app no longer iframes the sandbox for `/admin`. The sandbox is kept
solely as a fast preview surface for visual iteration on mockup components
that have not yet been promoted into the main app.

## What this sandbox is still used for

- Previewing `artifacts/mockup-sandbox/src/components/mockups/*` (review-page,
  partner-portal-vN, ad-mockups, royal-tan-dashboard, vg-artikel-variations,
  etc.) in isolation while iterating on look & feel.
- Quickly building new mockup variants before deciding whether to promote
  them into the main app.

## What this sandbox is **not** used for

- ❌ Serving the live `/admin` UI in the main app — the main app renders the
  shell directly from `client/src/pages/admin/_shell/`.
- ❌ Hosting any code that the main-app runtime imports. The Vite alias
  `@admin-nerve` in the main app's `vite.config.ts` now points at
  `client/src/pages/admin/_shell`, not at this sandbox.

## Promoting a mockup into the main app

When a mockup is ready to ship, move its component(s) into the main-app
shell folder:

```
artifacts/mockup-sandbox/src/components/mockups/<name>/   →   client/src/pages/admin/_shell/
```

Then register it in `client/src/pages/admin/_routes.ts` under the relevant
hub (or expose it via the legacy `/admin/p/<ComponentName>` power-user URL).
