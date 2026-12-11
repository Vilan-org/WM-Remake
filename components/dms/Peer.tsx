'use client'

import { Check, ChevronRight, Handshake, Send, Swords, UserPlus, X } from 'lucide-react'
import Link from 'next/link'
import { useRef, useState, type Ref } from 'react'
import { battleLine, isOpen, sides, type Battle } from '@/components/battle/types'
import { peerOf, type Trade } from '@/components/trades/types'
import { dangerLine, line, link, okLine } from '@/components/ui/button'
import { Empty, EmptyIcon } from '@/components/ui/Empty'
import { api } from '@/lib/api'
import { readBattleList } from '@/lib/challenge'
import { otherSide, type Friendship, type Player } from '@/lib/friends'

// Lien avec le pair d'un fil privé, lu dans /api/friends : demande reçue (son id, pour Accepter et Refuser), envoyée, aucun. Inconnu
// (undefined) tant qu'il n'est pas lu, en échec, ou périmé (amitié acceptée que le fil ne voit plus : la relecture suit).
export type Relation = { kind: 'received'; id: string } | { kind: 'sent' } | { kind: 'none' }
// Ce qui est en cours avec le pair (M .fil-ctx) : texte long au bureau, court au téléphone.
type Pill = { id: string; href: string; battle: boolean; long: string; short: string }

// Statut sous le pseudo de l'en-tête du fil (M .fil-who small) ; rien pour un ami (présence : Task 26) ni pour un lien inconnu.
export const RELATION_STATUS: Record<Relation['kind'], string> = { received: 'Te demande en ami', sent: 'Demande envoyée', none: 'Pas encore ami' }

function relationOf(rows: (Friendship<Player> & { id: string })[], peer: string, me: string): Relation | undefined {
  const f = rows.find((r) => otherSide(r, me).id === peer)
  if (!f) return { kind: 'none' }
  if (f.status !== 'pending') return undefined
  return f.requester_id === peer ? { kind: 'received', id: f.id } : { kind: 'sent' }
}

// Offres en attente entre nous : reçue (« X te propose un échange »), ou la mienne.
const tradePills = (trades: Trade[], peer: string, me: string): Pill[] => trades
  .filter((t) => t.status === 'pending' && peerOf(t, me)?.id === peer)
  .map((t) => ({
    id: t.id,
    href: `/trades/${t.id}`,
    battle: false,
    ...(t.initiator_id === peer ? { long: `${t.initiator.username} te propose un échange`, short: 'Voir l\'offre' } : { long: 'Ton offre attend sa réponse', short: 'Ton offre' }),
  }))

// Batailles ouvertes entre nous, dites comme au lobby (battleLine) ; un défi reçu se reçoit au lobby (Accepter, Refuser), le reste mène à
// l'arène, comme les lignes du lobby.
const battlePills = (battles: Battle[], peer: string, me: string): Pill[] => battles
  .filter((b) => isOpen(b) && sides(b, me)[1].id === peer)
  .map((b) => {
    const state = battleLine(b, me)
    const href = b.status === 'pending' && b.opponent_id === me ? '/battle' : `/battle/${encodeURIComponent(b.id)}`
    return { id: b.id, href, battle: true, long: `Bataille · ${state}`, short: state }
  })

// Lien et contexte d'un fil privé, lus ensemble (le fil n'est prêt qu'avec eux) à chaque affichage et après chaque action ; jamais dans le
// poll de 5 s. Une lecture en échec ou illisible ne montre rien d'elle : lien inconnu (la phrase seule), aucune pastille (aucune donnée
// inventée). Générations : seule la dernière lecture partie s'applique.
export function usePeer(peer: string, me: string) {
  const [relation, setRelation] = useState<Relation>()
  const [pills, setPills] = useState<Pill[]>([])
  const [settled, setSettled] = useState(false)
  const gen = useRef(0)
  const read = () => {
    const g = ++gen.current
    return Promise.all([
      api<{ friendships?: unknown } | null>('/api/friends').catch(() => null),
      api<{ trades?: unknown } | null>('/api/trades').catch(() => null),
      readBattleList().catch(() => null),
    ]).then(([f, t, b]) => {
      if (g !== gen.current) return
      setRelation(Array.isArray(f?.friendships) ? relationOf(f.friendships, peer, me) : undefined)
      setPills([
        ...(Array.isArray(t?.trades) ? tradePills(t.trades, peer, me) : []),
        ...(Array.isArray(b?.battles) ? battlePills(b.battles, peer, me) : []),
      ])
      setSettled(true)
    })
  }
  return { relation, pills, settled, read }
}

