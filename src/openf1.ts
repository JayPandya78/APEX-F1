const API_BASE = 'https://api.openf1.org/v1'
const REQUEST_INTERVAL_MS = 400

let requestQueue: Promise<unknown> = Promise.resolve()
let lastRequestAt = 0

export type OpenF1Session = {
  session_key: number
  meeting_key: number
  year: number
  session_name: string
  date_start: string
  date_end: string
}

export type OpenF1Meeting = {
  meeting_key: number
  meeting_name: string
  circuit_short_name: string
  location: string
  country_name: string
  date_start: string
}

export type OpenF1Driver = {
  driver_number: number
  full_name: string
  name_acronym: string
  team_name: string
  team_colour: string
  headshot_url: string | null
}

export type OpenF1SessionResult = {
  position: number | null
  driver_number: number
  number_of_laps: number | null
  duration: number | string | null
  gap_to_leader: string | null
  dnf: boolean
  dns: boolean
  dsq: boolean
}

export type OpenF1ChampionshipDriver = {
  driver_number: number
  full_name: string
  team_name: string
  points_current: number
  points_start: number
  position_current: number
}

export type OpenF1ChampionshipTeam = {
  team_name: string
  points_current: number
  position_current: number
}

export type OpenF1Position = {
  driver_number: number
  position: number
  date: string
}

export type OpenF1Interval = {
  driver_number: number
  gap_to_leader: string | null
  interval: string | null
  date: string
}

export type RaceWeekend = {
  qualifyingSession: OpenF1Session | null
  qualifyingResults: OpenF1SessionResult[]
  raceResults: OpenF1SessionResult[]
  drivers: OpenF1Driver[]
  championshipDrivers: OpenF1ChampionshipDriver[]
}

export type Championship = {
  drivers: OpenF1ChampionshipDriver[]
  teams: OpenF1ChampionshipTeam[]
  driverInfo: OpenF1Driver[]
}

function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  const queuedRequest = requestQueue.then(async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const wait = REQUEST_INTERVAL_MS - (Date.now() - lastRequestAt)
      if (wait > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, wait))
      }
      if (signal?.aborted) {
        throw new DOMException('The request was aborted.', 'AbortError')
      }
      lastRequestAt = Date.now()

      const response = await fetch(`${API_BASE}${path}`, { signal })
      if (response.status === 429 && attempt < 2) {
        const retryAfter = Number(response.headers.get('Retry-After'))
        const backoff = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1_200 * (attempt + 1)
        await new Promise((resolve) => window.setTimeout(resolve, backoff))
        continue
      }
      if (!response.ok) {
        throw new Error(`OpenF1 request failed (${response.status}) for ${path}`)
      }
      return response.json() as Promise<T>
    }
    throw new Error(`OpenF1 request failed (429) for ${path} after retries`)
  })
  requestQueue = queuedRequest.then(() => undefined, () => undefined)
  return queuedRequest
}

function queryPath(endpoint: string, params: Record<string, string | number>): string {
  const query = new URLSearchParams(
    Object.entries(params).map(([key, value]) => [key, String(value)]),
  )
  return `/${endpoint}?${query.toString()}`
}

export function getSeasonSessions(year: number, signal?: AbortSignal): Promise<OpenF1Session[]> {
  return request(queryPath('sessions', { year }), signal)
}

export function getSeasonMeetings(year: number, signal?: AbortSignal): Promise<OpenF1Meeting[]> {
  return request(queryPath('meetings', { year }), signal)
}

export async function getChampionship(sessionKey: number, signal?: AbortSignal): Promise<Championship> {
  const drivers = await request<OpenF1ChampionshipDriver[]>(
    queryPath('championship_drivers', { session_key: sessionKey }),
    signal,
  )
  const teams = await request<OpenF1ChampionshipTeam[]>(
    queryPath('championship_teams', { session_key: sessionKey }),
    signal,
  )
  const driverInfo = await request<OpenF1Driver[]>(
    queryPath('drivers', { session_key: sessionKey }),
    signal,
  )
  return { drivers, teams, driverInfo }
}

export async function getRaceWeekend(
  raceSession: OpenF1Session,
  signal?: AbortSignal,
): Promise<RaceWeekend> {
  const meetingSessions = await request<OpenF1Session[]>(
    queryPath('sessions', { meeting_key: raceSession.meeting_key }),
    signal,
  )
  const qualifyingSession =
    meetingSessions.find((item) => item.session_name === 'Qualifying') ??
    meetingSessions.find((item) => item.session_name === 'Sprint Qualifying') ??
    null

  const raceResults = await request<OpenF1SessionResult[]>(
    queryPath('session_result', { session_key: raceSession.session_key }),
    signal,
  )
  const qualifyingResults = qualifyingSession
    ? await request<OpenF1SessionResult[]>(
      queryPath('session_result', { session_key: qualifyingSession.session_key }),
      signal,
    )
    : []
  const championship = await getChampionship(raceSession.session_key, signal)

  return {
    qualifyingSession,
    qualifyingResults,
    raceResults,
    drivers: championship.driverInfo,
    championshipDrivers: championship.drivers,
  }
}

export async function getLiveTiming(
  sessionKey: number,
  signal?: AbortSignal,
): Promise<{ positions: OpenF1Position[]; intervals: OpenF1Interval[]; drivers: OpenF1Driver[] }> {
  const positions = await request<OpenF1Position[]>(
    queryPath('position', { session_key: sessionKey }),
    signal,
  )
  const intervals = await request<OpenF1Interval[]>(
    queryPath('intervals', { session_key: sessionKey }),
    signal,
  )
  const drivers = await request<OpenF1Driver[]>(
    queryPath('drivers', { session_key: sessionKey }),
    signal,
  )
  return { positions, intervals, drivers }
}
