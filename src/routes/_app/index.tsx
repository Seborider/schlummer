import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { DayArc } from '../../components/DayArc.tsx'
import { useAction } from '../../components/useAction.ts'
import { getHome, logEvent, startTimer, stopTimer } from '../../fns.ts'
import { clock, dur, nowTs, wall } from '../../lib/time.ts'

export const Route = createFileRoute('/_app/')({
  // Clock times depend on the device's timezone: render the component in the browser only.
  ssr: 'data-only',
  loader: () => getHome(),
  component: Home,
})

function useLiveData() {
  const router = useRouter()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 10_000)
    const poll = setInterval(() => router.invalidate(), 30_000) // the other parent may have logged something
    const onVisible = () => { if (document.visibilityState === 'visible') { setNow(Date.now()); router.invalidate() } }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(tick); clearInterval(poll); document.removeEventListener('visibilitychange', onVisible) }
  }, [router])
  return now
}

function Home() {
  const { child, running, recent, prediction: p } = Route.useLoaderData()
  const now = useLiveData()
  const { run, error, busy } = useAction()

  const wake = recent.findLast((e) => e.category === 'WOKE_UP')
  const bed = wake && recent.find((e) => e.category === 'BED_TIME' && e.start_ms > wake.start_ms)
  const dayStart = p.state === 'unknown' || !wake ? now : wake.start_ms
  const predictedBed = p.next.find((n) => n.kind === 'BED_TIME')
  const dayEnd = bed?.start_ms ?? predictedBed?.at ?? dayStart + 13 * 3600_000
  const naps = recent
    .filter((e) => e.category === 'NAP' && wake && e.start_ms >= wake.start_ms && e.start_ms <= dayEnd)
    .map((e) => ({ s: e.start_ms, e: e.end_ms }))
  const predictedNaps = p.next.filter((n) => n.kind === 'NAP').map((n) => ({ s: n.at, e: n.expectedEnd ?? n.at + 3600_000 }))
  const next = p.next[0]

  let lead: string, count: string, sub: string | null = null, sub2: string | null = null
  if (running && running.category === 'NIGHT_WAKING') {
    lead = 'Wach seit'; count = dur(now - running.start_ms); sub = `seit ${wall(running.start)}`
  } else if (running) {
    lead = 'Schläft seit'; count = dur(now - running.start_ms); sub = `eingeschlafen um ${wall(running.start)}`
    if (predictedBed) sub2 = `Schlafenszeit ca. ${clock(predictedBed.at)}`
  } else if (p.state === 'night' && bed) {
    lead = 'Gute Nacht'; count = dur(now - bed.start_ms); sub = `im Bett seit ${wall(bed.start)}`
  } else if (p.state === 'unknown' || !next) {
    lead = 'Guten Morgen'; count = '–'; sub = 'Trag ein, wann der Tag begonnen hat.'
  } else {
    lead = next.kind === 'NAP' ? (naps.length ? 'Nächstes Nickerchen in' : 'Erstes Nickerchen in') : 'Schlafenszeit in'
    count = next.at - now > 60_000 ? dur(next.at - now) : 'jetzt'
    sub = `um ${clock(next.at)}`
    sub2 = `meist zwischen ${clock(next.windowStart)} und ${clock(next.windowEnd)}`
  }

  const at = () => nowTs()
  return (
    <>
      <h1 className="sr">Heute – {child.name}</h1>
      <div className="arc-wrap">
        <DayArc
          start={dayStart} end={dayEnd} now={now} naps={naps} predicted={p.state === 'day' ? predictedNaps : []}
          wakeLabel={wake && p.state !== 'unknown' ? wall(wake.start) : null}
          bedLabel={bed ? wall(bed.start) : predictedBed ? clock(predictedBed.at) : null}
          bedPredicted={!bed}
        />
        <div className="arc-center" aria-live="polite">
          <div className="lead">{lead}</div>
          <div className="count">{count}</div>
          {sub && <div className="sub">{sub}</div>}
          {sub2 && <div className="sub small">{sub2}</div>}
        </div>
      </div>

      <div className="actions">
        {running?.category === 'NAP' ? (
          <button disabled={busy} onClick={() => run(() => stopTimer({ data: { at: at() } }))}>Nickerchen beenden</button>
        ) : running ? (
          <>
            <button className="ghost" disabled={busy} onClick={() => run(() => stopTimer({ data: { at: at() } }))}>Wieder eingeschlafen</button>
            <button disabled={busy} onClick={() => run(() => logEvent({ data: { category: 'WOKE_UP', at: at() } }))}>Aufgewacht</button>
          </>
        ) : p.state === 'night' ? (
          <>
            <button className="ghost" disabled={busy} onClick={() => run(() => startTimer({ data: { category: 'NIGHT_WAKING', at: at() } }))}>Nachts wach</button>
            <button disabled={busy} onClick={() => run(() => logEvent({ data: { category: 'WOKE_UP', at: at() } }))}>Aufgewacht</button>
          </>
        ) : p.state === 'unknown' ? (
          <button disabled={busy} onClick={() => run(() => logEvent({ data: { category: 'WOKE_UP', at: at() } }))}>Aufgewacht</button>
        ) : (
          <>
            <button disabled={busy} onClick={() => run(() => startTimer({ data: { category: 'NAP', at: at() } }))}>Nickerchen starten</button>
            <button className="ghost" disabled={busy} onClick={() => run(() => logEvent({ data: { category: 'BED_TIME', at: at() } }))}>Schlafenszeit</button>
          </>
        )}
      </div>
      {error && <p className="error center" role="alert">{error}</p>}
      {p.state === 'day' && <p className="basis">{p.basis}</p>}
    </>
  )
}
