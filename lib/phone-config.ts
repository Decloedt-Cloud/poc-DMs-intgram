/**
 * Configuration des coordonnées et délais pour l'automatisation ADB.
 * Ces valeurs sont ajustables via les variables d'environnement.
 */
export const PHONE_CONFIG = {
  // Coordonnées (X, Y) du champ de saisie de texte Instagram (quand le clavier est ouvert)
  inputX: Number(process.env.PHONE_INPUT_X ?? 477),
  inputY: Number(process.env.PHONE_INPUT_Y ?? 1220),

  // Coordonnées (X, Y) du bouton "Envoyer" Instagram
  sendX: Number(process.env.PHONE_SEND_X ?? 964),
  sendY: Number(process.env.PHONE_SEND_Y ?? 1242),

  // Délais (ms)
  loadDelay: Number(process.env.PHONE_LOAD_DELAY ?? 5000), 
  typeDelay: Number(process.env.PHONE_TYPE_DELAY ?? 1500), 
  sendDelay: Number(process.env.PHONE_SEND_DELAY ?? 1500),
};
