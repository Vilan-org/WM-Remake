'use client'

import { ArrowLeft, ArrowRightLeft, MessageCircle, SendHorizontal, Swords } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Fragment, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useShop } from '@/components/shop/ShopProvider'
import { Avatar } from '@/components/ui/Avatar'
import { ChefPill } from '@/components/ui/Badge'
import { iconBtn, lineIcon, lineSm, link, sendBtn, stretched } from '@/components/ui/button'
import { Empty, EmptyIcon } from '@/components/ui/Empty'
import { control } from '@/components/ui/field'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { frameless } from '@/components/ui/panel'
import { seenLine } from '@/components/ui/PlayerName'
import { toastWrite } from '@/components/ui/toast'
import { api, ApiError, apiOnce, unsure, userMessage } from '@/lib/api'
import { challengeToast } from '@/lib/challenge'
import { formatDay, formatInt, profileHref } from '@/lib/format'
import { friendAdd, friendAnswer, RELATION_STATUS } from '@/lib/friends'
import { unreadStore } from '@/lib/notifications'
import { usePoll } from '@/lib/poll'
import { reducedMotion } from '@/lib/prefs'
import { PeerParams } from '@/lib/schemas'
import { createBrowserSupabase } from '@/lib/supabase/browser'
import { Bubble } from './Bubble'
import { Pills, Stranger, usePeer } from './Peer'
import { DM_MAX, type GuildChat, type Message, type Thread as Data } from './types'

const GUILD_MAX = 1000
// Réponse perdue, 5xx ou corps illisible : le message a pu être créé ; renvoyé tel quel, il garde sa clé et le serveur rejoue sa réponse.
const UNSURE = 'Le message n\'a pas été confirmé\u00a0: il a peut-être été envoyé. La conversation se met à jour.'
const GUILD_UNSURE = 'Le message n\'a pas été confirmé\u00a0: il a peut-être été envoyé. Le chat se met à jour.'
// En-tête d'un fil de guilde : lu comme un fil d'amis (champ de saisie, pas de pair).
const GUILD_HEAD: Omit<Data, 'messages'> = { peer: { id: '', username: '', avatar_url: null }, isFriend: true }
// Un message de guilde est rendu comme un message privé : l'auteur est l'expéditeur.
const fromGuild = (m: GuildChat): Message => ({ id: m.id, sender_id: m.user_id, recipient_id: '', content: m.content, read: true, created_at: m.created_at, username: m.username })
// Séparateurs du fil (M .jour, .jour.neuf), hors des li : un trait de chaque côté du libellé.
const SEP = 'my-2 flex items-center gap-3 text-xs font-semibold before:h-px before:flex-1 after:h-px after:flex-1'
const DAY = `${SEP} text-[var(--color-foreground)]/60 before:bg-[var(--color-border)] after:bg-[var(--color-border)]`
const FRESH = `${SEP} text-[var(--color-accent-light)] before:bg-[var(--color-accent)]/40 after:bg-[var(--color-accent)]/40`

