# Fix /admin Route Rendering

## What & Why
Navigating to `/admin` shows the homepage instead of the admin login/dashboard. Investigation confirmed the server-side routing is correct (returns 200, no redirects) and the route pattern matching works. The root cause is the `/admin` route definition using an inline `component` prop (`component={() => ...}`), which creates a new React component type on every render. This causes React to infinitely unmount/remount the lazy-loaded AdminDashboard, preventing it from ever rendering. The other admin routes (`/admin/:tab`, `/admin/review/:articleId`) work correctly because they use the children render function pattern instead.

## Done looks like
- Navigating to `/admin` shows the admin login page when not logged in
- After logging in, the admin dashboard renders correctly
- All existing admin sub-routes (`/admin/ordre`, `/admin/innhold`, etc.) continue working

## Out of scope
- Changes to admin authentication logic
- Changes to admin dashboard UI/features
- Changes to any other routes

## Tasks
1. Change the `/admin` route from the inline `component` prop pattern to the children render function pattern, matching how `/admin/:tab` is already defined
2. Add an error boundary around the admin Suspense blocks to catch and display any loading errors gracefully instead of silently failing
3. Verify the admin login flow works end-to-end (session check → login form → dashboard)

## Relevant files
- `client/src/App.tsx:127-138`
- `client/src/pages/admin/index.tsx:125-133,274-284`
- `client/src/pages/admin/login.tsx`
- `server/auth.ts:143-149`
