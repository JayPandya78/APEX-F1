import 'dotenv/config'
import { randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import cookieParser from 'cookie-parser'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import jwt from 'jsonwebtoken'
import { DatabaseSync } from 'node:sqlite'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))
const databasePath = resolve(process.env.DATABASE_PATH ?? './data/apex-f1.sqlite')
const jwtSecret = process.env.JWT_SECRET
const port = Number(process.env.PORT ?? 3001)
const production = process.env.NODE_ENV === 'production'
const sessionCookie = 'apex_session'
const sessionLifetimeMs = 60 * 60 * 1000
const passwordKeyLength = 64
const passwordSaltLength = 16
const scryptParameters = { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const jwtIssuer = 'apex-f1'
const jwtAudience = 'apex-f1-web'

if (!jwtSecret || Buffer.byteLength(jwtSecret) < 32) {
  throw new Error('JWT_SECRET is required and must contain at least 32 bytes. See .env.example.')
}
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error('PORT must be a valid TCP port number.')
}

mkdirSync(dirname(databasePath), { recursive: true })
const database = new DatabaseSync(databasePath)
database.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS watch_rooms (
    code TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    countdown_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS watch_room_members (
    room_code TEXT NOT NULL REFERENCES watch_rooms(code) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    PRIMARY KEY (room_code, user_id)
  );
  CREATE TABLE IF NOT EXISTS watch_room_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_code TEXT NOT NULL REFERENCES watch_rooms(code) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS watch_room_messages_room_id
    ON watch_room_messages (room_code, id);
`)

function derivePasswordKey(password, salt) {
  return new Promise((resolveKey, reject) => {
    scrypt(password, salt, passwordKeyLength, scryptParameters, (error, key) => {
      if (error) reject(error)
      else resolveKey(key)
    })
  })
}

async function hashPassword(password) {
  const salt = randomBytes(passwordSaltLength)
  const key = await derivePasswordKey(password, salt)
  return `scrypt$${scryptParameters.N}$${scryptParameters.r}$${scryptParameters.p}$${salt.toString('hex')}$${key.toString('hex')}`
}

async function verifyPassword(password, storedHash) {
  const [algorithm, cost, blockSize, parallelism, saltHex, keyHex, ...extra] = storedHash.split('$')
  if (
    algorithm !== 'scrypt'
    || cost !== String(scryptParameters.N)
    || blockSize !== String(scryptParameters.r)
    || parallelism !== String(scryptParameters.p)
    || !saltHex
    || !keyHex
    || extra.length
  ) return false

  const salt = Buffer.from(saltHex, 'hex')
  const expectedKey = Buffer.from(keyHex, 'hex')
  if (salt.length !== passwordSaltLength || expectedKey.length !== passwordKeyLength) return false
  const actualKey = await derivePasswordKey(password, salt)
  return timingSafeEqual(actualKey, expectedKey)
}

const dummyPasswordHash = await hashPassword(randomBytes(32).toString('hex'))

function normalizeEmail(value) {
  if (typeof value !== 'string') return null
  const email = value.trim().toLowerCase()
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null
}

function publicUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: row.created_at,
  }
}

function setSessionCookie(response, userId) {
  const token = jwt.sign({}, jwtSecret, {
    algorithm: 'HS256',
    subject: userId,
    issuer: jwtIssuer,
    audience: jwtAudience,
    expiresIn: '1h',
  })
  response.cookie(sessionCookie, token, {
    httpOnly: true,
    secure: production,
    sameSite: 'strict',
    path: '/api',
    maxAge: sessionLifetimeMs,
  })
}

function clearSessionCookie(response) {
  response.clearCookie(sessionCookie, {
    httpOnly: true,
    secure: production,
    sameSite: 'strict',
    path: '/api',
  })
  response.clearCookie(sessionCookie, {
    httpOnly: true,
    secure: production,
    sameSite: 'strict',
    path: '/api/auth',
  })
}

function unauthorized(response) {
  clearSessionCookie(response)
  response.status(401).json({ error: 'Please sign in to continue.' })
}

function requireAuth(request, response, next) {
  const token = request.cookies[sessionCookie]
  if (!token) {
    unauthorized(response)
    return
  }

  let userId
  try {
    const payload = jwt.verify(token, jwtSecret, {
      algorithms: ['HS256'],
      issuer: jwtIssuer,
      audience: jwtAudience,
    })
    if (typeof payload === 'string' || typeof payload.sub !== 'string') {
      unauthorized(response)
      return
    }
    userId = payload.sub
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      unauthorized(response)
      return
    }
    next(error)
    return
  }

  const row = database.prepare(
    'SELECT id, name, email, created_at FROM users WHERE id = ?',
  ).get(userId)
  if (!row) {
    unauthorized(response)
    return
  }

  request.authUser = publicUser(row)
  next()
}

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Try again in 15 minutes.' },
})
const watchRoomCreateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many watch parties created. Try again later.' },
})
const watchRoomMessageLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'You are sending messages too quickly. Try again shortly.' },
})
const watchRoomActionLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many room actions. Try again shortly.' },
})

const watchRoomCodeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const watchRoomLifetimeMs = 6 * 60 * 60 * 1000
const watchRoomPresenceMs = 30 * 1000
const watchRoomMaxMembers = 20

function makeWatchRoomCode() {
  return Array.from({ length: 6 }, () => (
    watchRoomCodeAlphabet[randomInt(watchRoomCodeAlphabet.length)]
  )).join('')
}

function cleanExpiredWatchRooms() {
  database.prepare('DELETE FROM watch_rooms WHERE expires_at <= ?').run(Date.now())
}

function watchRoomCode(value) {
  if (typeof value !== 'string') return null
  const code = value.trim().toUpperCase()
  return /^[A-HJ-NP-Z2-9]{6}$/.test(code) ? code : null
}

function watchRoomRow(code) {
  cleanExpiredWatchRooms()
  return database.prepare(`
    SELECT code, owner_id, created_at, expires_at, countdown_at
    FROM watch_rooms
    WHERE code = ?
  `).get(code)
}

function watchRoomMemberExists(code, userId) {
  return Boolean(database.prepare(`
    SELECT 1
    FROM watch_room_members
    WHERE room_code = ? AND user_id = ?
  `).get(code, userId))
}

function watchRoomSnapshot(room, afterId = 0) {
  const now = Date.now()
  const members = database.prepare(`
    SELECT users.id, users.name
    FROM watch_room_members
    JOIN users ON users.id = watch_room_members.user_id
    WHERE watch_room_members.room_code = ?
      AND watch_room_members.last_seen_at >= ?
    ORDER BY watch_room_members.joined_at ASC
  `).all(room.code, now - watchRoomPresenceMs).map((member) => ({
    id: member.id,
    name: member.name,
  }))

  const messages = afterId > 0
    ? database.prepare(`
      SELECT id, user_id, display_name, body, created_at
      FROM watch_room_messages
      WHERE room_code = ? AND id > ?
      ORDER BY id ASC
      LIMIT 100
    `).all(room.code, afterId)
    : database.prepare(`
      SELECT id, user_id, display_name, body, created_at
      FROM (
        SELECT id, user_id, display_name, body, created_at
        FROM watch_room_messages
        WHERE room_code = ?
        ORDER BY id DESC
        LIMIT 100
      )
      ORDER BY id ASC
    `).all(room.code)

  return {
    room: {
      code: room.code,
      ownerId: room.owner_id,
      createdAt: room.created_at,
      expiresAt: room.expires_at,
      countdownAt: room.countdown_at,
    },
    members,
    messages: messages.map((message) => ({
      id: Number(message.id),
      userId: message.user_id,
      name: message.display_name,
      text: message.body,
      createdAt: message.created_at,
    })),
  }
}

const app = express()
app.set('trust proxy', process.env.TRUST_PROXY === '1')
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      connectSrc: ["'self'", 'https://api.openf1.org'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      formAction: ["'self'"],
      frameAncestors: ["'self'"],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    },
  },
}))
app.use(express.json({ limit: '10kb' }))
app.use(cookieParser())

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok' })
})

app.post('/api/auth/register', authLimiter, async (request, response) => {
  const name = typeof request.body?.name === 'string' ? request.body.name.trim() : ''
  const email = normalizeEmail(request.body?.email)
  const password = request.body?.password
  const passwordLength = typeof password === 'string' ? Array.from(password).length : 0

  if (!name || Array.from(name).length > 80) {
    response.status(400).json({ error: 'Enter a name between 1 and 80 characters.' })
    return
  }
  if (!email) {
    response.status(400).json({ error: 'Enter a valid email address.' })
    return
  }
  if (typeof password !== 'string' || passwordLength < 12 || passwordLength > 128) {
    response.status(400).json({ error: 'Password must be between 12 and 128 characters.' })
    return
  }

  const id = randomUUID()
  const createdAt = new Date().toISOString()
  const passwordHash = await hashPassword(password)
  const result = database.prepare(`
    INSERT OR IGNORE INTO users (id, name, email, password_hash, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, name, email, passwordHash, createdAt)

  if (result.changes === 0) {
    response.status(409).json({ error: 'An account with this email already exists.' })
    return
  }

  const user = { id, name, email, created_at: createdAt }
  setSessionCookie(response, id)
  response.status(201).json({ user: publicUser(user) })
})

