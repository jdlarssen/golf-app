// #3199: raden for et sluttspill på Hjem. Setningene velges i `lib/knockout/homeRow.ts`,
// som nettet også bruker.
import { knockoutHomeRow as homeRow } from '../../../../lib/knockout/homeRow';
import type { MyKnockout } from '../../../../lib/knockout/wire';
import { BOARD_COMMON_TEXT } from './boardCopy';
import { knockoutWhen } from './knockoutCopy';
import { miniCupT } from './miniCupCopy';

export const knockoutHomeRow = (knockout: MyKnockout) =>
  homeRow(knockout, { t: miniCupT, when: knockoutWhen, unknownPlayer: BOARD_COMMON_TEXT.unknownPlayer });
