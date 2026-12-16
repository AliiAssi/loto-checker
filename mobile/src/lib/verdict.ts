import type { IconName } from '@/components/Icon';
import { colors } from '@/constants/theme';
import type { TicketSummaryDto } from './api';

type Verdict = TicketSummaryDto['headline']['verdict'];

/** How each answer looks: its icon, the circle in lists, and the banner background. */
export const VERDICT_LOOK: Record<Verdict, { icon: IconName; dot: string; banner: string }> = {
  won: { icon: 'star', dot: colors.win, banner: colors.win },
  won_unconfirmed: { icon: 'star', dot: colors.winPale, banner: colors.winPale },
  unconfirmed: { icon: 'clock', dot: colors.tint, banner: colors.tint },
  waiting: { icon: 'clock', dot: colors.tint, banner: colors.tint },
  not_won: { icon: 'minus', dot: colors.page, banner: colors.paper },
  needs_confirm: { icon: 'alert', dot: colors.uncertain, banner: colors.uncertain },
};
