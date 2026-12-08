# Test App — test.haloandrei.com

A Fastify 5 + TypeScript web application with OAIFlow OAuth sign-in, admin-controlled access, and user activity tracking.

## Overview

- **OAuth SSO**: Sign in via OAIFlow OAuth (Google) — same pattern as other projects in this workspace.
- **Admin & Access Control**: `admin@haloandrei.com` is the admin. Admins can grant/revoke access to other users via email, with a full audit log.
- **Activity Tracking**: Tracks tokens used, nodes created, classrooms attended, and projects accessed for every user.
- **Dashboard & Admin Panel**: Web UI for viewing activity summaries and managing users/grants.

## Architecture

- **Runtime**: Node.js 22+ with `tsx` for TypeScript execution
- **Database**: SQLite (node:sqlite) in WAL mode at `./data/testapp.sqlite`
- **Auth**: OAIFlow OAuth with session verification via `/v1/me`, cached for 30s
- **Server**: Fastify 5 with cookie support

## Configuration

| Env Var | Default | Description |
|---------|---------|-------------|
| `PORT` | `3390` | Server port |
| `DATA_DIR` | `./data` | Database directory |
| `PUBLIC_URL` | `http://test.haloandrei.com` | Public URL for OAuth callbacks |
| `OAIFLOW_BASE` | `https://haloandrei.com` | OAIFlow API base URL |
| `ADMIN_EMAILS` | `admin@haloandrei.com` | Comma-separated admin email list |

## Running

```bash
# Install dependencies
npm install

# Start the development server
npm run server

# Build (type-check + Vite)
npm run build
```

## API Endpoints

- `GET /` — Dashboard (requires auth)
- `GET /admin` — Admin panel (requires admin)
- `GET /api/activity` — Activity snapshot
- `GET /api/users` — List all users
- `POST /api/admin/grant` — Grant access to a user
- `POST /api/admin/revoke` — Revoke access
- `POST /api/logout` — Logout

## Deployment

This app follows the same pattern as other projects in this workspace:
1. Build and run with `npm run server`
2. Configure reverse proxy (Nginx/Caddy) to route `test.haloandrei.com` to the app
3. Set `PUBLIC_URL` to the public-facing URL for OAuth callbacks
