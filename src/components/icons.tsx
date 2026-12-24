// Original line icons. 24×24, stroke = currentColor.
import type { ReactNode } from 'react'

const I = ({ children, size = 24 }: { children: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)

export const HomeIcon = () => <I><path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z" /></I>
export const ListIcon = () => <I><path d="M8 7h11M8 12h11M8 17h11" /><circle cx="4.5" cy="7" r=".6" fill="currentColor" /><circle cx="4.5" cy="12" r=".6" fill="currentColor" /><circle cx="4.5" cy="17" r=".6" fill="currentColor" /></I>
export const PlusIcon = () => <I size={28}><path d="M12 5v14M5 12h14" /></I>
export const ChartIcon = () => <I><path d="M5 20V12M10 20V6M15 20v-9M20 20V9M3.5 20h17" /></I>
export const GearIcon = () => (
  <I><circle cx="12" cy="12" r="3" /><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M6 18l1.6-1.6M16.4 7.6 18 6" /></I>
)

/** Sunrise: half sun on a horizon with rays (wake-up). */
export const Dawn = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6 15a6 6 0 0 1 12 0z" fill="currentColor" />
    <path d="M3.5 17.5h17M7 20h10M12 4.5v2M5.6 7.6 7 9M18.4 7.6 17 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
)

/** Sunset: half sun sinking, with a small cloud (bedtime). */
export const Dusk = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6 16a6 6 0 0 1 12 0z" fill="currentColor" />
    <path d="M3.5 18.5h17" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M14.5 9.3a2 2 0 0 1 3.8-.6 1.6 1.6 0 0 1 .3 3.2h-4a1.3 1.3 0 0 1-.1-2.6z" fill="#fff" opacity=".85" />
  </svg>
)

/** Crescent moon behind a cloud (nap). */
export const NapMoon = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M14.5 4.5a6.5 6.5 0 1 0 5 9.6A5.2 5.2 0 0 1 14.5 4.5z" fill="currentColor" />
    <path d="M7.2 15.2a2.6 2.6 0 0 1 5-.8 2.1 2.1 0 0 1 .4 4.1H7.4a1.7 1.7 0 0 1-.2-3.3z" fill="#fff" opacity=".9" />
  </svg>
)

export const Chevron = ({ dir }: { dir: 1 | -1 }) => <I><path d={dir < 0 ? 'M14.5 6 8.5 12l6 6' : 'M9.5 6l6 6-6 6'} /></I>
export const Trash = () => <I size={22}><path d="M5 7h14M10 7V5h4v2M7 7l.8 12a1 1 0 0 0 1 1h6.4a1 1 0 0 0 1-1L17 7M10.5 11v5.5M13.5 11v5.5" /></I>

/** Small open eye (night waking). */
export const Eye = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d="M3 12s3.2-5.5 9-5.5S21 12 21 12s-3.2 5.5-9 5.5S3 12 3 12z" /><circle cx="12" cy="12" r="2.4" fill="currentColor" />
  </svg>
)

export const CATEGORY_ICON: Record<string, () => ReactNode> = {
  NAP: () => <span style={{ color: 'var(--lilac)' }}><NapMoon /></span>,
  WOKE_UP: () => <span style={{ color: 'var(--dawn)' }}><Dawn /></span>,
  BED_TIME: () => <span style={{ color: 'var(--ember)' }}><Dusk /></span>,
  NIGHT_WAKING: () => <span style={{ color: 'var(--mist)' }}><Eye /></span>,
  NURSING: () => (
    <span style={{ color: 'var(--mist)' }}>
      <svg width={22} height={22} viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5c3 4 5.5 7 5.5 10.3a5.5 5.5 0 0 1-11 0C6.5 10.5 9 7.5 12 3.5z" fill="currentColor" /></svg>
    </span>
  ),
}
