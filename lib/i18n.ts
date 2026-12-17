export type Lang = "fr" | "en";

type Entry = { fr: string; en: string };

/** Textes de l'interface. FR par défaut ; chaque clé doit exister dans les deux langues. */
export const DICT: Record<string, Entry> = {
  // Marque et navigation
  "brand.name": { fr: "Wayo Ads · Invitations", en: "Wayo Ads · Invitations" },
  "nav.main": { fr: "Navigation principale", en: "Main navigation" },
  "nav.home": { fr: "Ordinateur", en: "Computer" },
  "nav.phone": { fr: "Téléphone", en: "Phone" },
  "nav.lang": { fr: "Langue", en: "Language" },
  "theme.label": { fr: "Changer de thème", en: "Toggle theme" },

  // Page ordinateur (/)
  "home.title": { fr: "Inviter des créateurs", en: "Invite creators" },
  "home.subtitle": {
    fr: "Préparez les messages ici, puis envoyez-les depuis le téléphone branché en USB.",
    en: "Prepare messages here, then send them from the phone connected over USB.",
  },
  "add.campaign": { fr: "Campagne", en: "Campaign" },
  "add.campaign.placeholder": { fr: "Ex. Printemps 2027", en: "E.g. Spring 2027" },
  "add.single.label": { fr: "Un créateur", en: "One creator" },
  "add.single.username": { fr: "Nom ou @nom ou URL Instagram", en: "Name, @name or Instagram URL" },
  "add.single.detail": { fr: "Détail (facultatif)", en: "Detail (optional)" },
  "add.batch.label": { fr: "Plusieurs créateurs (un par ligne)", en: "Several creators (one per line)" },
  "add.batch.help": {
    fr: "Format : nom ou « nom | détail ». Le détail remplace {{detail}} dans le modèle.",
    en: "Format: name or “name | detail”. The detail replaces {{detail}} in the template.",
  },
  "add.template.label": { fr: "Modèle de message", en: "Message template" },
  "add.template.help": {
    fr: "Variables : {{username}} (nom du créateur) et {{detail}}.",
    en: "Variables: {{username}} (creator name) and {{detail}}.",
  },
  "add.template.default": {
    fr: "Bonjour {{username}}, nous sommes Wayo Ads. {{detail}} Seriez-vous intéressé(e) par une collaboration ?",
    en: "Hello {{username}}, we are Wayo Ads. {{detail}} Would you be interested in a collaboration?",
  },
  "add.prepare": { fr: "Préparer l'aperçu", en: "Prepare preview" },
  "add.invite": { fr: "Inviter", en: "Invite" },
  "add.preview.title": { fr: "Aperçu avant ajout", en: "Preview before adding" },
  "add.preview.edit": { fr: "Message pour {username}", en: "Message for {username}" },
  "add.preview.empty": { fr: "Aucun créateur prêt. Saisissez un nom puis préparez l'aperçu.", en: "No creator ready. Enter a name, then prepare the preview." },
  "add.result.created": { fr: "{count} invitation(s) ajoutée(s) à la file.", en: "{count} invitation(s) added to the queue." },
  "add.result.rejected": { fr: "{count} ligne(s) refusée(s) :", en: "{count} line(s) rejected:" },
  "add.reject.invalid_username": { fr: "nom Instagram invalide", en: "invalid Instagram name" },
  "add.reject.empty_message": { fr: "message vide", en: "empty message" },
  "add.reject.too_long": { fr: "message trop long (1000 octets max)", en: "message too long (1000 bytes max)" },
  "add.reject.greeting_only": { fr: "message réduit à une salutation", en: "message is only a greeting" },
  "add.reject.queued": { fr: "déjà dans la file", en: "already in the queue" },
  "add.reject.contacted_recently": { fr: "contacté il y a moins de 30 jours", en: "contacted less than 30 days ago" },
  "add.reject.opted_out": { fr: "a demandé à ne pas être contacté", en: "asked not to be contacted" },
  "add.error": { fr: "Ajout impossible. Vérifiez la saisie et réessayez.", en: "Could not add. Check the input and try again." },

  // File et statistiques
  "queue.title": { fr: "File d'invitations", en: "Invitation queue" },
  "queue.empty": { fr: "La file est vide.", en: "The queue is empty." },
  "queue.col.creator": { fr: "Créateur", en: "Creator" },
  "queue.col.status": { fr: "Statut", en: "Status" },
  "queue.col.progress": { fr: "Progression", en: "Progress" },
  "queue.refresh": { fr: "Actualisé toutes les 2 s", en: "Refreshed every 2 s" },
  "stats.sentToday": { fr: "Envoyés aujourd'hui", en: "Sent today" },
  "stats.replyRate": { fr: "Taux de réponse", en: "Reply rate" },
  "stats.replyRate.detail": { fr: "{replied} réponse(s) sur {contacted}", en: "{replied} reply(ies) out of {contacted}" },
  "export.csv": { fr: "Exporter en CSV", en: "Export CSV" },
  "action.undo": { fr: "Annuler la dernière action", en: "Undo last action" },
  "action.undo.done": { fr: "Dernière action annulée.", en: "Last action undone." },
  "action.undo.none": { fr: "Aucune action à annuler.", en: "Nothing to undo." },

  // Statuts et progression
  "status.ready": { fr: "Prêt", en: "Ready" },
  "status.opened": { fr: "Ouvert sur le téléphone", en: "Opened on phone" },
  "status.sent": { fr: "Envoyé", en: "Sent" },
  "status.replied": { fr: "A répondu", en: "Replied" },
  "status.skipped": { fr: "Passé", en: "Skipped" },
  "status.unreachable": { fr: "Injoignable", en: "Unreachable" },
  "status.opted_out": { fr: "Ne pas contacter", en: "Do not contact" },
  "progress.label": { fr: "Progression", en: "Progress" },

  // Page téléphone (/telephone)
  "phone.title": { fr: "Envoi depuis le téléphone", en: "Sending from the phone" },
  "phone.subtitle": {
    fr: "Un créateur à la fois. Vous envoyez le message vous-même dans Instagram.",
    en: "One creator at a time. You send the message yourself in Instagram.",
  },
  "phone.position": { fr: "Position {current} sur {total}", en: "Position {current} of {total}" },
  "phone.counts": { fr: "Prêts : {ready} · Traités : {done}", en: "Ready: {ready} · Done: {done}" },
  "phone.empty.title": { fr: "Plus aucun créateur à traiter", en: "No more creators to process" },
  "phone.empty.body": { fr: "Ajoutez des créateurs depuis l'ordinateur.", en: "Add creators from the computer." },
  "phone.message": { fr: "Message préparé", en: "Prepared message" },
  "phone.sendAdb": { fr: "Envoyer via téléphone (ADB)", en: "Send via phone (ADB)" },
  "phone.copyOpen": { fr: "Copier et ouvrir Instagram", en: "Copy and open Instagram" },
  "phone.copied": { fr: "Message copié. Collez-le avec Ctrl+V.", en: "Message copied. Paste it with Ctrl+V." },
  "phone.copyFailed": {
    fr: "La copie automatique a échoué. Le texte est sélectionné : appuyez sur Ctrl+C, puis ouvrez Instagram.",
    en: "Automatic copy failed. The text is selected: press Ctrl+C, then open Instagram.",
  },
  "phone.openInstagram": { fr: "Ouvrir Instagram", en: "Open Instagram" },
  "phone.openFallback": { fr: "Ouvrir Instagram (web)", en: "Open Instagram (web)" },
  "phone.waitReturn": {
    fr: "Revenez ici après avoir envoyé le message dans Instagram.",
    en: "Come back here after sending the message in Instagram.",
  },
  "phone.returnQuestion": { fr: "Message envoyé ?", en: "Message sent?" },
  "phone.sent": { fr: "Oui, envoyé", en: "Yes, sent" },
  "phone.skip": { fr: "Passer", en: "Skip" },
  "phone.unreachable": { fr: "Injoignable", en: "Unreachable" },
  "phone.greetingOnly": {
    fr: "Ce message ne contient qu'une salutation : ajoutez une proposition avant de copier.",
    en: "This message is only a greeting: add a proposal before copying.",
  },
  "phone.usbHint": { fr: "Connexion USB : lancez « npm run phone » sur l'ordinateur.", en: "USB connection: run “npm run phone” on the computer." },
  "phone.nextHint": { fr: "Le créateur suivant s'affiche après votre choix. Rien ne s'ouvre automatiquement.", en: "The next creator appears after your choice. Nothing opens automatically." },

  // Erreurs génériques
  "error.network": { fr: "Erreur réseau. Réessayez.", en: "Network error. Try again." },
  "error.action": { fr: "Action impossible pour ce statut.", en: "Action not allowed for this status." },
  "common.loading": { fr: "Chargement…", en: "Loading…" },
};

/** Traduit une clé, en remplaçant les variables {nom}. Clé inconnue : renvoyée telle quelle. */
export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  const entry = DICT[key];
  if (!entry) return key;
  let text = entry[lang];
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.split(`{${name}}`).join(String(value));
    }
  }
  return text;
}
