'use client'

import { ArrowRight, ArrowRightLeft, Handshake, Inbox, Plus, Users } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { TradeCard } from '@/components/trades/TradeCard'
import { TradeRules } from '@/components/trades/TradeRules'
import type { Trade } from '@/components/trades/types'
import { useTradeAction } from '@/components/trades/useTradeAction'
import { Avatar } from '@/components/ui/Avatar'
import { line, link, play } from '@/components/ui/button'
import { Empty, EmptyIcon } from '@/components/ui/Empty'
import { HelpDialog } from '@/components/ui/HelpDialog'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { ReadError } from '@/components/ui/Section'
import { Tabs } from '@/components/ui/Tabs'
import { api } from '@/lib/api'
import { formatInt } from '@/lib/format'
import { acceptedFriends, type Friendship } from '@/lib/friends'
import { usePoll } from '@/lib/poll'
import { createBrowserSupabase } from '@/lib/supabase/browser'

const entry = navEntry('/trades')
const TABS = [{ id: 'received', label: 'Reçues' }, { id: 'sent', label: 'Envoyées' }, { id: 'history', label: 'Historique' }] as const
type Tab = (typeof TABS)[number]['id']
// États vides (P19) en titre ; le texte de la maquette dessous (M echanges--1).
const EMPTY: Record<Tab, [string, string]> = {
  received: ['Aucune offre reçue en attente.', 'Quand un ami te propose un échange, son offre arrive ici.'],
  sent: ['Aucune offre envoyée en attente.', 'Tes offres restent ici jusqu\'à la réponse de ton ami.'],
  history: ['Aucun échange terminé.', 'Les offres acceptées, refusées, annulées ou expirées restent ici.'],
}
// Offres d'un panneau : les div.card-frame.p-4 (R§6.8) ; le focus revient au bouton de l'une d'elles.
const OFFER = ':scope > .card-frame.p-4'
// Amis montrés dans la colonne (M .amis-p) ; « Voir mes N amis » mène aux autres.
const SHOWN = 5

type Friend = { id: string; username: string; avatar_url: string | null }

// Onglets d'après le joueur de la session du navigateur (P16). Un pending échu arrive en expired (P3) : il passe sous « Historique », qui
// garde l'ordre de la réponse.
const split = (me: string, trades: Trade[]): Record<Tab, Trade[]> => ({
  received: trades.filter((t) => t.status === 'pending' && t.recipient_id === me),
  sent: trades.filter((t) => t.status === 'pending' && t.initiator_id === me),
  history: trades.filter((t) => t.status !== 'pending'),
})

