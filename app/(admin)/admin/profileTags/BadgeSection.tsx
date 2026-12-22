import BadgeMark from '@/app/components/badges/BadgeMark';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { prisma } from '@/lib/prisma';
import { awardBadgeIds } from '@/lib/profile/awardBadges';
import { badgePictures } from '@/lib/profile/badgePictures';
import { searchMakers } from '@/lib/profile/makerSearch';
import { GiveBadgeForm, TakeBadgeButton } from './BadgeControls';
import PictureForm from './PictureForm';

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
          <CardTitle>Who has them</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {[...badges].reverse().map((look) => (
              <li key={look.id} className="space-y-2 py-3">
                <div className="flex">
                  <BadgeMark badge={look} />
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
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
