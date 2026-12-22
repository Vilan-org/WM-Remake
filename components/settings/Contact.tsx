'use client'

import { Send } from 'lucide-react'
import { useId, useRef, useState, type FormEvent } from 'react'
import { FormError } from '@/components/auth/Field'
import { useHydrated } from '@/components/auth/Submit'
import { SECTIONS } from '@/components/settings/sections'
import { line } from '@/components/ui/button'
import { control, fieldHint, fieldLabel } from '@/components/ui/field'
import { Section } from '@/components/ui/Section'
import { apiOnce, unsure, UNSURE, userMessage } from '@/lib/api'
import type { z } from 'zod'
import type { ContactSubject } from '@/lib/schemas'

// Sujets de la maquette (M parametres.html, #contact), codes de wm.contact_messages ; lus aussi par la file du staff (/admin).
export const CONTACT_SUBJECTS: Record<z.infer<typeof ContactSubject>, string> = {
  game: 'Question sur le jeu', bug: 'Signaler un bug', billing: 'Paiement et abonnement', data: 'Mes données personnelles',
}
const FAILED = 'Ton message n\'a pas pu être envoyé.'
const SENT = 'Message envoyé\u00a0: l\'équipe te répond à ton adresse courriel.'

// « Contact » de /settings (R§7.1 : le contact passe par les Paramètres ; O10) : un message au staff par POST /api/contact (file du tableau de
// bord de /admin), débit en SQL. Prérendu : bouton disabled tant que React n'a pas hydraté. Une clé par message (apiOnce) : la relance
// d'une issue incertaine rejoue la réponse au lieu d'envoyer deux fois ; envoyé, le texte est vidé et le focus reste sur le bouton.
export function Contact() {
  const id = useId()
  const hydrated = useHydrated()
  const keys = useRef(new Map<string, string>())
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState('')

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (pending) return
    const form = e.currentTarget
    const f = new FormData(form)
    const body = { subject: String(f.get('subject')), body: String(f.get('body')) }
    setPending(true)
    setError(null)
    setDone('')
    try {
      await apiOnce(keys.current, `${body.subject}|${body.body}`, '/api/contact', { method: 'POST', body: JSON.stringify(body) })
      form.reset()
      setDone(SENT)
    } catch (err) {
      setError(userMessage(err, unsure(err) ? UNSURE : FAILED))
    }
    setPending(false)
  }

  return (
    <Section {...SECTIONS.contact} action={<p className="text-[13px] text-[var(--color-foreground)]/70">Une question, un bug, tes données personnelles</p>}>
      <form method="post" onSubmit={submit} className="grid gap-4">
        <div className="grid gap-2 md:max-w-md">
          <label htmlFor={`${id}-subject`} className={fieldLabel}>Sujet</label>
          <select id={`${id}-subject`} name="subject" className={control}>
            {Object.entries(CONTACT_SUBJECTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="grid gap-2">
          <label htmlFor={`${id}-body`} className={fieldLabel}>Message</label>
          <textarea id={`${id}-body`} name="body" required maxLength={2000} rows={4} placeholder="Décris ta question ou ce qui s'est passé…"
            className={`${control} py-2.5`} />
        </div>
        {error && <FormError>{error}</FormError>}
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--color-border)] pt-4">
          <p role="status" className={`${fieldHint} mr-auto`}>{done}</p>
          <button type="submit" disabled={!hydrated} aria-disabled={pending || undefined} className={line}>
            <Send aria-hidden="true" className="size-[18px] shrink-0" />
            Envoyer
          </button>
        </div>
      </form>
    </Section>
  )
}
