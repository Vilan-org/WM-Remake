'use client'

import { ArrowRight, MessageCircle } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react'
import { Thread } from '@/components/dms/Thread'
import { PAGE_HEAD, type Conversation } from '@/components/dms/types'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { Avatar } from '@/components/ui/Avatar'
import { line, link, linkAccent } from '@/components/ui/button'
import { Empty, EmptyIcon } from '@/components/ui/Empty'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { frameless } from '@/components/ui/panel'
import { PlayerName } from '@/components/ui/PlayerName'
import { api } from '@/lib/api'
import { daysAgo, formatInt, formatShortDate, formatTime } from '@/lib/format'
import { acceptedFriends, type Friendship, type Player } from '@/lib/friends'
import { unreadStore } from '@/lib/notifications'
import { byPresence } from '@/lib/presence'
import { createBrowserSupabase } from '@/lib/supabase/browser'

const entry = navEntry('/dms')
// Au téléphone, la page est bord à bord (M .dm-page) : le panneau perd son cadre.
const BARE = 'max-md:rounded-none max-md:border-0 max-md:bg-transparent'

// /dms (M4b-24, M messages) : les conversations, et le fil de /dms?with=<id>, dans un panneau à la hauteur de la fenêtre (deux volets dès
// md ; dessous, la liste seule ou le fil seul, l'en-tête de page hors de la vue). Sans conversation ni fil : un seul panneau, avec les amis
// à qui écrire (M messages--vide).
export function DmsClient() {
  // Cachée par Activity, la page se rend avec l'adresse de la page visible (app-router.js:442-447) : le fil garde alors son `with`. /dms et
  // /dms?with=… sont une seule instance (la clé de page ignore la recherche, render-tree.js:180-183) : sur /dms, l'adresse fait foi.
  const pathname = usePathname()
  const w = useSearchParams().get('with') || null
  const [peerId, setPeerId] = useState(w)
  // Fil lu (ou en échec) : celui de ce pair, pour data-ready.
  const [settled, setSettled] = useState<string | null>(null)
  if (pathname === '/dms' && w !== peerId) {
    setPeerId(w)
    setSettled(null)
  }
  // Joueur de la session du navigateur (P16) : le fil n'est monté qu'une fois lu.
  const [me, setMe] = useState<string | null>()
  const [list, setList] = useState<Conversation[] | null>(null)
  const [failed, setFailed] = useState(false)
  // Amitiés, lues sans conversation ni fil (« Écrire à un ami ») : undefined tant qu'elles ne sont pas lues, null en échec (la liste se tait).
  const [rows, setRows] = useState<Friendship<Player>[] | null>()
  // Générations : une lecture partie avant la dernière appliquée est jetée.
  const gen = useRef(0)
  const applied = useRef(0)
  const friendsGen = useRef(0)
  const retried = useRef(false)
  const title = useRef<HTMLHeadingElement>(null)
  const conversations = useRef<HTMLUListElement>(null)
  const retryButton = useRef<HTMLButtonElement>(null)

  // keep : relecture de fond, dont l'échec laisse la liste affichée. Un 2xx sans `conversations` lisible est une lecture en échec.
  const read = (keep: boolean) => {
    const g = ++gen.current
    return api<{ conversations: Conversation[] } | null>('/api/chat').then((r) => (Array.isArray(r?.conversations) ? r.conversations : null), () => null)
      .then((next) => {
        if (g < applied.current || (!next && keep)) return
        applied.current = g
        if (next) {
          // Relecture réussie pendant que « Réessayer » tient le focus : il va disparaître sous lui.
          retried.current ||= !!retryButton.current && document.activeElement === retryButton.current
          setList(next)
        }
        setFailed(!next)
      })
  }
  // Lue à chaque affichage (Activity compris), à chaque lecture de la cloche (non-lus changés ailleurs, marquage d'un fil), après chaque
  // envoi et sur « Réessayer » ; aucun poll propre (mécanisme de /friends). À froid, la première lecture de la cloche en fait une seconde.
  const version = useSyncExternalStore(unreadStore().subscribe, unreadStore().getVersion, () => 0)
  const onShow = useEffectEvent(() => void read(list !== null))
  useEffect(() => onShow(), [version])
  useEffect(() => {
    void createBrowserSupabase().auth.getSession().then(({ data }) => setMe(data.session?.user.id ?? null), () => setMe(null))
  }, [])
  // Sans conversation ni fil : les amis à qui écrire, lus à chaque affichage de cet état.
  const empty = list?.length === 0 && !peerId && !failed
  const onEmpty = useEffectEvent(() => {
    const g = ++friendsGen.current
    void api<{ friendships?: unknown } | null>('/api/friends').then((r) => (Array.isArray(r?.friendships) ? r.friendships : null), () => null)
      .then((next) => { if (g === friendsGen.current) setRows(next) })
  })
  useEffect(() => { if (empty) onEmpty() }, [empty])

  // « Réessayer » disparu sous le focus (pressé, ou retiré par une relecture de fond réussie qui l'a trouvé focalisé) : la première
  // conversation, sinon le h1, ou le « Réessayer » revenu (PF15). Rien sans ce geste (liste en échec au chargement puis relue par la
  // cloche), ni si le joueur a mis le focus ailleurs ; sans défilement (un clic dans le fil ne fait pas remonter main).
  const state = failed ? 'failed' : list ? 'list' : null
  const shown = useRef<typeof state>(null)
  useEffect(() => {
    if (!state || (state === shown.current && !retried.current)) return
    const want = retried.current
    shown.current = state
    retried.current = false
    if (!want || document.activeElement !== document.body) return
    ;(state === 'failed' ? retryButton.current : conversations.current?.querySelector('a') ?? title.current)?.focus({ preventScroll: true })
  }, [state])
  // Fil quitté (« ← Conversations ») : le focus tombé sur body va à l'entrée du pair, sinon au h1.
  const left = useRef(peerId)
  useEffect(() => {
    const was = left.current
    left.current = peerId
    if (!was || peerId || document.activeElement !== document.body) return
    const links = [...(conversations.current?.querySelectorAll('a') ?? [])]
    ;(links.find((a) => a.getAttribute('href') === `/dms?with=${was}`) ?? title.current)?.focus()
  }, [peerId])

  function retry() {
    retried.current = true
    setFailed(false)
    void read(false)
  }

  // Sans session lue (me === null), aucun fil ne se monte : la page est rendue telle quelle.
  const ready = (list !== null || failed) && (!peerId || settled === peerId || me === null) && (!empty || (rows !== undefined && me !== undefined))
  // Amis en ligne d'abord (M messages--vide : « Tes 9 amis, en ligne d'abord »), chacun avec sa présence (wm.presence, 2500, O8).
  const friends = rows && me ? byPresence(acceptedFriends(rows, me), (f) => f).flat() : []
  const none = (
    <p>
      Écris à un ami depuis la page <Link href="/friends" className={linkAccent}>Amis</Link>.
    </p>
  )
  return (
    <div data-ready={ready ? '' : undefined} className="flex min-h-0 flex-1 flex-col gap-6 max-md:gap-0">
      <PageHeader ref={title} title={entry.title} icon={entry.icon} className={`${PAGE_HEAD}${peerId ? ' max-md:sr-only' : ''}`} />
      {empty ? (
        <div data-vide className={`card-frame panel ${BARE}`}>
          <Empty art={<EmptyIcon icon={MessageCircle} />} title="Aucune conversation." large>{none}</Empty>
          {friends.length > 0 && (
            <ul aria-label="Écrire à un ami" className="mx-auto w-full max-w-[480px] divide-y divide-[var(--color-border)]">
              {friends.map((f) => (
                <li key={f.id} className="flex min-h-[60px] items-center gap-3 px-1 py-2">
                  <Avatar url={f.avatar_url} name={f.username} size="md" />
                  <span className="min-w-0 flex-1"><PlayerName p={{ username: f.username }} seen={f} /></span>
                  <Link href={`/dms?with=${f.id}`} className={line}>
                    <MessageCircle aria-hidden="true" className="size-[18px] shrink-0" />
                    Écrire<span className="sr-only">{` à ${f.username}`}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className={`card-frame grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden md:grid-cols-[330px_minmax(0,1fr)] ${BARE}`}>
          {/* Conversations (M .dm-liste) : titre et « Écrire à un ami », puis la liste qui défile seule. */}
          <div className={`flex min-h-0 min-w-0 flex-col md:border-r md:border-[var(--color-border)] ${peerId ? 'max-md:hidden' : ''}`}>
            <div className="panel-h mb-0 gap-2.5 pt-3.5 pr-3.5 pb-2.5 pl-[18px] max-md:px-4 max-md:pt-1">
              <h2>Conversations</h2>
              <Link href="/friends" className={`${link} gap-1.5`}>
                Écrire à un ami
                <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
              </Link>
            </div>
            {failed ? (
              <div className="p-4"><LoadError ref={retryButton} onRetry={retry} /></div>
            ) : !list ? (
              <Loading label="Chargement des conversations" />
            ) : list.length ? (
              // card-frame gardé (contrat R§6.8, règle 1), son cadre effacé : le panneau encadre déjà.
              <ul ref={conversations} aria-label="Conversations" className={`${frameless} min-h-0 flex-1 overflow-y-auto rounded-none px-2 pb-2.5 max-md:px-1.5`}>
                {list.map((c) => <Entry key={c.peer_id} c={c} current={c.peer_id === peerId} me={me} />)}
              </ul>
            ) : (
              <Empty title="Aucune conversation.">{none}</Empty>
            )}
          </div>
          {/* Le fil (M .dm-fil), ou l'invitation à choisir au bureau (M messages--liste). */}
          <div className={`flex min-h-0 min-w-0 flex-col ${peerId ? '' : 'max-md:hidden'}`}>
            {peerId ? (
              me && <Thread key={peerId} channel={{ kind: 'dm', peerId }} me={me} onSent={() => void read(true)} onSettled={() => setSettled(peerId)} />
            ) : (
              <div className="m-auto">
                <Empty art={<EmptyIcon icon={MessageCircle} />} title="Choisis une conversation.">Ses messages s&apos;afficheront ici.</Empty>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// Une conversation (M .conv) : avatar décoratif de 40 px (alt vide, D:753), pseudo, heure du jour ou date, dernier message sur une ligne,
// précédé de « Toi : » quand il est de soi (last_sender_id, 2480) ; les non-lues en gras, leur date en émeraude, avec leur pastille (son
// nombre dit en toutes lettres aux lecteurs d'écran) ; l'ouverte cerclée d'émeraude.
function Entry({ c, current, me }: { c: Conversation; current: boolean; me?: string | null }) {
  const n = c.unread_count
  return (
    <li>
      <Link
        href={`/dms?with=${c.peer_id}`}
        aria-current={current ? 'page' : undefined}
        // Anneau de focus dedans : la liste qui défile coupe ce qui dépasse.
        className={`flex min-h-11 items-center gap-3 rounded-[14px] p-2.5 transition-colors hover:bg-[var(--color-surface-light)] focus-visible:-outline-offset-2 ${current ? 'bg-[var(--color-accent)]/8 inset-ring inset-ring-[var(--color-accent)]/28' : ''}`}
      >
        <Avatar url={c.peer_avatar_url} name={c.peer_username} size="sm" />
        <span className={`min-w-0 flex-1 ${n ? 'font-bold' : ''}`}>
          <span className="flex items-baseline justify-between gap-2">
            <span className={`min-w-0 wrap-anywhere ${n ? '' : 'font-medium'}`}>{c.peer_username}</span>
            <span className={`shrink-0 text-xs ${n ? 'text-[var(--color-accent-light)]' : 'text-[var(--color-foreground)]/70'}`}>{daysAgo(c.last_message_at) ? formatShortDate(c.last_message_at) : formatTime(c.last_message_at)}</span>
          </span>
          <span className={`line-clamp-1 wrap-anywhere text-sm ${n ? '' : 'text-[var(--color-foreground)]/70'}`}>{c.last_sender_id === me && 'Toi\u00a0: '}{c.last_message}</span>
        </span>
        {n > 0 && (
          <span className="inline-flex min-w-6 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent)] px-1.5 text-xs font-bold text-[var(--color-accent-foreground)]">
            <span aria-hidden="true">{formatInt(n)}</span>
            <span className="sr-only">{`${formatInt(n)} ${n > 1 ? 'messages non lus' : 'message non lu'}`}</span>
          </span>
        )}
      </Link>
    </li>
  )
}
