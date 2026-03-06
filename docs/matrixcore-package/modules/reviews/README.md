# Reviews

Product review pipeline with moderation workflow and public review display component.

## Depends On

- Core (database, storage, auth)

## Files Included

### Server

- `server/routes/reviews-pipeline.ts` — Product reviews pipeline: review CRUD, moderation workflow, helpful votes, video reviews

### Client

- `client/src/components/ReviewSection.tsx` — Public-facing review display component with ratings and review cards
- `client/src/components/ReviewsTab.tsx` — Admin review management tab with moderation controls

## Environment Variables

| Variable | Description |
|----------|-------------|
| — | No additional environment variables required. Uses Core database configuration. |

## Setup

1. Ensure the Core module is installed and configured.
2. Copy the server files into `server/` and client files into `client/src/`.
3. Register the reviews-pipeline route module in `server/routes.ts`.
4. Add the `ReviewSection` component to product or landing pages where reviews should be displayed.
5. Access the `ReviewsTab` in the admin panel for moderation.

## Features

- Product review submission and management
- Review moderation workflow (approve, reject, flag)
- Helpful vote system for community-driven review ranking
- Video review support
- Review comments
- Public review display component with star ratings
- Admin review management interface with moderation controls
