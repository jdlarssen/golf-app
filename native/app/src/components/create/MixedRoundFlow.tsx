// #3209: sidene i oppsettet av Byttelag, på steg 4 i «Nytt spill» etter spillerlista,
// og veien mellom dem. Veiviseren eier tilstanden, for pila, sveipet og Android-tilbake
// går gjennom sperra der (`mixedRoundBack`).
import type { MixedRoundPart } from '../../../../../lib/games/mixedRound';
import {
  changePart,
  draftForTemplate,
  newPart,
  putPart,
  type HoleMark,
  type HoleStretch,
  type MixedRoundDraft,
  type MixedRoundTemplate,
} from '../../../../../lib/games/mixedRoundDraft';
import { DiscardSheet } from '../cup/round/parts';
import { MixedRoundGamePicker } from './MixedRoundGamePicker';
import { MixedRoundHolesPage } from './MixedRoundHolesPage';
import { MixedRoundPartSheet } from './MixedRoundPartSheet';
import { MixedRoundStep } from './MixedRoundStep';
import { MixedRoundTemplates } from './MixedRoundTemplates';

/** Delen på arket. `saved` er delen den er åpnet fra, `null` for en ny. Oppsettet er urørt til «Lagre». */
interface PartEdit {
  part: MixedRoundPart;
  saved: MixedRoundPart | null;
}

export type MixedRoundPage =
  /** `chosen`: kortet som er valgt, men ikke tatt i bruk. `asking`: «Vil du forkaste endringene?» står oppe. */
  | { at: 'templates'; chosen?: MixedRoundTemplate; asking?: boolean }
  | { at: 'setup' }
  /** `edit`: åpnet fra raden «Hull» på arket, ellers fra «Legg til del». */
  | { at: 'holes'; mark: HoleMark | null; edit: PartEdit | null }
  /** `edit`: åpnet fra raden «Spill» på arket, ellers fra et tomt felt. */
  | { at: 'game'; stretch: HoleStretch; edit: PartEdit | null }
  /** `asking`: «Vil du forkaste endringene?» står oppe. */
  | { at: 'part'; edit: PartEdit; asking?: boolean };

/** Delene med feltene i samme rekkefølge, så to like er like som tekst. */
const partsKey = (parts: readonly MixedRoundPart[]) => JSON.stringify(parts.map((part) => changePart(part, {}, [])));

const isChanged = ({ part, saved }: PartEdit) => saved !== null && partsKey([part]) !== partsKey([saved]);

/** Er delene noe annet enn det kortet startet med? */
const hasOwnParts = (draft: MixedRoundDraft) =>
  partsKey(draft.parts) !== partsKey(draftForTemplate(draft.template, draft).parts);

/** Ett steg tilbake. `null` er spillerlista. */
export function mixedRoundBack(page: MixedRoundPage, template: MixedRoundTemplate): MixedRoundPage | null {
  switch (page.at) {
    case 'templates':
      return null;
    case 'setup':
      return { at: 'templates' };
    case 'holes':
      return page.edit ? { at: 'part', edit: page.edit } : { at: 'setup' };
    case 'game':
      if (page.edit) return { at: 'part', edit: page.edit };
      return template === 'own' ? { at: 'holes', mark: page.stretch, edit: null } : { at: 'setup' };
    case 'part': {
      const { part, saved } = page.edit;
      if (saved === null) return { at: 'game', stretch: { from: part.from, to: part.to }, edit: null };
      return isChanged(page.edit) ? { ...page, asking: true } : { at: 'setup' };
    }
  }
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
  /** `draft`: oppsettet som skrives i samme trykk, så enten går begge gjennom eller ingen. */
  onPage: (page: MixedRoundPage, draft?: MixedRoundDraft) => void;
  draft: MixedRoundDraft;
  onDraft: (draft: MixedRoundDraft) => void;
  /** Plassene 1–4. */
  names: readonly string[];
  onDone: () => void;
}) {
  const { scoring } = draft;
  switch (page.at) {
    case 'templates': {
      const { chosen = draft.template, asking } = page;
      const apply = () => onPage({ at: 'setup' }, draftForTemplate(chosen, draft));
      return (
        <>
          <MixedRoundTemplates
            chosen={chosen}
            onChoose={(template) => onPage({ at: 'templates', chosen: template })}
            onNext={() => {
              // Kortet som alt gjelder, beholder delene.
              if (chosen === draft.template) onPage({ at: 'setup' });
              else if (hasOwnParts(draft)) onPage({ at: 'templates', chosen, asking: true });
              else apply();
            }}
          />
          {asking ? <DiscardSheet onKeep={() => onPage({ at: 'templates', chosen })} onDiscard={apply} /> : null}
        </>
      );
    }
    case 'setup':
      return (
        <MixedRoundStep
          draft={draft}
          names={names}
          onParts={(parts) => onDraft({ ...draft, parts })}
          onPart={(part) => onPage({ at: 'part', edit: { part, saved: part } })}
          onEmpty={(stretch) =>
            onPage(
              draft.template === 'own' ? { at: 'holes', mark: null, edit: null } : { at: 'game', stretch, edit: null },
            )
          }
          onNext={onDone}
        />
      );
    case 'holes': {
      const { mark, edit } = page;
      return (
        <MixedRoundHolesPage
          mark={mark}
          onMark={(next) => onPage({ ...page, mark: next })}
          onNext={() => {
            if (!mark) return;
            const stretch = { from: mark.from, to: mark.to };
            // Parene står når bare hullene endres, så de andre delene trengs ikke til et forslag.
            if (edit) onPage({ at: 'part', edit: { ...edit, part: changePart(edit.part, stretch, []) } });
            else onPage({ at: 'game', stretch, edit: null });
          }}
        />
      );
    }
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
            onHoles={() => onPage({ at: 'holes', mark: { from: edit.part.from, to: edit.part.to }, edit })}
            onSave={() => {
              onPage({ at: 'setup' }, { ...draft, parts: putPart(draft.parts, edit.part) });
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
