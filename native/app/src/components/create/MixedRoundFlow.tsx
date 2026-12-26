// #3209: sidene i oppsettet av Byttelag, på steg 4 i «Nytt spill» etter spillerlista,
// og veien mellom dem. Veiviseren eier tilstanden, for pila, sveipet og Android-tilbake
// går gjennom sperra der (`mixedRoundBack`).
import { useCallback, useRef } from 'react';
import type { MixedRoundPart } from '../../../../../lib/games/mixedRound';
import {
  changePart,
  draftForTemplate,
  newPart,
  putPart,
  type HoleStretch,
  type MixedRoundDraft,
} from '../../../../../lib/games/mixedRoundDraft';
import { DiscardSheet } from '../cup/round/parts';
import { MixedRoundGamePicker } from './MixedRoundGamePicker';
import { MixedRoundPartSheet } from './MixedRoundPartSheet';
import { MixedRoundStep } from './MixedRoundStep';
import { MixedRoundTemplates } from './MixedRoundTemplates';

/** Delen på arket. `saved` er delen den er åpnet fra, `null` for en ny. Oppsettet er urørt til «Lagre». */
interface PartEdit {
  part: MixedRoundPart;
  saved: MixedRoundPart | null;
}

export type MixedRoundPage =
  | { at: 'templates' }
  | { at: 'setup' }
  /** `edit`: åpnet fra raden «Spill» på arket, ellers fra et tomt felt. */
  | { at: 'game'; stretch: HoleStretch; edit: PartEdit | null }
  /** `asking`: «Vil du forkaste endringene?» står oppe. */
  | { at: 'part'; edit: PartEdit; asking?: boolean };

const isChanged = ({ part, saved }: PartEdit) =>
  saved !== null && JSON.stringify(changePart(part, {}, [])) !== JSON.stringify(changePart(saved, {}, []));

/** Ett steg tilbake. `null` er spillerlista. */
export function mixedRoundBack(page: MixedRoundPage): MixedRoundPage | null {
  switch (page.at) {
    case 'templates':
      return null;
    case 'setup':
      return { at: 'templates' };
    case 'game':
      return page.edit ? { at: 'part', edit: page.edit } : { at: 'setup' };
    case 'part': {
      const { part, saved } = page.edit;
      if (saved === null) return { at: 'game', stretch: { from: part.from, to: part.to }, edit: null };
      return isChanged(page.edit) ? { ...page, asking: true } : { at: 'setup' };
    }
  }
}

const DOUBLE_TAP_MS = 300;

/**
 * Svarer nei når siden nettopp ble byttet. «Neste» og «Lagre» står på samme sted, så
 * det andre trykket i et dobbelttrykk ville ellers hoppet over en side.
 */
export function usePageLock(): () => boolean {
  const openedAt = useRef(0);
  return useCallback(() => {
    const now = Date.now();
    if (now - openedAt.current < DOUBLE_TAP_MS) return false;
    openedAt.current = now;
    return true;
  }, []);
}

export function MixedRoundFlow({
  page,
  onPage,
  draft,
  onDraft,
  names,
  onDone,
}: {
  page: MixedRoundPage;
  onPage: (page: MixedRoundPage) => void;
  draft: MixedRoundDraft;
  onDraft: (draft: MixedRoundDraft) => void;
  /** Plassene 1–4. */
  names: readonly string[];
  onDone: () => void;
}) {
  const { scoring } = draft;
  switch (page.at) {
    case 'templates':
      return (
        <MixedRoundTemplates
          chosen={draft.template}
          // Det samme kortet en gang til beholder endringene.
          onChoose={(template) => template !== draft.template && onDraft(draftForTemplate(template, draft))}
          onNext={() => onPage({ at: 'setup' })}
        />
      );
    case 'setup':
      return (
        <MixedRoundStep
          draft={draft}
          names={names}
          onParts={(parts) => onDraft({ ...draft, parts })}
          onPart={(part) => onPage({ at: 'part', edit: { part, saved: part } })}
          onEmpty={(stretch) => onPage({ at: 'game', stretch, edit: null })}
          onNext={onDone}
        />
      );
    case 'game': {
      const { stretch, edit } = page;
      return (
        <MixedRoundGamePicker
          stretch={stretch}
          scoring={scoring}
          onPick={(game) => {
            const others = draft.parts.filter((part) => part !== edit?.saved);
            const part = edit ? changePart(edit.part, { game }, others) : newPart(game, stretch, others);
            onPage({ at: 'part', edit: { part, saved: edit?.saved ?? null } });
          }}
        />
      );
    }
    case 'part': {
      const { edit, asking } = page;
      const others = draft.parts.filter((part) => part !== edit.saved);
      return (
        <>
          <MixedRoundPartSheet
            part={edit.part}
            names={names}
            scoring={scoring}
            onChange={(change) => onPage({ at: 'part', edit: { ...edit, part: changePart(edit.part, change, others) } })}
            onGame={() => onPage({ at: 'game', stretch: edit.part, edit })}
            onSave={() => {
              onDraft({ ...draft, parts: putPart(draft.parts, edit.part) });
              onPage({ at: 'setup' });
            }}
          />
          {asking ? (
            <DiscardSheet onKeep={() => onPage({ at: 'part', edit })} onDiscard={() => onPage({ at: 'setup' })} />
          ) : null}
        </>
      );
    }
  }
}
