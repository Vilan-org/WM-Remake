'use client'

import { Check, ChevronRight, Handshake, Send, Swords, UserPlus, X } from 'lucide-react'
import Link from 'next/link'
import { useRef, useState, type Ref } from 'react'
import { battleLine, isIncoming, openIn, type Battle } from '@/components/battle/types'
import { peerOf, type Trade } from '@/components/trades/types'
import { dangerLine, line, link, okLine } from '@/components/ui/button'
import { Empty, EmptyIcon } from '@/components/ui/Empty'
import { api } from '@/lib/api'
import { readBattleList } from '@/lib/challenge'
import { otherSide, relationOf, RELATION_STATUS, type Friendship, type Player, type Relation as Tie } from '@/lib/friends'
import type { Presence } from '@/lib/presence'

// Lien avec le pair d'un fil privé, lu dans /api/friends (relationOf) : demande reçue (son amitié, pour Accepter et Refuser), envoyée,
// aucun. Inconnu (undefined) tant qu'il n'est pas lu, en échec ; une amitié acceptée que le fil ne voit pas encore est tenue pour inconnue
// (la relecture suit), et donne la présence du pair (seen : wm.presence, 2500, O8 ; undefined sans amitié lue).
type Row = Friendship<Player> & { id: string }
export type Relation = Tie<Row>
// Ce qui est en cours avec le pair (M .fil-ctx) : texte long au bureau, court au téléphone.
type Pill = { id: string; href: string; battle: boolean; long: string; short: string }

// Offres en attente entre nous : reçue (« X te propose un échange »), ou la mienne.
const tradePills = (trades: Trade[], peer: string, me: string): Pill[] => trades
  .filter((t) => t.status === 'pending' && peerOf(t, me)?.id === peer)
  .map((t) => ({
    id: t.id,
    href: `/trades/${t.id}`,
    battle: false,
    ...(t.initiator_id === peer ? { long: `${t.initiator.username} te propose un échange`, short: 'Voir l\'offre' } : { long: 'Ton offre attend sa réponse', short: 'Ton offre' }),
  }))

// La bataille ouverte entre nous (openIn), dite comme au lobby (battleLine) et menant où mènent ses lignes : un défi reçu au lobby
// (Accepter, Refuser), le reste à l'arène.
function battlePills(battles: Battle[], peer: string, me: string): Pill[] {
  const b = openIn(battles, peer)
  if (!b) return []
  const state = battleLine(b, me)
  return [{ id: b.id, href: isIncoming(b, me) ? '/battle' : `/battle/${encodeURIComponent(b.id)}`, battle: true, long: `Bataille · ${state}`, short: state }]
}

// Lien et contexte d'un fil privé, lus ensemble (le fil n'est prêt qu'avec eux) à chaque affichage et après chaque action ; jamais dans le
// poll de 5 s. Une lecture en échec, illisible ou aux lignes mal formées (le .catch suit la mise en forme) ne montre rien d'elle : lien
// inconnu (la phrase seule), aucune pastille (aucune donnée inventée) ; le fil s'affiche toujours. Générations : seule la dernière lecture
// partie s'applique.
export function usePeer(peer: string, me: string) {
  const [relation, setRelation] = useState<Relation>()
  const [seen, setSeen] = useState<Presence>()
  const [pills, setPills] = useState<Pill[]>([])
  const [settled, setSettled] = useState(false)
  const gen = useRef(0)
  const read = () => {
    const g = ++gen.current
    return Promise.all([
      api<{ friendships?: unknown } | null>('/api/friends').then((r) => {
        return Array.isArray(r?.friendships) ? relationOf<Row>(r.friendships, peer, me) : undefined
      }).catch(() => undefined),
      api<{ trades?: unknown } | null>('/api/trades').then((r) => (Array.isArray(r?.trades) ? tradePills(r.trades, peer, me) : [])).catch(() => []),
      readBattleList().then((r) => (Array.isArray(r?.battles) ? battlePills(r.battles, peer, me) : [])).catch(() => []),
    ]).then(([f, t, b]) => {
      if (g !== gen.current) return
      setRelation(f?.kind === 'friend' ? undefined : f)
      setSeen(f?.kind === 'friend' ? otherSide(f.f, me) : undefined)
      setPills([...t, ...b])
      setSettled(true)
    })
  }
  return { relation, seen, pills, settled, read }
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
    : kind === 'sent' ? [RELATION_STATUS.sent, `${name} n'a pas encore accepté ta demande. Vous pourrez vous écrire dès qu'elle sera acceptée.`]
      : [NOT_FRIENDS, kind === 'none' ? 'Envoie-lui une demande\u00a0: vous pourrez vous écrire une fois qu\'elle sera acceptée.' : undefined]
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
