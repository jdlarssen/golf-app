// #3074: the caps for an e-mail to «Kontakt oss».
//
// The three length caps are CHECK constraints on contact_messages
// (supabase/migrations/0262_contact_messages.sql); limits.test.ts reads that
// file so the two homes never drift apart (AGENTS.md trap 4). The route cuts
// the text to fit before the insert, so the CHECK never fires on a real e-mail.

/** contact_messages.subject */
export const CONTACT_SUBJECT_MAX = 300;
/** contact_messages.body_text */
export const CONTACT_BODY_MAX = 20_000;
/** contact_messages.reply_text: what an admin can send back. */
export const CONTACT_REPLY_MAX = 5_000;

/** Rows stored per 24 hours. Past this, an e-mail is not stored at all. */
export const CONTACT_MESSAGES_PER_DAY = 50;
/** Alerts (a GitHub issue or the admin mail) per 24 hours. */
export const CONTACT_ALERTS_PER_DAY = 5;
