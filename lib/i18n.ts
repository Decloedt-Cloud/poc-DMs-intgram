export type Lang = "fr" | "en";

type Entry = { fr: string; en: string };

/** Textes de l'interface. Les messages d'erreur serveur restent en français. */
export const DICT: Record<string, Entry> = {
  // En-tête
  "nav.home": { fr: "Écrire", en: "Write" },
  "nav.campaign": { fr: "Campagne", en: "Campaign" },
  "nav.messages": { fr: "Messages", en: "Messages" },
  "nav.lang": { fr: "Langue", en: "Language" },
  "nav.main": { fr: "Navigation principale", en: "Main navigation" },
  "brand.name": { fr: "Wayo Ads", en: "Wayo Ads" },
  "theme.label": { fr: "Thème clair", en: "Light theme" },
  "home.title": { fr: "Écrivez à un créateur", en: "Write to a creator" },
  "home.subtitle": { fr: "Une ligne suit votre message, de « Prêt » jusqu'à la réception confirmée.", en: "A line follows your message, from “Ready” to confirmed delivery." },
  "home.flowTitle": { fr: "Trajet du message", en: "Message route" },
  "home.idleTitle": { fr: "Commencez par un créateur", en: "Start with a creator" },
  "home.idleText": { fr: "Recherchez un compte ou choisissez un créateur récent.", en: "Search for an account or pick a recent creator." },
  "line.idle": { fr: "Choisissez un créateur pour tracer la ligne.", en: "Choose a creator to draw the line." },
  "line.blocked": {
    fr: "En attente du premier DM du créateur (24 h)",
    en: "Waiting for the creator's first DM (24 h)",
  },
  "line.noticeUncertain": {
    fr: "Vérification requise dans Meta avant tout renvoi.",
    en: "Check in Meta before any resend.",
  },
  "outreach.sendDm": { fr: "Envoyer le DM", en: "Send DM" },
  "outreach.blockedClick": {
    fr: "Envoi auto bloqué : @{username} doit d'abord écrire à @wayo.ads via le lien ig.me. Aucun DM n'a été envoyé. Ce journal est enregistré dans ACTIVITÉ.",
    en: "Automatic send blocked: @{username} must first write to @wayo.ads through the ig.me link. No DM was sent. This is logged in ACTIVITY.",
  },
  "outreach.waiting.title": {
    fr: "En attente du premier DM du créateur (24 h)",
    en: "Waiting for the creator's first DM (24 h)",
  },
  "outreach.waiting.body": {
    fr: "Meta n'autorise pas de premier DM à froid sans messaging_id ni message reçu de moins de 24 h. Le créateur doit d'abord écrire à @wayo.ads via le lien ci-dessous : une fois son message reçu, la réponse automatique est possible pendant 24 h.",
    en: "Meta does not allow a first cold DM without a messaging_id or a message received less than 24 hours ago. The creator must first write to @wayo.ads through the link below: once their message is received, automatic reply is possible for 24 hours.",
  },
  "outreach.waiting.hint": {
    fr: "Partagez le lien ig.me : l'envoi automatique se débloque dès que le créateur écrit.",
    en: "Share the ig.me link: automatic sending unlocks as soon as the creator writes.",
  },
  "line.noticeSimulated": {
    fr: "Simulé (mode test) : aucun email n'a été envoyé.",
    en: "Simulated (test mode): no email was sent.",
  },
  "line.noticeEmailSent": {
    fr: "Envoyé par email : réception non confirmée.",
    en: "Sent by email: delivery not confirmed.",
  },
  "line.noticeFailed": { fr: "Échec de l'envoi par email.", en: "Email send failed." },
  "activity.recipient": { fr: "Destinataire", en: "Recipient" },
  "manual.templates": { fr: "Modèles de message", en: "Message templates" },
  "manual.tpl.1.label": { fr: "Découverte", en: "Discovery" },
  "manual.tpl.1.text": {
    fr: "Bonjour {{username}}, je suis de l'équipe Wayo Ads. Nous lançons des collaborations autour de produits à tester et votre univers nous intéresse. Ça vous dirait d'en discuter ?",
    en: "Hi {{username}}, I'm from the Wayo Ads team. We are launching collaborations around products to test, and your universe interests us. Would you be open to discussing it?",
  },
  "manual.tpl.2.label": { fr: "Partenariat", en: "Partnership" },
  "manual.tpl.2.text": {
    fr: "Bonjour {{username}}, Wayo Ads cherche des créateurs pour des campagnes de partenariat. Votre contenu correspond à notre cible : seriez-vous ouvert à une proposition ?",
    en: "Hi {{username}}, Wayo Ads is looking for creators for partnership campaigns. Your content fits our target: would you be open to a proposal?",
  },
  "manual.tpl.3.label": { fr: "Campagne", en: "Campaign" },
  "manual.tpl.3.text": {
    fr: "Bonjour {{username}}, ici Wayo Ads. Nous aimerions vous proposer un partenariat sur une prochaine campagne. Si c'est intéressant, répondez-moi ici et je vous envoie les détails.",
    en: "Hi {{username}}, Wayo Ads here. We would like to offer you a partnership on an upcoming campaign. If it interests you, reply here and I will send you the details.",
  },
  "manual.markSent": { fr: "Marquer comme envoyé manuellement", en: "Mark as sent manually" },
  "manual.logError": {
    fr: "Enregistrement impossible dans ACTIVITÉ. Réessayez.",
    en: "Could not save to ACTIVITY. Try again.",
  },
  "outreach.status.prepared": { fr: "Préparé / ouvert pour envoi manuel", en: "Prepared / opened for manual send" },
  "outreach.status.manual_sent": { fr: "Envoyé manuellement (non vérifié)", en: "Sent manually (unverified)" },
  "line.ready": { fr: "Prêt", en: "Ready" },
  "line.sending": { fr: "Envoi en cours", en: "Sending" },
  "line.accepted": { fr: "Accepté par Meta", en: "Accepted by Meta" },
  "line.confirmed": { fr: "Réception confirmée", en: "Delivery confirmed" },
  "line.notSent": { fr: "Non envoyé", en: "Not sent" },
  "line.notReceived": { fr: "Non reçu", en: "Not received" },
  "recent.title": { fr: "Créateurs récents", en: "Recent creators" },
  "recent.empty": { fr: "Aucun créateur pour le moment.", en: "No creators yet." },
  "activity.title": { fr: "Activité", en: "Activity" },
  "activity.pick": { fr: "Choisissez un créateur pour voir son activité.", en: "Pick a creator to see their activity." },
  "activity.empty": { fr: "Aucun message enregistré pour ce créateur.", en: "No message recorded for this creator." },
  "composer.label": { fr: "Votre message", en: "Your message" },
  "composer.placeholder": { fr: "Écrivez votre message au créateur…", en: "Write your message to the creator…" },
  "composer.preview": { fr: "Aperçu", en: "Preview" },
  "quota.two": { fr: "2 messages possibles avant une réponse", en: "2 messages possible before a reply" },
  "quota.one": { fr: "1 message possible avant une réponse", en: "1 message possible before a reply" },
  "quota.reached": { fr: "Vous avez utilisé vos 2 messages. Attendez sa réponse.", en: "You have used your 2 messages. Wait for their reply." },
  "send.sendTo": { fr: "Envoyer à @{username}", en: "Send to @{username}" },
  "receipt.question": { fr: "Le créateur a-t-il reçu le message ?", en: "Did the creator receive the message?" },
  "receipt.received": { fr: "Le créateur l'a reçu", en: "The creator received it" },
  "receipt.notReceived": { fr: "Pas reçu", en: "Not received" },
  "details.title": { fr: "Détails techniques", en: "Technical details" },
  "offline.title": { fr: "Hors ligne", en: "Offline" },
  "offline.text": { fr: "Connexion perdue. L'envoi est désactivé jusqu'au retour du réseau.", en: "Connection lost. Sending is paused until you are back online." },
  "time.today": { fr: "Aujourd'hui", en: "Today" },
  "time.yesterday": { fr: "Hier", en: "Yesterday" },
  "status.not_sent": { fr: "Non envoyé", en: "Not sent" },
  "status.unreachable": { fr: "Injoignable", en: "Unreachable" },
  "badge.test": { fr: "Mode test", en: "Test mode" },

  // Connexion
  "connect.title": { fr: "Compte Instagram", en: "Instagram account" },
  "connect.connect": { fr: "Connecter Instagram", en: "Connect Instagram" },
  "connect.connected": { fr: "Compte connecté", en: "Connected account" },
  "connect.notConnected": {
    fr: "Aucun compte connecté. Connectez un compte Instagram professionnel pour utiliser l'application.",
    en: "No account connected. Connect a professional Instagram account to use the app.",
  },
  "connect.disconnect": { fr: "Déconnecter", en: "Disconnect" },
  "connect.pickTitle": { fr: "Choisissez la Page à connecter", en: "Choose the Page to connect" },
  "connect.pickHelp": {
    fr: "Seul le compte Instagram lié à la Page sera utilisé.",
    en: "Only the Instagram account linked to the Page will be used.",
  },
  "connect.noInstagram": { fr: "Pas de compte Instagram lié", en: "No linked Instagram account" },
  "connect.choose": { fr: "Utiliser cette Page", en: "Use this Page" },
  "connect.error.config": {
    fr: "Configuration de connexion incomplète.",
    en: "Login configuration is incomplete.",
  },
  "connect.error.state": {
    fr: "Vérification de sécurité échouée. Recommencez la connexion.",
    en: "Security check failed. Please start the connection again.",
  },
  "connect.error.denied": { fr: "Connexion annulée.", en: "Connection cancelled." },
  "connect.error.no_code": { fr: "Meta n'a pas renvoyé de code.", en: "Meta did not return a code." },
  "connect.error.exchange": {
    fr: "Échec de l'échange avec Meta. Réessayez.",
    en: "Exchange with Meta failed. Please retry.",
  },
  "connect.error.permissions": {
    fr: "Autorisations manquantes : {missing}. Accordez-les dans la fenêtre Meta, puis reconnectez Instagram. Aucune connexion n'a été enregistrée.",
    en: "Missing permissions: {missing}. Grant them in the Meta window, then reconnect Instagram. No connection was saved.",
  },
  "connect.error.no_pages": {
    fr: "Aucune Page n'est accessible avec ce compte.",
    en: "No Page is accessible with this account.",
  },
  "connect.error.expired": { fr: "Ce choix a expiré.", en: "This choice has expired." },
  "connect.disconnected": { fr: "Compte déconnecté, token supprimé.", en: "Account disconnected, token deleted." },
  "connect.connectedOk": { fr: "Compte connecté : {name}", en: "Connected: {name}" },

  // Recherche
  "search.title": { fr: "Trouver un messaging_id Instagram", en: "Find an Instagram messaging_id" },
  "search.subtitle": {
    fr: "Saisissez un nom de compte Instagram pour obtenir son messaging_id via l'API Creator Marketplace de Meta.",
    en: "Enter an Instagram account name to get its messaging_id through Meta's Creator Marketplace API.",
  },
  "search.label": { fr: "Nom du compte Instagram", en: "Instagram account name" },
  "search.placeholder": { fr: "ex : @nomducompte ou instagram.com/nomducompte", en: "e.g. @accountname or instagram.com/accountname" },
  "search.button": { fr: "Rechercher", en: "Search" },
  "search.loading": { fr: "Recherche de @{username} en cours…", en: "Searching @{username}…" },
  "search.serverError": {
    fr: "Impossible de contacter le serveur local. Vérifiez qu'il est lancé.",
    en: "Cannot reach the local server. Check that it is running.",
  },
  "search.error": { fr: "Erreur", en: "Error" },
  "search.account": { fr: "Compte", en: "Account" },
  "search.copy": { fr: "Copier", en: "Copy" },
  "search.copied": { fr: "Copié !", en: "Copied!" },
  "search.notAvailableTitle": { fr: "Non disponible", en: "Not available" },
  "search.availableTitle": { fr: "Usernames renvoyés par Meta (mode test) :", en: "Usernames returned by Meta (test mode):" },
  "search.availableEmpty": { fr: "Meta n'a renvoyé aucun username pour ce compte de test.", en: "Meta returned no usernames for this test account." },
  "search.notAvailableText": {
    fr: "Meta ne fournit pas de messaging_id pour ce compte. Causes possibles : créateur non inscrit au Creator Marketplace, plus de 250 000 followers, messages de partenariat refusés, ou compte non testeur si l'app n'est pas encore validée.",
    en: "Meta does not provide a messaging_id for this account. Possible causes: creator not enrolled in Creator Marketplace, more than 250,000 followers, partnership messages declined, or account not a tester while the app is not yet validated.",
  },
  "search.invalidTitle": { fr: "Nom invalide", en: "Invalid name" },
  "search.configTitle": { fr: "Configuration incomplète", en: "Incomplete configuration" },
  "search.metaTitle": { fr: "Erreur renvoyée par Meta", en: "Error returned by Meta" },
  "search.found": { fr: "Trouvé", en: "Found" },
  "search.badgeNotAvailable": { fr: "Non disponible", en: "Not available" },
  "search.badgeInvalid": { fr: "Nom invalide", en: "Invalid name" },
  "search.badgeConfig": { fr: "Configuration", en: "Configuration" },
  "search.badgeMeta": { fr: "Erreur Meta", en: "Meta error" },

  // Envoi d'un DM
  "send.title": { fr: "Envoyer un DM de partenariat", en: "Send a partnership DM" },
  "send.message": { fr: "Message", en: "Message" },
  "send.placeholder": { fr: "Votre message au créateur", en: "Your message to the creator" },
  "send.bytes": { fr: "{n} / {max} octets", en: "{n} / {max} bytes" },
  "send.button": { fr: "Envoyer le DM", en: "Send DM" },
  "send.sending": { fr: "Envoi en cours…", en: "Sending…" },
  "send.sentTitle": { fr: "Accepté par Meta", en: "Accepted by Meta" },
  "send.httpStatus": { fr: "Code HTTP {code}", en: "HTTP status {code}" },
  "send.recipientDiffers": {
    fr: "Meta a renvoyé un identifiant destinataire différent du messaging_id demandé. C'est une information, pas une erreur.",
    en: "Meta returned a recipient identifier different from the requested messaging_id. This is information, not an error.",
  },
  "send.notConfirmed": {
    fr: "La réception par le créateur n'est pas confirmée.",
    en: "Delivery to the creator is not confirmed.",
  },
  "send.delivery.unconfirmed": { fr: "Pas encore vérifié", en: "Not checked yet" },
  "send.delivery.received": { fr: "Réception confirmée", en: "Delivery confirmed" },
  "send.delivery.notReceived": { fr: "Non reçu", en: "Not received" },
  "send.delivery.error": { fr: "Mise à jour impossible. Réessayez.", en: "Update failed. Try again." },
  "send.messageId": { fr: "message_id", en: "message_id" },
  "send.timeoutTitle": { fr: "Délai dépassé", en: "Timed out" },
  "send.invalidTitle": { fr: "Message invalide", en: "Invalid message" },
  "send.quotaTitle": { fr: "Limite atteinte", en: "Limit reached" },
  "send.notAvailableTitle": { fr: "Non disponible", en: "Not available" },
  "send.metaTitle": { fr: "Erreur Meta (recherche)", en: "Meta error (lookup)" },
  "send.failTitle": { fr: "Échec de l'envoi", en: "Send failed" },
  "send.networkError": {
    fr: "Impossible de contacter le serveur local. Le DM a peut-être été envoyé : vérifiez dans Meta avant de réessayer.",
    en: "Cannot reach the local server. The DM may have been sent: check in Meta before retrying.",
  },
  "send.connectFirst": {
    fr: "Connectez un compte Instagram avant d'envoyer.",
    en: "Connect an Instagram account before sending.",
  },

  // Historiques
  "history.session.title": { fr: "Historique de cette session", en: "This session's history" },
  "history.session.note": {
    fr: "Conservé uniquement en mémoire : il disparaît au rechargement de la page.",
    en: "Kept in memory only: it disappears when the page reloads.",
  },
  "history.session.empty": { fr: "Aucune recherche pour le moment.", en: "No searches yet." },
  "history.db.title": { fr: "Historique des envois (SQLite)", en: "Send history (SQLite)" },
  "history.db.empty": { fr: "Aucun envoi enregistré.", en: "No message recorded." },
  "history.col.creator": { fr: "Créateur", en: "Creator" },
  "history.col.text": { fr: "Texte", en: "Text" },
  "history.col.date": { fr: "Date", en: "Date" },
  "history.col.status": { fr: "Statut", en: "Status" },
  "history.col.source": { fr: "Source", en: "Source" },
  "history.source.single": { fr: "Unitaire", en: "Single" },
  "history.source.campaign": { fr: "Campagne", en: "Campaign" },
  "history.source.manual": { fr: "Manuel", en: "Manual" },
  "history.source.outreach": { fr: "Canal auto", en: "Channel" },
  "outreach.title": { fr: "Canal d'envoi", en: "Delivery channel" },
  "outreach.sandbox": { fr: "Mode test : aucun envoi réel", en: "Test mode: no real sends" },
  "outreach.reason.window_24h": {
    fr: "Ce créateur vous a écrit il y a moins de 24 h : vous pouvez lui répondre dans la fenêtre autorisée.",
    en: "This creator messaged you less than 24 hours ago: you can reply within the allowed window.",
  },
  "outreach.reason.messaging_id": {
    fr: "Ce compte a un identifiant de messagerie Meta : envoi via l'API partenariat.",
    en: "This account has a Meta messaging identifier: sending via the partnership API.",
  },
  "outreach.reason.public_email": {
    fr: "Email public disponible : envoi par email possible.",
    en: "Public email available: sending by email is possible.",
  },
  "outreach.linkLabel": { fr: "Lien à partager (invitations, bio, emails)", en: "Link to share (invitations, bio, emails)" },
  "outreach.copyLink": { fr: "Copier le lien", en: "Copy link" },
  "outreach.linkCopied": { fr: "Lien copié.", en: "Link copied." },
  "outreach.linkCopyFailed": {
    fr: "Copie impossible : sélectionnez le lien et faites Ctrl+C.",
    en: "Copy failed: select the link and press Ctrl+C.",
  },
  "outreach.emailLabel": { fr: "Email public du créateur (facultatif)", en: "Creator's public email (optional)" },
  "outreach.emailHint": {
    fr: "Saisissez uniquement un email public, visible sur son profil.",
    en: "Enter only a public email shown on their profile.",
  },
  "outreach.sendInstagram": { fr: "Répondre via Instagram", en: "Reply via Instagram" },
  "outreach.sendEmail": { fr: "Envoyer par email", en: "Send by email" },
  "outreach.sending": { fr: "Envoi en cours…", en: "Sending…" },
  "outreach.noEmail": {
    fr: "Aucun email public renseigné : le DM Instagram à froid automatique n'est pas autorisé par l'API Meta sans interaction préalable de moins de 24 h ni messaging_id.",
    en: "No public email entered: automatic cold Instagram DM is not allowed by Meta's API without a prior interaction under 24 hours or a messaging_id.",
  },
  "outreach.networkError": {
    fr: "Réseau indisponible : rien n'est confirmé. Vérifiez avant de réessayer.",
    en: "Network unavailable: nothing is confirmed. Check before retrying.",
  },
  "outreach.status.ready": { fr: "Prêt", en: "Ready" },
  "outreach.status.accepted": { fr: "Accepté par Meta", en: "Accepted by Meta" },
  "outreach.status.emailAccepted": {
    fr: "Envoyé par email (réception non confirmée)",
    en: "Sent by email (delivery not confirmed)",
  },
  "outreach.status.confirmed": { fr: "Réception confirmée", en: "Delivery confirmed" },
  "outreach.status.failed": { fr: "Échec", en: "Failed" },
  "outreach.status.uncertain": { fr: "Vérification requise", en: "Verification needed" },
  "outreach.status.waiting_interaction": { fr: "En attente d'interaction", en: "Waiting for interaction" },
  "outreach.status.blocked": { fr: "Bloqué", en: "Blocked" },
  "outreach.status.simulated": { fr: "Simulé (mode test)", en: "Simulated (test mode)" },
  "search.combo.clear": { fr: "Effacer la recherche", en: "Clear search" },
  "search.combo.close": { fr: "Fermer", en: "Close" },
  "search.combo.listLabel": { fr: "Suggestions", en: "Suggestions" },
  "search.combo.recent": { fr: "Récents", en: "Recent" },
  "search.combo.instagram": { fr: "Instagram", en: "Instagram" },
  "search.combo.sourceRecent": { fr: "Déjà recherché", en: "Searched before" },
  "search.combo.sourceTester": { fr: "Testeur Meta", en: "Meta tester" },
  "search.combo.hint": { fr: "Tapez au moins 2 caractères pour voir les suggestions.", en: "Type at least 2 characters to see suggestions." },
  "search.combo.noSuggestion": { fr: "Aucune suggestion.", en: "No suggestion." },
  "search.combo.suspended": {
    fr: "Vérification suspendue temporairement (limite Meta). Les suggestions locales restent disponibles.",
    en: "Checks paused for a while (Meta limit). Local suggestions remain available.",
  },
  "search.combo.permission": { fr: "Permission manquante : {permission}", en: "Missing permission: {permission}" },
  "search.combo.error": { fr: "Vérification impossible pour le moment.", en: "Check not possible right now." },
  "search.combo.followers": { fr: "{count} abonnés", en: "{count} followers" },
  "search.combo.dm": { fr: "DM automatique", en: "Automatic DM" },
  "search.combo.pro": { fr: "Compte professionnel", en: "Professional account" },
  "search.combo.unknown": { fr: "Statut inconnu", en: "Unknown status" },
  "search.combo.unknownTip": {
    fr: "Compte personnel, privé ou inexistant. Meta ne permet pas de le savoir.",
    en: "Personal, private or non-existent account. Meta does not let us tell which.",
  },
  "manual.notAvailable": {
    fr: "Envoi automatique impossible pour ce compte. Vous pouvez envoyer le DM vous-même.",
    en: "Automatic sending is not possible for this account. You can send the DM yourself.",
  },
  "manual.title": { fr: "DM préparé (envoi manuel)", en: "Prepared DM (manual send)" },
  "manual.hint": {
    fr: "Vous copiez le message, vous l'envoyez vous-même depuis Instagram. L'application n'envoie rien à votre place.",
    en: "You copy the message and send it yourself from Instagram. The app sends nothing on your behalf.",
  },
  "manual.contacted": {
    fr: "Attention : ce compte a déjà été contacté ({count} fois, dernier contact le {date}).",
    en: "Warning: this account has already been contacted ({count} times, last contact on {date}).",
  },
  "manual.messageLabel": { fr: "Message", en: "Message" },
  "manual.bytes": { fr: "{count} / {max} octets", en: "{count} / {max} bytes" },
  "manual.preview": { fr: "Aperçu", en: "Preview" },
  "manual.copyOpen": { fr: "Copier et ouvrir Instagram", en: "Copy and open Instagram" },
  "manual.copied": {
    fr: "Message copié. Collez-le avec Ctrl+V.",
    en: "Message copied. Paste it with Ctrl+V.",
  },
  "manual.copyFailed": {
    fr: "Copie automatique impossible. Appuyez sur Ctrl+C pour copier le texte sélectionné, puis ouvrez Instagram.",
    en: "Automatic copy failed. Press Ctrl+C to copy the selected text, then open Instagram.",
  },
  "manual.openInstagram": { fr: "Ouvrir Instagram", en: "Open Instagram" },
  "manual.greetingOnly": {
    fr: "Ajoutez le contenu de votre message : la salutation seule ne peut pas être copiée.",
    en: "Add the content of your message: the greeting alone cannot be copied.",
  },
  "manual.askTitle": { fr: "Message envoyé ?", en: "Message sent?" },
  "manual.yes": { fr: "Oui", en: "Yes" },
  "manual.no": { fr: "Non", en: "No" },
  "manual.unreachable": { fr: "Compte injoignable", en: "Account unreachable" },
  "manual.recorded": { fr: "Réponse enregistrée : {outcome}", en: "Answer recorded: {outcome}" },
  "manual.outcome.sent": { fr: "envoyé", en: "sent" },
  "manual.outcome.not_sent": { fr: "non envoyé", en: "not sent" },
  "manual.outcome.unreachable": { fr: "compte injoignable", en: "account unreachable" },
  "manual.error": { fr: "Enregistrement impossible. Réessayez.", en: "Could not record. Try again." },

  // Statuts (libellés identiques en français et en anglais)
  "status.queued": { fr: "En file", en: "Queued" },
  "status.sending": { fr: "Envoi en cours", en: "Sending" },
  "status.sent": { fr: "Accepté par Meta", en: "Accepted by Meta" },
  "status.failed": { fr: "Échec", en: "Failed" },
  "status.not_eligible": { fr: "Non éligible", en: "Not eligible" },
  "status.uncertain": { fr: "Incertain", en: "Uncertain" },
  "status.uncertainNote": {
    fr: "Le DM est peut-être parti : vérifiez dans Meta avant de renvoyer.",
    en: "The DM may have been sent: check in Meta before resending.",
  },

  // Campagne
  "campaign.title": { fr: "Campagne de DM", en: "DM campaign" },
  "campaign.subtitle": {
    fr: "Envoi aux créateurs testeurs ayant un messaging_id, via l'API officielle.",
    en: "Sends to tester creators with a messaging_id, through the official API.",
  },
  "campaign.loading": { fr: "Chargement des testeurs…", en: "Loading testers…" },
  "campaign.testers": { fr: "Créateurs testeurs ({n})", en: "Tester creators ({n})" },
  "campaign.selectAll": { fr: "Tout sélectionner", en: "Select all" },
  "campaign.deselectAll": { fr: "Tout désélectionner", en: "Deselect all" },
  "campaign.noTesters": {
    fr: "Aucun créateur testeur avec un messaging_id.",
    en: "No tester creator with a messaging_id.",
  },
  "campaign.messageLabel": {
    fr: "Message (utilisez {{username}} pour le username)",
    en: "Message (use {{username}} for the username)",
  },
  "campaign.preview": { fr: "Aperçu pour @{username}", en: "Preview for @{username}" },
  "campaign.bytesAfter": { fr: "{n} / {max} octets (après remplacement)", en: "{n} / {max} bytes (after substitution)" },
  "campaign.tooLong": { fr: "trop long pour @{username}", en: "too long for @{username}" },
  "campaign.sendTo": { fr: "Envoyer à {n} créateur(s)", en: "Send to {n} creator(s)" },
  "campaign.creating": { fr: "Création…", en: "Creating…" },
  "campaign.confirm": {
    fr: "Envoyer le message à {n} créateur(s) ? Les DM partent en arrière-plan et ne peuvent pas être annulés.",
    en: "Send the message to {n} creator(s)? DMs are sent in the background and cannot be cancelled.",
  },
  "campaign.statusesTitle": {
    fr: "Statuts de la campagne (actualisés toutes les 2 secondes)",
    en: "Campaign statuses (refreshed every 2 seconds)",
  },
  "campaign.nextTry": { fr: "prochain essai : {date}", en: "next attempt: {date}" },
  "campaign.waiting": { fr: "En attente de la première mise à jour…", en: "Waiting for the first update…" },
  "campaign.col.creator": { fr: "Créateur", en: "Creator" },
  "campaign.col.status": { fr: "Statut", en: "Status" },
  "campaign.col.sentAt": { fr: "Heure d'envoi", en: "Sent at" },
  "campaign.col.metaError": { fr: "Erreur Meta", en: "Meta error" },
  "campaign.createError": { fr: "Échec de la création de la campagne.", en: "Campaign creation failed." },
  "campaign.serverError": { fr: "Impossible de contacter le serveur local.", en: "Cannot reach the local server." },
  "campaign.testersError": {
    fr: "Impossible de charger la liste des testeurs.",
    en: "Cannot load the tester list.",
  },

  // Messages
  "messages.title": { fr: "Messages de partenariat", en: "Partnership messages" },
  "messages.subtitle": {
    fr: "Conversations de partenariat de la Page (plateforme Instagram).",
    en: "Page partnership conversations (Instagram platform).",
  },
  "messages.unavailableTitle": {
    fr: "Disponible après validation de l'app",
    en: "Available after app validation",
  },
  "messages.loading": { fr: "Chargement des conversations…", en: "Loading conversations…" },
  "messages.empty": { fr: "Aucune conversation.", en: "No conversation." },
  "messages.open": { fr: "Voir les messages", en: "View messages" },
  "messages.conversation": { fr: "Conversation", en: "Conversation" },
  "messages.col.from": { fr: "De", en: "From" },
  "messages.col.date": { fr: "Date", en: "Date" },
  "messages.col.message": { fr: "Message", en: "Message" },
  "messages.noMessages": { fr: "Aucun message dans cette conversation.", en: "No message in this conversation." },
  "messages.error": { fr: "Erreur", en: "Error" },

  // Divers
  "common.testMode": { fr: "Mode test", en: "Test mode" },
  "common.loading": { fr: "Chargement…", en: "Loading…" },
  "common.close": { fr: "Fermer", en: "Close" },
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
