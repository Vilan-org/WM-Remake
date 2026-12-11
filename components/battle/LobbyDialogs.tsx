'use client'

import Link from 'next/link'
import { Check, CircleX, Clock, Hourglass, Send, Swords, Target, Timer } from 'lucide-react'
import { useId, type ReactNode, type Ref } from 'react'
import { FormError } from '@/components/auth/Field'
import { Avatar } from '@/components/ui/Avatar'
import { dangerLine, ghost, linkAccent, playSm, playSmOff } from '@/components/ui/button'
import { Countdown } from '@/components/ui/Countdown'
import { Loading } from '@/components/ui/Loading'
import { ReadError } from '@/components/ui/Section'
import { SheetDialog } from '@/components/ui/SheetDialog'
import { formatAgo, formatInt, formatTime } from '@/lib/format'
import type { Player } from '@/lib/friends'
import type { Battle, Quota, Rules } from './types'

// Ce qui reste du quota du jour : « Il t'en reste n. », ou, atteint, le sablier et la raison de « Défier un ami » et de « Envoyer le
// défi » inactifs (`id` : la cible de leur aria-describedby). Panneau « Défis du jour » et pied de la modale.
export function QuotaLeft({ quota, id, className }: { quota: Quota; id: string; className: string }) {
  const full = quota.used >= quota.limit
  return (
    // Atteint, la phrase en /80 (M .quota-note.plein), le sablier calé sur sa première ligne.
    <p id={full ? id : undefined} className={`flex gap-2 text-[13px] ${full ? 'text-[var(--color-foreground)]/80' : 'text-[var(--color-foreground)]/70'} ${className}`}>
      {full ? (
        <>
          <Hourglass aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-400" />
          {`Tu as utilisé tes ${formatInt(quota.limit)} défis du jour.`}
        </>
      ) : (
        `Il t'en reste ${formatInt(quota.limit - quota.used)}.`
      )}
    </p>
  )
}

// Panneau « Défis du jour » (M .quota) du lobby et de /friends : le quota lu (rien tant qu'il ne l'est pas), ses segments et ce qui en
// reste ; atteint, l'heure des nouveaux défis. `id` : base des ids du titre et de la raison (QuotaLeft), que les actions de children
// (lobby : « Défier un ami », « Voir l'abonnement » ; /friends : l'échec de lecture) prennent pour aria-describedby.
// titleRef : le titre, focalisable (tabIndex -1), où la page pose le focus quand son « Réessayer » disparaît.
export function QuotaPanel({ quota, id, titleRef, children }: { quota?: Quota; id: string; titleRef?: Ref<HTMLHeadingElement>; children?: ReactNode }) {
  const full = !!quota && quota.used >= quota.limit
  return (
    <section aria-labelledby={`${id}-quota`} className="card-frame panel">
      <div className="panel-h">
        <h2 ref={titleRef} id={`${id}-quota`} tabIndex={titleRef ? -1 : undefined} className={titleRef ? 'outline-none' : undefined}><Target />Défis du jour</h2>
        {quota && full && (
          <small className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <Clock aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{`Nouveaux défis à ${formatTime(quota.resets_at)}`}</span>
          </small>
        )}
      </div>
      {quota && (
        <>
          {/* Un seul nœud de texte, lu d'un tenant ; le chiffre du jour en grand (::first-letter) tant qu'il n'a qu'un chiffre. */}
          <p className={`font-[family-name:var(--font-heading)] text-[15px] leading-none font-bold text-[var(--color-foreground)]/70 tabular-nums${quota.used < 10 ? ' first-letter:mr-1 first-letter:text-[40px] first-letter:font-extrabold first-letter:text-[var(--color-foreground)] max-md:first-letter:text-[34px]' : ''}`}>
            {`${formatInt(quota.used)} / ${formatInt(quota.limit)} défis aujourd'hui`}
          </p>
          <div className="stock-segs mt-3" aria-hidden="true">
            {Array.from({ length: quota.limit }, (_, i) => <span key={i} className={i < quota.used ? 'on' : undefined} />)}
          </div>
          <QuotaLeft quota={quota} id={`${id}-full`} className={children ? 'mt-3 mb-3.5' : 'mt-3'} />
        </>
      )}
      {children}
    </section>
  )
}

// Titre d'un bloc de dialogue (« Choisis un ami », « Ensuite », « Si tu acceptes ») ; grille des tuiles d'amis (libres, puis en bataille).
const H3 = 'font-[family-name:var(--font-heading)] text-base leading-tight font-bold'
const TILES = 'grid grid-cols-5 gap-1.5 max-md:grid-cols-4 max-md:gap-1'

