'use client'

import { Flag } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react'
import { dangerLine, quiet } from '@/components/ui/button'
import { control } from '@/components/ui/field'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { Notice } from '@/components/ui/Notice'
import { SheetDialog } from '@/components/ui/SheetDialog'
import { toast } from '@/components/ui/toast'
import { api, apiOnce, UNSURE, unsure, userMessage } from '@/lib/api'
import { formatInt } from '@/lib/format'

// Motifs du D (enum report_reason, M4b-10), dans l'ordre affiché, et leur description (M .motif small).
export const REASONS = [
  ['cheating', 'Triche', 'Bots, scripts, comptes multiples, bug exploité'],
  ['inappropriate_content', 'Contenu inapproprié', 'Pseudo, bio, avatar ou messages haineux, insultants, menaçants'],
  ['spam', 'Spam', 'Messages répétés, publicité, sollicitations'],
] as const
type Reason = (typeof REASONS)[number][0]
type Report = { reason: Reason; details: string | null }

// Signalement d'un joueur (M4b-24) : un par couple, prérempli par le sien à l'ouverture, modifiable. Boîte « jeu » (SheetDialog, M
// .dlg-signaler) : motifs en tuiles décrites, détails, note, puis « Annuler » et l'envoi au pied, relié au formulaire par son id.
export function ReportModal({ user, onClose }: { user: { id: string; username: string }; onClose: () => void }) {
  const id = useId()
  // undefined : pas encore lu ; null : aucun signalement.
  const [report, setReport] = useState<Report | null>()
  const [failed, setFailed] = useState(false)
  const [reason, setReason] = useState<Reason | null>(null)
  const [details, setDetails] = useState('')
  // Refus ou issue incertaine du dernier envoi, effacé dès que le formulaire change (un autre corps, une autre intention).
  const [error, setError] = useState<string | null>(null)
  // Un envoi à la fois, formulaire figé : aria-disabled, readOnly et gardes, jamais disabled.
  const [busy, setBusy] = useState(false)
  const inflight = useRef(false)
  const keys = useRef(new Map<string, string>())
  const title = useRef<HTMLHeadingElement>(null)
  const started = useRef(false)

  // 2xx sans clé `report` (corps illisible : api() rend null) : une lecture en échec.
  const load = () => api<{ report?: Report | null } | null>(`/api/reports?reportedUserId=${user.id}`).then((r) => {
    if (r?.report === undefined) return setFailed(true)
    setReport(r.report)
    setReason(r.report?.reason ?? null)
    setDetails(r.report?.details ?? '')
  }, () => setFailed(true))
  // Lu une fois, à l'ouverture : réaffichée par Activity, la modale garde ce que le joueur a saisi.
  const onOpen = useEffectEvent(() => {
    if (started.current) return
    started.current = true
    void load()
  })
  useEffect(() => onOpen(), [])

  // Échap, voile ou « Annuler », jamais pendant l'envoi.
  const close = () => {
    if (!inflight.current) onClose()
  }

  async function send(e: FormEvent) {
    e.preventDefault()
    if (inflight.current || !reason) return
    // details omis quand il est vide, jamais null (la route refuse null, ruling Task 8 → 11).
    const body = JSON.stringify({ reportedUserId: user.id, reason, ...(details ? { details } : {}) })
    inflight.current = true
    setBusy(true)
    setError(null)
    // Seule la clé de ce corps vaut encore : une autre, gardée d'une issue incertaine, rejouerait sa réponse stockée (A, B, puis A →
    // « Signalement envoyé. » alors que la base tient B).
    for (const k of keys.current.keys()) if (k !== body) keys.current.delete(k)
    try {
      const r = await apiOnce<{ report: Report } | null>(keys.current, body, '/api/reports', { method: 'POST', body })
      // Réponse perdue, 5xx ou corps illisible (B12) : relancé avec le même corps, l'envoi garde sa clé (apiOnce) et le serveur rejoue sa réponse.
      if (!r?.report) return setError(UNSURE)
      toast(report ? 'Signalement modifié.' : 'Signalement envoyé.')
      // Démontée, la modale rend le focus à « Signaler ».
      onClose()
    } catch (err) {
      setError(userMessage(err, unsure(err) ? UNSURE : 'L\'action n\'a pas abouti.'))
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }

  const ready = !failed && report !== undefined
  return (
    <SheetDialog
      onClose={close}
      icon={Flag}
      title={`Signaler ${user.username}`}
      closeLabel="Fermer le signalement"
      closeOff={busy}
      titleRef={title}
      body=""
      footer={ready && (
        <>
          <button type="button" aria-disabled={busy || undefined} onClick={close} className={quiet}>Annuler</button>
          <button type="submit" form={`${id}-form`} aria-disabled={!reason || busy || undefined} className={dangerLine}>
            <Flag aria-hidden="true" className="size-[18px] shrink-0" />
            {report ? 'Modifier le signalement' : 'Envoyer le signalement'}
          </button>
        </>
      )}
    >
      {failed ? (
        // « Réessayer » disparaît pendant la relecture : le focus passe au titre, jamais sur body.
        <LoadError onRetry={() => {
          title.current?.focus()
          setFailed(false)
          void load()
        }} />
      ) : report === undefined ? (
        <Loading label="Chargement du signalement" />
      ) : (
        <form id={`${id}-form`} onSubmit={send} className="grid gap-[18px]">
          {/* Le pseudo, texte libre, n'est jamais passé à frenchSpaces : la typographie est celle de la phrase seule. */}
          {report && (
            <Notice kind="info" small>{`Tu as déjà signalé ${user.username}. Change le motif ou les détails\u00a0: l'équipe de modération verra la version modifiée.`}</Notice>
          )}
          {/* Radios natives de même name : un seul arrêt de tabulation, les flèches pour choisir. Chaque tuile (M .motif) est le label de sa
              radio, nommée par son seul libellé (aria-labelledby) et décrite par sa ligne (aria-describedby). */}
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-semibold">Motif</legend>
            {REASONS.map(([value, label, description]) => (
              <label
                key={value}
                className="flex min-h-14 cursor-pointer items-center gap-3 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface-light)] px-3.5 py-2.5 has-checked:border-[var(--color-accent)] has-checked:bg-[var(--color-accent)]/8 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[var(--color-accent)]"
              >
                <input
                  type="radio"
                  name="reason"
                  value={value}
                  checked={reason === value}
                  aria-labelledby={`${id}-${value}`}
                  aria-describedby={`${id}-${value}-d`}
                  // Garde pendant l'envoi : une radio n'a pas de readOnly.
                  onChange={() => {
                    if (inflight.current) return
                    setReason(value)
                    setError(null)
                    keys.current.clear()
                  }}
                  className="size-5 shrink-0 accent-[var(--color-accent)] focus-visible:outline-none"
                />
                <span className="min-w-0 flex-1">
                  <b id={`${id}-${value}`} className="block text-sm font-semibold">{label}</b>
                  <small id={`${id}-${value}-d`} className="text-[12.5px] text-[var(--color-foreground)]/70">{description}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="grid gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor={`${id}-details`} className="text-sm font-semibold">
                Détails <span className="font-normal text-[var(--color-foreground)]/70">(facultatif)</span>
              </label>
              <p id={`${id}-count`} className="text-xs tabular-nums text-[var(--color-foreground)]/70">{`${formatInt(details.length)} / 500`}</p>
            </div>
            <textarea
              id={`${id}-details`}
              value={details}
              maxLength={500}
              rows={4}
              readOnly={busy}
              placeholder="Ce qui s'est passé, où et quand…"
              aria-describedby={`${id}-count`}
              onChange={(e) => {
                setDetails(e.target.value)
                setError(null)
                keys.current.clear()
              }}
              className={`${control} block w-full py-2.5 placeholder:text-[var(--color-foreground)]/60`}
            />
          </div>
          {!report && <Notice kind="info" small>{'Un seul signalement par joueur\u00a0: tu peux le modifier. L\'équipe de modération l\'examine.'}</Notice>}
          {error && <p role="alert" className="text-sm font-medium text-red-400">{error}</p>}
        </form>
      )}
    </SheetDialog>
  )
}
