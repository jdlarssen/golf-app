// Det skrevne tallet i avstanden (Nærmest pinnen) til det er lagret eller forkastet.
//
// Tallet hører til vinneren det ble skrevet på. Bytter vinneren, av deg eller en
// flightkamerat, er det glemt, også om den første velges igjen.
//
// `take` gir tallet og tømmer det. RN sier at redigeringen er slutt ETTER trykket som
// avsluttet den, så den som kommer sist, får `null` og har ingenting å lagre. Tallet
// leses fra en ref: et trykk kan komme før det siste tegnet er tegnet på skjermen.
import { useCallback, useEffect, useRef, useState } from 'react';

type Typed = { text: string; winnerUserId: string | null };

export function useTypedDistance(winnerUserId: string | null) {
  const latest = useRef<Typed | null>(null);
  const [typed, setTyped] = useState<Typed | null>(null);
  if (typed !== null && typed.winnerUserId !== winnerUserId) setTyped(null);
  useEffect(() => {
    if (latest.current?.winnerUserId !== winnerUserId) latest.current = null;
  }, [winnerUserId]);

  const type = useCallback(
    (text: string) => {
      latest.current = { text, winnerUserId };
      setTyped(latest.current);
    },
    [winnerUserId],
  );
  const take = useCallback((): string | null => {
    const last = latest.current;
    latest.current = null;
    setTyped(null);
    return last?.winnerUserId === winnerUserId ? last.text : null;
  }, [winnerUserId]);

  return { text: typed?.text ?? null, type, take };
}
