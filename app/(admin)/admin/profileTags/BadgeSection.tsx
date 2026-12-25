import BadgeMark from '@/app/components/badges/BadgeMark';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { prisma } from '@/lib/prisma';
import {
  awardBadgeIds,
  awardBadgeNames,
  awardBadgeRules,
  badgePoints,
  countedStreakDays,
  sortAwardBadges,
  type AwardBadgeId
} from '@/lib/profile/awardBadges';
import { badgePictures } from '@/lib/profile/badgePictures';
import { searchMakers } from '@/lib/profile/makerSearch';
import { GiveBadgeForm, TakeBadgeButton } from './BadgeControls';
import PictureForm from './PictureForm';

function ruleText(id: AwardBadgeId): string {
  if (id === 'claude') return 'an approved AI project';
  const { points, standouts } = awardBadgeRules[id];
  if (points === 0) return 'first approved project';
  return standouts > 0 ? `${points} points and a standout project` : `${points} points`;
}

export default async function BadgeSection({ query }: { query: string }) {
  const [makers, looks, awards] = await Promise.all([
    searchMakers(query),
    badgePictures(awardBadgeIds),
    prisma.profileBadgeAward.findMany({
      orderBy: { awardedAt: 'desc' },
      select: { badge: true, user: { select: { makerProfile: { select: { username: true } } } } }
    })
  ]);
  const badges = awardBadgeIds.map((id) => ({
    id,
    ...(looks.get(id) ?? { pictureUrl: null, credit: null })
  }));
  return (
    <div className="grid items-start gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Give a badge</CardTitle>
          <CardDescription>
            Makers get badges by themselves from their approved work. Give one by hand only as an
            extra.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form method="get" className="flex gap-2">
            <Input
              name="maker"
              defaultValue={query}
              aria-label="Username or Slack name"
              placeholder="username or Slack name, commas for several"
            />
            <Button type="submit" variant="outline">
              Search
            </Button>
          </form>
          {query && makers.length === 0 ? (
            <p className="text-muted-foreground text-sm">No maker found.</p>
          ) : null}
          {makers.length > 0 ? <GiveBadgeForm makers={makers} badges={badges} /> : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Badges</CardTitle>
          <CardDescription>
            Points: {badgePoints.hour} for each approved hour, {badgePoints.project} for each
            approved project, {badgePoints.standout} for each standout project and{' '}
            {badgePoints.streakDay} for each day of their best streak, up to {countedStreakDays}.
            Names listed here were given the badge by hand.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {sortAwardBadges([...awardBadgeIds]).map((id) => {
              const look = badges.find((badge) => badge.id === id)!;
              return (
                <li key={look.id} className="space-y-2 py-3">
                  <div className="flex items-center gap-3">
                    <BadgeMark badge={look} />
                    <span className="text-sm">
                      {awardBadgeNames[look.id]}: {ruleText(look.id)}
                    </span>
                  </div>
                    <ul className="flex flex-wrap gap-2">
                      {awards.map(({ badge, user }) =>
                        badge === look.id && user.makerProfile ? (
                          <li key={user.makerProfile.username}>
                            <TakeBadgeButton badge={look.id} username={user.makerProfile.username} />
                          </li>
                        ) : null
                      )}
                    </ul>
                  <details>
                    <summary className="text-muted-foreground cursor-pointer text-sm">Picture</summary>
                    <div className="pt-2">
                      <PictureForm badge={look} />
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
