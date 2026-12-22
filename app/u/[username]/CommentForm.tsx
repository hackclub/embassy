'use client';

import { startTransition, useActionState, useState } from 'react';
import { postCommentAction, type CommentState } from '@/app/actions/profileComments';
import { slickFocusClass } from '@/app/(site)/me/cardFinish';
import { commentMaxLength } from '@/lib/profile/commentLimits';
import { buttonClass } from './surfaces';

export default function CommentForm({ username }: { username: string }) {
  const [body, setBody] = useState('');
  const [state, formAction, pending] = useActionState(
    async (previous: CommentState, data: FormData) => {
      const next = await postCommentAction(previous, data);
      // a refused comment stays in the box to be fixed
      if (next.ok) setBody('');
      return next;
    },
    {}
  );

  return (
    <form
      // a form action would reset the box even when the comment is refused
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="flex flex-col gap-2"
    >
      <input type="hidden" name="username" value={username} />
      <textarea
        name="body"
        aria-label="Comment"
        rows={3}
        required
        maxLength={commentMaxLength}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        placeholder="Say something kind"
        className={`w-full resize-none rounded-lg border border-black/15 bg-transparent px-3 py-2 text-[0.9375rem] dark:border-white/15 ${slickFocusClass}`}
      />
      <div className="flex items-center justify-between gap-3">
        <p aria-live="polite" className="text-sm text-[#a12622] dark:text-red-400">
          {state.error}
        </p>
        <button type="submit" disabled={pending || !body.trim()} className={`ml-auto ${buttonClass}`}>
          Post
        </button>
      </div>
    </form>
  );
}
