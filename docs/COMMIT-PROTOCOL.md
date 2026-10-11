# Commit protocol

Several agents work in this repo at once, each on its own files. That only works
if each agent commits its own work and nobody commits anybody else's.

## The one rule that matters

**Never `git add -A`. Never `git add .`. Never `git add --all`.**

Stage explicit paths. Always. Every time.

This is not a style preference. Earlier in this run an agent ran `git add -A` and
swallowed three other agents' in-flight work plus a mutation probe into a
docs-only commit. Recovering it took a soft reset and a manual re-stage of
everything. The rule was in this file's own predecessor at the time, written by
me, and I broke it anyway.

## How to commit

1. Stage only your own files, by explicit path:

   ```
   git add lib/ari.ts lib/unified.ts docs/ARI-AND-PUSH.md
   ```

2. **Check what you staged before you commit.** This is the step that catches a
   bad `git add`:

   ```
   git diff --cached --name-only
   ```

   Every path in that output must be a file you were told to edit. If one is
   not, unstage it and find out how it got there.

3. Commit unsigned:

   ```
   git commit --no-gpg-sign -F -
   ```

4. Message must pass `bun scripts/check-commits.mjs`, which enforces
   Conventional Commits. So: `feat(scope):`, `fix(scope):`, `refactor(scope):`,
   `docs:`, `test(scope):`, `chore(scope):`, `build(scope):`, `ci(scope):`.
   Imperative mood, under about 72 characters for the subject line. The body
   explains why, not what.

## Never

- `git stash`. Another agent's edits are in the working tree too, and a stash
  sweeps up everything that is not yours. An earlier agent did exactly this and
  it took everyone else's work with it.
- `git checkout -- <path>`. If you break a file, fix it. Do not restore it from
  HEAD, because HEAD is not what was there a minute ago.
- `git reset --hard`.
- `git commit -a`.
- Amending, rebasing, or touching a commit that is not yours.
- Pushing. Nobody pushes.

## If you break another agent's file

Do not try to undo it by restoring from HEAD. Report it immediately, name the
file, and say what you believe the correct content is. Restoring from HEAD
destroys their in-flight work, which is exactly what happened once already.

## If you are not sure a file is yours

It is not. Ask, or leave it alone and report it. A collision costs an hour; a
wrong guess costs someone's work.
