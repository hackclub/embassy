import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { prisma } from '@/lib/prisma';
import { BlockEmojiForm, UnblockEmojiButton } from './EmojiBlockForms';

export default async function EmojiBlocklist() {
  const blocked = await prisma.profileEmojiBlock.findMany({
    orderBy: { createdAt: 'desc' },
    select: { name: true }
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Blocked emoji</CardTitle>
        <CardDescription>A blocked emoji disappears from every profile at once.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <BlockEmojiForm />
        <ul className="flex flex-wrap gap-2">
          {blocked.map(({ name }) => (
            <li key={name}>
              <UnblockEmojiButton name={name} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
