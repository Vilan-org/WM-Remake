// Plafond d'un message privé (wm.chat_send) : le fil (Thread) et l'aide de /friends.
export const DM_MAX = 2000
// Marges de l'en-tête de /dms au téléphone, où la page est bord à bord (M .dm-page .phead) : la page (repli de chargement) et DmsClient.
export const PAGE_HEAD = 'max-md:px-4 max-md:pt-4 max-md:pb-3'
// Formes de /api/chat (B2, M4b-9 ; contract/spec/chat.ts).
export type Message = { id: string; sender_id: string; recipient_id: string; content: string; read: boolean; created_at: string; username?: string }
// Chat de guilde (GET /api/guilds/chat, contract/spec/guilds.ts) : l'auteur est user_id, son pseudo est joint.
export type GuildChat = { id: string; user_id: string; content: string; created_at: string; username: string }
export type Conversation = {
  peer_id: string
  peer_username: string
  peer_avatar_url: string | null
  last_message: string
  last_message_at: string
  unread_count: number
  // Auteur du dernier message (2480, O9) : « Toi : » devant l'aperçu quand c'est soi.
  last_sender_id: string
}
export type Thread = { messages: Message[]; peer: { id: string; username: string; avatar_url: string | null }; isFriend: boolean }
