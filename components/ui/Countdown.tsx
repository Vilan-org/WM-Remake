'use client'

import { useSyncExternalStore } from 'react'
import { serverNow, subscribeClock } from '@/lib/clock'
import { formatRemaining } from '@/lib/format'

// Compte à rebours sur end_at absolu, corrigé par l'horloge du serveur (D§7.0) ; le texte ne change qu'une fois par seconde.
// over : enchère qui n'est plus active, même avant end_at (une vente retirée garde son end_at futur, wm.cancel_auction).
// Rendu serveur (troisième argument, comme PackStock.tsx) : « Terminée » si over, sinon rien, l'heure n'existant qu'au client.
// className s'ajoute aux classes du contrat (R§6.8 : time[datetime].text-amber-600.tabular-nums), jamais à leur place.
// lead : les mots avant le temps restant (« fin dans »), tus une fois l'échéance passée : « Terminée » se lit seul.
export function Countdown({ endAt, over = false, className, lead }: { endAt: string; over?: boolean; className?: string; lead?: string }) {
  const left = useClockText((now) => {
    const ms = Date.parse(endAt) - now
    return over || ms <= 0 ? 'Terminée' : formatRemaining(ms)
  }, over ? 'Terminée' : null)
  const time = <time dateTime={endAt} className={`text-amber-600 tabular-nums${className ? ` ${className}` : ''}`}>{left}</time>
  return lead && left !== 'Terminée' ? <>{`${lead} `}{time}</> : time
}

// Texte tiré de l'heure du serveur (serverNow), relu à chaque battement de l'horloge partagée : un rendu seulement quand le texte change
// (getSnapshot rend une chaîne). server : le texte du rendu serveur, l'heure n'existant qu'au client. Countdown, remise à zéro des
// objectifs du jour (DailyQuests).
export function useClockText<T extends string | null>(read: (now: number) => T, server: T): T {
  return useSyncExternalStore(subscribeClock, () => read(serverNow()), () => server)
}
