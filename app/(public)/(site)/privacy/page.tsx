import type { Metadata } from 'next'
import { Lock } from 'lucide-react'
import { LegalPage } from '@/components/legal/LegalPage'
import { brand } from '@/lib/brand'
import { legalInfo } from '@/lib/legal'

export const metadata: Metadata = { title: 'Politique de confidentialité' }

export default function PrivacyPage() {
  const l = legalInfo()
  return (
    <LegalPage
      icon={Lock}
      title="Politique de confidentialité"
      updated="23 décembre 2026"
      sections={[
        { id: 'responsable', heading: 'Responsable du traitement', body: (
          <ul className="list-disc space-y-1 pl-5">
            <li>Éditeur{'\u00a0'}: {l.publisher}</li>
            <li>Adresse{'\u00a0'}: {l.address}</li>
            <li>Contact{'\u00a0'}: {l.contact}</li>
          </ul>
        ) },
        { id: 'donnees', heading: 'Données traitées', body: (<>
          <p>Ton compte (e-mail, pseudo, bio, avatar, réglages), ton jeu (collection, wikibidous, enchères, échanges, batailles, guilde, amis, objectifs du jour, et le fuseau horaire de ton navigateur, qui fixe leur minuit), tes messages, ceux que tu écris à l&apos;équipe par le formulaire de contact (lus par le staff avec ton e-mail, pour te répondre) et le compte de tes demandes de contact et de changement d&apos;e-mail (limite par heure), les signalements que tu déposes ou qui te visent, et des journaux techniques où ton identifiant est haché. Si tu paies, voir aussi la section «&nbsp;Paiements et abonnement&nbsp;».</p>
          <p>Nous relevons aussi la date de ton dernier passage, à cinq minutes près, et celles de tes deux dernières visites de ta collection, pour compter tes nouvelles cartes.</p>
        </>) },
        { id: 'finalites', heading: 'Finalités et bases légales', body: <p>Faire fonctionner {brand.name} (exécution du service){'\u202f'}; encaisser tes paiements, gérer ton abonnement et créditer tes achats (exécution du contrat){'\u202f'}; tenir les références de paiement exigées par la comptabilité (obligation légale){'\u202f'}; assurer la modération et lutter contre la fraude (intérêt légitime).</p> },
        { id: 'destinataires', heading: 'Destinataires et sous-traitants', body: (<>
          <p>La date de ton dernier passage («&nbsp;En ligne&nbsp;», «&nbsp;Vu il y a…&nbsp;») est montrée par défaut à tes amis et, si ton profil est public, aux membres de ta guilde. «&nbsp;Masquer ma présence&nbsp;», dans les Paramètres, la cache à tous les joueurs{'\u202f'}; l&apos;équipe continue de la voir, pour la modération.</p>
          <p>Tes données sont traitées par des prestataires pour l&apos;hébergement de l&apos;application, la base de données, l&apos;envoi des e-mails et le captcha{'\u202f'}; Stripe traite tes paiements (voir «&nbsp;Paiements et abonnement&nbsp;»){'\u202f'}; Wikimédia fournit le catalogue de cartes. Hébergeur{'\u00a0'}: {l.host}.</p>
          <p>Quand un prestataire est hors de l&apos;Union européenne, le transfert est encadré par des clauses contractuelles types, sauf mention contraire ci-dessous.</p>
        </>) },
        { id: 'paiements', heading: 'Paiements et abonnement', body: (
          <ul className="list-disc space-y-2 pl-5">
            <li>Stripe est notre prestataire de paiement. Ta carte est saisie sur la page de Stripe{'\u00a0'}: l&apos;application ne voit ni ne stocke aucun numéro de carte.</li>
            <li>La première fois que tu ouvres un paiement, nous créons ton Customer chez Stripe et lui transmettons ton adresse e-mail et l&apos;identifiant interne de ton compte (pas ton pseudo). Cet identifiant interne accompagne aussi chaque paiement et chaque abonnement, avec des clés techniques anti-doublon construites à partir de lui (et, pour la création du Customer, d&apos;une empreinte tronquée de ton e-mail). Stripe peut utiliser ton e-mail pour t&apos;envoyer des reçus et le lien de connexion à son portail client. Si tu changes ensuite d&apos;adresse dans les Paramètres, Stripe garde celle transmise ce jour-là.</li>
            <li>De notre côté, nous gardons{'\u00a0'}: l&apos;identifiant de ton Customer, tes abonnements (identifiant, tarif souscrit, statut, date de début, fin de la période en cours, résiliation prévue, état de la dernière facture) et tes achats (identifiant de la session de paiement, article, montant, devise, date, nombre de wikibidous crédités, et la case des conditions que tu as cochée au paiement).</li>
            <li>Nous gardons aussi les litiges de paiement signalés par Stripe (montant, devise, motif, statut, référence du prélèvement) dans une liste réservée à l&apos;équipe. Ils ne sont pas rattachés à ton compte dans notre base, donc ils ne figurent pas dans ton export.</li>
            <li>Stripe peut traiter ces données en dehors de l&apos;Union européenne, selon ses propres garanties de transfert, décrites dans sa politique de confidentialité.</li>
            <li>L&apos;export de tes données («&nbsp;Mes données&nbsp;», dans les Paramètres) contient ton Customer, tes abonnements (statut, date de début, fin de la période en cours, résiliation prévue, état de la dernière facture) et tes achats, jamais un numéro de carte. Les autres références techniques (par exemple le tarif souscrit) sont gardées mais ne sont pas exportées.</li>
          </ul>
        ) },
        { id: 'conservation', heading: 'Conservation', body: (
          <ul className="list-disc space-y-2 pl-5">
            <li>Ton compte est conservé jusqu&apos;à sa suppression.</li>
            <li>Quand tu supprimes ton compte, ton e-mail, ton pseudo, ta bio et ton avatar sont effacés, ainsi que tes réglages (préférences et notifications), ta collection, ton dernier paquet ouvert, les dates de ton dernier passage et de tes visites de ta collection, le fuseau horaire de tes objectifs du jour, tes étiquettes, ta liste de souhaits, tes notifications, tes abonnements push, tes messages au staff et le compte de tes demandes, tes amitiés et tes invitations de guilde. Ton rôle éventuel dans le staff est retiré. Tes enchères et échanges en cours sont annulés, tes batailles en cours aussi (perdues si elles avaient commencé). Si tu diriges une guilde, son membre le plus ancien devient chef{'\u202f'}; si tu en es le seul membre, elle est dissoute. Ton ancien pseudo est aussi remplacé dans les notifications des autres joueurs. Ton profil reste comme une coquille anonyme «&nbsp;Joueur supprimé …&nbsp;» qui garde l&apos;historique utile aux autres joueurs et à l&apos;équilibre du jeu{'\u00a0'}: messages, échanges, batailles, signalements, sanctions, mouvements de wikibidous, succès, objectifs du jour et statistiques.</li>
            <li>Paiements{'\u00a0'}: quand tu supprimes ton compte, nous résilions tout de suite ton abonnement, sans remboursement{'\u202f'}; si Stripe est indisponible à ce moment, la suppression aboutit quand même et l&apos;équipe termine la résiliation. Les références de paiement (Customer, abonnements, achats) restent dans notre base, rattachées à ton profil anonyme, pour répondre à nos obligations comptables{'\u202f'}; le reste de ton compte est effacé comme décrit plus haut. Nous ne supprimons pas ton Customer chez Stripe{'\u00a0'}: il y garde ton adresse e-mail et l&apos;identifiant interne de ton compte, également pour la comptabilité.</li>
            <li>Les lignes de journal de sécurité propres à ton compte, tenues par notre service d&apos;authentification (inscription, connexions), sont supprimées dans la mesure du possible{'\u202f'}; si cette purge échoue, ces lignes peuvent rester.</li>
            <li>Le journal de modération est conservé sans limite de durée tant que le service existe.</li>
            <li>Si tu supprimes ton compte alors que tu es banni, une empreinte (hachage à sens unique, SHA-256) de ton e-mail est gardée tant que le bannissement n&apos;est pas levé par l&apos;équipe, uniquement pour qu&apos;une nouvelle inscription avec la même adresse reste bannie. Aucune empreinte n&apos;est gardée après une suspension, une restriction ou un avertissement.</li>
          </ul>
        ) },
        { id: 'droits', heading: 'Tes droits', body: (
          <ul className="list-disc space-y-2 pl-5">
            <li>Accès et portabilité{'\u00a0'}: télécharge l&apos;export de tes données («&nbsp;Mes données&nbsp;») depuis les Paramètres{'\u202f'}; il comprend ton Customer Stripe, tes abonnements et tes achats. Il peut être demandé une fois par fenêtre de 10 minutes{'\u202f'}; si la réponse se perd, l&apos;export reste bloqué jusqu&apos;à la fin de la fenêtre.</li>
            <li>Rectification{'\u00a0'}: modifie ton pseudo, ta bio et ton adresse e-mail dans les Paramètres.</li>
            <li>Effacement{'\u00a0'}: supprime ton compte depuis les Paramètres.</li>
            <li>Limitation et opposition{'\u00a0'}: écris-nous à {l.contact}.</li>
            <li>Si ton compte est suspendu ou banni, tu ne peux plus te connecter{'\u00a0'}: demande ton export ou la suppression de ton compte à {l.contact}, pas depuis les Paramètres.</li>
            <li>Tu peux aussi adresser une réclamation à la CNIL (cnil.fr).</li>
          </ul>
        ) },
        { id: 'cookies', heading: 'Cookies', body: <p>Nous utilisons uniquement des cookies strictement nécessaires{'\u00a0'}: ta session et la porte de démo. Aucun traceur, donc aucun bandeau.</p> },
        { id: 'push', heading: 'Notifications push', body: <p>Elles ne sont envoyées qu&apos;avec ton consentement, appareil par appareil, et tu peux les couper à tout moment.</p> },
        { id: 'modifications', heading: 'Modifications', body: <p>Cette politique peut évoluer{'\u202f'}; la date de dernière mise à jour figure en haut de la page.</p> },
      ]}
    />
  )
}