app.post('/api/auth/login', authLimiter, async (request, response) => {
  const email = normalizeEmail(request.body?.email)
  const password = request.body?.password
  if (!email || typeof password !== 'string' || password.length > 1024) {
    response.status(400).json({ error: 'Enter a valid email address and password.' })
    return
  }

  const user = database.prepare(`
    SELECT id, name, email, password_hash, created_at
    FROM users
    WHERE email = ?
  `).get(email)
  const passwordMatches = await verifyPassword(password, user?.password_hash ?? dummyPasswordHash)
  if (!user || !passwordMatches) {
    response.status(401).json({ error: 'Email or password is incorrect.' })
    return
  }

  setSessionCookie(response, user.id)
  response.json({ user: publicUser(user) })
})

app.get('/api/auth/me', requireAuth, (request, response) => {
  response.json({ user: request.authUser })
})

app.post('/api/auth/logout', (_request, response) => {
  clearSessionCookie(response)
  response.json({ ok: true })
})

app.post('/api/watch-party/rooms', requireAuth, watchRoomCreateLimiter, (request, response) => {
  cleanExpiredWatchRooms()
  const now = Date.now()
  let code = null

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = makeWatchRoomCode()
    const result = database.prepare(`
      INSERT OR IGNORE INTO watch_rooms (code, owner_id, created_at, expires_at)
      VALUES (?, ?, ?, ?)
    `).run(candidate, request.authUser.id, now, now + watchRoomLifetimeMs)
    if (result.changes > 0) {
      code = candidate
      break
    }
  }

  if (!code) {
    response.status(503).json({ error: 'Could not create a room. Please try again.' })
    return
  }

  database.prepare(`
    INSERT INTO watch_room_members (room_code, user_id, joined_at, last_seen_at)
    VALUES (?, ?, ?, ?)
  `).run(code, request.authUser.id, now, now)

  const room = watchRoomRow(code)
  response.status(201).json(watchRoomSnapshot(room))
})

