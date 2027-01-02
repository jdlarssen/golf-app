/**
 * `?ny=1` on the buttons that start from a round («Revansje», «Som sist»). The page answers
 * with an address that has a new `?utkast=<id>`: the round gets a draft of its own, so a draft
 * from before is neither laid over it nor written over. «Fortsett» and a reload keep the id.
 */
export const NEW_DRAFT_PARAM = 'ny';
export const DRAFT_ID_PARAM = 'utkast';
