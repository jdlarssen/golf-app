// native/app/src/components/TermsGate.tsx
// #3019: porten for vilkårene, i samme form som `AiConsentGate` og montert
// mellom `ProfileGate` og den (App.tsx): vilkårene kommer etter «Fullfør
// profilen» og før spørsmålet om AI-tekster.
//
// **Slipper gjennom ved tvil.** Avgjørelsen bor i `data/termsGate.ts`: uten
// nett, når lesingen feiler og når den henger, rendres barna, og spørsmålet
// kommer neste gang appen starter med nett.
//
// **Et ja som ikke ble lagret, slipper ikke spilleren inn.** Skjermen står med
// linja, og knappene kan trykkes igjen.
//
// **«Nei, logg meg ut» logger ut som «Logg ut» i «Personvern og konto».** Står
// det slag som ikke er sendt, spør telefonen først. Blir sesjonen stående,
// sier linja det, og knappene kan trykkes igjen.
import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, View } from 'react-native';
import { TERMS_PATH } from '../../../../lib/legal/terms';
import { acceptTerms } from '../data/terms';
import { rememberTermsAccepted, termsStepFor } from '../data/termsGate';
import { logOut } from '../data/logout';
import { MODERATION_TEXT } from '../lib/moderationCopy';
import { PROFILE_TEXT, unsentStrokesWarning } from '../lib/profileCopy';
import { describeWebLinkFailure, openWeb } from '../lib/webLink';
import { TermsQuestion, type TermsQuestionBusy } from '../screens/TermsQuestion';
import { useTheme } from '../theme';

type GateState = { kind: 'checking' } | { kind: 'open' } | { kind: 'step' };

export function TermsGate({ userId, children }: { userId: string; children: ReactNode }) {
  const { colors, ui } = useTheme();
  const [state, setState] = useState<GateState>({ kind: 'checking' });
  const [busy, setBusy] = useState<TermsQuestionBusy>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const ask = await termsStepFor(userId);
      if (!cancelled) setState(ask ? { kind: 'step' } : { kind: 'open' });
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const fail = (line: string) => {
    setBusy(null);
    setError(line);
    // Skjermleseren skal høre det også, som i `AiConsentGate`.
    AccessibilityInfo.announceForAccessibility(line);
  };

  const onAccept = async () => {
    setBusy('accept');
    setError(null);
    const result = await acceptTerms(userId);
    if (!result.ok) {
      fail(MODERATION_TEXT.termsSaveFailed);
      return;
    }
    await rememberTermsAccepted(userId);
    setBusy(null);
    setState({ kind: 'open' });
  };

  // Ved suksess står «Logger ut …» til `SIGNED_OUT` bytter til innloggingen og
  // porten forsvinner, som «Logg ut» i «Personvern og konto».
  const leave = (keepUnsent: boolean) => {
    logOut(keepUnsent ? { keepUnsent: true } : undefined)
      .then((result) => {
        if (result.ok) return;
        if (result.reason === 'unsent') {
          askAboutUnsent(result.pending);
          return;
        }
        fail(PROFILE_TEXT.logoutOfflineNote);
      })
      .catch((err: unknown) => {
        console.error('[TermsGate] utlogging kastet', err);
        fail(PROFILE_TEXT.logoutFailedNote);
      });
  };

  // Samme spørsmål som «Logg ut»: slag som ikke er sendt, blir liggende på telefonen.
  const askAboutUnsent = (unsent: number) => {
    Alert.alert(
      PROFILE_TEXT.unsentStrokesTitle,
      unsentStrokesWarning(unsent),
      [
        { text: PROFILE_TEXT.unsentStrokesCancel, style: 'cancel', onPress: () => setBusy(null) },
        { text: PROFILE_TEXT.unsentStrokesConfirm, style: 'destructive', onPress: () => leave(true) },
      ],
      { cancelable: false },
    );
  };

  const onDecline = () => {
    setBusy('decline');
    setError(null);
    leave(false);
  };

  const onReadAll = () => {
    setError(null);
    void openWeb(TERMS_PATH).then((result) => {
      if (!result.ok) setError(describeWebLinkFailure(result.reason));
    });
  };

  if (state.kind === 'checking') {
    return (
      <View style={ui.centered}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (state.kind === 'step') {
    return (
      <TermsQuestion
        busy={busy}
        error={error}
        onAccept={() => void onAccept()}
        onDecline={onDecline}
        onReadAll={onReadAll}
      />
    );
  }
  return <>{children}</>;
}
