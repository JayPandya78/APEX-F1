import { Suspense, lazy, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import {
  getChampionship,
  getLiveTiming,
  getRaceWeekend,
  getSeasonMeetings,
  getSeasonSessions,
  type OpenF1ChampionshipDriver,
  type OpenF1ChampionshipTeam,
  type OpenF1Driver,
  type OpenF1Interval,
  type OpenF1Meeting,
  type OpenF1Position,
  type OpenF1Session,
  type RaceWeekend,
} from './openf1'
import { AuthApiError, getCurrentUser, login as loginAccount, logout as logoutAccount, register as registerAccount, type AuthUser } from './auth'
import { createWatchParty, joinWatchParty } from './watchParty'
import { WatchPartyRoom } from './WatchPartyRoom'
import './App.css'

const CarViewer = lazy(() => import('./CarViewer').then((module) => ({ default: module.CarViewer })))

type Page = 'Overview' | 'Live timing' | 'Finished races' | 'Standings' | 'Calendar' | 'Drivers' | 'Garage' | 'Teams' | 'Watch race' | 'Watch party'
type AuthMode = 'login' | 'register'
type IconName = 'grid' | 'timer' | 'calendar' | 'helmet' | 'trophy' | 'users' | 'car' | 'chart' | 'play' | 'search' | 'chevron' | 'arrow' | 'plus' | 'close' | 'copy' | 'check' | 'flag' | 'radio' | 'menu'

type Driver = {
  position: number
  name: string
  code: string
  team: string
  color: string
  time: string
  points: number
  car: string
  powerUnit: string
  number: number
  headshotUrl: string | null
}

type Team = { name: string; short: string; color: string; points: number; wins?: number }

function safeTeamColor(value: string | null | undefined): string {
  const color = value?.replace(/^#/, '')
  return color && /^[0-9a-f]{6}$/i.test(color) ? `#${color}` : '#d3ff5a'
}

function mapDrivers(
  rows: OpenF1ChampionshipDriver[],
  driverInfo: OpenF1Driver[],
): Driver[] {
  const infoByNumber = new Map(driverInfo.map((driver) => [driver.driver_number, driver]))
  return rows
    .slice()
    .sort((left, right) => left.position_current - right.position_current)
    .map((row, index) => {
      const info = infoByNumber.get(row.driver_number)
      return {
        position: row.position_current || index + 1,
        name: row.full_name || info?.full_name || `Driver ${row.driver_number}`,
        code: info?.name_acronym || String(row.driver_number),
        team: row.team_name || info?.team_name || 'Unknown team',
        color: safeTeamColor(info?.team_colour),
        time: '—',
        points: row.points_current,
        car: 'Not listed',
        powerUnit: 'Not listed',
        number: row.driver_number,
        headshotUrl: info?.headshot_url ?? null,
      }
    })
}

function mapTeams(rows: OpenF1ChampionshipTeam[], driverInfo: OpenF1Driver[]): Team[] {
  const colors = new Map<string, string>()
  for (const driver of driverInfo) {
    if (driver.team_name && !colors.has(driver.team_name)) {
      colors.set(driver.team_name, safeTeamColor(driver.team_colour))
    }
  }
  return rows
    .slice()
    .sort((left, right) => left.position_current - right.position_current)
    .map((row) => ({
      name: row.team_name,
      short: row.team_name.slice(0, 3).toUpperCase(),
      color: colors.get(row.team_name) ?? '#d3ff5a',
      points: row.points_current,
    }))
}

function formatRaceDate(date: string): string {
  return new Intl.DateTimeFormat(undefined, { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(date))
}

function latestByDriver<T extends { driver_number: number; date: string }>(rows: T[]): Map<number, T> {
  const latest = new Map<number, T>()
  for (const row of rows) {
    const current = latest.get(row.driver_number)
    if (!current || row.date > current.date) latest.set(row.driver_number, row)
  }
  return latest
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'An unexpected error occurred.'
}

const SEASON_YEAR = new Date().getUTCFullYear()

const navItems: { label: Page; icon: IconName }[] = [
  { label: 'Overview', icon: 'grid' },
  { label: 'Live timing', icon: 'timer' },
  { label: 'Finished races', icon: 'flag' },
  { label: 'Standings', icon: 'chart' },
  { label: 'Calendar', icon: 'calendar' },
  { label: 'Drivers', icon: 'helmet' },
  { label: 'Garage', icon: 'car' },
  { label: 'Teams', icon: 'trophy' },
  { label: 'Watch race', icon: 'play' },
  { label: 'Watch party', icon: 'users' },
]

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true as const }
  switch (name) {
    case 'grid': return <svg {...common}><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></svg>
    case 'timer': return <svg {...common}><circle cx="12" cy="13" r="8.5" /><path d="M12 8v5l3.5 2M9 2.5h6M19.2 5.8l1.3-1.3" /></svg>
    case 'calendar': return <svg {...common}><rect x="3.5" y="5" width="17" height="16" rx="2" /><path d="M7.5 3v4M16.5 3v4M3.5 10h17M8 14h.01M12 14h.01M16 14h.01M8 17.5h.01M12 17.5h.01" /></svg>
    case 'helmet': return <svg {...common}><path d="M4 14.5a8 8 0 1 1 16 0v2a1.5 1.5 0 0 1-1.5 1.5H7a3 3 0 0 1-3-3z" /><path d="M4.5 13.5h10a2 2 0 0 1 2 2v2M9 7.5a5 5 0 0 0-3.5 4" /></svg>
    case 'trophy': return <svg {...common}><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 7H4v2a4 4 0 0 0 4 4M17 7h3v2a4 4 0 0 1-4 4" /></svg>
    case 'users': return <svg {...common}><path d="M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM17 4.2a3.5 3.5 0 0 1 0 6.8M21 20v-1.5a4 4 0 0 0-3-3.87" /></svg>
    case 'car': return <svg {...common}><path d="m3 15 1.5-5a2 2 0 0 1 1.9-1.4h11.2a2 2 0 0 1 1.9 1.4L21 15v4h-2v-2H5v2H3zM5 14h14M7 8.5l1.5-3h7l1.5 3M6.5 15.5h.01M17.5 15.5h.01" /></svg>
    case 'chart': return <svg {...common}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>
    case 'play': return <svg {...common}><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="m10 9 5 3-5 3z" fill="currentColor" stroke="none" /></svg>
    case 'search': return <svg {...common}><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
    case 'chevron': return <svg {...common}><path d="m9 18 6-6-6-6" /></svg>
    case 'arrow': return <svg {...common}><path d="M5 12h14M13 6l6 6-6 6" /></svg>
    case 'plus': return <svg {...common}><path d="M12 5v14M5 12h14" /></svg>
    case 'close': return <svg {...common}><path d="m6 6 12 12M18 6 6 18" /></svg>
    case 'copy': return <svg {...common}><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></svg>
    case 'check': return <svg {...common}><path d="m5 12 4 4L19 6" /></svg>
    case 'flag': return <svg {...common}><path d="M5 21V4m0 1c5-4 9 4 14 0v10c-5 4-9-4-14 0" /></svg>
    case 'radio': return <svg {...common}><circle cx="12" cy="12" r="2" /><path d="M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M8 8a5.7 5.7 0 0 0 0 8M16 8a5.7 5.7 0 0 1 0 8" /></svg>
    case 'menu': return <svg {...common}><path d="M4 6h16M4 12h16M4 18h16" /></svg>
  }
}

export function TrackMap() {
  return (
    <svg className="track-map" viewBox="0 0 500 230" role="img" aria-label="Illustration of the Marina Bay street circuit">
      <defs><filter id="track-glow"><feGaussianBlur stdDeviation="5" result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter></defs>
      <path className="track-shadow" d="M80 52 120 39 159 47 176 73 206 73 217 56 250 57 270 79 303 80 321 61 357 62 375 82 402 83 416 110 397 130 401 155 378 173 344 172 330 194 293 190 274 207 248 187 222 192 204 170 174 171 160 149 133 154 119 132 91 135 77 111 96 92Z" />
      <path className="track-line" d="M80 52 120 39 159 47 176 73 206 73 217 56 250 57 270 79 303 80 321 61 357 62 375 82 402 83 416 110 397 130 401 155 378 173 344 172 330 194 293 190 274 207 248 187 222 192 204 170 174 171 160 149 133 154 119 132 91 135 77 111 96 92Z" />
      <circle className="track-dot track-dot-a" cx="81" cy="52" r="5" />
      <circle className="track-dot track-dot-b" cx="250" cy="57" r="5" />
      <circle className="track-dot track-dot-c" cx="401" cy="155" r="5" />
      <text x="66" y="35">START</text><text x="264" y="48">SECTOR 2</text><text x="408" y="166">SECTOR 3</text>
    </svg>
  )
}

export function CarIllustration({ driver }: { driver: Driver }) {
  return (
    <svg className="car-illustration" viewBox="0 0 780 360" role="img" aria-label={`Original illustration of the ${driver.team} ${driver.car}`}>
      <defs>
        <linearGradient id="car-body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".35" /><stop offset=".32" stopColor={driver.color} /><stop offset="1" stopColor={driver.color} stopOpacity=".62" /></linearGradient>
        <linearGradient id="car-wing" x1="0" y1="0" x2="1" y2="1"><stop stopColor={driver.color} /><stop offset="1" stopColor="#16171a" /></linearGradient>
        <radialGradient id="car-stage-glow"><stop stopColor={driver.color} stopOpacity=".2" /><stop offset="1" stopColor={driver.color} stopOpacity="0" /></radialGradient>
        <filter id="car-shadow"><feGaussianBlur stdDeviation="12" /></filter>
      </defs>
      <ellipse cx="392" cy="248" rx="320" ry="88" fill="url(#car-stage-glow)" />
      <ellipse cx="392" cy="282" rx="270" ry="22" fill="#000" opacity=".7" filter="url(#car-shadow)" />
      <g className="car-wheel">
        <rect x="198" y="120" width="89" height="92" rx="24" transform="rotate(-8 242 166)" />
        <circle cx="243" cy="166" r="24" /><circle cx="243" cy="166" r="14" />
        <rect x="204" y="228" width="90" height="91" rx="24" transform="rotate(7 249 273)" />
        <circle cx="249" cy="273" r="24" /><circle cx="249" cy="273" r="14" />
        <rect x="508" y="105" width="93" height="96" rx="25" transform="rotate(5 554 153)" />
        <circle cx="554" cy="153" r="25" /><circle cx="554" cy="153" r="15" />
        <rect x="508" y="224" width="94" height="96" rx="25" transform="rotate(-5 555 272)" />
        <circle cx="555" cy="272" r="25" /><circle cx="555" cy="272" r="15" />
      </g>
      <g className="car-wing">
        <path d="M78 210 187 201 203 219 188 236 73 229Z" fill="url(#car-wing)" />
        <path d="m97 215 83-5-5 7-78 5Z" fill={driver.color} />
        <path d="m614 126 88-8 11 8-7 29-95-4Z" fill="url(#car-wing)" />
        <path d="m622 132 81-6-1 8-79 4Z" fill={driver.color} />
        <path d="m649 153 15 1-3 29-16-1ZM164 222l14-1-1 21-14-1Z" fill="#25262a" stroke="#77777b" />
      </g>
      <path className="car-shell" d="m139 207 45-17 66-8 31 10 42-5 34-31 82-11 51 13 45 24 75 1 34-19 58-4 20 12-3 12-64 8-29 19-65-7-31 19-62-13-54 4-32 15-55-8-40 14-58-14-50 4-30 12-46-9-26-12Z" fill="url(#car-body)" />
      <path d="m205 204 69-11 28 9-18 20-48 5-31-10Z" fill="#0c0d0f" opacity=".8" />
      <path d="m314 201 41-8 32-28 52-9-9 17-36 19-36 21-45 7Z" fill={driver.color} />
      <path d="m361 185 30-25 40-7-12 12-35 21Z" fill="#fff" opacity=".34" />
      <path d="m453 162 43 10 37 24-48-4-46-12Z" fill="#121316" opacity=".72" />
      <path d="m376 209 83-9 46 10-25 17-63-9-45 9-43-4Z" fill="#101114" opacity=".68" />
      <path d="m531 201 54 5 30-16 48-6-28 20-31 16-64-8Z" fill={driver.color} />
      <path d="m318 202 16 2-10 15-20-3ZM592 207l26 2-12 10-24-3Z" fill="#dfe6ef" opacity=".82" />
      <path d="m410 155 7-20 21-4 17 8-1 20-21 8Z" fill="#151619" stroke="#e2e5e9" strokeOpacity=".7" strokeWidth="2" />
      <path d="m420 146 13-13 12 7-3 15-12 7Z" fill={driver.color} />
      <path d="m426 139 7-8 7 3-2 8Z" fill="#dedede" />
      <path d="m412 133 9-18 40-6 15 8-7 9-32-2-11 13Z" fill="none" stroke="#f1f1f2" strokeOpacity=".8" strokeWidth="4" />
      <path d="m389 220 15 2-7 10-16-2ZM464 216l16 2-8 11-15-2Z" fill="#d9d9d9" />
      <path d="m156 211 29-10 19 1-21 12-24 5Z" fill="#f4f4f4" opacity=".86" />
      <text x="474" y="197" className="car-number">{driver.code}</text>
      <text x="332" y="218" className="car-brand">APEX</text>
      <g className="car-aero-line"><path d="m206 237 31 7M514 238l39 8M199 120l88 92M508 105l93 96" /></g>
    </svg>
  )
}

function PointsTable({ drivers, teams, loading, error, seasonYear }: { drivers: Driver[]; teams: Team[]; loading: boolean; error: string | null; seasonYear: number }) {
  const [category, setCategory] = useState<'drivers' | 'teams'>('drivers')
  return (
    <div className="points-page">
      <section className="content-panel points-panel">
        <div className="panel-heading"><div><div className="eyebrow">OPENF1 CHAMPIONSHIP · {seasonYear}</div><h2>Championship standings</h2></div><div className="session-tabs points-tabs" role="tablist" aria-label="Standings category"><button role="tab" aria-selected={category === 'drivers'} className={category === 'drivers' ? 'session-tab-active' : ''} onClick={() => setCategory('drivers')}>Drivers</button><button role="tab" aria-selected={category === 'teams'} className={category === 'teams' ? 'session-tab-active' : ''} onClick={() => setCategory('teams')}>Constructors</button></div></div>
        {error && <p className="data-error" role="alert">{error}</p>}
        <div className="points-table-wrap"><table className="points-table"><thead><tr><th>POS</th><th>{category === 'drivers' ? 'DRIVER' : 'CONSTRUCTOR'}</th><th>{category === 'drivers' ? 'TEAM' : 'CLASSIFICATION'}</th><th>POINTS</th><th>GAP</th></tr></thead><tbody>{loading && <tr><td className="empty-results" colSpan={5}>Loading OpenF1 championship data…</td></tr>}{!loading && category === 'drivers' && drivers.map((driver, index) => <tr key={driver.number}><td className="points-position">{String(index + 1).padStart(2, '0')}</td><td><span className="points-name"><i style={{ background: driver.color }} />{driver.name}<small>{driver.code}</small></span></td><td className="points-team">{driver.team}</td><td className="points-value">{driver.points}</td><td className="points-gap">{index === 0 ? '—' : `−${drivers[0].points - driver.points}`}</td></tr>)}{!loading && category === 'teams' && teams.map((team, index) => <tr key={team.short}><td className="points-position">{String(index + 1).padStart(2, '0')}</td><td><span className="points-name"><i style={{ background: team.color }} />{team.name}</span></td><td className="points-team">Constructor</td><td className="points-value">{team.points}</td><td className="points-gap">{index === 0 ? '—' : `−${teams[0].points - team.points}`}</td></tr>)}{!loading && !error && (category === 'drivers' ? drivers : teams).length === 0 && <tr><td className="empty-results" colSpan={5}>Championship standings are not available yet.</td></tr>}</tbody></table></div>
        <div className="standings-footer"><Icon name="flag" size={14} /><span>OFFICIAL CHAMPIONSHIP DATA</span><span>{seasonYear} SEASON</span></div>
      </section>
      <section className="points-key"><div className="points-key-heading"><span className="eyebrow">HOW POINTS WORK</span><h2>Every place counts.</h2><p>Points are awarded to the top 10 finishers at a Grand Prix.</p></div><div className="points-scales"><div><span>GRAND PRIX</span><strong>25 <i>·</i> 18 <i>·</i> 15 <i>·</i> 12 <i>·</i> 10 <i>·</i> 8 <i>·</i> 6 <i>·</i> 4 <i>·</i> 2 <i>·</i> 1</strong><small>1st through 10th place</small></div><div><span>SPRINT</span><strong>8 <i>·</i> 7 <i>·</i> 6 <i>·</i> 5 <i>·</i> 4 <i>·</i> 3 <i>·</i> 2 <i>·</i> 1</strong><small>1st through 8th place</small></div></div><p className="points-note">Fastest-lap bonus points were removed from the F1 scoring system starting in 2025.</p></section>
      <p className="data-note"><span className="info-mark">i</span> Standings reflect the latest completed session available from OpenF1.</p>
    </div>
  )
}

function DriverLineup({ drivers, loading, error, selectedDriverCode, onSelectDriver }: {
  drivers: Driver[]
  loading: boolean
  error: string | null
  selectedDriverCode: string
  onSelectDriver: (code: string) => void
}) {
  const selectedDriver = drivers.find((driver) => driver.code === selectedDriverCode) ?? drivers[0]

  return (
    <section className="content-panel">
      <div className="panel-heading"><div><div className="eyebrow">THE GRID · {SEASON_YEAR}</div><h2>Driver lineup</h2></div><span className="panel-meta">{drivers.length} DRIVERS</span></div>
      {loading && <p className="empty-state">Loading OpenF1 driver data…</p>}
      {error && <p className="data-error" role="alert">{error}</p>}
      <div className="driver-cards">
        {drivers.map((driver) => (
          <button
            type="button"
            className={`driver-card ${selectedDriver?.number === driver.number ? 'driver-card-selected' : ''}`}
            key={driver.number}
            style={{ '--team-color': driver.color } as CSSProperties}
            aria-label={`Show ${driver.name} stats`}
            aria-pressed={selectedDriver?.number === driver.number}
            onClick={() => onSelectDriver(driver.code)}
          >
            {driver.headshotUrl && <img className="driver-card-photo" src={driver.headshotUrl} alt="" loading="lazy" />}
            <span className="driver-card-top"><span>#{driver.number}</span><span>{driver.code}</span></span>
            <span className="driver-card-name">{driver.name.split(' ')[0]}<br /><strong>{driver.name.split(' ').slice(1).join(' ')}</strong></span>
            <span className="driver-card-team"><i />{driver.team}</span>
            <span className="driver-card-action">VIEW DRIVER STATS</span>
            <span className="driver-card-points">{driver.points}<small> PTS</small></span>
          </button>
        ))}
      </div>
      {selectedDriver && (
        <section className="lineup-profile" aria-live="polite" style={{ '--team-color': selectedDriver.color } as CSSProperties}>
          {selectedDriver.headshotUrl
            ? <img className="lineup-profile-photo" src={selectedDriver.headshotUrl} alt={`${selectedDriver.name} portrait`} />
            : <div className="lineup-profile-photo lineup-profile-initial">{selectedDriver.code.slice(0, 1)}</div>}
          <div className="lineup-profile-heading">
            <span className="eyebrow">DRIVER PROFILE</span>
            <h3>{selectedDriver.name}</h3>
            <p>{selectedDriver.team} · {selectedDriver.code}</p>
          </div>
          <dl className="lineup-profile-stats">
            <div><dt>CHAMPIONSHIP POSITION</dt><dd>P{selectedDriver.position}</dd></div>
            <div><dt>POINTS</dt><dd>{selectedDriver.points}</dd></div>
            <div><dt>CAR NUMBER</dt><dd>#{selectedDriver.number}</dd></div>
            <div><dt>TEAM</dt><dd>{selectedDriver.team}</dd></div>
          </dl>
        </section>
      )}
    </section>
  )
}

function TeamShowcase({ teams, drivers, loading, error, seasonYear }: {
  teams: Team[]
  drivers: Driver[]
  loading: boolean
  error: string | null
  seasonYear: number
}) {
  return (
    <section className="team-showcase" aria-labelledby="team-showcase-title">
      <div className="team-showcase-heading">
        <div>
          <span className="eyebrow">THE GRID · {seasonYear} CONSTRUCTORS</span>
          <h2 id="team-showcase-title">Meet the teams.</h2>
          <p>Every team on the grid, with its drivers and championship points.</p>
        </div>
        {!loading && !error && <span className="team-showcase-count">{teams.length} TEAMS</span>}
      </div>
      {error && <p className="data-error" role="alert">{error}</p>}
      {loading && <p className="team-showcase-empty">Loading official team lineups…</p>}
      {!loading && !error && teams.length === 0 && <p className="team-showcase-empty">Team imagery and standings are not available yet.</p>}
      {!loading && !error && teams.length > 0 && (
        <div className="team-showcase-grid">
          {teams.map((team, index) => {
            const teamDrivers = drivers.filter((driver) => driver.team === team.name).slice(0, 2)
            return (
              <article className="team-showcase-card" key={team.name} style={{ '--team-color': team.color } as CSSProperties}>
                <div className="team-showcase-meta"><span>CONSTRUCTOR · P{String(index + 1).padStart(2, '0')}</span><strong>{team.points}<small> PTS</small></strong></div>
                <div className="team-showcase-title">
                  <span className="team-showcase-crest" aria-hidden="true">{team.short}</span>
                  <h3>{team.name}</h3>
                </div>
                <div className="team-showcase-portraits">
                  {teamDrivers.length > 0 ? teamDrivers.map((driver) => (
                    <div className="team-showcase-driver" key={driver.number}>
                      {driver.headshotUrl
                        ? <img src={driver.headshotUrl} alt={`${driver.name}, ${team.name}`} loading="lazy" />
                        : <span className="team-showcase-initial" aria-hidden="true">{driver.code.slice(0, 1)}</span>}
                      <span className="team-showcase-number">#{driver.number}</span>
                      <strong>{driver.name}</strong>
                    </div>
                  )) : <p>Driver portraits are not available.</p>}
                </div>
                <span className="team-showcase-watermark" aria-hidden="true">{team.short}</span>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

function Garage({ drivers, selectedDriver, onSelectDriver }: { drivers: Driver[]; selectedDriver?: Driver; onSelectDriver: (code: string) => void }) {
  return (
    <div className="garage-page">
      <section className="garage-stage">
        <div className="garage-stage-top"><div><span className="eyebrow">APEX GARAGE · INTERACTIVE 3D</span><h2>{selectedDriver?.team ?? 'Formula One'}<span>{selectedDriver ? ` / #${selectedDriver.number}` : ''}</span></h2></div><span className="viewer-label"><i /> DRAG · ZOOM · SPIN</span></div>
        <Suspense fallback={<div className="car-viewer-loading">Loading interactive 3D model…</div>}><CarViewer teamName={selectedDriver?.team ?? 'Formula One'} teamColor={selectedDriver?.color ?? '#d3ff5a'} driverNumber={selectedDriver?.number ?? 0} driverName={selectedDriver?.name ?? 'Select a driver'} /></Suspense>
        {selectedDriver ? <div className="garage-specs"><div><span>MODEL</span><strong>Original 3D concept</strong></div><div><span>CHASSIS</span><strong>Not listed by OpenF1</strong></div><div><span>TEAM</span><strong>{selectedDriver.team}</strong></div><div><span>DRIVER</span><strong>{selectedDriver.name}</strong></div></div> : <div className="empty-state">Loading official driver data…</div>}
      </section>
      <section className="garage-driver-panel"><div className="eyebrow">PICK YOUR DRIVER</div><h2>Who's in the cockpit?</h2><div className="garage-driver-list">{drivers.map((driver) => <button key={driver.number} className={`garage-driver ${selectedDriver?.number === driver.number ? 'garage-driver-active' : ''}`} onClick={() => onSelectDriver(driver.code)}><span className="garage-driver-number" style={{ color: driver.color }}>#{driver.number}</span><span><strong>{driver.name}</strong><small>{driver.team}</small></span><Icon name="chevron" size={15} /></button>)}</div>{selectedDriver && <div className="driver-spotlight" style={{ '--team-color': selectedDriver.color } as CSSProperties}>{selectedDriver.headshotUrl ? <img className="driver-portrait" src={selectedDriver.headshotUrl} alt={`${selectedDriver.name} portrait`} /> : <div className="driver-portrait">{selectedDriver.code.slice(0, 1)}</div>}<span className="eyebrow">DRIVER PROFILE</span><strong>{selectedDriver.name}</strong><span>{selectedDriver.code} · CHAMPIONSHIP POSITION {String(selectedDriver.position).padStart(2, '0')}</span><div className="spotlight-stat"><b>{selectedDriver.points}</b><small>POINTS</small><b>#{selectedDriver.number}</b><small>CAR NUMBER</small></div></div>}</section>
    </div>
  )
}

function FinishedRaces({ races, meetings, selectedRaceKey, onSelectRace, details, loading, error }: {
  races: OpenF1Session[]
  meetings: OpenF1Meeting[]
  selectedRaceKey: number | null
  onSelectRace: (key: number) => void
  details: RaceWeekend | null
  loading: boolean
  error: string | null
}) {
  const race = races.find((item) => item.session_key === selectedRaceKey) ?? races[0]
  const meeting = race ? meetings.find((item) => item.meeting_key === race.meeting_key) : undefined
  const driverByNumber = new Map((details?.drivers ?? []).map((driver) => [driver.driver_number, driver]))
  const championshipByNumber = new Map((details?.championshipDrivers ?? []).map((driver) => [driver.driver_number, driver]))
  const winner = details?.raceResults.find((result) => result.position === 1)
  const pole = details?.qualifyingResults.find((result) => result.position === 1)
  const winnerInfo = winner ? driverByNumber.get(winner.driver_number) : undefined
  const poleInfo = pole ? driverByNumber.get(pole.driver_number) : undefined
  const winnerStanding = winner ? championshipByNumber.get(winner.driver_number) : undefined
  const winnerPoints = winnerStanding ? winnerStanding.points_current - winnerStanding.points_start : null
  const classification = (details?.raceResults ?? [])
    .filter((result) => result.position !== null || result.dnf || result.dns || result.dsq)
    .slice()
    .sort((left, right) => (left.position ?? Number.MAX_SAFE_INTEGER) - (right.position ?? Number.MAX_SAFE_INTEGER))

  return <section className="finished-page"><div className="content-panel finished-panel">
    <div className="panel-heading"><div><div className="eyebrow">COMPLETED GRAND PRIX</div><h2>Finished races</h2></div><label className="race-select-label">SELECT RACE<select value={race?.session_key ?? ''} onChange={(event) => onSelectRace(Number(event.target.value))}>{races.map((item) => { const itemMeeting = meetings.find((entry) => entry.meeting_key === item.meeting_key); return <option value={item.session_key} key={item.session_key}>{itemMeeting?.meeting_name ?? 'Grand Prix'} · {formatRaceDate(item.date_start)}</option> })}</select></label></div>
    {race && <div className="race-result-heading"><div><span className="eyebrow">{formatRaceDate(race.date_start)} · {race.year}</span><h3>{meeting?.meeting_name ?? 'Grand Prix'}</h3><p>{meeting?.circuit_short_name ?? meeting?.location ?? 'Circuit information unavailable'}</p></div><span className="result-status"><i /> FINISHED</span></div>}
    {error && <p className="data-error" role="alert">{error}</p>}
    {loading && <div className="empty-state">Loading qualifying and race classifications…</div>}
    {!loading && !error && details && <>
      <div className="winner-cards">
        <article className="winner-card pole-card"><span className="eyebrow">QUALIFYING · POLE POSITION</span><strong>{poleInfo?.full_name ?? (pole ? `Driver #${pole.driver_number}` : 'Result unavailable')}</strong><small>{details.qualifyingSession?.session_name ?? 'Qualifying'} · {poleInfo?.team_name ?? ''}</small><span className="winner-badge">P1</span></article>
        <article className="winner-card gp-winner-card"><span className="eyebrow">GRAND PRIX WINNER</span><strong>{winnerInfo?.full_name ?? (winner ? `Driver #${winner.driver_number}` : 'Result unavailable')}</strong><small>{winnerInfo?.team_name ?? ''} · FINISHED P1</small><span className="winner-points">{winnerPoints === null || winnerPoints < 0 ? '—' : winnerPoints}<small>RACE PTS</small></span></article>
      </div>
      <div className="result-classification"><div className="panel-heading"><div><div className="eyebrow">OFFICIAL CLASSIFICATION</div><h3>Grand Prix results</h3></div></div><div className="result-table-wrap"><table className="points-table"><thead><tr><th>POS</th><th>DRIVER</th><th>TEAM</th><th>LAPS</th><th>RACE PTS</th></tr></thead><tbody>{classification.map((result) => { const info = driverByNumber.get(result.driver_number); const standing = championshipByNumber.get(result.driver_number); const points = standing ? standing.points_current - standing.points_start : null; const status = result.dsq ? 'DSQ' : result.dns ? 'DNS' : result.dnf ? 'DNF' : `P${result.position}`; return <tr key={result.driver_number}><td className="points-position">{status}</td><td><span className="points-name"><i style={{ background: safeTeamColor(info?.team_colour) }} />{info?.full_name ?? `Driver #${result.driver_number}`}</span></td><td className="points-team">{info?.team_name ?? '—'}</td><td className="points-team">{result.number_of_laps ?? '—'}</td><td className="points-value">{points === null || points < 0 ? '—' : points}</td></tr> })}</tbody></table></div></div>
      <p className="data-note"><span className="info-mark">i</span> Race points are calculated from OpenF1 championship totals before and after the selected event; “—” means unavailable.</p>
    </>}
    {!races.length && <div className="empty-state">No completed Grand Prix sessions are available for this season.</div>}
  </div></section>
}

function WatchGuide({ onWatchParty }: { onWatchParty: () => void }) {
  return (
    <div className="watch-guide-page">
      <section className="broadcast-card"><div className="broadcast-scanlines" /><div className="broadcast-copy"><span className="eyebrow"><span className="eyebrow-line" /> YOUR RACE. YOUR OFFICIAL STREAM.</span><h2>Lights out.<br /><span>On your screen.</span></h2><p>Watch the race through F1 TV or your local licensed broadcaster. Keep APEX F1 open beside the stream for timing and the race-day dashboard.</p><a className="button-primary" href="https://www.formula1.com/en/subscribe-to-f1-tv" target="_blank" rel="noreferrer">Explore F1 TV <Icon name="arrow" size={16} /></a><small>Availability and subscriptions vary by region.</small></div><div className="broadcast-screen"><div className="screen-top"><span><i /> APEX RACE COMPANION</span><span>NO VIDEO EMBEDDED</span></div><div className="screen-center"><div className="screen-play"><Icon name="play" size={25} /></div><span>WATCH THROUGH AN AUTHORIZED BROADCASTER</span></div><div className="screen-bars"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div></div></section>
      <section className="watch-steps"><div className="watch-step"><span>01 / OPEN YOUR STREAM</span><h3>Use your official service</h3><p>Open F1 TV or the licensed broadcaster available in your country in a separate tab or app.</p></div><div className="watch-step"><span>02 / KEEP APEX OPEN</span><h3>Follow the race here</h3><p>Use the timing tower, driver standings, and circuit overview alongside the broadcast.</p></div><div className="watch-step"><span>03 / BRING YOUR FRIENDS</span><h3>Start a watch party</h3><p>Share a room invite to coordinate your group. Your friends need their own access to the official stream.</p><button className="text-link" onClick={onWatchParty}>Open watch party <Icon name="arrow" size={14} /></button></div></section>
      <p className="data-note"><span className="info-mark">i</span> APEX F1 does not host or redistribute race broadcasts. There is no synchronized video player in this prototype.</p>
    </div>
  )
}

function AuthScreen({ mode, onModeChange, onAuthenticated, serviceError, onRetry }: {
  mode: AuthMode
  onModeChange: (mode: AuthMode) => void
  onAuthenticated: (user: AuthUser) => void
  serviceError: string | null
  onRetry: () => void
}) {
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'error' | 'info'; message: string } | null>(null)
  const isRegistering = mode === 'register'

  function switchMode(nextMode: AuthMode) {
    setNotice(null)
    onModeChange(nextMode)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isRegistering && password !== confirmPassword) {
      setNotice({ kind: 'error', message: 'Your passwords do not match. Please check them and try again.' })
      return
    }
    setSubmitting(true)
    setNotice(null)
    try {
      const user = isRegistering
        ? await registerAccount(fullName, email, password)
        : await loginAccount(email, password)
      onAuthenticated(user)
    } catch (error) {
      setNotice({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Authentication failed. Please try again.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-screen">
      <section className="auth-story">
        <div className="auth-brand" aria-label="APEX F1">
          <span className="brand-mark"><span /><span /><span /></span>
          <span className="brand-word">APEX<span>F1</span></span>
        </div>
        <div className="auth-story-copy">
          <span className="eyebrow"><span className="eyebrow-line" /> YOUR RACE. YOUR PEOPLE.</span>
          <h1>Stay close<br />to the <em>action.</em></h1>
          <p>Follow the championship, explore the grid, and bring your crew along for every race weekend.</p>
        </div>
        <div className="auth-story-footer"><span>FORMULA ONE · {SEASON_YEAR}</span><span>THE PADDOCK, REIMAGINED</span></div>
        <div className="auth-story-glow" />
      </section>
      <section className="auth-panel">
        <div className="auth-mobile-brand" aria-label="APEX F1">
          <span className="brand-mark"><span /><span /><span /></span>
          <span className="brand-word">APEX<span>F1</span></span>
        </div>
        <div className="auth-form-heading">
          <span className="eyebrow">{isRegistering ? 'JOIN THE GRID' : 'WELCOME BACK'}</span>
          <h2>{isRegistering ? 'Create your account.' : 'Sign in to APEX.'}</h2>
          <p>{isRegistering ? 'Set up your fan profile to get started.' : 'Pick up where your race weekend left off.'}</p>
        </div>
        <div className="auth-mode-switch" role="tablist" aria-label="Account access">
          <button type="button" role="tab" aria-selected={!isRegistering} className={!isRegistering ? 'auth-mode-active' : ''} onClick={() => switchMode('login')}>Sign in</button>
          <button type="button" role="tab" aria-selected={isRegistering} className={isRegistering ? 'auth-mode-active' : ''} onClick={() => switchMode('register')}>Create account</button>
        </div>
        {serviceError && <p className="auth-notice auth-notice-error" role="alert">{serviceError} <button type="button" onClick={onRetry}>Retry connection</button></p>}
        <form className="auth-form" onSubmit={submit}>
          {isRegistering && <label>Full name<input autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Your name" required /></label>}
          <label>Email address<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required /></label>
          <label>Password
            <span className="auth-password-field">
              <input type={showPassword ? 'text' : 'password'} autoComplete={isRegistering ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 12 characters" minLength={12} maxLength={128} required />
              <button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-pressed={showPassword}>{showPassword ? 'Hide' : 'Show'}</button>
            </span>
          </label>
          {isRegistering && <label>Confirm password<input type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Enter your password again" minLength={12} maxLength={128} required /></label>}
          {notice && <p className={`auth-notice auth-notice-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.message}</p>}
          <button className="button-primary auth-submit" type="submit" disabled={submitting}>{submitting ? 'Please wait…' : isRegistering ? 'Create account' : 'Sign in'} {!submitting && <Icon name="arrow" size={15} />}</button>
        </form>
        <p className="auth-disclaimer">Your password is one-way hashed. Sign-in sessions use a secure, HTTP-only cookie.</p>
      </section>
    </main>
  )
}

function App() {
  const [activePage, setActivePage] = useState<Page>('Overview')
  const [authMode, setAuthMode] = useState<AuthMode>('login')
  const [authUser, setAuthUser] = useState<AuthUser | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [authRetry, setAuthRetry] = useState(0)
  const [logoutError, setLogoutError] = useState<string | null>(null)
  const [signingOut, setSigningOut] = useState(false)
  const [search, setSearch] = useState('')
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle')
  const [inviteInput, setInviteInput] = useState('')
  const [joinStatus, setJoinStatus] = useState<'idle' | 'invalid' | 'error' | 'joined'>('idle')
  const [selectedDriverCode, setSelectedDriverCode] = useState('')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [roomModalOpen, setRoomModalOpen] = useState(false)
  const [roomCode, setRoomCode] = useState('')
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null)
  const [roomCreatePending, setRoomCreatePending] = useState(false)
  const [roomCreateError, setRoomCreateError] = useState<string | null>(null)
  const [joinRoomError, setJoinRoomError] = useState<string | null>(null)
  const [sessions, setSessions] = useState<OpenF1Session[]>([])
  const [meetings, setMeetings] = useState<OpenF1Meeting[]>([])
  const [nextYearMeetings, setNextYearMeetings] = useState<OpenF1Meeting[]>([])
  const [feedLoading, setFeedLoading] = useState(true)
  const [feedError, setFeedError] = useState<string | null>(null)
  const [calendarError, setCalendarError] = useState<string | null>(null)
  const [feedRetry, setFeedRetry] = useState(0)
  const [championshipResult, setChampionshipResult] = useState<{ sessionKey: number; data: { drivers: OpenF1ChampionshipDriver[]; teams: OpenF1ChampionshipTeam[]; driverInfo: OpenF1Driver[] } } | null>(null)
  const [championshipFailure, setChampionshipFailure] = useState<{ sessionKey: number; message: string } | null>(null)
  const [liveTimingResult, setLiveTimingResult] = useState<{ sessionKey: number; data: { positions: OpenF1Position[]; intervals: OpenF1Interval[]; drivers: OpenF1Driver[] } } | null>(null)
  const [liveTimingFailure, setLiveTimingFailure] = useState<{ sessionKey: number; message: string } | null>(null)
  const [selectedRaceKeyInput, setSelectedRaceKeyInput] = useState<number | null>(null)
  const [raceResult, setRaceResult] = useState<{ sessionKey: number; data: RaceWeekend } | null>(null)
  const [raceFailure, setRaceFailure] = useState<{ sessionKey: number; message: string } | null>(null)
  const [clock, setClock] = useState(() => Date.now())
  const searchInputRef = useRef<HTMLInputElement>(null)
  const seasonYear = SEASON_YEAR

  useEffect(() => {
    let active = true
    void getCurrentUser()
      .then((user) => {
        if (active) {
          setAuthUser(user)
          setAuthError(null)
        }
      })
      .catch((error: unknown) => {
        if (!active) return
        setAuthUser(null)
        setAuthError(error instanceof AuthApiError && error.status === 401 ? null : errorMessage(error))
      })
      .finally(() => {
        if (active) setAuthReady(true)
      })
    return () => {
      active = false
    }
  }, [authRetry])

  useEffect(() => {
    let disposed = false
    let activeController: AbortController | null = null
    const loadSchedule = async () => {
      activeController?.abort()
      const controller = new AbortController()
      activeController = controller
      try {
        const [seasonSessions, seasonMeetings] = await Promise.all([
          getSeasonSessions(seasonYear, controller.signal),
          getSeasonMeetings(seasonYear, controller.signal),
        ])
        if (disposed || controller.signal.aborted) return
        setSessions(seasonSessions)
        setMeetings(seasonMeetings)
        setFeedError(null)
        setFeedLoading(false)
        try {
          const upcoming = await getSeasonMeetings(seasonYear + 1, controller.signal)
          if (!disposed && !controller.signal.aborted) {
            setNextYearMeetings(upcoming)
            setCalendarError(null)
          }
        } catch (error) {
          if (!disposed && !controller.signal.aborted) setCalendarError(errorMessage(error))
        }
      } catch (error) {
        if (!disposed && !controller.signal.aborted) {
          setFeedError(errorMessage(error))
          setFeedLoading(false)
        }
      }
    }
    void loadSchedule()
    const refreshId = window.setInterval(() => void loadSchedule(), 60_000)
    return () => {
      disposed = true
      activeController?.abort()
      window.clearInterval(refreshId)
    }
  }, [feedRetry, seasonYear])

  useEffect(() => {
    const clockId = window.setInterval(() => setClock(Date.now()), 15_000)
    return () => window.clearInterval(clockId)
  }, [])

  const completedRaces = useMemo(
    () => sessions
      .filter((item) => item.session_name === 'Race' && Date.parse(item.date_end) < clock)
      .sort((left, right) => Date.parse(right.date_start) - Date.parse(left.date_start)),
    [sessions, clock],
  )
  const activeSession = useMemo(
    () => sessions.find((item) => Date.parse(item.date_start) <= clock && Date.parse(item.date_end) >= clock) ?? null,
    [sessions, clock],
  )
  const latestCompletedRace = completedRaces[0]
  const latestRaceKey = latestCompletedRace?.session_key ?? null
  const championship = latestRaceKey !== null && championshipResult?.sessionKey === latestRaceKey
    ? championshipResult.data
    : null
  const championshipError = latestRaceKey !== null && championshipFailure?.sessionKey === latestRaceKey
    ? championshipFailure.message
    : null
  const championshipLoading = latestRaceKey !== null && championship === null && championshipError === null

  useEffect(() => {
    if (latestRaceKey === null) return
    const controller = new AbortController()
    void getChampionship(latestRaceKey, controller.signal)
      .then((data) => {
        setChampionshipResult({ sessionKey: latestRaceKey, data })
        setChampionshipFailure(null)
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setChampionshipFailure({ sessionKey: latestRaceKey, message: errorMessage(error) })
        }
      })
    return () => controller.abort()
  }, [latestRaceKey, feedRetry])

  const activeSessionKey = activeSession?.session_key ?? null
  const liveTiming = activeSessionKey !== null && liveTimingResult?.sessionKey === activeSessionKey
    ? liveTimingResult.data
    : null
  const liveTimingError = activeSessionKey !== null && liveTimingFailure?.sessionKey === activeSessionKey
    ? liveTimingFailure.message
    : null
  const liveTimingStatus = activeSessionKey === null
    ? 'idle'
    : liveTimingError
      ? 'error'
      : liveTiming
        ? 'ready'
        : 'loading'
  useEffect(() => {
    if (activeSessionKey === null) return
    let disposed = false
    const controller = new AbortController()
    const poll = async () => {
      try {
        const data = await getLiveTiming(activeSessionKey, controller.signal)
        if (!disposed) {
          setLiveTimingResult({ sessionKey: activeSessionKey, data })
          setLiveTimingFailure(null)
        }
      } catch (error) {
        if (!disposed && !controller.signal.aborted) {
          setLiveTimingFailure({ sessionKey: activeSessionKey, message: errorMessage(error) })
        }
      }
    }
    void poll()
    const pollId = window.setInterval(() => void poll(), 10_000)
    return () => {
      disposed = true
      controller.abort()
      window.clearInterval(pollId)
    }
  }, [activeSessionKey])

  const selectedRaceKey = selectedRaceKeyInput !== null && completedRaces.some((item) => item.session_key === selectedRaceKeyInput)
    ? selectedRaceKeyInput
    : completedRaces[0]?.session_key ?? null
  const raceDetails = selectedRaceKey !== null && raceResult?.sessionKey === selectedRaceKey
    ? raceResult.data
    : null
  const raceError = selectedRaceKey !== null && raceFailure?.sessionKey === selectedRaceKey
    ? raceFailure.message
    : null
  const raceLoading = activePage === 'Finished races' && selectedRaceKey !== null && raceDetails === null && raceError === null

  useEffect(() => {
    if (activePage !== 'Finished races' || !selectedRaceKey) return
    if (raceResult?.sessionKey === selectedRaceKey || raceFailure?.sessionKey === selectedRaceKey) return
    const selectedRace = sessions.find((item) => item.session_key === selectedRaceKey && item.session_name === 'Race' && Date.parse(item.date_end) < Date.now())
    if (!selectedRace) return
    const controller = new AbortController()
    void getRaceWeekend(selectedRace, controller.signal)
      .then((data) => {
        setRaceResult({ sessionKey: selectedRaceKey, data })
        setRaceFailure(null)
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setRaceFailure({ sessionKey: selectedRaceKey, message: errorMessage(error) })
        }
      })
    return () => controller.abort()
  }, [activePage, selectedRaceKey, sessions, raceResult?.sessionKey, raceFailure?.sessionKey])

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [])

  const seasonDrivers = useMemo(
    () => mapDrivers(championship?.drivers ?? [], championship?.driverInfo ?? []),
    [championship],
  )
  const seasonTeams = useMemo(
    () => mapTeams(championship?.teams ?? [], championship?.driverInfo ?? []),
    [championship],
  )
  const timingDrivers = useMemo(() => {
    if (!liveTiming) return []
    const latestPositions = latestByDriver(liveTiming.positions)
    const latestIntervals = latestByDriver(liveTiming.intervals)
    const liveDriverInfo = new Map(liveTiming.drivers.map((driver) => [driver.driver_number, driver]))
    const championshipPoints = new Map(seasonDrivers.map((driver) => [driver.number, driver.points]))
    return Array.from(latestPositions.values())
      .filter((row) => Number.isFinite(row.position))
      .sort((left, right) => left.position - right.position)
      .map((row) => {
        const info = liveDriverInfo.get(row.driver_number)
        const interval = latestIntervals.get(row.driver_number)
        return {
          position: row.position,
          name: info?.full_name ?? `Driver ${row.driver_number}`,
          code: info?.name_acronym ?? String(row.driver_number),
          team: info?.team_name ?? 'Unknown team',
          color: safeTeamColor(info?.team_colour),
          time: row.position === 1 ? 'LEADER' : interval?.gap_to_leader ?? '—',
          points: championshipPoints.get(row.driver_number) ?? 0,
          car: 'Not listed',
          powerUnit: 'Not listed',
          number: row.driver_number,
          headshotUrl: info?.headshot_url ?? null,
        }
      })
  }, [liveTiming, seasonDrivers])
  const filteredDrivers = useMemo(
    () => seasonDrivers.filter((driver) => `${driver.name} ${driver.code} ${driver.team}`.toLowerCase().includes(search.toLowerCase())),
    [seasonDrivers, search],
  )
  const filteredLiveDrivers = useMemo(
    () => timingDrivers.filter((driver) => `${driver.name} ${driver.code} ${driver.team}`.toLowerCase().includes(search.toLowerCase())),
    [timingDrivers, search],
  )
  const selectedDriver = seasonDrivers.find((driver) => driver.code === selectedDriverCode) ?? seasonDrivers[0]
  const calendarMeetings = useMemo(
    () => [...meetings, ...nextYearMeetings]
      .filter((meeting) => Date.parse(meeting.date_start) >= clock && !/testing/i.test(meeting.meeting_name))
      .sort((left, right) => Date.parse(left.date_start) - Date.parse(right.date_start)),
    [meetings, nextYearMeetings, clock],
  )
  const currentMeeting = activeSession
    ? [...meetings, ...nextYearMeetings].find((meeting) => meeting.meeting_key === activeSession.meeting_key)
    : calendarMeetings[0] ?? (latestCompletedRace
      ? [...meetings, ...nextYearMeetings].find((meeting) => meeting.meeting_key === latestCompletedRace.meeting_key)
      : undefined)
  const appError = feedError ?? calendarError ?? championshipError ?? liveTimingError ?? raceError

  async function createRoom() {
    if (roomCreatePending || activeRoomCode) return
    setRoomCreatePending(true)
    setRoomCreateError(null)
    try {
      const created = await createWatchParty()
      setRoomCode(created.room.code)
      setActiveRoomCode(created.room.code)
      setCopyStatus('idle')
    } catch (error) {
      setRoomCreateError(errorMessage(error))
    } finally {
      setRoomCreatePending(false)
    }
  }

  async function joinRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const code = inviteInput.trim().replace(/\s/g, '').toUpperCase()
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      setJoinStatus('invalid')
      return
    }
    setJoinRoomError(null)
    try {
      const joined = await joinWatchParty(code)
      setInviteInput(code)
      setActiveRoomCode(joined.room.code)
      setJoinStatus('joined')
    } catch (error) {
      setJoinRoomError(errorMessage(error))
      setJoinStatus('error')
    }
  }

  async function copyRoomCode() {
    try {
      await navigator.clipboard.writeText(roomCode)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('error')
    }
  }

  function retryOpenF1() {
    setFeedLoading(true)
    setFeedError(null)
    setCalendarError(null)
    setChampionshipFailure(null)
    setLiveTimingFailure(null)
    setRaceFailure(null)
    setFeedRetry((value) => value + 1)
  }

  function handleAuthenticated(user: AuthUser) {
    setAuthUser(user)
    setAuthError(null)
    setLogoutError(null)
    setAuthMode('login')
  }

  async function handleSignOut() {
    setSigningOut(true)
    setLogoutError(null)
    try {
      await logoutAccount()
      setAuthUser(null)
      setActiveRoomCode(null)
      setAuthMode('login')
    } catch (error) {
      setLogoutError(errorMessage(error))
    } finally {
      setSigningOut(false)
    }
  }

  const pageDescription: Record<Page, string> = {
    Overview: 'Your front-row seat to the season.',
    'Live timing': 'Every lap. Every gap. At a glance.',
    'Finished races': 'Qualifying pole, Grand Prix winners, and points from completed races.',
    Standings: 'The points battle, from lights out to the flag.',
    Calendar: 'The road to the championship.',
    Drivers: 'The people behind the wheel.',
    Garage: 'Meet the drivers. Get to know their machines.',
    Teams: 'The fight for the constructors’ crown.',
    'Watch race': 'Your race stream stays with its official broadcaster.',
    'Watch party': 'Make race day a team sport.',
  }

  if (!authReady) return <main className="auth-loading" role="status">Checking your APEX F1 session…</main>
  if (!authUser) return <AuthScreen mode={authMode} onModeChange={setAuthMode} onAuthenticated={handleAuthenticated} serviceError={authError} onRetry={() => { setAuthReady(false); setAuthRetry((value) => value + 1) }} />

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNavOpen ? 'sidebar-open' : ''}`}>
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); setActivePage('Overview') }} aria-label="Apex F1 home">
          <span className="brand-mark"><span /><span /><span /></span>
          <span className="brand-word">APEX<span>F1</span></span>
        </a>
        <div className="sidebar-season"><span className="season-dot" /> SEASON HUB <span className="season-year">{String(seasonYear).slice(-2)}</span></div>
        <nav className="main-nav" aria-label="Main navigation">
          <span className="nav-caption">RACE CENTER</span>
          {navItems.map(({ label, icon }) => (
            <button key={label} className={`nav-link ${activePage === label ? 'nav-link-active' : ''}`} onClick={() => { setActivePage(label); setMobileNavOpen(false) }}>
              <Icon name={icon} size={17} /><span>{label}</span>{label === 'Live timing' && <i className="nav-live-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-promo">
            <div className="promo-icon"><Icon name="radio" size={17} /></div>
            <p>Race day is better<br />with your crew.</p>
            <button onClick={() => {
              if (activeRoomCode) setActivePage('Watch party')
              else {
                setRoomCode('')
                setRoomCreateError(null)
                setRoomModalOpen(true)
              }
            }}>{activeRoomCode ? 'Open your room' : 'Create a room'} <Icon name="arrow" size={14} /></button>
            <div className="promo-orbit promo-orbit-one" /><div className="promo-orbit promo-orbit-two" />
          </div>
          <div className="sidebar-profile">
            <div className="avatar">{authUser.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</div>
            <div className="profile-copy"><strong>{authUser.name}</strong><span>Signed in · APEX F1</span>{logoutError && <span className="profile-auth-error" role="alert">{logoutError}</span>}</div>
            <button className="profile-logout" type="button" onClick={() => void handleSignOut()} disabled={signingOut}>{signingOut ? '…' : 'Sign out'}</button>
          </div>
        </div>
      </aside>

      {mobileNavOpen && <button className="nav-scrim" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}

      <main className="main-area">
        <header className="topbar">
          <button className="mobile-menu icon-button" onClick={() => setMobileNavOpen(!mobileNavOpen)} aria-label="Toggle navigation"><Icon name="menu" /></button>
          <div className="breadcrumb"><span>RACE CENTER</span><Icon name="chevron" size={14} /><strong>{activePage.toUpperCase()}</strong></div>
          <div className="topbar-right">
            <label className="search-box"><Icon name="search" size={17} /><input ref={searchInputRef} aria-label="Search drivers and teams" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search drivers, teams..." /><kbd>⌘ K</kbd></label>
            <button className="season-select">{seasonYear} <span>SEASON</span><Icon name="chevron" size={14} /></button>
          </div>
        </header>

        <div className="page-content">
          <div className="page-heading">
            <div><div className="eyebrow"><span className="eyebrow-line" /> THE PADDOCK, REIMAGINED</div><h1>{activePage === 'Overview' ? activeSession ? <>The race is <span>on</span></> : <>Between race<br />weekends</> : activePage}<span className="heading-period">.</span></h1><p>{activePage === 'Overview' && !activeSession ? 'No F1 session is live right now. Explore the latest results and championship standings.' : pageDescription[activePage]}</p></div>
            <div className={`feed-status ${appError ? 'feed-status-error' : ''}`}><span className="feed-dot" /><span>{feedLoading ? 'CONNECTING TO OPENF1' : appError ? 'OPENF1 DATA ISSUE' : activeSession ? 'SESSION LIVE' : 'NO SESSION LIVE'}</span>{appError && <button className="feed-retry" onClick={retryOpenF1}>RETRY</button>}</div>
          </div>

          {activePage === 'Overview' && <>
            {feedLoading && <p className="empty-state">Connecting to OpenF1 race data…</p>}
            {feedError && <p className="data-error" role="alert">{feedError}</p>}
            <section className="race-hero race-hero-dynamic">
              <div className="hero-copy">
                <div className="hero-label"><span className={activeSession ? 'hero-label-dot hero-label-live' : 'hero-label-dot'} />{activeSession ? `LIVE · ${activeSession.session_name.toUpperCase()}` : 'NO SESSION LIVE'}</div>
                <h2>{activeSession ? currentMeeting?.meeting_name ?? 'Formula One session' : calendarMeetings[0]?.meeting_name ?? 'Formula One'}<br /><em>{activeSession ? 'Session underway' : 'Race weekend'}</em></h2>
                <div className="hero-venue">{activeSession ? `${currentMeeting?.circuit_short_name ?? currentMeeting?.location ?? 'Circuit'} · ${new Date(activeSession.date_start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} local start` : calendarMeetings[0] ? `${calendarMeetings[0].location} · ${formatRaceDate(calendarMeetings[0].date_start)}` : 'No upcoming Grand Prix listed'}</div>
                <div className="hero-controls">
                  <button className="button-primary" onClick={() => setActivePage(activeSession ? 'Live timing' : 'Finished races')}><Icon name={activeSession ? 'timer' : 'flag'} size={16} /> {activeSession ? 'Open live timing' : 'View finished races'} <Icon name="arrow" size={16} /></button>
                  <button className="button-quiet" onClick={() => setActivePage('Calendar')}>Race calendar <Icon name="chevron" size={16} /></button>
                </div>
              </div>
            </section>
            <TeamShowcase teams={seasonTeams} drivers={seasonDrivers} loading={championshipLoading} error={championshipError} seasonYear={seasonYear} />
            {activeSession ? <section className="dashboard-grid"><Leaderboard drivers={filteredLiveDrivers} sessionName={activeSession.session_name} meetingName={currentMeeting?.meeting_name ?? 'Current event'} status={liveTimingStatus} error={liveTimingError} onViewAll={() => setActivePage('Live timing')} /><Standings teams={seasonTeams} loading={championshipLoading} error={championshipError} seasonYear={seasonYear} onViewAll={() => setActivePage('Standings')} /></section> : <>
              <section className="stat-grid" aria-label="Season snapshot">
                <article className="stat-card"><span className="stat-label">LAST COMPLETED GRAND PRIX</span><div className="stat-main"><div><strong>{latestCompletedRace ? [...meetings, ...nextYearMeetings].find((meeting) => meeting.meeting_key === latestCompletedRace.meeting_key)?.meeting_name ?? 'Grand Prix' : 'No result yet'}</strong><small>{latestCompletedRace ? formatRaceDate(latestCompletedRace.date_start) : 'OpenF1 season data'}</small></div><button className="panel-link" onClick={() => setActivePage('Finished races')}>Results <Icon name="arrow" size={14} /></button></div></article>
                <article className="stat-card"><span className="stat-label">DRIVERS’ CHAMPIONSHIP LEADER</span><div className="stat-main"><div>{seasonDrivers[0] ? <><strong>{seasonDrivers[0].name}</strong><small>{seasonDrivers[0].team} · P1</small></> : <strong>{championshipLoading ? 'Loading standings…' : 'Standings unavailable'}</strong>}</div><span className="stat-number">{seasonDrivers[0]?.points ?? '—'}<small>PTS</small></span></div></article>
                <article className="stat-card"><span className="stat-label">NEXT GRAND PRIX</span><div className="stat-main"><div><strong>{calendarMeetings[0]?.meeting_name ?? 'Not scheduled'}</strong><small>{calendarMeetings[0] ? `${calendarMeetings[0].location} · ${formatRaceDate(calendarMeetings[0].date_start)}` : 'Check calendar later'}</small></div><button className="panel-link" onClick={() => setActivePage('Calendar')}>Calendar <Icon name="arrow" size={14} /></button></div></article>
              </section>
              <section className="dashboard-grid"><Standings teams={seasonTeams} loading={championshipLoading} error={championshipError} seasonYear={seasonYear} onViewAll={() => setActivePage('Standings')} /><div className="content-panel no-live-panel"><span className="eyebrow">LIVE TIMING</span><h2>No race session is live.</h2><p>Timing is only shown while an OpenF1 session is active. Historical sessions are available in Finished races.</p><button className="panel-link" onClick={() => setActivePage('Finished races')}>Browse results <Icon name="arrow" size={15} /></button></div></section>
            </>}
            <p className="data-note"><span className="info-mark">i</span> {activeSession ? 'Live timing requires OpenF1 live-data access; no placeholder timing is shown.' : 'Race weekend status is based on OpenF1 session start and end times.'}</p>
          </>}

          {activePage === 'Live timing' && <section className="content-panel full-panel"><div className="panel-heading"><div><div className="eyebrow">{activeSession ? `${currentMeeting?.meeting_name ?? 'CURRENT EVENT'} · ${activeSession.session_name.toUpperCase()}` : 'NO ACTIVE SESSION'}</div><h2>Live timing</h2></div></div>{activeSession ? <Leaderboard drivers={filteredLiveDrivers} sessionName={activeSession.session_name} meetingName={currentMeeting?.meeting_name ?? 'Current event'} status={liveTimingStatus} error={liveTimingError} standalone /> : <div className="no-live-panel"><span className="eyebrow">NO SESSION LIVE</span><h2>There’s no race session underway.</h2><p>APEX F1 only shows live timing when an OpenF1 session is active. View completed race classifications instead.</p><button className="button-primary" onClick={() => setActivePage('Finished races')}>Go to finished races <Icon name="arrow" size={15} /></button></div>}</section>}

          {activePage === 'Finished races' && <FinishedRaces races={completedRaces} meetings={[...meetings, ...nextYearMeetings]} selectedRaceKey={selectedRaceKey} onSelectRace={setSelectedRaceKeyInput} details={raceDetails} loading={raceLoading} error={raceError} />}

          {activePage === 'Standings' && <PointsTable drivers={seasonDrivers} teams={seasonTeams} loading={championshipLoading} error={championshipError} seasonYear={seasonYear} />}

          {activePage === 'Drivers' && <DriverLineup drivers={filteredDrivers} loading={championshipLoading} error={championshipError} selectedDriverCode={selectedDriverCode} onSelectDriver={setSelectedDriverCode} />}

          {activePage === 'Garage' && <Garage drivers={seasonDrivers} selectedDriver={selectedDriver} onSelectDriver={setSelectedDriverCode} />}

          {activePage === 'Teams' && <Standings teams={seasonTeams} loading={championshipLoading} error={championshipError} seasonYear={seasonYear} onViewAll={() => setActivePage('Standings')} expanded />}

          {activePage === 'Calendar' && <section className="content-panel calendar-panel"><div className="panel-heading"><div><div className="eyebrow">UPCOMING FIA FORMULA ONE GRAND PRIX</div><h2>Race calendar</h2></div><span className="panel-meta">{calendarMeetings.length} ROUNDS</span></div>{calendarError && <p className="data-error" role="alert">{calendarError}</p>}{feedLoading && <p className="empty-state">Loading calendar…</p>}<div className="calendar-list">{calendarMeetings.map((race, index) => <article className="calendar-row" key={race.meeting_key}><span className="calendar-round">R{String(index + 1).padStart(2, '0')}</span><span className="calendar-date"><b>{new Date(race.date_start).getUTCDate().toString().padStart(2, '0')}</b>{new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' }).format(new Date(race.date_start)).toUpperCase()}</span><div className="calendar-race"><strong>{race.meeting_name}</strong><span>{race.circuit_short_name || race.location} · {race.country_name}</span></div><span className="calendar-city">{new Date(race.date_start).getUTCFullYear()}</span><Icon name="chevron" size={17} /></article>)}</div>{!feedLoading && !calendarError && !calendarMeetings.length && <p className="empty-state">No future Grand Prix dates are listed by OpenF1.</p>}<p className="data-note"><span className="info-mark">i</span> Dates and events are sourced from OpenF1; pre-season testing is excluded.</p></section>}

          {activePage === 'Watch race' && <WatchGuide onWatchParty={() => setActivePage('Watch party')} />}

          {activePage === 'Watch party' && <section className="party-page">
            <div className="party-hero">
              <div className="party-orb party-orb-a" /><div className="party-orb party-orb-b" />
              <div className="eyebrow"><span className="eyebrow-line" /> YOUR CREW. YOUR RACE DAY.</div>
              <h2>Every lap is<br />better <span>together.</span></h2>
              <p>Create a private room, bring your friends, and keep the conversation going while you follow the race.</p>
              {activeRoomCode
                ? <p className="party-active-room">You’re in room <strong>{activeRoomCode}</strong>. Leave the room below to start or join another.</p>
                : <button className="button-primary" onClick={() => { setRoomModalOpen(true); setRoomCode(''); setRoomCreateError(null) }}><Icon name="plus" size={17} /> Create a watch party <Icon name="arrow" size={16} /></button>}
              <div className="party-features"><div><span>01</span><strong>Private rooms</strong><small>Invite your people with a code</small></div><div><span>02</span><strong>Race-day chat</strong><small>React to every overtake</small></div><div><span>03</span><strong>Start together</strong><small>Use a shared race-day countdown</small></div></div>
              <div className="data-note"><span className="info-mark">i</span> Each person watches through their own official broadcaster; APEX F1 does not host or relay race video.</div>
            </div>
            {!activeRoomCode && <form className="join-room-card" onSubmit={(event) => void joinRoom(event)}>
              <div><div className="eyebrow">GOT AN INVITE?</div><h2>Join your crew.</h2><p>Paste the 6-character room code your friend shared.</p></div>
              <label htmlFor="invite-code-input">ROOM CODE</label>
              <div className="join-room-controls">
                <input id="invite-code-input" value={inviteInput} onChange={(event) => { setInviteInput(event.target.value); setJoinStatus('idle'); setJoinRoomError(null) }} placeholder="e.g. APEX42" maxLength={12} autoCapitalize="characters" spellCheck={false} />
                <button type="submit" className="button-primary">Join room <Icon name="arrow" size={15} /></button>
              </div>
              {joinStatus === 'invalid' && <p className="join-feedback join-error" role="alert">Enter a 6-character invite code using letters and numbers.</p>}
              {joinStatus === 'error' && <p className="join-feedback join-error" role="alert">{joinRoomError}</p>}
              {joinStatus === 'joined' && <p className="join-feedback" role="status">You joined the room.</p>}
            </form>}
            {activeRoomCode && <WatchPartyRoom code={activeRoomCode} user={authUser} onLeave={() => { setActiveRoomCode(null); setJoinStatus('idle') }} />}
          </section>}

        </div>
      </main>

      {roomModalOpen && <div className="modal-backdrop" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) setRoomModalOpen(false) }}><section className="room-modal" role="dialog" aria-modal="true" aria-labelledby="room-title"><button className="modal-close icon-button" onClick={() => setRoomModalOpen(false)} aria-label="Close dialog"><Icon name="close" /></button><div className="modal-icon"><Icon name="users" size={21} /></div><div className="eyebrow">RACE DAY, TOGETHER</div><h2 id="room-title">{roomCode ? 'Your room is ready.' : 'Bring your crew.'}</h2><p>{roomCode ? 'Share this invite code with your friends.' : 'Create a private watch-party room for your next race.'}</p>{roomCode ? <><div className="invite-code"><span>{roomCode}</span><button onClick={copyRoomCode} aria-label="Copy invite code"><Icon name={copyStatus === 'copied' ? 'check' : 'copy'} size={16} />{copyStatus === 'copied' ? 'Copied' : 'Copy'}</button></div>{copyStatus === 'error' && <p className="copy-error">Clipboard access is unavailable. Select and copy the code manually.</p>}</> : <><button className="button-primary modal-create" onClick={() => void createRoom()} disabled={roomCreatePending}>{roomCreatePending ? 'Creating room…' : <><Icon name="plus" size={17} /> Create room <Icon name="arrow" size={16} /></>}</button>{roomCreateError && <p className="copy-error" role="alert">{roomCreateError}</p>}</>}<div className="modal-footnote">Rooms support up to 20 signed-in people and expire after six hours.</div></section></div>}
    </div>
  )
}

function Leaderboard({ drivers: visibleDrivers, sessionName, meetingName, status, error, onViewAll, standalone = false }: {
  drivers: Driver[]
  sessionName: string
  meetingName: string
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  onViewAll?: () => void
  standalone?: boolean
}) {
  const message = error
    ? /401|403/.test(error) ? 'OpenF1 denied access to live timing. Live data may require a paid subscription.' : error
    : status === 'loading' ? 'Loading live timing…' : 'OpenF1 has not published timing rows for this session yet.'
  return <section className={`content-panel leaderboard-panel ${standalone ? 'leaderboard-standalone' : ''}`}><div className="panel-heading"><div><div className="eyebrow"><span className="mini-live-dot" /> {meetingName.toUpperCase()} · {sessionName.toUpperCase()}</div><h2>Timing tower</h2></div>{onViewAll && <button className="panel-link" onClick={onViewAll}>Live timing <Icon name="arrow" size={15} /></button>}</div>{error && <p className="data-error" role="alert">{message}</p>}<div className="timing-table-wrap"><table className="timing-table"><thead><tr><th>POS</th><th>DRIVER</th><th>TEAM</th><th>GAP TO LEADER</th></tr></thead><tbody>{visibleDrivers.map((driver) => <tr key={driver.number}><td className="position-cell"><span className={driver.position === 1 ? 'pos-first' : ''}>{driver.position.toString().padStart(2, '0')}</span></td><td><div className="driver-name-cell"><i className="team-stripe" style={{ background: driver.color }} /><strong>{driver.name}</strong><span>{driver.code}</span></div></td><td className="team-name-cell">{driver.team}</td><td className={`gap-cell ${driver.position === 1 ? 'gap-leader' : ''}`}>{driver.time}</td></tr>)}{!visibleDrivers.length && <tr><td className="empty-results" colSpan={4}>{message}</td></tr>}</tbody></table></div><div className="table-footer"><span><i className="feed-dot" /> {sessionName.toUpperCase()} · LIVE OPENF1 DATA</span><span>AUTO-REFRESH · 10 SEC</span></div></section>
}

function Standings({ teams, loading, error, seasonYear, onViewAll, expanded = false }: {
  teams: Team[]
  loading: boolean
  error: string | null
  seasonYear: number
  onViewAll?: () => void
  expanded?: boolean
}) {
  return <section className={`content-panel standings-panel ${expanded ? 'standings-expanded' : ''}`}><div className="panel-heading"><div><div className="eyebrow">THE BIG PICTURE · {seasonYear}</div><h2>Constructors</h2></div>{onViewAll && <button className="panel-link" onClick={onViewAll}>Standings <Icon name="arrow" size={15} /></button>}</div>{error && <p className="data-error" role="alert">{error}</p>}<div className="standings-header"><span>CONSTRUCTOR</span><span>PTS</span></div><div className="standings-list">{teams.map((team, index) => <div className="standing-row" key={team.short}><span className="standing-rank">{(index + 1).toString().padStart(2, '0')}</span><i className="standing-color" style={{ background: team.color }} /><strong>{team.name}</strong><b className="standing-points">{team.points}</b></div>)}{loading && <p className="empty-state">Loading official team points…</p>}{!loading && !error && !teams.length && <p className="empty-state">Constructor standings are not available yet.</p>}</div><div className="standings-footer"><Icon name="flag" size={14} /><span>CONSTRUCTORS’ CHAMPIONSHIP</span><span>{seasonYear}</span></div>{expanded && <div className="data-note"><span className="info-mark">i</span> Points from OpenF1’s latest completed championship session.</div>}</section>
}

export default App