app.post('/api/watch-party/rooms/:code/join', requireAuth, watchRoomActionLimiter, (request, response) => {
  const code = watchRoomCode(request.params.code)
  const room = code ? watchRoomRow(code) : null
  if (!room) {
    response.status(404).json({ error: 'That watch-party room was not found or has expired.' })
    return
  }

  const now = Date.now()
  database.prepare(`
    DELETE FROM watch_room_members
    WHERE room_code = ? AND last_seen_at < ?
  `).run(code, now - watchRoomPresenceMs)
  const alreadyJoined = watchRoomMemberExists(code, request.authUser.id)
  const memberCount = database.prepare(`
    SELECT COUNT(*) AS count
    FROM watch_room_members
    WHERE room_code = ?
  `).get(code).count
  if (!alreadyJoined && memberCount >= watchRoomMaxMembers) {
    response.status(409).json({ error: 'This room is full. Ask the host to create another room.' })
    return
  }

  database.prepare(`
    INSERT INTO watch_room_members (room_code, user_id, joined_at, last_seen_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (room_code, user_id)
    DO UPDATE SET last_seen_at = excluded.last_seen_at
  `).run(code, request.authUser.id, now, now)

  response.json(watchRoomSnapshot(watchRoomRow(code)))
})

app.post('/api/watch-party/rooms/:code/heartbeat', requireAuth, watchRoomActionLimiter, (request, response) => {
  const code = watchRoomCode(request.params.code)
  const room = code ? watchRoomRow(code) : null
  if (!room || !watchRoomMemberExists(code, request.authUser.id)) {
    response.status(404).json({ error: 'You are no longer in this watch-party room.' })
    return
  }

  const afterId = request.body?.after
  if (afterId !== undefined && (!Number.isSafeInteger(afterId) || afterId < 0)) {
    response.status(400).json({ error: 'Invalid chat cursor.' })
    return
  }

  const now = Date.now()
  database.prepare(`
    UPDATE watch_room_members
    SET last_seen_at = ?
    WHERE room_code = ? AND user_id = ?
  `).run(now, code, request.authUser.id)

  response.json(watchRoomSnapshot(watchRoomRow(code), afterId ?? 0))
})

