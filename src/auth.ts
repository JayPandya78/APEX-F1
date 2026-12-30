export type AuthUser = {
  id: string
  name: string
  email: string
  createdAt: string
}

export class AuthApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'AuthApiError'
    this.status = status
  }
}

type AuthResponse = { user?: AuthUser; ok?: boolean; error?: string }

async function request(path: string, method: 'GET' | 'POST', payload?: Record<string, string>): Promise<AuthResponse> {
  let response: Response
  try {
    response = await fetch(`/api/auth/${path}`, {
      method,
      credentials: 'same-origin',
      headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
      body: payload ? JSON.stringify(payload) : undefined,
    })
  } catch {
    throw new AuthApiError('Cannot reach the authentication server. Check that the API is running and try again.', 0)
  }

  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new AuthApiError(`The authentication server returned an invalid response (${response.status}).`, response.status)
  }

  const body = await response.json() as AuthResponse
  if (!response.ok) {
    throw new AuthApiError(body.error ?? 'Authentication request failed.', response.status)
  }
  return body
}

async function requireUser(response: Promise<AuthResponse>): Promise<AuthUser> {
  const body = await response
  if (!body.user) throw new AuthApiError('The authentication server response did not include a user.', 500)
  return body.user
}

export function login(email: string, password: string): Promise<AuthUser> {
  return requireUser(request('login', 'POST', { email, password }))
}

export function register(name: string, email: string, password: string): Promise<AuthUser> {
  return requireUser(request('register', 'POST', { name, email, password }))
}

export function getCurrentUser(): Promise<AuthUser> {
  return requireUser(request('me', 'GET'))
}

export async function logout(): Promise<void> {
  const response = await request('logout', 'POST')
  if (!response.ok) throw new AuthApiError('The authentication server did not confirm sign-out.', 500)
}
