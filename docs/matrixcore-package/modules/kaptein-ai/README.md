# Kaptein AI

AI admin assistant (KapteinChat) that is context-aware with full system knowledge, provides proactive suggestions, supports tool-calling for database queries, and appears as a floating chat in the admin panel.

## Depends On

- Core (database, storage, auth)

## Files Included

### Server

- `server/kaptein-context.ts` — Builds full system context for the AI assistant: current metrics, recent orders, content stats, marketing data, visitor analytics
- `server/kaptein-proactive.ts` — Proactive suggestion engine: analyzes system state and generates actionable recommendations
- `server/kaptein-tools.ts` — Tool-calling definitions for database queries, allowing the AI to fetch real-time data during conversations
- `server/routes/chat.ts` — Chat endpoints for AI assistant, copilot, and ad builder conversations
- `server/routes/kaptein.ts` — Kaptein-specific endpoints: navigation-aware context, reminders, proactive insights

### Client

- `client/src/components/admin/KapteinChat.tsx` — Floating chat component in admin panel with navigation-aware context
- `client/src/components/AICopilotChat.tsx` — AI copilot chat for content editing assistance

## Environment Variables

| Variable | Description |
|----------|-------------|
| `OPENAI_API_KEY` | OpenAI API key for the Kaptein AI assistant |

## Setup

1. Ensure the Core module is installed and configured.
2. Set the `OPENAI_API_KEY` environment variable.
3. Copy the server files into `server/` and client files into `client/src/`.
4. Register the chat and kaptein route modules in `server/routes.ts`.
5. Add the `KapteinChat` component to the admin panel layout for the floating chat interface.

## Features

- Context-aware AI admin assistant with full system knowledge
- Navigation-aware context: assistant knows which admin page you're viewing and adapts responses
- Proactive suggestions engine that analyzes system state and recommends actions
- Tool-calling for real-time database queries during conversations
- Floating chat interface in the admin panel
- AI copilot for content editing assistance
- Reminder system for follow-up tasks
- Understands current metrics: orders, revenue, visitors, content performance, marketing spend
- Conversation history tracking via `ai_conversations` table
- Audit logging of all AI interactions
