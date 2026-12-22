'use client';

import { useActionState } from 'react';
import {
  removeBadgePictureAction,
  saveBadgePictureAction
} from '@/app/actions/profileBadgePictures';
import type { BadgeLook } from '@/app/components/badges/BadgeMark';
import FormAlerts from '@/components/console/form-alerts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export default function PictureForm({ badge }: { badge: BadgeLook }) {
  const [saved, save, saving] = useActionState(saveBadgePictureAction, undefined);
  const [removed, remove, removing] = useActionState(removeBadgePictureAction, undefined);
  return (
    <div className="space-y-2">
      <form action={save} className="flex flex-wrap gap-2">
        <input type="hidden" name="badge" value={badge.id} />
        <Input
          type="file"
          name="picture"
          accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
          aria-label="Picture"
          className="max-w-60"
        />
        <Input
          name="credit"
          defaultValue={badge.credit ?? ''}
          maxLength={40}
          aria-label="Made by"
          placeholder="made by (optional)"
          className="max-w-48"
        />
        <Button type="submit" variant="outline" disabled={saving}>
          Save picture
        </Button>
      </form>
      {badge.pictureUrl ? (
        <form action={remove}>
          <input type="hidden" name="badge" value={badge.id} />
          <Button type="submit" size="sm" variant="secondary" disabled={removing}>
            Remove picture
          </Button>
        </form>
      ) : null}
      <FormAlerts error={saved?.error ?? removed?.error} ok={saved?.ok ?? removed?.ok} />
    </div>
  );
}
