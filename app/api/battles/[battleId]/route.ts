import { route } from '@/lib/route'
import { BattleAction, BattleParams } from '@/lib/schemas'

export const GET = route({ fn: 'battle_detail', params: BattleParams, args: (_, { params }) => ({ p_battle_id: params.battleId }) })

export const PATCH = route({
  fn: 'battle_action',
  params: BattleParams,
  input: BattleAction,
  idem: true,
  push: true,
  args: (i, { params }) => ({ p_battle_id: params.battleId, p_action: i.action, p_payload: i }),
})
