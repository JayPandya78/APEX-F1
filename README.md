# APEX F1

**Your Formula 1 race-day hub for following sessions, results, and standings—with private watch-party rooms for your crew.**

APEX F1 is a React and TypeScript web application powered by OpenF1 data, with a local Node.js API for account authentication. It presents race information without inventing live timing: a session is labeled live only when its published start and end times include the current time.

## Highlights

- Race overview with session status, upcoming Grand Prix meetings, and championship standings.
- Constructor gallery with available driver portraits and team points.
- Finished-race selector with qualifying pole sitter, Grand Prix winner, official classification, and event points where OpenF1 provides them.
- Searchable driver lineup with portraits, team details, car number, championship position, and points.
- Interactive Three.js garage featuring an original single-seater concept model, orbit and zoom controls, and driver-specific profile and livery updates.
- Account registration, sign-in, session restoration, and sign-out through a SQLite-backed API.
- Private watch-party rooms with six-character invite codes, online member presence, shared chat, and a five-second start-together countdown.
- Official-stream guide; every participant opens their own licensed broadcast separately.

> **Fan project:** APEX F1 is not affiliated with Formula 1, the FIA, or any team. The garage car is an original fan-made concept, not official team CAD. The app does not embed or redistribute race broadcasts.

## Technology

- React 19, TypeScript, and Vite
- Three.js
- Node.js and Express
- SQLite, scrypt password hashing, and JWT sessions in HTTP-only cookies
- OpenF1 API

## Requirements

- Node.js **22.13.0 or newer**
- npm

## Getting started

```bash
git clone <repository-url>
cd APEX-F1
npm install
```

Create a local `.env` file from the example and set a strong secret:

```bash
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Put the generated value in `JWT_SECRET` in `.env`, then start the web app and API:

```bash
npm run dev
```

Vite serves the frontend at `http://127.0.0.1:5173` by default. If that port is already occupied, Vite selects the next available port. The API listens on port `3001` by default.

### Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `JWT_SECRET` | Yes | Strong secret of at least 32 bytes for signing session tokens. Generate a fresh value for each environment. |
| `PORT` | No | API port. Defaults to `3001`. |
| `DATABASE_PATH` | No | SQLite database file. Defaults to `./data/apex-f1.sqlite`. |
| `NODE_ENV` | No | Set to `production` for production settings. |
| `TRUST_PROXY` | No | Set to `1` only when deployed behind a trusted reverse proxy. |

The `.env` file and SQLite database are excluded from Git. Do not commit secrets or local user data.

## Available scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite and the API together. |
| `npm run dev:web` | Start only the Vite frontend. |
| `npm run dev:api` | Start only the API in watch mode. |
| `npm run build` | Type-check and create a production frontend build in `dist/`. |
| `npm run preview` | Preview the built frontend locally. |
| `npm run start` | Start the API server. |
| `npm run lint` | Run Oxlint. |

## Data and limitations

Session, driver, standings, calendar, and result information is fetched from OpenF1. Historical data is publicly available; **live timing requires an OpenF1 paid subscription**. Requests are serialized to respect the API's documented rate limits. Errors are surfaced in the relevant view rather than replaced with fabricated sample timing.

Authentication accounts, watch-party rooms, and chat messages are stored locally in SQLite. Passwords are scrypt-hashed, and signed JWT session tokens are delivered in HTTP-only, same-site cookies. Rooms allow up to 20 signed-in members and expire after six hours. Presence and chat updates are polled every five seconds. For production, use a new strong `JWT_SECRET`, serve the app over HTTPS, and use a deployment with a persistent shared database. The development server binds to localhost; friends on other devices cannot join until the API and frontend are deployed or intentionally exposed on a network.

APEX F1 does not host, embed, capture, or relay race video. Each person must open a licensed broadcaster separately. The shared countdown is a coordination cue and does not control external players. OpenF1 live timing access is separate from broadcast rights.

## Checks

```bash
npm run build
npm run lint
```
