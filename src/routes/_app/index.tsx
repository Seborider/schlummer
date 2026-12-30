import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { DayArc } from '../../components/DayArc.tsx'
import { Chevron } from '../../components/icons.tsx'
import { useAction } from '../../components/useAction.ts'
import { getHome, logEvent, skipNapFn, startTimer, stopTimer } from '../../fns.ts'
import type { Category } from '../../lib/csv.ts'
import { addDays, clock, dur, greeting, localDate, localTs, nowTs, shortDay, toInput, wall } from '../../lib/time.ts'

type Search = { tag?: string }

export const Route = createFileRoute('/_app/')({
  // Clock times depend on the device's timezone: render the component in the browser only.
  ssr: 'data-only',
  // A date that has not begun anywhere yet is dropped here; the client also redirects its own "today" (below).
  validateSearch: (s: Record<string, unknown>): Search =>
    typeof s.tag === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.tag) && Date.parse(s.tag) <= Date.now() ? { tag: s.tag } : { tag: undefined },
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => getHome({ data: deps }),
  pendingComponent: Loading,
  component: Home,
})

const HOUR = 3600_000

function useLiveData(live: boolean) {
  const router = useRouter()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!live) return
    const tick = setInterval(() => setNow(Date.now()), 10_000)
    const poll = setInterval(() => router.invalidate(), 30_000) // the other parent may have logged something
    const onVisible = () => { if (document.visibilityState === 'visible') { setNow(Date.now()); router.invalidate() } }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(tick); clearInterval(poll); document.removeEventListener('visibilitychange', onVisible) }
  }, [router, live])
  return now
}

/** Same frame as Home, so nothing jumps when the data arrives. */
function Loading() {
  return (
    <>
      <div className="daynav" aria-hidden="true" />
      <div className="arc-wrap">
        <svg viewBox="0 0 300 300" aria-hidden="true"><path d="M70.80 229.20A112 112 0 1 1 229.20 229.20" stroke="var(--ring)" strokeWidth="30" strokeLinecap="round" fill="none" /></svg>
        <div className="arc-center"><div className="lead">Wird geladen …</div></div>
      </div>
    </>
  )
}

