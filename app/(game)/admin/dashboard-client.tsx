'use client'

import { ShieldCheck } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ActionModal } from '@/components/admin/ActionModal'
import type { ContactMessage, Dashboard, StaffRole } from '@/components/admin/types'
import { CONTACT_SUBJECTS } from '@/components/settings/Contact'
import { PageHeader } from '@/components/shell/PageHeader'
import { ghost, link } from '@/components/ui/button'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { toast } from '@/components/ui/toast'
import { api, apiOnce } from '@/lib/api'
import { formatDateTime, formatInt } from '@/lib/format'
import { formatPrice, SHOP } from '@/lib/shop'

const COUNTS = ['open_reports', 'image_reports', 'auto_hidden_cards', 'active_sanctions', 'removed_cards', 'auth_pending', 'stripe_disputes_open', 'stripe_pending',
  'purchases_on_deleted', 'contact_open'] as const
const readable = (d: Dashboard | null): Dashboard | null => (
  d && COUNTS.every((k) => Number.isFinite(d[k])) && d.health && typeof d.health === 'object' && Array.isArray(d.stripe_disputes) && Array.isArray(d.stripe_pending_users)
    && Array.isArray(d.purchases_on_deleted_list) && Array.isArray(d.contact_messages) ? d : null
)
// Identifiant de session Checkout raccourci (assez pour le retrouver dans Stripe).
const shortId = (s: string) => (s.length > 20 ? `${s.slice(0, 8)}…${s.slice(-8)}` : s)
const unmeasured = 'non mesuré'
const secs = (n: number | null | undefined) => (typeof n === 'number' ? `${formatInt(n)} s` : unmeasured)

