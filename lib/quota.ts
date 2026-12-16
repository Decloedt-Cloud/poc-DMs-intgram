/** Limite : 2 messages par créateur sur 30 jours (sans réponse, non vérifiable ici). */
export const MAX_MESSAGES_PER_CREATOR = 2;
export const QUOTA_WINDOW_DAYS = 30;

export function quotaWindowStart(now: Date): string {
  return new Date(now.getTime() - QUOTA_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

export function isQuotaReached(recentCount: number): boolean {
  return recentCount >= MAX_MESSAGES_PER_CREATOR;
}

export const QUOTA_MESSAGE = `Limite atteinte : ${MAX_MESSAGES_PER_CREATOR} messages maximum par créateur sur ${QUOTA_WINDOW_DAYS} jours.`;