app.post('/api/watch-party/rooms/:code/messages', requireAuth, watchRoomMessageLimiter, (request, response) => {
  const code = watchRoomCode(request.params.code)
  const room = code ? watchRoomRow(code) : null
  if (!room || !watchRoomMemberExists(code, request.authUser.id)) {
    response.status(404).json({ error: 'Join this watch-party room before sending a message.' })
    return
  }

  const text = typeof request.body?.text === 'string' ? request.body.text.trim() : ''
  const textLength = Array.from(text).length
  if (textLength < 1 || textLength > 400) {
    response.status(400).json({ error: 'Messages must be between 1 and 400 characters.' })
    return
  }

  const now = Date.now()
  const result = database.prepare(`
    INSERT INTO watch_room_messages (room_code, user_id, display_name, body, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(code, request.authUser.id, request.authUser.name, text, now)
  database.prepare(`
    UPDATE watch_room_members
    SET last_seen_at = ?
    WHERE room_code = ? AND user_id = ?
  `).run(now, code, request.authUser.id)

  response.status(201).json({
    message: {
      id: Number(result.lastInsertRowid),
      userId: request.authUser.id,
      name: request.authUser.name,
      text,
      createdAt: now,
    },
  })
})

app.post('/api/watch-party/rooms/:code/countdown', requireAuth, watchRoomActionLimiter, (request, response) => {
  const code = watchRoomCode(request.params.code)
  const room = code ? watchRoomRow(code) : null
  if (!room || !watchRoomMemberExists(code, request.authUser.id)) {
    response.status(404).json({ error: 'Join this watch-party room before starting a countdown.' })
    return
  }

  const countdownAt = Date.now() + 5_000
  database.prepare(`
    UPDATE watch_rooms
    SET countdown_at = ?
    WHERE code = ?
  `).run(countdownAt, code)
  response.json(watchRoomSnapshot(watchRoomRow(code)))
})

app.post('/api/watch-party/rooms/:code/leave', requireAuth, watchRoomActionLimiter, (request, response) => {
  const code = watchRoomCode(request.params.code)
  if (!code) {
    response.status(400).json({ error: 'Enter a valid room code.' })
    return
  }
  database.prepare(`
    DELETE FROM watch_room_members
    WHERE room_code = ? AND user_id = ?
  `).run(code, request.authUser.id)
  response.json({ ok: true })
})

app.use('/api', (_request, response) => {
  response.status(404).json({ error: 'API route not found.' })
})

if (production) {
  const buildDirectory = resolve(projectRoot, 'dist')
  app.use(express.static(buildDirectory, { index: false }))
  app.use((request, response, next) => {
    if (request.method === 'GET' && !request.path.startsWith('/api/')) {
      response.sendFile(resolve(buildDirectory, 'index.html'), (error) => {
        if (error) next(error)
      })
      return
    }
    next()
  })
}

app.use((error, _request, response, next) => {
  console.error('Unhandled APEX F1 server error:', error)
  if (response.headersSent) {
    next(error)
    return
  }
  response.status(500).json({ error: 'An internal server error occurred.' })
})

const host = process.env.HOST ?? (production ? '0.0.0.0' : '127.0.0.1')
const server = app.listen(port, host, () => {
  console.log(`APEX F1 API listening on http://${host}:${port}`)
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close(() => {
      database.close()
      process.exit(0)
    })
  })
}
