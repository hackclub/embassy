import Link from "next/link";
import { relativeTime } from "@/lib/date-utils";
import { prisma } from "@/lib/prisma";
import { outcomeFor } from "./noticeModel";
import ReviewCarousel, { type ReviewSlide } from "./ReviewCarousel";

const shownReviews = 8;

const toneClass = {
  approved:
    "bg-govuk-green/15 text-govuk-green dark:bg-govuk-green/30 dark:text-[#8fe0b0]",
  changes:
    "bg-govuk-blue/15 text-govuk-blue dark:bg-govuk-blue/30 dark:text-[#9cc2ff]",
  rejected:
    "bg-govuk-red/15 text-govuk-red dark:bg-govuk-red/30 dark:text-[#ff9c9c]",
} as const;

function toneFor(
  status: string,
  decision: string | null,
): keyof typeof toneClass {
  if (status === "ACCEPTED") return "approved";
  return decision === "changes" ? "changes" : "rejected";
}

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
    toneClass: toneClass[toneFor(review.status, review.ariDecision)],
    stamps: review.creditsAwarded,
    when: relativeTime(review.reviewedAt ?? review.updatedAt),
    note: review.reviewReason ?? "",
  }));

  return (
    <>
      <ReviewCarousel slides={slides} />
      <Link
        href="/me/projects"
        className="mt-3 self-end text-xs font-medium underline-offset-4 hover:underline"
      >
        see all projects →
      </Link>
    </>
  );
}