// /admin : compteurs à traiter et santé du système (wm.health). Une lecture à l'affichage, aucun poll.
export function DashboardClient({ role }: { role: StaffRole }) {
  const [data, setData] = useState<Dashboard | null>(null)
  // Compte supprimé dont l'abonnement est à résilier (modale ouverte).
  const [cancel, setCancel] = useState<{ id: string; username: string } | null>(null)
  // Message de contact à marquer comme traité (modale ouverte).
  const [answered, setAnswered] = useState<ContactMessage | null>(null)
  const keys = useRef(new Map<string, string>())
  const [failed, setFailed] = useState(false)
  const retry = useRef<HTMLButtonElement>(null)
  const h1 = useRef<HTMLHeadingElement>(null)
  const refocus = useRef(false)

  const read = () => api<Dashboard | null>('/api/admin/dashboard').then(readable, () => null).then((d) => { setData(d); setFailed(!d) })
  const onMount = useEffectEvent(() => { void read() })
  useEffect(() => { onMount() }, [])
  useEffect(() => {
    if (refocus.current && (data || failed)) { refocus.current = false; (failed ? retry.current : h1.current)?.focus() }
  }, [data, failed])

  // [libellé, nombre, lien, suppression GoTrue en attente]
  const tiles: [string, number, string, boolean][] = data ? [
    ['Signalements à traiter', data.open_reports, '/admin/reports', false],
    ['Images signalées', data.image_reports, '/admin/reports', false],
    ['Images masquées d\'office', data.auto_hidden_cards, '/admin/cards', false],
    ['Sanctions actives', data.active_sanctions, '/admin/users', false],
    ['Cartes retirées', data.removed_cards, '/admin/cards', false],
    ...(data.auth_pending > 0 ? [['Suppressions GoTrue en attente', data.auth_pending, '/admin/users', true] as [string, number, string, boolean]] : []),
    ...(data.stripe_disputes_open > 0 ? [['Litiges Stripe ouverts', data.stripe_disputes_open, '#admin-disputes', false] as [string, number, string, boolean]] : []),
    ...(data.stripe_pending > 0 ? [['Résiliations Stripe en attente', data.stripe_pending, '#admin-stripe-pending', false] as [string, number, string, boolean]] : []),
    ...(data.purchases_on_deleted > 0 ? [['Achats sur comptes supprimés', data.purchases_on_deleted, '#admin-deleted-purchases', false] as [string, number, string, boolean]] : []),
    ...(data.contact_open > 0 ? [['Messages de contact', data.contact_open, '#admin-contact', false] as [string, number, string, boolean]] : []),
  ] : []
  const h = data?.health

  return (
    <div data-ready={data || failed ? '' : undefined} className="space-y-6">
      <PageHeader ref={h1} title="Administration" icon={ShieldCheck} />
      {!data ? (
        failed ? (
          <LoadError ref={retry} text="Le tableau de bord n'a pas pu être chargé." onRetry={() => { refocus.current = true; setFailed(false); void read() }} />
        ) : <Loading label="Chargement du tableau de bord" />
      ) : (
        <>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tiles.map(([label, n, href, pending]) => (
              <li key={label} className="card-frame space-y-1 p-4">
                <p className="text-3xl font-bold tabular-nums">{formatInt(n)}</p>
                <Link href={href} className={link}>{label}</Link>
                {pending && <p className="text-sm">Resynchroniser depuis la fiche du joueur</p>}
              </li>
            ))}
          </ul>
          {data.stripe_disputes.length > 0 && (
            <section aria-labelledby="admin-disputes" className="card-frame space-y-3 p-4">
              <h2 id="admin-disputes" tabIndex={-1} className="text-lg font-bold outline-none">Litiges Stripe</h2>
              {data.stripe_disputes_open > data.stripe_disputes.length && (
                <p className="text-sm text-[var(--color-foreground)]/70">Les {formatInt(data.stripe_disputes.length)} plus récents sur {formatInt(data.stripe_disputes_open)}.</p>
              )}
              <ul className="divide-y divide-[var(--color-border)]">
                {data.stripe_disputes.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                    <div className="min-w-0 text-sm">
                      {/* shortcut: formatPrice est en CAD (G7, seule devise du compte) ; une autre devise demanderait la sienne. */}
                      <p className="font-medium tabular-nums">{formatPrice(d.amount)}</p>
                      <p className="wrap-anywhere text-[var(--color-foreground)]/70">{d.reason ?? 'Motif non précisé'} · {formatDateTime(d.created_at)} · {d.id}</p>
                    </div>
                    <a href={`https://dashboard.stripe.com/test/disputes/${encodeURIComponent(d.id)}`} target="_blank" rel="noopener noreferrer" className={link}>
                      Voir dans Stripe<span className="sr-only"> (nouvel onglet)</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {data.stripe_pending_users.length > 0 && (
            <section aria-labelledby="admin-stripe-pending" className="card-frame space-y-3 p-4">
              <h2 id="admin-stripe-pending" tabIndex={-1} className="text-lg font-bold outline-none">Comptes supprimés à résilier</h2>
              {data.stripe_pending > data.stripe_pending_users.length && (
                <p className="text-sm text-[var(--color-foreground)]/70">Les {formatInt(data.stripe_pending_users.length)} plus anciens sur {formatInt(data.stripe_pending)}.</p>
              )}
              <ul className="divide-y divide-[var(--color-border)]">
                {data.stripe_pending_users.map((u) => (
                  <li key={u.user_id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                    <p className="min-w-0 text-sm wrap-anywhere">
                      <span className="font-medium">{u.username}</span>
                      <span className="text-[var(--color-foreground)]/70"> · supprimé le {formatDateTime(u.deleted_at)}</span>
                    </p>
                    {role === 'admin' && (
                      <button type="button" aria-label={`Résilier l'abonnement de ${u.username}`} onClick={() => setCancel({ id: u.user_id, username: u.username })} className={`${ghost} justify-center`}>
                        Résilier
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {/* Crédit inerte sur une pierre tombale (G38) : lecture seule, aucun identifiant de joueur affiché ; le remboursement se fait dans Stripe. */}
          {data.purchases_on_deleted_list.length > 0 && (
            <section aria-labelledby="admin-deleted-purchases" className="card-frame space-y-3 p-4">
              <h2 id="admin-deleted-purchases" tabIndex={-1} className="text-lg font-bold outline-none">Paiements reçus après la suppression du compte</h2>
              <p className="text-sm">{'Ces achats n\'ont crédité personne\u00a0: à examiner dans Stripe.'}</p>
              {data.purchases_on_deleted > data.purchases_on_deleted_list.length && (
                <p className="text-sm text-[var(--color-foreground)]/70">Les {formatInt(data.purchases_on_deleted_list.length)} plus récents sur {formatInt(data.purchases_on_deleted)}.</p>
              )}
              <ul className="divide-y divide-[var(--color-border)]">
                {data.purchases_on_deleted_list.map((p) => (
                  <li key={p.session_id} className="py-2 text-sm">
                    <p className="font-medium tabular-nums">{SHOP[p.item]?.label ?? p.item} · {formatPrice(p.amount)}</p>
                    <p className="wrap-anywhere text-[var(--color-foreground)]/70">{formatDateTime(p.created_at)} · {shortId(p.session_id)}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {/* File des messages de contact (O10) : on répond par courriel à l'adresse de l'auteur, puis on marque le message traité (motif, audit). */}
          {data.contact_messages.length > 0 && (
            <section aria-labelledby="admin-contact" className="card-frame space-y-3 p-4">
              <h2 id="admin-contact" tabIndex={-1} className="text-lg font-bold outline-none">Messages de contact</h2>
              {data.contact_open > data.contact_messages.length && (
                <p className="text-sm text-[var(--color-foreground)]/70">Les {formatInt(data.contact_messages.length)} plus anciens sur {formatInt(data.contact_open)}.</p>
              )}
              <ul className="divide-y divide-[var(--color-border)]">
                {data.contact_messages.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-2">
                    <div className="min-w-0 flex-1 space-y-1 text-sm">
                      <p className="font-medium">{CONTACT_SUBJECTS[m.subject] ?? m.subject}</p>
                      <p className="wrap-anywhere text-[var(--color-foreground)]/70">{m.username} · {m.email ?? 'adresse inconnue'} · {formatDateTime(m.created_at)}</p>
                      <p className="whitespace-pre-wrap wrap-anywhere">{m.body}</p>
                    </div>
                    <button type="button" aria-label={`Marquer comme traité le message de ${m.username}`} onClick={() => setAnswered(m)} className={`${ghost} justify-center`}>
                      Marquer comme traité
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section aria-labelledby="admin-health" className="card-frame space-y-3 p-4">
            <h2 id="admin-health" className="text-lg font-bold">Santé</h2>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <div><dt className="text-[var(--color-foreground)]/70">Retard du règlement</dt><dd className="tabular-nums">{secs(h?.settle_lag_s)}</dd></div>
              <div><dt className="text-[var(--color-foreground)]/70">Ventes en retard</dt><dd className="tabular-nums">{secs(h?.overdue_s)}</dd></div>
              <div><dt className="text-[var(--color-foreground)]/70">Retard des notifications</dt><dd className="tabular-nums">{secs(h?.push_lag_s)}</dd></div>
              <div>
                <dt className="text-[var(--color-foreground)]/70">File de quiz</dt>
                <dd className="tabular-nums">
                  {typeof h?.quiz?.queued === 'number' ? `${formatInt(h.quiz.queued)} en attente, la plus ancienne\u00a0: ${secs(h.quiz.oldest_s)}` : unmeasured}
                </dd>
              </div>
            </dl>
          </section>
        </>
      )}
      {answered && (
        <ActionModal
          title={'Marquer le message comme traité\u202f?'}
          consequence={'Le message quitte la file\u202f; la réponse se fait par courriel, à l\'adresse de son auteur.'}
          action="Marquer comme traité"
          tone="primary"
          onClose={() => setAnswered(null)}
          onConfirm={async (reason) => {
            const res = await apiOnce<{ ok?: unknown } | null>(keys.current, `contact-done:${answered.id}:${reason}`,
              `/api/admin/contact/${answered.id}/done`, { method: 'POST', body: JSON.stringify({ reason }) })
            if (res?.ok !== true) throw new Error('unreadable')
            toast('Message marqué comme traité.')
            setAnswered(null)
            // La ligne disparaît de la relecture : le focus attend sur le titre.
            refocus.current = true
            void read()
          }}
        />
      )}
      {cancel && (
        <ActionModal
          title={'Résilier l\'abonnement\u202f?'}
          consequence="L'abonnement Stripe de ce compte supprimé est résilié tout de suite, sans remboursement."
          action="Résilier"
          tone="danger"
          onClose={() => setCancel(null)}
          onConfirm={async (reason) => {
            const res = await apiOnce<{ stripe_synced?: unknown } | null>(keys.current, `stripe-cancel:${cancel.id}:${reason}`,
              `/api/admin/users/${cancel.id}/stripe-cancel`, { method: 'POST', body: JSON.stringify({ reason }) })
            if (typeof res?.stripe_synced !== 'boolean') throw new Error('unreadable')
            toast(res.stripe_synced ? 'Abonnement résilié.' : 'La résiliation a échoué chez Stripe\u00a0: réessaie plus tard.')
            setCancel(null)
            // Résiliée : la ligne disparaît de la relecture, le focus attend sur le titre. Échec : la ligne reste, la modale rend le focus à son bouton.
            refocus.current = res.stripe_synced
            void read()
          }}
        />
      )}
    </div>
  )
}