// Pastilles de contexte sous l'en-tête du fil (M .fil-ctx, .ctx) : en ligne au bureau, en grille au téléphone.
export function Pills({ name, pills }: { name: string; pills: Pill[] }) {
  if (!pills.length) return null
  return (
    <ul aria-label={`En cours avec ${name}`} className="flex flex-wrap gap-2 px-4 pt-2.5 md:px-[18px] max-md:grid max-md:grid-cols-[repeat(auto-fit,minmax(0,1fr))]">
      {pills.map((p) => {
        const Icon = p.battle ? Swords : Handshake
        return (
          <li key={p.id} className="min-w-0">
            <Link href={p.href} className="flex min-h-11 items-center gap-2 rounded-xl bg-[var(--color-surface-light)] py-1.5 pr-2 pl-2.5 text-[13px] font-medium text-[var(--color-foreground)]/80 transition-colors hover:text-[var(--color-foreground)]">
              <Icon aria-hidden="true" className={`size-4 shrink-0 ${p.battle ? 'text-red-300' : 'text-[var(--color-accent-light)]'}`} />
              <span className="min-w-0 wrap-anywhere max-md:hidden">{p.long}</span>
              <span className="min-w-0 flex-1 wrap-anywhere md:hidden">{p.short}</span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-[var(--color-foreground)]/60" />
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

const NOT_FRIENDS = 'Vous devez être amis pour vous écrire'
const ICON = 'size-[18px] shrink-0'

// Fil d'un joueur qui n'est pas un ami (M messages--<pseudo>), à la place de la saisie : demande reçue (Accepter, Refuser), envoyée (« Voir
// mes demandes »), aucun lien (« Ajouter en ami ») ; lien inconnu : la phrase de l'app seule. « Profil de X » toujours. Le titre (ref) est
// la cible du focus quand la saisie ou une action disparaît.
export function Stranger({ name, profile, relation, busy, onAnswer, onAdd, ref }: {
  name: string
  profile: string
  relation: Relation | undefined
  busy: boolean
  onAnswer: (action: 'accept' | 'decline') => void
  onAdd: () => void
  ref: Ref<HTMLParagraphElement>
}) {
  const kind = relation?.kind
  const [title, text] = kind === 'received' ? [`${name} veut devenir ton ami`, 'Accepte sa demande pour vous écrire, échanger et vous défier.']
    : kind === 'sent' ? ['Demande envoyée', `${name} n'a pas encore accepté ta demande. Vous pourrez vous écrire dès qu'elle sera acceptée.`]
      : [NOT_FRIENDS, kind ? 'Envoie-lui une demande\u00a0: vous pourrez vous écrire une fois qu\'elle sera acceptée.' : undefined]
  const off = busy || undefined
  return (
    <Empty
      ref={ref}
      art={<EmptyIcon icon={UserPlus} />}
      title={title}
      action={
        <>
          {kind === 'received' && (
            <>
              <button type="button" aria-disabled={off} onClick={() => onAnswer('accept')} className={okLine}>
                <Check aria-hidden="true" className={ICON} />
                Accepter<span className="sr-only">{` la demande de ${name}`}</span>
              </button>
              <button type="button" aria-disabled={off} onClick={() => onAnswer('decline')} className={dangerLine}>
                <X aria-hidden="true" className={ICON} />
                Refuser<span className="sr-only">{` la demande de ${name}`}</span>
              </button>
            </>
          )}
          {kind === 'sent' && (
            <Link href="/friends" className={line}>
              <Send aria-hidden="true" className={ICON} />
              Voir mes demandes
            </Link>
          )}
          {kind === 'none' && (
            <button type="button" aria-disabled={off} onClick={onAdd} className={line}>
              <UserPlus aria-hidden="true" className={ICON} />
              Ajouter en ami
            </button>
          )}
          <Link href={profile} className={`${link} wrap-anywhere`}>{`Profil de ${name}`}</Link>
        </>
      }
    >
      {text}
    </Empty>
  )
}
