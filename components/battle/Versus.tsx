import { Check, Swords } from 'lucide-react'
import type { CSSProperties } from 'react'
import { Card } from '@/components/card/Card'
import { Avatar } from '@/components/ui/Avatar'
import { Badge } from '@/components/ui/Badge'
import { formatInt } from '@/lib/format'
import type { Player } from '@/lib/friends'
import { sides, toFace, type Battle, type GameState } from './types'

// État lu d'une carte du deck, pour les lecteurs d'écran (la pastille et l'anneau le montrent).
const STATE = { atk: 'en attaque', used: 'a déjà attaqué', '': 'peut encore attaquer' }

// Un côté du face-à-face : avatar (2430 ; l'initiale sans image), pseudo, PV en role=meter, dernier coup, trois cartes (sans leur état une
// fois la partie finie, comme M arene--fin).
function Side({ g, player, me, them, over }: { g: GameState; player: Player; me: boolean; them?: boolean; over: boolean }) {
  const p = g.players[player.id]
  if (!p) return null
  const hp = Math.max(0, p.currentHp)
  const last = g.turnHistory.at(-1)
  const hurt = last?.defenderId === player.id ? last.damageDealt : 0
  const attack = g.phase === 'quiz' ? g.pendingAttack?.attackCardId : undefined
  const style = { '--p': (hp / p.maxHp).toFixed(4), '--d': (hurt / p.maxHp).toFixed(4) } as CSSProperties
  return (
    <div className={`vs-side${them ? ' them' : ''}`}>
      <Avatar url={player.avatar_url} name={player.username} size="ml" />
      <div className="vs-info">
        <p className="vs-name">
          <span>{player.username}</span>
          {me && <Badge tone="accent">toi</Badge>}
        </p>
        <div
          role="meter"
          aria-label={`PV de ${player.username}`}
          aria-valuemin={0}
          aria-valuemax={p.maxHp}
          aria-valuenow={hp}
          aria-valuetext={`${formatInt(hp)} PV sur ${formatInt(p.maxHp)}`}
          className="pv"
          style={style}
        >
          <span className="pv-fill" />
          {hurt > 0 && <span className="pv-hit" />}
        </div>
        <p className="pv-n" aria-hidden="true">
          <b>{formatInt(hp)}</b>
          {`/ ${formatInt(p.maxHp)}\u00a0PV`}
          {hurt > 0 && <span className="pv-hurt">{`−${formatInt(hurt)}`}</span>}
        </p>
        {/* Texte des PV de l'arène d'avant (M5a), gardé pour les lecteurs d'écran à côté de la jauge. */}
        <p className="sr-only">{`PV ${formatInt(hp)} / ${formatInt(p.maxHp)}`}</p>
      </div>
      <ul className="vs-deck" aria-label={`Cartes de ${player.username}`}>
        {p.cards.map((c) => {
          const k = over ? '' : c.id === attack ? 'atk' : p.usedCardIds.includes(c.id) ? 'used' : ''
          return (
            <li key={c.id} className={`slot ${k}`}>
              <Card card={toFace(c)} size="mini" />
              {k && <span className="slot-tag" aria-hidden="true">{k === 'atk' ? <Swords /> : <Check />}</span>}
              {!over && <span className="sr-only">{`, ${STATE[k]}`}</span>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// Face-à-face d'une bataille vue par `me` (M vsDuel) : moi à gauche, l'autre en miroir, médaillon VS, tour (« Fin » une fois finie) et un
// point par tour. Lobby (duel mis en scène) et arène (en tête, dans .hud).
export function Versus({ battle: b, me }: { battle: Battle; me: string }) {
  const g = b.game_state
  if (!g) return null
  const [mine, theirs] = sides(b, me)
  const over = b.status === 'completed'
  // Partie finie : tous les points pleins.
  const turn = over ? Infinity : g.turnNumber ?? 1
  // Deux fois le deck : chaque carte attaque une fois.
  const turns = 2 * (g.players[me]?.cardIds.length ?? 3)
  return (
    <div className="vs-c">
      <div className="vs">
        <Side g={g} player={mine} me over={over} />
        <div className="vs-mid" aria-hidden="true">
          <span className="vs-medal">VS</span>
          <span className="vs-turn">{over ? 'Fin' : `Tour ${formatInt(turn)}`}</span>
          <span className="pips">
            {Array.from({ length: turns }, (_, i) => <i key={i} className={i + 1 === turn ? 'now' : i + 1 < turn ? 'done' : undefined} />)}
          </span>
        </div>
        <Side g={g} player={theirs} me={false} them over={over} />
      </div>
    </div>
  )
}
