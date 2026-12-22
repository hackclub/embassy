'use client';

import { useRef } from 'react';
import { slickFocusClass } from '@/app/(site)/me/cardFinish';
import type { ProfileCommentView } from '@/lib/profile/comments';
import CommentForm from './CommentForm';
import CommentItem from './CommentItem';
import { buttonClass } from './surfaces';

export default function CommentsPanel({
  username,
  comments
}: {
  username: string;
  comments: ProfileCommentView[];
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" onClick={() => dialogRef.current?.showModal()} className={buttonClass}>
        Comments
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="commentsTitle"
        // a click on the backdrop lands on the dialog itself
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
        className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-full border-0 border-black/10 bg-white p-0 font-polysans text-govuk-black backdrop:bg-black/40 sm:w-96 sm:border-l dark:border-white/10 dark:bg-[#1a1a1d] dark:text-white"
      >
        <div className="flex h-full flex-col gap-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 id="commentsTitle" className="text-lg font-bold">
              Comments
            </h2>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="Close"
              className={`size-11 text-2xl leading-none ${slickFocusClass}`}
            >
              ×
            </button>
          </div>
          <CommentForm username={username} />
          {comments.length > 0 ? (
            <ul className="min-h-0 flex-1 divide-y divide-black/10 overflow-y-auto dark:divide-white/10">
              {comments.map((comment) => (
                <CommentItem key={comment.id} comment={comment} />
              ))}
            </ul>
          ) : null}
        </div>
      </dialog>
    </>
  );
}
