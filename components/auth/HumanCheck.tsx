'use client'

import { LoaderCircle, Lock, ShieldCheck } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { Turnstile } from './Turnstile'

// Vérification humaine avant une ouverture (M paquets--verification), en panneau dans la page : le message de l'API, l'emplacement
// neutre du contrôle (le service y dessine le sien ; sans clé de site, Turnstile rend 'dev-bypass' seul) et ce qu'il met en pause
// (wm.pack_guard, garde du marché). Comportement de Turnstile inchangé : onToken reçoit le jeton, ou '' en échec.
export function HumanCheck({ text, onToken }: { text: string; onToken: (t: string) => void }) {
  const id = useId()
  // Le message de l'API en alerte (le focus reste sur le bouton qui a demandé l'ouverture, le panneau peut être sous le pli), remplie
  // 50 ms après le montage, comme toast.ts : une alerte déjà pleine à son insertion n'est en général pas annoncée (MDN, rôle alert).
  const [said, setSaid] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setSaid(true), 50)
    return () => clearTimeout(t)
  }, [])
  return (
    <section aria-labelledby={id} className="card-frame panel w-full max-w-[520px] space-y-4">
      <h2 id={id} className="inline-flex items-center gap-2 text-[17px] leading-tight font-bold">
        <ShieldCheck aria-hidden="true" className="size-5 shrink-0 text-[var(--color-accent)]" />
        Vérification humaine
      </h2>
      <p role="alert" className="font-semibold">{said && text}</p>
      <div className="flex flex-wrap items-center gap-3 rounded-[14px] border border-dashed border-[var(--color-foreground)]/40 p-3.5">
        <LoaderCircle aria-hidden="true" className="size-6 shrink-0 text-[var(--color-accent)] motion-safe:animate-spin" />
        <p role="status" className="min-w-0 flex-1">
          <b className="block text-sm">Contrôle en cours…</b>
          <small className="block text-[13px] text-[var(--color-foreground)]/70">Il se valide le plus souvent tout seul, en quelques secondes.</small>
        </p>
        <Turnstile onToken={onToken} />
      </div>
      <p className="flex gap-2.5 text-[13.5px] leading-snug text-[var(--color-foreground)]/70">
        <Lock aria-hidden="true" className="mt-px size-[17px] shrink-0 text-[var(--color-foreground)]/60" />
        En attendant, l&apos;ouverture des paquets, les mises et les mises en vente sont en pause. La défausse reste possible.
      </p>
    </section>
  )
}
