import { route } from '@/lib/route'
import { QuestClaim } from '@/lib/schemas'

export const POST = route({ fn: 'quest_claim', input: QuestClaim, idem: true, args: (i, { tz }) => ({ p_quest: i.quest, p_tz: tz }) })
