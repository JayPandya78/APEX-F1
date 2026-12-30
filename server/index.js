import 'dotenv/config'
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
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
    path: '/api/auth',
    maxAge: sessionLifetimeMs,
  })
}

function clearSessionCookie(response) {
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
