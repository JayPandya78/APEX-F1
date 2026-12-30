export type WatchPartyRoom = {
  code: string
  ownerId: string
  createdAt: number
  expiresAt: number
  countdownAt: number | null
}

export type WatchPartyMember = {
  id: string
  name: string
}

export type WatchPartyMessage = {
  id: number
  userId: string
  name: string
  text: string
  createdAt: number
}

export type WatchPartySnapshot = {
  room: WatchPartyRoom
  members: WatchPartyMember[]
  messages: WatchPartyMessage[]
}

type WatchPartyResponse = Partial<WatchPartySnapshot> & {
  message?: WatchPartyMessage
  error?: string
}

export class WatchPartyApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'WatchPartyApiError'
    this.status = status
  }
}

async function request(
  path: string,
  payload?: Record<string, string | number>,
): Promise<WatchPartyResponse> {
  let response: Response
  try {
    response = await fetch(`/api/watch-party/${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload ?? {}),
    })
  } catch {
    throw new WatchPartyApiError('Cannot reach the watch-party server. Check your connection and try again.', 0)
  }

  const body = await response.json() as WatchPartyResponse
  if (!response.ok) {
    throw new WatchPartyApiError(body.error ?? 'Watch-party request failed.', response.status)
  }
  return body
}

function requireSnapshot(response: WatchPartyResponse): WatchPartySnapshot {
  if (!response.room || !response.members || !response.messages) {
    throw new WatchPartyApiError('The watch-party server returned an incomplete room.', 500)
  }
  return {
    room: response.room,
    members: response.members,
    messages: response.messages,
  }
}

export async function createWatchParty(): Promise<WatchPartySnapshot> {
  return requireSnapshot(await request('rooms'))
}

export async function joinWatchParty(code: string): Promise<WatchPartySnapshot> {
  return requireSnapshot(await request(`rooms/${encodeURIComponent(code)}/join`))
}

export async function heartbeatWatchParty(code: string, after: number): Promise<WatchPartySnapshot> {
  return requireSnapshot(await request(`rooms/${encodeURIComponent(code)}/heartbeat`, { after }))
}

export async function sendWatchPartyMessage(code: string, text: string): Promise<WatchPartyMessage> {
  const response = await request(`rooms/${encodeURIComponent(code)}/messages`, { text })
  if (!response.message) {
    throw new WatchPartyApiError('The watch-party server did not confirm your message.', 500)
  }
  return response.message
}

export async function startWatchPartyCountdown(code: string): Promise<WatchPartySnapshot> {
  return requireSnapshot(await request(`rooms/${encodeURIComponent(code)}/countdown`))
}

export async function leaveWatchParty(code: string): Promise<void> {
  await request(`rooms/${encodeURIComponent(code)}/leave`)
}
