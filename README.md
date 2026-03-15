# חי — מערכת ניטור נוכחות קבוצתית

Real-time group presence check PWA for families, hikers, security teams, and more.

## What is Chai?

Chai (חי = "alive" in Hebrew) is a mobile-first PWA where group members confirm they're safe with a single hold-gesture. Silence is the signal — if someone doesn't confirm, the group knows something happened.

**Core mechanics:** Hold-to-confirm presence · SOS button · Missile alerts (Pikud HaOref) · Live Israeli radio for bomb shelters · Group ping protocol (owner sets interval + threshold) · Member approval queue · Push notifications · History timeline

## Stack

- **Client:** Vanilla HTML/CSS/JS PWA (no build step needed)
- **Server:** Node.js + Express + Socket.io + better-sqlite3
- **Push:** Web Push API (VAPID)
- **Alerts:** pikud-haoref-api (Israeli Home Front Command)

## Structure

```
chai-app/
├── client/          # PWA (served as static files by the server)
│   ├── landing.html # Landing page with group creation
│   ├── index.html   # Main app
│   ├── sw.js        # Service worker
│   └── manifest.json
└── server/          # Node.js backend
    └── server.js    # Express + Socket.io + SQLite
```

## Setup

```bash
cd server
npm install
node server.js   # runs on http://localhost:3007
```

The server serves `../client` as static files.

## Development Plan

See [DEVPLAN.md](./DEVPLAN.md) for the full development roadmap.
