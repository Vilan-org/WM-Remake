import { Bell, Filter, Lock, LogOut, Mail, Sparkles, User } from 'lucide-react'

// Sections de /settings (M parametres.html, E11), dans l'ordre de la maquette : ancre (id du titre, liste blanche de la règle 8 du plan
// M6c), titre et icône, lus par chaque section (Section) et par le sommaire qui les liste.
export const SECTIONS = {
  profile: { id: 'settings-profile', title: 'Profil', icon: User },
  account: { id: 'settings-account', title: 'Compte', icon: Lock },
  notifications: { id: 'settings-notifications', title: 'Notifications', icon: Bell },
  prefs: { id: 'settings-prefs', title: 'Préférences', icon: Filter },
  subscription: { id: 'settings-subscription', title: 'Abonnement', icon: Sparkles },
  contact: { id: 'settings-contact', title: 'Contact', icon: Mail },
  session: { id: 'settings-session', title: 'Déconnexion et compte', icon: LogOut },
} as const
