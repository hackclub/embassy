'use client';

import { useActionState } from 'react';
import {
  deleteCommentAction,
  reportCommentAction,
  type CommentState
} from '@/app/actions/profileComments';
import { slickFocusClass } from '@/app/(site)/me/cardFinish';
import type { ProfileCommentView } from '@/lib/profile/comments';

const initialState: CommentState = {};
const linkClass = `min-h-9 text-xs text-govuk-text-muted underline-offset-4 hover:underline disabled:opacity-50 ${slickFocusClass}`;

export default function CommentItem({ comment }: { comment: ProfileCommentView }) {
  const [deleted, deleteAction, deleting] = useActionState(deleteCommentAction, initialState);
  const [reported, reportAction, reporting] = useActionState(reportCommentAction, initialState);

  return (
    <li className="py-2">
      <p className="text-sm">
        <strong className="break-all">{comment.author}</strong>{' '}
        <span className="text-govuk-text-muted">{comment.date}</span>
      </p>
      <p className="text-[0.9375rem] break-words">{comment.body}</p>
      <div className="flex flex-wrap items-center gap-x-4">
        {comment.canDelete ? (
          <form
            action={deleteAction}
            onSubmit={(event) => {
              if (!window.confirm('Delete this comment?')) event.preventDefault();
            }}
          >
            <input type="hidden" name="commentId" value={comment.id} />
            <button type="submit" disabled={deleting} className={linkClass}>
              Delete<span className="sr-only"> comment by {comment.author}</span>
            </button>
          </form>
        ) : null}
        {!comment.own && !reported.ok ? (
          <form action={reportAction}>
            <input type="hidden" name="commentId" value={comment.id} />
            <button type="submit" disabled={reporting} className={linkClass}>
              Report<span className="sr-only"> comment by {comment.author}</span>
            </button>
          </form>
        ) : null}
        <p aria-live="polite" className="text-xs empty:hidden">
          {deleted.error ?? reported.error ?? reported.ok}
        </p>
      </div>
    </li>
  );
}
