'use client';

import { useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { createProjectAction } from '@/app/actions/me';

function NewProjectDraft({ onClose }: { onClose: () => void }) {
	const router = useRouter();
	const [title, setTitle] = useState('');
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const createKey = useRef<string>(null);

	async function create() {
		const trimmed = title.trim();
		if (trimmed.length < 2) {
			setError('Enter a name (at least 2 characters)');
			return;
		}
		setPending(true);
		setError(null);
		try {
			const formData = new FormData();
			formData.set('title', trimmed);
			// one key per card so a retry cannot create the project twice
			formData.set('createKey', (createKey.current ??= crypto.randomUUID()));
			const result = await createProjectAction(undefined, formData);
			if (result?.savedId) {
				router.replace(`/me/projects?created=${encodeURIComponent(result.savedId)}`, {
					scroll: false
				});
				return;
			}
			setError(result?.error ?? "Couldn't create project. Try again.");
		} catch {
			setError("Couldn't create project. Check your connection and try again.");
		}
		setPending(false);
	}

	return (
		<form
			className="boarding-pass boarding-pass--new"
			data-status="DRAFT"
			aria-label="New project"
			onSubmit={(event) => {
				event.preventDefault();
				if (!pending) void create();
			}}
		>
			<div className="boarding-main">
				<div className="boarding-content">
					<label htmlFor="new-project-title" className="sr-only">
						Project name
					</label>
					<input
						id="new-project-title"
						className="boarding-title boarding-title-input"
						value={title}
						maxLength={80}
						placeholder="Project name"
						autoFocus
						autoComplete="off"
						disabled={pending}
						aria-invalid={error ? true : undefined}
						aria-describedby="new-project-help"
						onChange={(event) => {
							setTitle(event.target.value);
							setError(null);
						}}
						onKeyDown={(event) => {
							if (event.key === 'Escape') onClose();
						}}
					/>
					{error ? (
						<p id="new-project-help" role="alert" className="boarding-new-error">
							{error}
						</p>
					) : (
						<p id="new-project-help" className="boarding-description">
							Name it now. You can add the details later.
						</p>
					)}
				</div>
				<div className="boarding-links">
					<button type="submit" disabled={pending}>
						{pending ? 'Creating…' : 'Create'}
					</button>
					<button type="button" onClick={onClose} disabled={pending}>
						Cancel
					</button>
				</div>
			</div>
			<div className="boarding-stub" aria-hidden="true">
				<div className="boarding-seam" />
				<div className="boarding-stub-paper">
					<span className="boarding-label">Embassy</span>
					<span className="boarding-stub-caption">Cut to submit</span>
					<span className="boarding-stub-arrow">↓</span>
				</div>
			</div>
		</form>
	);
}

export default function NewProjectCard() {
	const router = useRouter();
	const params = useSearchParams();
	if (!params.get('ship')) return null;

	const close = () => {
		const next = new URLSearchParams(params.toString());
		next.delete('ship');
		const query = next.toString();
		router.replace(`/me/projects${query ? `?${query}` : ''}`, { scroll: false });
	};

	return <NewProjectDraft onClose={close} />;
}
