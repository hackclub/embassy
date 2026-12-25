import IntentLink from "@/app/components/IntentLink";
import { relativeTime } from "@/lib/date-utils";
import { prisma } from "@/lib/prisma";
import { tagPlainClass, tagSolidClass } from "./cardFinish";
import { outcomeFor } from "./noticeModel";
import ReviewCarousel, { type ReviewSlide } from "./ReviewCarousel";

const shownReviews = 8;

export function EmptyNotices({ label = "nothing here" }: { label?: string }) {
  return <p className="my-auto text-center text-sm">{label}</p>;
}

export default async function ReviewNotices({ userId }: { userId: string }) {
  const reviews = await prisma.submission
    .findMany({
      where: {
        userId,
        status: { in: ["ACCEPTED", "REJECTED"] },
        reviewReason: { not: null },
      },
      orderBy: [
        { reviewedAt: { sort: "desc", nulls: "last" } },
        { updatedAt: "desc" },
      ],
      take: shownReviews,
      select: {
        id: true,
        title: true,
        status: true,
        ariDecision: true,
        reviewReason: true,
        reviewedAt: true,
        updatedAt: true,
        creditsAwarded: true,
      },
    })
    .catch(() => []);

  if (reviews.length === 0) return <EmptyNotices />;

  const slides: ReviewSlide[] = reviews.map((review) => ({
    id: review.id,
    title: review.title,
    outcome:
      outcomeFor({
        submissionStatus: review.status,
        ariDecision: review.ariDecision,
      }) ?? "Reviewed",
    toneClass: review.status === "ACCEPTED" ? tagSolidClass : tagPlainClass,
    stamps: review.creditsAwarded,
    when: relativeTime(review.reviewedAt ?? review.updatedAt),
    note: review.reviewReason ?? "",
  }));

  return (
    <>
      <ReviewCarousel slides={slides} />
      <IntentLink
        href="/me/projects"
        className="mt-3 self-end text-xs font-medium underline-offset-4 hover:underline"
      >
        see all projects →
      </IntentLink>
    </>
  );
}