function Home() {
  const { child, running, recent, prediction: p } = Route.useLoaderData()
  const { tag } = Route.useSearch()
  const nav = useNavigate()
  const today = localDate()
  const isToday = !tag || tag >= today
  const now = useLiveData(isToday)
  const { run, error, busy } = useAction()
  const [offer, setOffer] = useState<number | null>(null)
  const [chosen, setChosen] = useState<number | null>(null) // slot of a tapped suggested nap
  useEffect(() => { setOffer(null); setChosen(null) }, [tag])

  // Navigating past today is impossible: a future or current date means "today".
  useEffect(() => { if (tag && tag >= today) nav({ to: '/', search: {}, replace: true }) }, [tag, today, nav])

  const of = (c: Category) => recent.filter((e) => e.category === c)
  const predictedBed = isToday ? p.next.find((n) => n.kind === 'BED_TIME') : undefined
  // Today: the latest wake-up of the last 20 h (as in predict), shown whatever the prediction says.
  const wake = isToday ? of('WOKE_UP').filter((e) => now - e.start_ms < 20 * HOUR).at(-1) : of('WOKE_UP').find((e) => e.start.slice(0, 10) === tag)
  const anchor = wake?.start_ms ?? new Date(`${tag ?? today}T00:00`).getTime()
  const bed = of('BED_TIME').find((e) => e.start_ms > anchor && e.start_ms < anchor + 20 * HOUR)
  const dayNaps = of('NAP').filter((e) => e.start_ms >= anchor && (!bed || e.start_ms <= bed.start_ms) && e.start_ms < anchor + 20 * HOUR)
  // The dial's 00:00: the wake-up's own date (after midnight, yesterday's day is still running), else the shown date.
  const midnight = new Date(`${wake ? wake.start.slice(0, 10) : (tag ?? today)}T00:00`).getTime()
  const nextWake = bed && of('WOKE_UP').find((e) => e.start_ms > bed.start_ms)
  const nightEnd = nextWake?.start_ms ?? (bed ? bed.start_ms + 14 * HOUR : 0)
  const night = bed ? of('NIGHT_WAKING').filter((e) => e.start_ms > bed.start_ms && e.start_ms < nightEnd) : []
  const naps = dayNaps.map((e) => ({ id: e.id, s: e.start_ms, e: e.end_ms, label: e.end_ms === null ? `seit ${wall(e.start)}` : `Nickerchen ${wall(e.start)}–${wall(e.end!)}` }))
  const napTotal = dayNaps.reduce((sum, e) => sum + ((e.end_ms ?? now) - e.start_ms), 0)
  // Only suggestions of a day with a logged wake-up carry a slot, and only those can be skipped.
  const predictedNaps = isToday ? p.next.filter((n) => n.kind === 'NAP').map((n) => ({ s: n.at, e: n.expectedEnd ?? n.at + HOUR, slot: wake && 'slot' in n ? (n.slot as number) : undefined })) : []
  const chosenNap = chosen === null ? undefined : predictedNaps.find((n) => n.slot === chosen)
  const next = p.next[0]

  let lead: string, count: string, sub: string | null = null, sub2: string | null = null
  if (!isToday) {
    const n = dayNaps.length
    lead = 'Tagschlaf'
    count = n ? dur(napTotal) : '–'
    sub = n ? `${n} Nickerchen` : wake || bed ? 'Kein Nickerchen eingetragen' : 'Noch nichts eingetragen – tippe auf den Kreis.'
  } else if (running && running.category === 'NIGHT_WAKING') {
    lead = 'Wach seit'; count = dur(now - running.start_ms); sub = `seit ${wall(running.start)}`
  } else if (running) {
    lead = 'Schläft seit'; count = dur(now - running.start_ms); sub = `eingeschlafen um ${wall(running.start)}`
    if (p.napEnd) sub2 = p.napEnd - now < 60_000 ? 'Schläft schon länger als üblich'
      : `${p.estimate ? 'Schätzung: ' : 'voraussichtlich '}bis ${clock(p.napEnd)} (noch ${dur(p.napEnd - now)})`
    else if (predictedBed) sub2 = `Schlafenszeit ca. ${clock(predictedBed.at)}`
  } else if (p.state === 'night' && bed) {
    lead = 'Gute Nacht'; count = dur(now - bed.start_ms); sub = `im Bett seit ${wall(bed.start)}`
  } else if (!next) {
    lead = greeting(new Date(now).getHours()); count = '–'; sub = p.basis === 'Noch zu wenig Verlauf' ? 'Noch zu wenig Verlauf für einen Vorschlag.' : 'Noch nichts eingetragen – tippe auf den Kreis.'
  } else if (p.state === 'unknown') {
    lead = 'Schätzung: Nickerchen um'; count = clock(next.at); sub = 'Noch kein Aufwachen eingetragen'
  } else {
    lead = next.kind === 'NAP' ? (naps.length ? 'Nächstes Nickerchen in' : 'Erstes Nickerchen in') : 'Schlafenszeit in'
    count = next.at - now > 60_000 ? dur(next.at - now) : 'jetzt'
    sub = `um ${clock(next.at)}`
    sub2 = p.estimate ? 'Schätzung – noch kein passender Verlauf' : `meist zwischen ${clock(next.windowStart)} und ${clock(next.windowEnd)}`
  }

  // --- day navigation: arrows, swipe, ?tag= ---
  const day = isToday ? today : tag!
  const go = (d: number) => {
    if (d > 0 && isToday) return
    const t = addDays(isToday && wake ? wake.start.slice(0, 10) : day, d)
    nav({ to: '/', search: t >= today ? {} : { tag: t } })
  }
  const swipe = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const onPointerDown = (e: React.PointerEvent) => { swipe.current = { x: e.clientX, y: e.clientY, moved: false } }
  const onPointerUp = (e: React.PointerEvent) => {
    const s = swipe.current
    if (!s) return
    const dx = e.clientX - s.x, dy = e.clientY - s.y
    if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) { s.moved = true; go(dx > 0 ? -1 : 1) }
  }
  // A swipe must not also count as a tap on the ring.
  const onClickCapture = (e: React.MouseEvent) => { if (swipe.current?.moved) { e.stopPropagation(); swipe.current = null } }

  // --- taps on the ring open the one editor, prefilled ---
  const zurueck = isToday ? 'heute' : day
  const at = (ms: number) => toInput(localTs(ms))
  function edit(kategorie: Category, id?: number) {
    setOffer(null); setChosen(null)
    if (id) return nav({ to: '/eintrag', search: { id, zurueck } })
    const fallback = kategorie === 'WOKE_UP' ? `${day}T07:00` : `${day}T19:30`
    const start = isToday ? at(Math.min(now, kategorie === 'BED_TIME' ? (predictedBed?.at ?? now) : now)) : fallback
    nav({ to: '/eintrag', search: { kategorie, start, zurueck } })
  }
  function onEmpty(t: number) {
    setChosen(null)
    if (isToday && t > now) return setOffer(null)
    setOffer(offer === t ? null : t)
  }
  const onPredicted = (slot: number) => { setOffer(null); setChosen(chosen === slot ? null : slot) }
  const skip = (slot: number) => run(() => skipNapFn({ data: { slot } }), () => setChosen(null),
    { text: 'Nickerchen übersprungen', undo: () => skipNapFn({ data: { slot, undo: true } }) })
  const addNap = (t: number) => nav({ to: '/eintrag', search: { kategorie: 'NAP', start: at(t), end: at(Math.min(t + 30 * 60_000, isToday ? now : Infinity)), zurueck } })

  return (
    <div className="home" onPointerDown={onPointerDown} onPointerUp={onPointerUp} onClickCapture={onClickCapture}>
      <h1 className="sr">{shortDay(day, today)} – {child.name}</h1>
      <nav className="daynav" aria-label="Tag wählen">
        <button className="icon" aria-label="Einen Tag zurück" onClick={() => go(-1)}><Chevron dir={-1} /></button>
        <span className="day">{shortDay(day, today)}</span>
        <button className="icon" aria-label="Einen Tag vor" disabled={isToday} onClick={() => go(1)}><Chevron dir={1} /></button>
      </nav>
      <div className="arc-wrap">
        <DayArc
          midnight={midnight} start={wake?.start_ms ?? null} now={isToday ? now : null} naps={naps} predicted={predictedNaps} estimate={!!p.estimate}
          night={night.map((e) => ({ id: e.id, s: e.start_ms, label: `Nachts wach um ${wall(e.start)}` }))}
          wake={{ id: wake?.id, at: wake?.start_ms ?? (isToday ? p.wakeAt ?? null : null), label: wake ? wall(wake.start) : isToday && p.wakeAt ? clock(p.wakeAt) : null, predicted: !wake }}
          bed={{ id: bed?.id, at: bed?.start_ms ?? predictedBed?.at ?? null, label: bed ? wall(bed.start) : predictedBed ? clock(predictedBed.at) : null, predicted: !bed }}
          napEnd={isToday && running?.category === 'NAP' ? p.napEnd ?? null : null} offer={offer} onEdit={edit} onEmpty={onEmpty} onPredicted={onPredicted}
        />
        <div className="arc-center" aria-live="polite">
          {chosenNap ? (
            <>
              <div className="lead">Vorschlag: Nickerchen um</div>
              <div className="count">{clock(chosenNap.s)}</div>
              <div className="sub">Findet nicht statt? Überspringen.</div>
            </>
          ) : offer !== null ? (
            <>
              <div className="lead">Neues Nickerchen ab</div>
              <div className="count">{clock(offer)}</div>
              <button className="quiet" onClick={() => setOffer(null)}>Abbrechen</button>
            </>
          ) : (
            <>
              <div className="lead">{lead}</div>
              <div className="count">{count}</div>
              {sub && <div className="sub">{sub}</div>}
              {sub2 && <div className="sub small">{sub2}</div>}
            </>
          )}
        </div>
      </div>

      <div className="actions">
        {chosenNap ? (
          <>
            <button className="ghost" onClick={() => setChosen(null)}>Abbrechen</button>
            <button disabled={busy} onClick={() => skip(chosenNap.slot!)}>Überspringen</button>
          </>
        ) : offer !== null ? (
          <button onClick={() => addNap(offer)}>Nickerchen hier eintragen</button>
        ) : !isToday ? (
          <button className="ghost" onClick={() => nav({ to: '/', search: {} })}>Zu heute</button>
        ) : running?.category === 'NAP' ? (
          <button disabled={busy} onClick={() => run(() => stopTimer({ data: { at: nowTs() } }), undefined, { text: 'Gespeichert' })}>Nickerchen beenden</button>
        ) : running ? (
          <>
            <button className="ghost" disabled={busy} onClick={() => run(() => stopTimer({ data: { at: nowTs() } }), undefined, { text: 'Gespeichert' })}>Wieder eingeschlafen</button>
            <button disabled={busy} onClick={() => run(() => logEvent({ data: { category: 'WOKE_UP', at: nowTs() } }), undefined, { text: 'Gespeichert' })}>Aufgewacht</button>
          </>
        ) : p.state === 'night' ? (
          <>
            <button className="ghost" disabled={busy} onClick={() => run(() => startTimer({ data: { category: 'NIGHT_WAKING', at: nowTs() } }), undefined, { text: 'Gespeichert' })}>Nachts wach</button>
            <button disabled={busy} onClick={() => run(() => logEvent({ data: { category: 'WOKE_UP', at: nowTs() } }), undefined, { text: 'Gespeichert' })}>Aufgewacht</button>
          </>
        ) : p.state === 'unknown' ? (
          <button disabled={busy} onClick={() => run(() => logEvent({ data: { category: 'WOKE_UP', at: nowTs() } }), undefined, { text: 'Gespeichert' })}>Aufgewacht</button>
        ) : (
          <>
            <button disabled={busy} onClick={() => run(() => startTimer({ data: { category: 'NAP', at: nowTs() } }), undefined, { text: 'Gespeichert' })}>Nickerchen starten</button>
            <button className="ghost" disabled={busy} onClick={() => run(() => logEvent({ data: { category: 'BED_TIME', at: nowTs() } }), undefined, { text: 'Gespeichert' })}>Schlafenszeit</button>
          </>
        )}
      </div>
      {error && <p className="error center" role="alert">{error}</p>}
      <p className="basis">{isToday && p.next.length ? p.basis : ''}</p>
    </div>
  )
}

