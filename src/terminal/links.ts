/** Whether a link tapped in terminal output may open another app: web and mail only. */
export const isSafeLink = (url: string) => /^(https?:\/\/|mailto:)/i.test(url);
