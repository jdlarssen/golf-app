// The message from a button that did not get its way: «Fikk ikke levert kortet. Prøv igjen.»
//
// Such a message stands right under its button. Low on a page that is behind the bottom
// menu, and the page did not move: you saw the top half of a red line (#3044). On a
// `SearchScrollView` the page now moves just far enough to show all of it, and the button
// right over it stays in sight. Anywhere else this is an ordinary text.
//
// The page moves only as the answer to a tap. A message that can also come by itself, when
// the screen opens or the app wakes, is `still` then: otherwise the buttons change places
// under the finger, or the page leaves what you were reading.
import { useRef } from 'react';
import { Text, type LayoutChangeEvent, type TextProps } from 'react-native';
import { useShowMessage } from './KeyboardInset';

type Props = TextProps & {
  /** The message came by itself and not after a tap: the page stands still. */
  still?: boolean;
};

export function NoticeText(props: Props) {
  // A new text is a new message, also when it takes the same room as the last one.
  return <ShownOnce key={String(props.children)} {...props} />;
}

function ShownOnce({ onLayout, still = false, ...props }: Props) {
  const show = useShowMessage();
  const shown = useRef(false);
  return (
    <Text
      {...props}
      onLayout={(event: LayoutChangeEvent) => {
        onLayout?.(event);
        // Once: after that the page is yours to move.
        if (still || shown.current) return;
        shown.current = true;
        show?.(event.currentTarget);
      }}
    />
  );
}