// Fil avec un pair (/dms?with=<id>), remonté pour chaque pair (key), ou chat de la guilde (G13 : même fil, autre canal). Lu à chaque
// affichage (Activity compris), puis toutes les 5 s tant que la page est visible. Aucun id fixe (useId).
// Fil privé (M messages) : panneau à la hauteur de la fenêtre (l'appelant le borne), le fil défile dans son conteneur et jamais main ;
// en-tête (pseudo en h2, Échanger, Défier), pastilles de ce qui est en cours, séparateurs de jour et « nouveau message » ; hors amis, la
// demande reçue, envoyée ou à faire (Peer.tsx) à la place de la saisie.
// Chat de guilde : main défile, la saisie collée en bas ; /api/guilds/chat, 1 000 caractères, pseudo au-dessus de la bulle d'un autre,
// ni pair, ni marquage lu, ni « Joueur introuvable » ; un 404 (plus de guilde) appelle onGone.
// leaderId : le chef de la guilde, « Chef » à côté de son pseudo (M .auteur .chef).
export function Thread({ channel, me, onSent, onSettled, onGone }: {
  channel: { kind: 'dm'; peerId: string } | { kind: 'guild'; leaderId?: string | null }; me: string; onSent: () => void; onSettled: () => void; onGone?: () => void
}) {
  const guild = channel.kind === 'guild'
  const peerId = channel.kind === 'dm' ? channel.peerId : ''
  const path = guild ? '/api/guilds/chat' : `/api/chat/${encodeURIComponent(peerId)}`
  const max = guild ? GUILD_MAX : DM_MAX
  const id = useId()
  const router = useRouter()
  const { reload } = useShop()
  const [head, setHead] = useState<Omit<Data, 'messages'> | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [failed, setFailed] = useState(false)
  // Adresse qui n'est pas un UUID (règle de la route) : introuvable d'emblée, sans requête (`/api/chat/.` mènerait à la liste).
  const [missing, setMissing] = useState(() => !guild && !PeerParams.safeParse({ peerId }).success)
  const [value, setValue] = useState('')
  // Un envoi à la fois : aria-disabled et garde, jamais disabled ; le champ en readOnly.
  const [sending, setSending] = useState(false)
  // Échec du dernier envoi (role=alert) : un refus reste jusqu'à l'envoi suivant, une issue incertaine jusqu'au premier message nouveau lu.
  const [error, setError] = useState<{ text: string; unsure: boolean } | null>(null)
  // Premier message non lu du pair à la première lecture, et leur nombre : « Nouveau message » reste devant lui jusqu'à la sortie du fil,
  // même une fois marqué lu.
  const [fresh, setFresh] = useState<{ id: string; n: number } | null>(null)
  // Défi, réponse à une demande ou demande d'ami en cours : aria-disabled et garde.
  const [acting, setActing] = useState(false)
  const inflight = useRef(false)
  const busy = useRef(false)
  // Faux une fois le fil caché (Activity) ou démonté (autre pair) : une lecture encore en vol ne marque plus rien lu, un défi qui aboutit
  // tard n'emmène pas ailleurs.
  const live = useRef(false)
  // Clés des envois (B15) : aucune relecture ne les oublie, seulement apiOnce (réponse lue) et toute modification du champ.
  const keys = useRef(new Map<string, string>())
  // Clés des actions sur le pair (défi, demande d'ami), à part : modifier le champ ne les oublie pas.
  const actKeys = useRef(new Map<string, string>())
  // Lectures ordonnées : seule la dernière partie s'applique ; celles parties avant la réponse d'un envoi sont jetées (hold).
  const gen = useRef(0)
  const hold = useRef(0)
  const firstRead = useRef(true)
  // Messages affichés, à jour avant leur rendu : la nouveauté d'une lecture ou d'un envoi s'y mesure.
  const shown = useRef<Message[]>([])
  // Défilement au rendu suivant : à l'ouverture, puis pour un message nouveau quand le joueur était en bas.
  // Chat de guilde : la page garde son en-tête et ses onglets à l'ouverture, seuls les messages nouveaux défilent.
  const stick = useRef<ScrollBehavior | null>(guild ? null : 'instant')
  const root = useRef<HTMLDivElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const lost = useRef<HTMLHeadingElement>(null)
  const retryButton = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const notFriend = useRef<HTMLParagraphElement>(null)
  const peer = usePeer(peerId, me)

  // En bas : le dernier message entier, au-dessus du bas de ce qui défile (le log du fil privé, main pour le chat de guilde) et de la
  // saisie collée. Chat de guilde : main défile aussi les panneaux du dessous (accueil de /guild), le message doit être encore à l'écran.
  const atBottom = () => {
    const items = log.current?.getElementsByTagName('li')
    const last = items?.[items.length - 1]
    const area = guild ? root.current?.closest('main') : log.current
    if (!last || !area) return true
    const view = area.getBoundingClientRect()
    const { bottom: end } = last.getBoundingClientRect()
    return end <= Math.min(view.bottom, bottom.current?.getBoundingClientRect().top ?? Infinity) + 1 && (!guild || end > view.top)
  }
  // Rend vrai si un message n'était pas encore affiché.
  const show = (next: Message[]) => {
    const old = new Set(shown.current.map((m) => m.id))
    const isNew = next.some((m) => !old.has(m.id))
    // Chat de guilde : rien à la première lecture (la page garde son en-tête), seulement pour un message venu après.
    if (isNew && stick.current === null && (!guild || shown.current.length > 0) && atBottom()) stick.current = reducedMotion() ? 'instant' : 'smooth'
    shown.current = next
    setMessages(next)
    return isNew
  }

  // Lu par le destinataire seul (RLS) ; le trigger marque aussi la notification chat_message du couple, que la cloche relit, et la boutique
  // est relue pour le compteur Messages de la coquille (J12 : même page, aucune navigation ne la relit). Un échec ne fait rien : le poll
  // suivant réessaie.
  const markRead = () => void createBrowserSupabase().from('chat_messages').update({ read: true })
    .eq('sender_id', peerId).eq('recipient_id', me).eq('read', false)
    .then(({ error: e }) => {
      if (e) return
      void unreadStore().refresh()
      void reload()
    }, () => {})

  const read = () => {
    const g = ++gen.current
    const started = performance.now()
    return api<Data | { messages: GuildChat[] } | null>(path).then((r) => {
      if (g !== gen.current || started < hold.current) return
      // 2xx au corps illisible (api() rend null) ou sans `messages` : une lecture en échec ; le fil affiché reste, brouillon compris.
      if (!Array.isArray(r?.messages)) return setFailed(true)
      if (guild) {
        setHead(GUILD_HEAD)
        if (show((r.messages as GuildChat[]).map(fromGuild))) setError((e) => (e?.unsure ? null : e))
        return setFailed(false)
      }
      const t = r as Data
      if (!t.peer) return setFailed(true)
      if (firstRead.current) {
        firstRead.current = false
        const unread = t.messages.filter((m) => m.sender_id === peerId && !m.read)
        setFresh(unread.length ? { id: unread[0].id, n: unread.length } : null)
      }
      setHead({ peer: t.peer, isFriend: t.isFriend })
      if (show(t.messages)) setError((e) => (e?.unsure ? null : e))
      setFailed(false)
      // Onglet caché : rien de lu ; au retour en visible, le poll relit tout de suite (lib/poll.ts) et marque alors.
      if (live.current && document.visibilityState === 'visible' && t.messages.some((m) => m.sender_id === peerId && !m.read)) markRead()
    }, (e) => {
      if (g !== gen.current || started < hold.current) return
      // Guilde : 404, plus de guilde. Fil privé : inconnu (404) ou adresse invalide (400), « Joueur introuvable », plus interrogé.
      // Autre échec : le fil affiché reste.
      if (e instanceof ApiError && e.status === 404 && guild) onGone?.()
      else if (e instanceof ApiError && (e.status === 404 || e.status === 400) && !guild) setMissing(true)
      else setFailed(true)
    })
  }
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      // Fil quitté : au retour (Activity le garde), le repère va devant ce qui est arrivé entre-temps ; une lecture encore en vol, jetée,
      // ne le consomme pas.
      firstRead.current = true
      gen.current += 1
    }
  }, [])
  // Le lien et le contexte du pair avec le fil, à chaque affichage ; pas dans le poll.
  const onShow = useEffectEvent(() => {
    if (missing) return
    void read()
    if (!guild) void peer.read()
  })
  useEffect(() => onShow(), [])
  usePoll(read, 5_000, !missing)
  // Amitié changée sous le fil (poll) : le lien est relu, jamais à la première lecture (déjà partie avec le fil).
  const friend = head?.isFriend
  const seenFriend = useRef(friend)
  const onFriend = useEffectEvent(() => {
    const was = seenFriend.current
    seenFriend.current = friend
    if (!guild && was !== undefined && was !== friend) void peer.read()
  })
  useEffect(() => onFriend(), [friend])

  // Fil privé : prêt avec son lien et son contexte (lectures qui aboutissent toujours) ; tant qu'ils manquent, le chargement.
  const loaded = !!head && (guild || peer.settled)
  const settled = loaded || failed || missing
  const onReady = useEffectEvent(onSettled)
  useEffect(() => { if (settled) onReady() }, [settled])

  useLayoutEffect(() => {
    if (!loaded || !stick.current) return
    // Chat de guilde : le bas du fil (sa saisie) au bas de main, jamais le bas de la page (l'accueil de /guild a d'autres panneaux dessous).
    if (guild) root.current?.scrollIntoView({ block: 'end', behavior: stick.current })
    else log.current?.scrollTo({ top: Number.MAX_SAFE_INTEGER, behavior: stick.current })
    stick.current = null
  }, [guild, loaded, messages])

  // Le contrôle focalisé disparaît (fil ouvert depuis la liste cachée, « Réessayer », saisie remplacée quand l'amitié change, action sur
  // une demande) : le focus tombé sur body va au titre du fil, au « Réessayer » revenu, à « Joueur introuvable », ou à ce qui remplace
  // la saisie ou l'action.
  const relation = head?.isFriend ? undefined : peer.relation
  const kind = missing ? 'missing' : head && loaded ? (head.isFriend ? 'friend' : `stranger:${relation?.kind ?? '?'}`) : failed ? 'failed' : null
  const prev = useRef<typeof kind>(null)
  const retried = useRef(false)
  useEffect(() => {
    if (!kind || (kind === prev.current && !retried.current)) return
    const from = prev.current
    prev.current = kind
    retried.current = false
    if (document.activeElement !== document.body) return
    if (kind === 'missing') lost.current?.focus()
    else if (kind === 'failed') retryButton.current?.focus()
    else if (from === 'friend' || from?.startsWith('stranger')) (kind === 'friend' ? field : notFriend).current?.focus()
    // Sans défilement : l'ouverture montre le dernier message.
    else title.current?.focus({ preventScroll: true })
  }, [kind])

  function retry() {
    retried.current = true
    setFailed(false)
    void read()
  }

  async function send(e?: FormEvent) {
    e?.preventDefault()
    const content = value
    // sending : entre la fin de l'envoi et le rendu qui vide le champ, un gestionnaire encore périmé tient le texte envoyé.
    if (inflight.current || sending || !content.trim()) return
    inflight.current = true
    setSending(true)
    setError(null)
    const intent = `send:${guild ? 'guild' : peerId}:${content}`
    // Seule la clé de cette intention vaut encore : une autre, gardée, rejouerait sa réponse stockée (leçon de la Task 12).
    for (const k of keys.current.keys()) if (k !== intent) keys.current.delete(k)
    try {
      const r = await apiOnce<{ message?: Message | GuildChat } | null>(keys.current, intent, path, {
        method: 'POST',
        body: JSON.stringify({ content }),
      })
      // 2xx au corps illisible : apiOnce garde la clé, issue incertaine.
      if (r === null) throw new Error('Réponse illisible')
      // Posé à la réponse, jamais au départ : un poll parti pendant le POST déferait le message.
      hold.current = performance.now()
      // Succès ou rejeu : fusionné par id, sans seconde bulle si un poll l'a déjà montré. Un 2xx lisible sans `message` est envoyé aussi
      // (apiOnce a oublié sa clé : le renvoyer le doublerait) ; la lecture suivante le montre. Le focus reste dans le champ.
      const m = r.message && guild ? fromGuild(r.message as GuildChat) : (r.message as Message | undefined)
      if (m?.id && !shown.current.some((x) => x.id === m.id)) show([...shown.current, m])
      setValue('')
      onSent()
    } catch (err) {
      // Guilde quittée ou exclusion entre-temps : l'écran se relit (le texte est perdu avec le fil).
      if (guild && err instanceof ApiError && err.status === 404) return void onGone?.()
      const maybe = unsure(err)
      if (!maybe) hold.current = performance.now()
      // Refus : le texte reste dans le champ.
      setError({ text: userMessage(err, maybe ? (guild ? GUILD_UNSURE : UNSURE) : 'L\'action n\'a pas abouti.'), unsure: maybe })
    } finally {
      inflight.current = false
      setSending(false)
    }
  }

  // Une action sur le pair à la fois, rendue même si elle lève. Défi : l'arène si le fil est encore affiché, et le toast ; un refus ou une
  // issue inconnue en toast.
  async function act(run: () => Promise<unknown>) {
    if (busy.current) return
    busy.current = true
    setActing(true)
    try {
      await run()
    } finally {
      busy.current = false
      setActing(false)
    }
  }
  const challenge = (username: string) => act(() => challengeToast(router, actKeys.current, { id: peerId, username }, live))
  // Demande reçue, acceptée ou refusée ; demande envoyée : en toast, puis le fil (la saisie) et le lien relus, et la boutique (compteur Amis).
  const write = (intent: string, to: string, init: RequestInit, done: string) => act(async () => {
    await toastWrite(actKeys.current, intent, to, init, done)
    await read()
    await peer.read()
    void reload()
  })

  if (missing) {
    return (
      // card-frame gardé (contrat R§6.8, règle 1), son cadre effacé : le panneau encadre déjà.
      <div className={`${frameless} m-auto flex flex-col items-center gap-3 p-6 text-center`}>
        <h2 ref={lost} tabIndex={-1} className="text-lg font-bold outline-none">Joueur introuvable</h2>
        <Link href="/dms" className={link}>Retour aux messages</Link>
      </div>
    )
  }
  if (!head || !loaded) {
    if (!failed) return <Loading label="Chargement des messages" />
    return guild ? <LoadError ref={retryButton} onRetry={retry} /> : <div className="m-auto p-4"><LoadError ref={retryButton} onRetry={retry} /></div>
  }
  const name = head.peer.username
  // Pseudo lu en clair : encodé dans le lien (pseudo hérité).
  const profile = profileHref(name)
  const off = sending || !value.trim()
  const status = relation && RELATION_STATUS[relation.kind]
  const presence = head.isFriend && seenLine(peer.seen)
  // Log sans défilement propre : chat de guilde (main défile), ou fil vide hors amis.
  const plain = guild || !(messages.length || head.isFriend)

  // Tranches du fil : une à chaque jour, une au premier non lu de l'ouverture ; leur titre hors des li (le log ne compte que les messages).
  const parts: { label: string; isNew: boolean; items: Message[] }[] = []
  let day = ''
  for (const m of messages) {
    const d = formatDay(m.created_at)
    const n = fresh && m.id === fresh.id ? (fresh.n > 1 ? `${formatInt(fresh.n)} nouveaux messages` : 'Nouveau message') : ''
    if (d !== day || n) {
      parts.push({ label: d === day ? n : n ? `${d} · ${n.toLowerCase()}` : d, isNew: !!n, items: [] })
      day = d
    }
    parts[parts.length - 1].items.push(m)
  }

  return (
    <div ref={root} className={guild ? 'space-y-3' : 'flex min-h-0 flex-1 flex-col'}>
      {!guild && (
        // En-tête du fil (M .fil-h) : retour au téléphone, qui (lien étiré vers son profil, pseudo en h2), Échanger et Défier entre amis
        // (icônes sans contour au téléphone).
        <div className="flex items-center gap-3 border-b border-[var(--color-border)] py-3 pr-4 pl-[18px] max-md:gap-2 max-md:py-1.5 max-md:pr-2 max-md:pl-1">
          {/* « ← Conversations » gardé (J4) : son nom est celui du lien d'avant. */}
          <Link href="/dms" className={`${iconBtn} shrink-0 md:hidden`}>
            <ArrowLeft aria-hidden="true" className="size-5" />
            <span className="sr-only">← Conversations</span>
          </Link>
          <div className="relative flex min-h-11 min-w-0 flex-1 items-center gap-3 max-md:gap-2.5">
            <Avatar url={head.peer.avatar_url} name={name} size="ml" className="max-md:size-[38px] max-md:text-base" />
            <div className="min-w-0">
              <h2 ref={title} tabIndex={-1} className="text-[17px] leading-tight font-bold outline-none max-md:text-base">
                <Link href={profile} className={`${stretched} wrap-anywhere hover:underline`}>{name}</Link>
              </h2>
              {/* Hors amis, le lien (« Demande envoyée ») ; entre amis, sa présence (« En ligne », « Vu il y a 2 h »). */}
              {(status || presence) && <p className="mt-0.5 text-[12.5px] text-[var(--color-foreground)]/60">{status || presence}</p>}
            </div>
          </div>
          {head.isFriend && (
            <div className="flex shrink-0 gap-2 max-md:gap-0.5">
              <Link href={`/trades/new?with=${head.peer.id}`} className={`${lineSm} max-md:border-transparent`}>
                <ArrowRightLeft aria-hidden="true" className={lineIcon} />
                <span className="max-md:sr-only">Échanger<span className="sr-only">{` avec ${name}`}</span></span>
              </Link>
              <button type="button" aria-disabled={acting || undefined} onClick={() => void challenge(name)} className={`${lineSm} max-md:border-transparent`}>
                <Swords aria-hidden="true" className={lineIcon} />
                <span className="max-md:sr-only">Défier<span className="sr-only">{` ${name}`}</span></span>
              </button>
            </div>
          )}
        </div>
      )}
      {!guild && <Pills name={name} pills={peer.pills} />}
      {/* Sans rôle sur les ol ni leurs li : un ol au rôle log perdrait sa sémantique de liste (axe listitem). Fil privé : le log est ce
          qui défile (M .dm-fil .fil), focalisable pour défiler au clavier (axe scrollable-region-focusable) ; hors amis et sans message, il
          reste (« Messages avec X »), vide et sans place : l'état hors amis est seul au milieu du volet (M messages--<pseudo>). */}
      <div
        ref={log}
        role="log"
        aria-label={guild ? 'Chat de la guilde' : `Messages avec ${name}`}
        tabIndex={plain ? undefined : 0}
        className={plain ? undefined : 'flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 pt-3.5 pb-2 focus-visible:-outline-offset-2 md:px-[18px] md:pt-4'}
      >
        {messages.length ? parts.map((p) => (
          <Fragment key={p.items[0].id}>
            <p className={p.isNew ? FRESH : DAY}>{p.label}</p>
            <ol className="flex flex-col gap-1.5">
              {p.items.map((m) => {
                const mine = m.sender_id === me
                const who = guild ? m.username ?? '' : name
                return (
                  <Bubble key={m.id} mine={mine} name={who} content={m.content} at={m.created_at}>
                    {guild && !mine && (
                      <span className="flex flex-wrap items-center gap-x-2">
                        <Link href={profileHref(who)} className={`${link} wrap-anywhere`}>{who}</Link>
                        {channel.kind === 'guild' && m.sender_id === channel.leaderId && <ChefPill />}
                      </span>
                    )}
                  </Bubble>
                )
              })}
            </ol>
          </Fragment>
        )) : guild ? (
          // card-frame gardé (règle 1), son cadre effacé : le panneau « Chat de la guilde » encadre déjà (Task 15c).
          <p className={`${frameless} p-6 text-center text-sm`}>Aucun message pour l&apos;instant.</p>
        ) : head.isFriend && (
          <div className="m-auto"><Empty art={<EmptyIcon icon={MessageCircle} />} title="Aucun message pour l'instant." /></div>
        )}
      </div>
      {!head.isFriend && (
        // Sous le fil d'un ancien ami, à la place de la saisie ; sans message, seul au milieu du volet.
        <div className={messages.length ? 'border-t border-[var(--color-border)]' : 'flex min-h-0 flex-1 flex-col overflow-y-auto'}>
          <div className={messages.length ? undefined : 'm-auto'}>
            <Stranger
              ref={notFriend}
              name={name}
              profile={profile}
              relation={relation}
              busy={acting}
              onAnswer={(action) => {
                if (relation?.kind === 'received') void write(...friendAnswer(relation.f.id, action, name))
              }}
              onAdd={() => void write(...friendAdd(head.peer))}
            />
          </div>
        </div>
      )}
      {head.isFriend && (
        <div
          ref={bottom}
          className={guild
            // Collée en bas dès md ; au téléphone, à la fin du fil (M .chat-p) : collée, elle cacherait les messages du premier écran.
            ? 'border-t border-[var(--color-border)] bg-[var(--color-surface)] py-3 md:sticky md:bottom-0'
            : 'border-t border-[var(--color-border)] px-4 pt-2.5 pb-3 md:px-[18px] max-md:bg-[var(--color-surface)]'}
        >
          {/* Zone d'écriture (M .compose) : le champ et « Envoyer », puis le compteur et l'aide du clavier. */}
          <form onSubmit={(e) => void send(e)} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-2 gap-y-1.5">
            <textarea
              ref={field}
              aria-label="Ton message"
              aria-describedby={`${id}-help ${id}-count`}
              placeholder={guild ? 'Écris à la guilde…' : `Écris à ${name}…`}
              value={value}
              maxLength={max}
              rows={1}
              readOnly={sending}
              onChange={(e) => {
                keys.current.clear()
                setValue(e.target.value)
              }}
              // U9 : Entrée envoie ; Maj+Entrée va à la ligne ; Entrée qui valide une composition IME n'envoie rien (Safari la signale par
              // keyCode 229 après compositionend) ; une touche maintenue (repeat) n'envoie qu'une fois.
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return
                e.preventDefault()
                if (!e.repeat) void send()
              }}
              // Hauteur suivant le texte jusqu'à 144 px (field-sizing, Baseline 2026) ; ailleurs, une ligne qui défile.
              className={`${control} block max-h-36 w-full resize-none rounded-[14px] py-3 placeholder:text-[var(--color-foreground)]/60 field-sizing-content`}
            />
            <button type="submit" aria-disabled={off || undefined} className={sendBtn}>
              <SendHorizontal aria-hidden="true" className="size-5" />
              <span className="sr-only">Envoyer</span>
            </button>
            <div className="col-span-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs text-[var(--color-foreground)]/70">
              {/* value.length : unités UTF-16, plus strict que les caractères comptés par le serveur, jamais plus large. */}
              <span id={`${id}-count`} className="tabular-nums">{`${formatInt(value.length)} / ${formatInt(max)}`}</span>
              <p id={`${id}-help`}>Entrée pour envoyer, Maj+Entrée pour aller à la ligne.</p>
            </div>
            {error && <p role="alert" className="col-span-2 text-sm font-medium text-red-400">{error.text}</p>}
          </form>
        </div>
      )}
    </div>
  )
}
