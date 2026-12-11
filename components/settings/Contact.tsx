import { Send } from 'lucide-react'
import { useId } from 'react'
import { SECTIONS } from '@/components/settings/sections'
import { line } from '@/components/ui/button'
import { control, fieldHint } from '@/components/ui/field'
import { Section } from '@/components/ui/Section'

// Sujets de la maquette (M parametres.html, #contact).
const SUBJECTS = ['Question sur le jeu', 'Signaler un bug', 'Paiement et abonnement', 'Mes données personnelles']

// « Contact » de /settings (R§7.1 : le contact passe par les Paramètres) : l'adresse de l'éditeur (LEGAL_CONTACT, lib/legal.ts), en mailto:
// jusqu'au formulaire de la Task 25 (O10). Formulaire GET vers mailto: : le navigateur compose subject et body (HTML, « mail with
// headers »), rien ne passe par nos routes. Sans adresse (« à compléter »), le texte des pages légales, sans formulaire.
export function Contact({ to }: { to: string }) {
  const id = useId()
  return (
    <Section {...SECTIONS.contact} action={<p className="text-[13px] text-[var(--color-foreground)]/70">Une question, un bug, tes données personnelles</p>}>
      {/^[^\s@]+@[^\s@]+$/.test(to) ? (
        <form action={`mailto:${to}`} method="get" className="grid gap-4">
          <div className="grid gap-2 md:max-w-md">
            <label htmlFor={`${id}-subject`} className="text-sm font-medium">Sujet</label>
            <select id={`${id}-subject`} name="subject" className={control}>
              {SUBJECTS.map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          <div className="grid gap-2">
            <label htmlFor={`${id}-body`} className="text-sm font-medium">Message</label>
            <textarea id={`${id}-body`} name="body" rows={4} placeholder="Décris ta question ou ce qui s'est passé…" className={`${control} py-2.5`} />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--color-border)] pt-4">
            <p className={`${fieldHint} mr-auto`}>{`Ta messagerie s'ouvre, le message adressé à ${to}.`}</p>
            <button type="submit" className={line}>
              <Send aria-hidden="true" className="size-[18px] shrink-0" />
              Envoyer
            </button>
          </div>
        </form>
      ) : (
        <p className="text-sm">{`Pour toute question : ${to}.`}</p>
      )}
    </Section>
  )
}
