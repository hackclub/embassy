"use client";

import type { SlideId } from "../palettes";
import BusiestDaySlide from "./BusiestDaySlide";
import CommunitySlide from "./CommunitySlide";
import HoursSlide from "./HoursSlide";
import IntroSlide from "./IntroSlide";
import JournalSlide from "./JournalSlide";
import MonthsSlide from "./MonthsSlide";
import PersonaSlide from "./PersonaSlide";
import ShipsSlide from "./ShipsSlide";
import StampsSlide from "./StampsSlide";
import StreakSlide from "./StreakSlide";
import SummarySlide from "./SummarySlide";
import type { SlideProps } from "./slideProps";

const slideComponents: Record<SlideId, (props: SlideProps) => React.ReactNode> = {
  intro: IntroSlide,
  hours: HoursSlide,
  busiestDay: BusiestDaySlide,
  months: MonthsSlide,
  streak: StreakSlide,
  ships: ShipsSlide,
  journal: JournalSlide,
  stamps: StampsSlide,
  community: CommunitySlide,
  persona: PersonaSlide,
  summary: SummarySlide
};

export default function SlideView({ id, ...props }: SlideProps & { id: SlideId }) {
  const Slide = slideComponents[id];
  return <Slide {...props} />;
}
