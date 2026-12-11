'use client'

import { Trash2 } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { PrefRow } from '@/components/settings/PrefRow'
import { dangerLine, quiet } from '@/components/ui/button'
import { control } from '@/components/ui/field'
import { SheetDialog } from '@/components/ui/SheetDialog'
import { toast } from '@/components/ui/toast'
import { api, apiOnce, UNSURE, unsure, userMessage } from '@/lib/api'
import { pushState, unsubscribePush } from '@/lib/push-browser'
import { liveSubscription, type ShopState } from '@/lib/shop'
import { createBrowserSupabase } from '@/lib/supabase/browser'

const CONSEQUENCES = [
  'Tu perds l\'accès au compte, ta collection et tes wikibidous.',
  'Tes ventes en cours, tes mises et tes échanges en attente sont annulés.',
  'Tes batailles commencées sont perdues, celles qui n\'ont pas commencé sont annulées.',
  'Si tu diriges une guilde, son membre le plus ancien devient chef\u202f; si tu en es le seul membre, elle est dissoute.',
  'Tes messages restent visibles chez tes interlocuteurs, sous le nom « Joueur supprimé ».',
  'Télécharge tes données avant, si tu veux les garder.',
]

const STRIPE_CANCEL = 'Ton abonnement Pro sera résilié tout de suite, sans remboursement.'
// Durée du toast et de l'attente avant /login quand la résiliation chez Stripe reste à finir : le message est lisible jusqu'au départ.
const PENDING_MS = 5000
const STRIPE_PENDING = 'La résiliation de ton abonnement sera terminée par l\'équipe.'

// « Supprimer mon compte » (G1), zone de départ de « Déconnexion et compte » de /settings (M .danger-zone, ancre settings-delete) :
// irréversible, confirmé par la saisie du pseudo (S:81) ; les conséquences restent dites avant la modale.
export function DeleteAccount({ username }: { username: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-2 rounded-[14px] border border-red-400/35 bg-red-400/5 px-4 py-1 max-md:px-3.5">
      <PrefRow
        icon={Trash2}
        tone="bg-red-400/12 text-red-300"
        heading="settings-delete"
        title="Supprimer mon compte"
        hint="La suppression est immédiate et définitive."
        wide
      >
        <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={dangerLine}>
          <Trash2 aria-hidden="true" className="size-[18px] shrink-0" />
          Supprimer mon compte
        </button>
      </PrefRow>
      <ul className="list-disc space-y-1 pb-3 pl-5 text-[13px] text-[var(--color-foreground)]/70 md:ml-[54px]">
        {CONSEQUENCES.map((c) => <li key={c}>{c}</li>)}
      </ul>
      {open && <ConfirmModal username={username} onClose={() => setOpen(false)} />}
    </div>
  )
}

function ConfirmModal({ username, onClose }: { username: string; onClose: () => void }) {
  const id = useId()
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const inflight = useRef(false)
  const keys = useRef(new Map<string, string>())
  const input = useRef<HTMLInputElement>(null)
  // Abonnement non terminal, lu à l'ouverture : la ligne en plus. Lecture en échec : pas de ligne, le serveur résilie quand même (G10).
  const [subscribed, setSubscribed] = useState(false)
  useEffect(() => {
    let stale = false
    api<ShopState | null>('/api/shop').then((r) => { if (!stale && liveSubscription(r?.me?.subscription)) setSubscribed(true) }, () => {})
    return () => { stale = true }
  }, [])
  const matches = typed.trim().toLowerCase() === username.toLowerCase()

  // Ni Échap, ni voile, ni « Annuler » pendant l'envoi.
  const close = () => { if (!inflight.current) onClose() }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (inflight.current || !matches) return
    inflight.current = true
    setBusy(true)
    setError(null)
    let done: { stripe_pending?: unknown } | null
    try {
      // La clé suit la saisie : une issue incertaine rejoue la même demande.
      done = await apiOnce<{ stripe_pending?: unknown } | null>(keys.current, 'delete-account', '/api/settings/delete-account', { method: 'POST', body: JSON.stringify({ username: typed.trim() }) })
    } catch (err) {
      setError(unsure(err) ? UNSURE : userMessage(err, 'Le compte n\'a pas pu être supprimé.'))
      inflight.current = false
      setBusy(false)
      input.current?.focus()
      return
    }
    // Meilleur effort, comme « Se déconnecter » : rien ne bloque la sortie d'un compte déjà supprimé.
    const { sub } = await pushState().catch(() => ({ sub: null }))
    if (sub?.endpoint) await unsubscribePush().catch(() => null)
    await createBrowserSupabase().auth.signOut({ scope: 'local' }).catch(() => null)
    // La résiliation chez Stripe a échoué : le mot reste lisible avant de quitter la page.
    if (done?.stripe_pending === true) {
      toast(STRIPE_PENDING, PENDING_MS)
      await new Promise((r) => setTimeout(r, PENDING_MS))
    }
    window.location.replace('/login')
  }

  // Boîte « jeu » (M .dlg-supprimer) : feuille du bas au téléphone ; « Supprimer définitivement », dans le pied, soumet le formulaire (form).
  return (
    <SheetDialog
      onClose={close}
      icon={Trash2}
      title={'Supprimer ton compte\u202f?'}
      closeLabel="Fermer sans supprimer"
      narrow
      body="space-y-4"
      footer={(
        <>
          <button type="button" aria-disabled={busy} onClick={close} className={quiet}>Annuler</button>
          <button type="submit" form={`${id}-form`} aria-disabled={!matches || busy} className={dangerLine}>
            <Trash2 aria-hidden="true" className="size-[18px] shrink-0" />
            Supprimer définitivement
          </button>
        </>
      )}
    >
      {subscribed && <p className="text-sm font-medium">{STRIPE_CANCEL}</p>}
      <form id={`${id}-form`} onSubmit={submit} noValidate className="space-y-4">
        <div className="space-y-2">
          <label htmlFor={`${id}-name`} className="text-sm font-semibold">Tape ton pseudo pour confirmer</label>
          <input
            ref={input}
            id={`${id}-name`}
            value={typed}
            autoComplete="off"
            readOnly={busy}
            onChange={(e) => { setTyped(e.target.value); setError(null) }}
            className={`${control} block w-full py-2.5`}
          />
        </div>
        {error && <p role="alert" className="text-sm font-medium text-red-400">{error}</p>}
      </form>
    </SheetDialog>
  )
}