// /trades (M4-15, M6c : M echanges) : onglets du contrat (R§6.8) comptés, « Reçues » en alerte ; le seul panneau de l'onglet actif
// monté ; actions en ligne et « Message à X » (E17) ; colonne « Proposer à un ami ». Aucun id fixe : ceux de useId() seulement.
// shortcut: onglet en mémoire et non dans l'adresse (comme /marketplace) ; le passer en ?tab si on le demande.
export function TradesClient() {
  const id = useId()
  const router = useRouter()
  const [tab, setTab] = useState<Tab>('received')
  const [data, setData] = useState<{ me: string; trades: Trade[] } | null>(null)
  const [failed, setFailed] = useState(false)
  const [friends, setFriends] = useState<Friend[] | null>(null)
  const [friendsFailed, setFriendsFailed] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const retryButton = useRef<HTMLButtonElement>(null)
  const aside = useRef<HTMLElement>(null)
  const friendsTitle = useRef<HTMLHeadingElement>(null)
  // Rang de l'offre focalisée quand la liste change (0 pour l'état vide, « Réessayer » ou son clic) : si l'élément disparaît sous le
  // focus, l'offre qui prend sa place, la dernière au-delà, ou l'état vide de l'onglet.
  const refocus = useRef<number | null>(null)
  // « Réessayer » de la colonne disparu sous le focus : son titre le prend.
  const friendsRefocus = useRef(false)
  // Génération de la dernière lecture partie : un poll lent rendu après une lecture plus récente, ou après une action, ne remet pas
  // l'ancienne liste.
  const gen = useRef(0)
  const friendsGen = useRef(0)

  // Avant de changer la liste : le rang de l'offre qui contient le focus (bouton ou action en ligne).
  const capture = () => {
    const el = document.activeElement
    const i = [...(panel.current?.querySelectorAll(OFFER) ?? [])].findIndex((c) => c.contains(el))
    if (i >= 0) refocus.current = i
    else if (el && (panel.current?.contains(el) || el === retryButton.current)) refocus.current = 0
  }

  // Lue à chaque affichage (Activity compris), puis toutes les 20 s onglet visible (M4-15). Une relecture en échec garde la liste d'avant :
  // l'erreur ne s'affiche que sans liste. Un 2xx au corps illisible (api() rend null) ou sans `trades` est une lecture en échec.
  const read = () => {
    const g = ++gen.current
    return Promise.all([api<{ trades: Trade[] } | null>('/api/trades'), createBrowserSupabase().auth.getSession()]).then(
      ([r, { data: auth }]) => (Array.isArray(r?.trades) && auth.session ? { me: auth.session.user.id, trades: r.trades } : null),
      () => null,
    ).then((next) => {
      if (g !== gen.current) return
      // Armé sur une lecture réussie seulement : setData la rend toujours, donc l'effet le consomme. Un échec ne retire rien de focalisé (la
      // liste reste, ou la carte d'erreur revient) et, sans changement d'état, laisserait l'armement en place.
      if (next) {
        capture()
        setData(next)
      }
      setFailed(!next)
    })
  }
  // À chaque affichage ; sans session, ou un 2xx illisible ou sans friendships : une lecture en échec.
  const readFriends = () => {
    const g = ++friendsGen.current
    return Promise.all([
      api<{ friendships: Friendship<Friend>[] } | null>('/api/friends').catch(() => null),
      createBrowserSupabase().auth.getSession().then(({ data: auth }) => auth.session?.user.id ?? null, () => null),
    ]).then(([r, uid]) => {
      if (g !== friendsGen.current) return
      if (!uid || !Array.isArray(r?.friendships)) return setFriendsFailed(true)
      if (aside.current?.contains(document.activeElement)) friendsRefocus.current = true
      setFriends(acceptedFriends(r.friendships, uid))
      setFriendsFailed(false)
    })
  }
  const onShow = useEffectEvent(() => {
    void read()
    void readFriends()
  })
  useEffect(() => onShow(), [])
  usePoll(read, 20_000)

  // Accepter, refuser, annuler en ligne : l'échange rendu remplace l'ancien (il change d'onglet) ; un poll parti avant est jeté. Un refus
  // relit la liste.
  const { act, busy, error } = useTradeAction({
    applied: (t) => {
      capture()
      ++gen.current
      setData((d) => d && { ...d, trades: d.trades.map((x) => (x.id === t.id ? t : x)) })
    },
    refused: read,
  })

  // Rien si le joueur a mis le focus ailleurs entre-temps : seul un focus tombé sur body bouge.
  useEffect(() => {
    const i = refocus.current
    if (i === null || (!data && !failed)) return
    refocus.current = null
    if (document.activeElement !== document.body) return
    if (!data) return retryButton.current?.focus()
    const offers = panel.current?.querySelectorAll<HTMLElement>(OFFER)
    const offer = offers?.[Math.min(i, offers.length - 1)]
    ;(offer?.querySelector<HTMLElement>(':scope > button') ?? panel.current?.querySelector<HTMLElement>('[tabindex="-1"]'))?.focus()
  }, [data, failed])
  useEffect(() => {
    if (!friends || !friendsRefocus.current) return
    friendsRefocus.current = false
    if (document.activeElement === document.body) friendsTitle.current?.focus()
  }, [friends])

  // « Réessayer » disparaît pendant la relecture : le focus va ensuite à la première offre, à l'état vide, ou au bouton revenu.
  function retry() {
    refocus.current = 0
    setFailed(false)
    void read()
  }

  const lists = data && split(data.me, data.trades)
  const none = data?.trades.length === 0
  const rows = lists?.[tab]
  // Une issue inconnue s'affiche tant que l'échange garde le statut qu'il avait au clic ; un refus, jusqu'à l'action suivante.
  const shownError = error && (error.status === null || data?.trades.find((t) => t.id === error.id)?.status === error.status) ? error : null
  const ready = (data || failed) && (friends || friendsFailed)
  return (
    <div data-ready={ready ? '' : undefined} className="space-y-6 max-md:space-y-4">
      <PageHeader title={entry.title} icon={entry.icon}>
        <div className="flex items-center gap-1">
          <HelpDialog>
            <TradeRules />
          </HelpDialog>
          {/* Aucun échange : un seul appel à proposer, celui de l'état vide (M echanges--vide). */}
          {!none && (
            <Link href="/trades/new" className={`${line} max-sm:px-3`}>
              <Plus aria-hidden="true" className="size-[18px] shrink-0" />
              <span>Proposer<span className="max-sm:sr-only"> un échange</span></span>
            </Link>
          )}
        </div>
      </PageHeader>

      {/* Offres à gauche, colonne de 372 px à droite dès 1180 px (M .ech-lay), dessous avant. */}
      <div className="grid items-start gap-6 max-md:gap-4 min-[1180px]:grid-cols-[minmax(0,1fr)_372px]">
        <div className="min-w-0">
          {!data || !lists || !rows ? (
            failed ? (
              <LoadError ref={retryButton} onRetry={retry} />
            ) : (
              <Loading label="Chargement des échanges" />
            )
          ) : (
            <Tabs<Tab>
              label="Vues des échanges"
              tabs={TABS}
              value={tab}
              onChange={setTab}
              counts={{ received: lists.received.length, sent: lists.sent.length, history: lists.history.length }}
              alert={{ received: 'à traiter' }}
            >
              <div className="space-y-3.5 pt-5 max-md:pt-4">
                {shownError && <p role="alert" className="text-sm font-medium text-red-400">{shownError.text}</p>}
                <div ref={panel} className="space-y-3.5">
                  {rows.length ? (
                    rows.map((t) => (
                      <TradeCard
                        key={t.id}
                        trade={t}
                        me={data.me}
                        onOpen={() => router.push(`/trades/${t.id}`)}
                        onAct={(a) => void act(t, a)}
                        busy={busy}
                      />
                    ))
                  ) : none ? (
                    <div className="card-frame">
                      <Empty
                        large
                        title="Aucun échange en cours"
                        art={<EmptyIcon icon={Handshake} />}
                        action={(
                          <>
                            <Link href="/trades/new" className={play}>
                              <Plus aria-hidden="true" className="size-6 shrink-0" />
                              Proposer un échange
                            </Link>
                            <Link href="/friends" className={line}>
                              <Users aria-hidden="true" className="size-[18px] shrink-0" />
                              Voir mes amis
                            </Link>
                          </>
                        )}
                      >
                        {'Propose des cartes ou des wikibidous à un ami : il pourra accepter, refuser ou te faire une contre-offre.'}
                      </Empty>
                    </div>
                  ) : (
                    <div className="card-frame">
                      <Empty title={EMPTY[tab][0]} art={<EmptyIcon icon={Inbox} />}>{EMPTY[tab][1]}</Empty>
                    </div>
                  )}
                </div>
              </div>
            </Tabs>
          )}
        </div>

        {/* Proposer à un ami (M .amis-p) : « Échanger » ouvre la composition d'une offre (échanges entre amis seulement). */}
        <section ref={aside} aria-labelledby={`${id}-friends`} className="card-frame panel">
          <div className="panel-h">
            <h2 ref={friendsTitle} id={`${id}-friends`} tabIndex={-1} className="outline-none"><Users />Proposer à un ami</h2>
          </div>
          {friends ? (
            friends.length ? (
              <>
                <ul className="divide-y divide-[var(--color-border)]">
                  {friends.slice(0, SHOWN).map((f) => (
                    <li key={f.id} className="flex min-h-[60px] items-center gap-3 px-1 py-2">
                      <Avatar url={f.avatar_url} name={f.username} size="md" />
                      <b className="min-w-0 flex-1 text-sm font-semibold wrap-anywhere">{f.username}</b>
                      <Link href={`/trades/new?with=${f.id}`} className={`${link} shrink-0 gap-1.5`}>
                        <ArrowRightLeft aria-hidden="true" className="size-[18px] shrink-0" />
                        Échanger<span className="sr-only">{` avec ${f.username}`}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
                <Link href="/friends" className={`${link} mt-1.5 gap-1`}>
                  {friends.length === 1 ? 'Voir mon ami' : `Voir mes ${formatInt(friends.length)} amis`}
                  <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                </Link>
              </>
            ) : (
              <div className="space-y-1 text-sm">
                <p className="text-[var(--color-foreground)]/70">Ajoute d&apos;abord quelqu&apos;un en ami pour lui proposer un échange.</p>
                <Link href="/friends" className={`${link} gap-1`}>
                  Voir mes amis
                  <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                </Link>
              </div>
            )
          ) : friendsFailed ? (
            <ReadError onRetry={() => void readFriends()}>Tes amis n&apos;ont pas pu être chargés.</ReadError>
          ) : (
            <Loading label="Chargement des amis" />
          )}
        </section>
      </div>
    </div>
  )
}
