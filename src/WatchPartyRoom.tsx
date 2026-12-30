import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { AuthUser } from './auth'
import {
  heartbeatWatchParty,
  leaveWatchParty,
  sendWatchPartyMessage,
  startWatchPartyCountdown,
  type WatchPartyMessage,
  type WatchPartySnapshot,
} from './watchParty'

type WatchPartyRoomProps = {
  code: string
  user: AuthUser
  onLeave: () => void
}

function addMessages(current: WatchPartyMessage[], incoming: WatchPartyMessage[]) {
  const byId = new Map(current.map((message) => [message.id, message]))
  for (const message of incoming) byId.set(message.id, message)
  return [...byId.values()].sort((left, right) => left.id - right.id).slice(-100)
}

export function WatchPartyRoom({ code, user, onLeave }: WatchPartyRoomProps) {
  const [snapshot, setSnapshot] = useState<WatchPartySnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [starting, setStarting] = useState(false)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle')
  const [now, setNow] = useState(0)
  const messageCursor = useRef(0)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    let polling = false

    async function refreshRoom() {
      if (polling) return
      polling = true
      try {
        const next = await heartbeatWatchParty(code, messageCursor.current)
        if (!active) return
        setSnapshot((current) => ({
          room: next.room,
          members: next.members,
          messages: addMessages(messageCursor.current === 0 ? [] : current?.messages ?? [], next.messages),
        }))
        for (const nextMessage of next.messages) {
          messageCursor.current = Math.max(messageCursor.current, nextMessage.id)
        }
        setError(null)
      } catch (requestError) {
        if (active) {
          setError(requestError instanceof Error ? requestError.message : 'Could not refresh the room.')
        }
      } finally {
        polling = false
      }
    }

    void refreshRoom()
    const refreshTimer = window.setInterval(() => void refreshRoom(), 5_000)
    const clockTimer = window.setInterval(() => setNow(Date.now()), 250)
    return () => {
      active = false
      window.clearInterval(refreshTimer)
      window.clearInterval(clockTimer)
    }
  }, [code])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [snapshot?.messages.length])

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code)
      setCopyState('copied')
    } catch {
      setCopyState('error')
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = message.trim()
    if (!text || sending) return

    setSending(true)
    setError(null)
    try {
      const sent = await sendWatchPartyMessage(code, text)
      messageCursor.current = Math.max(messageCursor.current, sent.id)
      setSnapshot((current) => current
        ? { ...current, messages: addMessages(current.messages, [sent]) }
        : current)
      setMessage('')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Message could not be sent.')
    } finally {
      setSending(false)
    }
  }

  async function startCountdown() {
    if (starting) return
    setStarting(true)
    setError(null)
    try {
      const next = await startWatchPartyCountdown(code)
      setSnapshot((current) => ({
        ...next,
        messages: addMessages(current?.messages ?? [], next.messages),
      }))
      for (const nextMessage of next.messages) {
        messageCursor.current = Math.max(messageCursor.current, nextMessage.id)
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not start the countdown.')
    } finally {
      setStarting(false)
    }
  }

  async function leaveRoom() {
    try {
      await leaveWatchParty(code)
    } finally {
      onLeave()
    }
  }

  const countdownRemaining = snapshot?.room.countdownAt && now > 0
    ? Math.max(0, Math.ceil((snapshot.room.countdownAt - now) / 1000))
    : null

  return (
    <section className="watch-room" aria-label={`Watch party room ${code}`}>
      <header className="watch-room-header">
        <div>
          <div className="eyebrow">LIVE ROOM · {snapshot?.members.length ?? '…'} HERE</div>
          <h2>Your crew is in.</h2>
          <p>Open your own official race stream separately; this room keeps your group together.</p>
        </div>
        <div className="watch-room-code">
          <span>{code}</span>
          <button type="button" onClick={() => void copyCode()}>
            {copyState === 'copied' ? 'Copied' : 'Copy invite'}
          </button>
          <button type="button" className="watch-room-leave" onClick={() => void leaveRoom()}>Leave room</button>
        </div>
      </header>

      {copyState === 'error' && <p className="watch-room-note" role="status">Copy isn’t available here. Select the invite code to copy it.</p>}
      {error && <p className="watch-room-error" role="alert">{error}</p>}

      <div className="watch-room-grid">
        <section className="watch-room-card watch-room-people">
          <div className="watch-room-card-heading">
            <div><span className="eyebrow">THE GRID</span><h3>In this room</h3></div>
            <span className="watch-room-count">{snapshot?.members.length ?? 0} / 20</span>
          </div>
          <ul className="watch-room-member-list">
            {snapshot?.members.map((member) => (
              <li key={member.id}>
                <span className="watch-room-avatar">{member.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</span>
                <span>{member.name}{member.id === user.id ? ' (you)' : ''}</span>
                {member.id === snapshot.room.ownerId && <small>HOST</small>}
                <i aria-label="Online" />
              </li>
            ))}
            {!snapshot?.members.length && <li className="watch-room-empty">Connecting to your room…</li>}
          </ul>
          <div className="watch-room-countdown">
            <div>
              <span className="eyebrow">SYNC UP</span>
              <p>{countdownRemaining === null
                ? 'Start a shared five-second countdown.'
                : countdownRemaining > 0
                  ? `Starting together in ${countdownRemaining}…`
                  : 'Countdown complete — enjoy the race!'}</p>
            </div>
            <button type="button" className="button-primary" onClick={() => void startCountdown()} disabled={starting}>
              {starting ? 'Starting…' : countdownRemaining !== null && countdownRemaining > 0 ? 'Restart' : 'Start together'}
            </button>
          </div>
        </section>

        <section className="watch-room-card watch-room-chat">
          <div className="watch-room-card-heading">
            <div><span className="eyebrow">RACE-DAY CHAT</span><h3>Talk racing.</h3></div>
            <span className="watch-room-poll">UPDATES EVERY 5 SEC</span>
          </div>
          <div className="watch-room-messages" aria-live="polite" aria-relevant="additions text">
            {snapshot?.messages.map((item) => (
              <article className={`watch-room-message${item.userId === user.id ? ' is-you' : ''}`} key={item.id}>
                <div><strong>{item.name}</strong><time dateTime={new Date(item.createdAt).toISOString()}>{new Date(item.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time></div>
                <p>{item.text}</p>
              </article>
            ))}
            {!snapshot?.messages.length && <p className="watch-room-empty">No messages yet. Say hello to your crew.</p>}
            <div ref={messagesEndRef} />
          </div>
          <form className="watch-room-compose" onSubmit={(event) => void sendMessage(event)}>
            <input
              aria-label="Write a room message"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={400}
              placeholder="Send a message…"
            />
            <button type="submit" className="button-primary" disabled={sending || !message.trim()}>
              {sending ? 'Sending…' : 'Send'}
            </button>
          </form>
        </section>
      </div>
      <p className="watch-room-note">Invite codes expire after six hours. Watch the licensed broadcast in your own official stream; APEX F1 does not host race video.</p>
    </section>
  )
}