// Bloc d'étapes d'un dialogue (M .etape, .suite) : section nommée par son titre, numéros par compteur CSS (.steps, globals.css).
function Steps({ title, items }: { title: string; items: ReactNode[] }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="grid gap-3">
      <h3 id={id} className={H3}>{title}</h3>
      <ol className="steps grid gap-2.5 rounded-2xl bg-[var(--color-surface-light)] p-3.5">
        {items.map((x, i) => (
          <li key={i} className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-2.5 text-[13.5px] leading-[1.45] text-[var(--color-foreground)]/80 [&_b]:font-semibold [&_b]:text-[var(--color-foreground)]">
            <p className="wrap-anywhere">{x}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

// Déroulé d'une partie, chiffres lus des règles (M5a-16) ; `first` attaque d'abord : celui qui défie (wm.battle_action, accept).
function flow(r: Rules, first: string): ReactNode[] {
  const q = formatInt(r.questions)
  return [
    <><b>Vous choisissez chacun 3 cartes différentes.</b>{' Tes PV sont la somme de leurs\u00a0DEF.'}</>,
    <>{'Les quiz se préparent, puis '}<b>vous attaquez à tour de rôle</b>{` (${first} d'abord), une carte pas encore utilisée par tour.`}</>,
    <>{`Ton adversaire répond à ${q} questions sur l'article de ta carte\u00a0: `}<b>{`chaque erreur lui coûte ATK ÷ ${q}\u00a0PV.`}</b></>,
  ]
}

// Tuile d'un ami (M .ami) : avatar de 56 px et pseudo. Le radio natif couvre la tuile (cible de toute sa taille) ; un ami déjà en
// bataille avec moi (une seule par paire, 409) n'est pas choisi : sa tuile mène à la bataille, nommée par son texte « <pseudo> Voir la bataille »
// (WCAG 2.5.3, le nom contient ce qui est écrit).
const TILE = 'relative grid content-start justify-items-center gap-1.5 rounded-[14px] px-1 pt-2.5 pb-2 text-center transition-colors hover:bg-[var(--color-surface-light)]'
const NAME = 'max-w-full text-[12.5px] leading-tight font-semibold wrap-anywhere'

// Modale « Défier un ami » (M bataille--defi) : choisir l'ami, lire « Ensuite », envoyer. Quota, amis et erreurs viennent de la page.
export function ChallengeDialog({ onClose, titleRef, quota, full, rules, friends, friendsFailed, onRetryFriends, openWith, chosen, onPick, busy, error, onSend }: {
  onClose: () => void
  titleRef: Ref<HTMLHeadingElement>
  quota?: Quota
  full: boolean
  rules?: Rules
  friends: Player[] | null
  friendsFailed: boolean
  onRetryFriends: () => void
  openWith: (friend: string) => Battle | undefined
  chosen?: Player
  onPick: (friend: string) => void
  busy: boolean
  error?: string
  onSend: () => void
}) {
  const id = useId()
  const free = friends?.filter((f) => !openWith(f.id)) ?? []
  const taken = friends?.filter((f) => openWith(f.id)) ?? []
  return (
    <SheetDialog
      onClose={onClose}
      icon={Swords}
      title="Défier un ami"
      sub={quota && !full ? `Défi ${formatInt(quota.used + 1)} / ${formatInt(quota.limit)} aujourd'hui` : undefined}
      closeLabel="Fermer le défi"
      titleRef={titleRef}
      body="grid gap-[18px]"
      footer={
        <>
          {error && <div className="w-full"><FormError>{error}</FormError></div>}
          {/* La raison de « Envoyer le défi » inactif (quota relu atteint pendant que la modale est ouverte). */}
          {full && quota && <QuotaLeft quota={quota} id={`${id}-full`} className="mr-auto" />}
          <button type="button" onClick={onClose} className={ghost}>Annuler</button>
          {chosen && (
            <button
              type="button"
              aria-disabled={busy || full || undefined}
              aria-describedby={full && quota ? `${id}-full` : undefined}
              onClick={onSend}
              className={`${full ? playSmOff : playSm} max-sm:flex-1`}
            >
              <Send aria-hidden="true" className="size-5 shrink-0" />
              Envoyer le défi
            </button>
          )}
        </>
      }
    >
      {friends ? (
        friends.length ? (
          <>
            <section aria-labelledby={`${id}-pick`} className="grid gap-3">
              <h3 id={`${id}-pick`} className={H3}>Choisis un ami</h3>
              {free.length > 0 && (
                <div role="radiogroup" aria-labelledby={`${id}-pick`} className={TILES}>
                  {free.map((f) => (
                    <label
                      key={f.id}
                      className={`${TILE} has-checked:bg-[var(--color-accent)]/10 has-checked:shadow-[inset_0_0_0_1.5px_var(--color-accent)] has-checked:[&>b]:text-[var(--color-accent-light)] has-checked:[&>:nth-child(2)]:shadow-[0_0_0_3px_var(--color-surface),0_0_0_5px_var(--color-accent)]`}
                    >
                      <input
                        type="radio"
                        name={`${id}-friend`}
                        value={f.id}
                        data-friend={f.id}
                        checked={chosen?.id === f.id}
                        onChange={() => onPick(f.id)}
                        className="absolute inset-0 size-full cursor-pointer appearance-none rounded-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
                      />
                      <Avatar url={f.avatar_url} name={f.username} size="ml" />
                      <b className={NAME}>{f.username}</b>
                    </label>
                  ))}
                </div>
              )}
              {taken.length > 0 && (
                <div className={TILES}>
                  {taken.map((f) => (
                    <Link
                      key={f.id}
                      href={`/battle/${encodeURIComponent(openWith(f.id)!.id)}`}
                      data-friend={f.id}
                      className={TILE}
                    >
                      <Avatar url={f.avatar_url} name={f.username} size="ml" />
                      <b className={NAME}>{f.username}</b>{' '}
                      <small className="text-[11.5px] font-semibold text-[var(--color-accent-light)]">Voir la bataille</small>
                    </Link>
                  ))}
                </div>
              )}
            </section>
            {chosen && rules && (
              <Steps
                title="Ensuite"
                items={[
                  <><b>{`${chosen.username} a ${formatInt(rules.invite_ttl_h)}\u00a0h pour accepter`}</b>{', sinon le défi expire.'}</>,
                  ...flow(rules, 'toi'),
                ]}
              />
            )}
          </>
        ) : (
          <div className="space-y-1 text-sm">
            <p>Aucun ami à défier.</p>
            <p>Ajoute des amis depuis la page <Link href="/friends" className={linkAccent}>Amis</Link>.</p>
          </div>
        )
      ) : friendsFailed ? (
        <ReadError onRetry={onRetryFriends}>Tes amis n&apos;ont pas pu être chargés.</ReadError>
      ) : (
        <Loading label="Chargement des amis" />
      )}
    </SheetDialog>
  )
}

// Défi reçu (M bataille--recu) : « Défi de {pseudo} », l'encart et son échéance, « Si tu acceptes », Refuser ou « Accepter le défi ».
// La bataille est celle de la ligne ouverte (instantané) : un refus du serveur s'affiche ici, la liste relue derrière ; la page ferme le
// dialogue (ou mène à l'arène) quand la relecture montre le défi tranché.
export function ReceivedDialog({ battle: b, rules, busy, error, onClose, onAnswer }: {
  battle: Battle
  rules?: Rules
  busy: boolean
  error?: string
  onClose: () => void
  onAnswer: (action: 'accept' | 'decline') => void
}) {
  const from = b.challenger.username
  return (
    <SheetDialog
      onClose={onClose}
      icon={Swords}
      title={`Défi de ${from}`}
      sub={<>{'reçu '}<time dateTime={b.created_at}>{formatAgo(b.created_at)}</time></>}
      closeLabel="Fermer le défi"
      body="grid gap-[18px]"
      footer={
        <>
          {error && <div className="w-full"><FormError>{error}</FormError></div>}
          <button type="button" aria-disabled={busy || undefined} onClick={() => onAnswer('decline')} className={`${dangerLine} max-sm:flex-1`}>
            <CircleX aria-hidden="true" className="size-[18px] shrink-0" />
            Refuser
          </button>
          <button type="button" aria-disabled={busy || undefined} onClick={() => onAnswer('accept')} className={`${playSm} max-sm:flex-[2]`}>
            <Check aria-hidden="true" className="size-5 shrink-0" />
            Accepter le défi
          </button>
        </>
      }
    >
      <div className="flex items-center gap-3.5 rounded-2xl bg-[var(--color-surface-light)] p-3.5">
        {/* L'initiale garde son disque sur l'encart, du même fond qu'elle. */}
        <span className="inline-flex shrink-0 rounded-full ring-1 ring-[var(--color-border)]"><Avatar url={b.challenger.avatar_url ?? null} name={from} size="ml" /></span>
        <b className="min-w-0 flex-1 font-[family-name:var(--font-heading)] text-[17px] leading-tight font-bold wrap-anywhere">{`${from} te défie en bataille`}</b>
        {b.expires_at && (
          <span className="inline-flex shrink-0 items-center gap-1.5 font-[family-name:var(--font-heading)] font-bold">
            <Timer aria-hidden="true" className="size-[18px] text-amber-400" />
            <Countdown endAt={b.expires_at} />
            <span className="sr-only"> avant expiration</span>
          </span>
        )}
      </div>
      {rules && <Steps title="Si tu acceptes" items={flow(rules, from)} />}
    </SheetDialog>
  )
}
