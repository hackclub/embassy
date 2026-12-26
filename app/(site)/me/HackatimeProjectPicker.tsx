'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { searchHackatimeProjects } from './hackatimeProjectSearch';

const maxProjects = 10;
const fetchTimeoutMs = 15_000;

type LinkStatus = 'loading' | 'notLinked' | 'unreadable' | 'linked';

export default function HackatimeProjectPicker({
	modern,
	optional,
	projectTitle,
	selected,
	locked = [],
	onChange,
	onLink,
	labelClass,
	inputClass,
	hintClass
}: {
	modern: boolean;
	optional: boolean;
	projectTitle: string;
	selected: string[];
	locked?: string[];
	onChange: (names: string[]) => void;
	onLink: () => void;
	labelClass: string;
	inputClass: string;
	hintClass: string;
}) {
	const pickerId = useId();
	const pickerRef = useRef<HTMLDivElement>(null);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState('');
	const [projects, setProjects] = useState<string[]>([]);
	const [status, setStatus] = useState<LinkStatus>('loading');
	const [attempt, setAttempt] = useState(0);

	useEffect(() => {
		let cancelled = false;
		fetch('/api/hackatime/projects', { signal: AbortSignal.timeout(fetchTimeoutMs) })
			.then((response) => {
				if (!response.ok) throw new Error('projects request failed');
				return response.json();
			})
			.then(
				(data: {
					projects?: string[];
					linked?: boolean;
					unreadable?: boolean;
					expired?: boolean;
				}) => {
					if (cancelled) return;
					if (data.linked === false || data.expired) {
						setStatus('notLinked');
						return;
					}
					if (data.unreadable) {
						setStatus('unreadable');
						return;
					}
					setProjects(data.projects ?? []);
					setStatus('linked');
				}
			)
			.catch(() => {
				if (!cancelled) setStatus('unreadable');
			});
		return () => {
			cancelled = true;
		};
	}, [attempt]);

	function retry() {
		setStatus('loading');
		setAttempt((count) => count + 1);
	}

	function closePicker() {
		setOpen(false);
		setQuery('');
	}

	useEffect(() => {
		if (!open) return;
		searchRef.current?.focus();
		const onPointerDown = (event: PointerEvent) => {
			if (!pickerRef.current?.contains(event.target as Node)) closePicker();
		};
		document.addEventListener('pointerdown', onPointerDown);
		return () => document.removeEventListener('pointerdown', onPointerDown);
	}, [open]);

	const options =
		status === 'linked' ? [...new Set([...selected, ...projects].filter(Boolean))] : [];
	const ready = options.length > 0;
	const atLimit = selected.length >= maxProjects;
	const linkClass = modern
		? 'gl-btn-primary self-start no-underline'
		: 'font-inconsolata text-sm font-bold tracking-wide text-govuk-blue uppercase underline decoration-2 underline-offset-4 hover:text-govuk-blue-hover';
	const results = open ? searchHackatimeProjects(options, query, projectTitle) : [];

	return (
		<div className={modern ? 'gl-field' : undefined}>
			<span className={labelClass} id={`${pickerId}-label`}>
				Hackatime projects
				{optional && <span className="font-normal opacity-60"> (optional for hardware)</span>}
			</span>
			<p role="status" className="sr-only">
				{status === 'linked' && projects.length > 0
					? `${projects.length} Hackatime projects loaded`
					: ''}
			</p>
			<input type="hidden" name="hackatimeProjectsReady" value={ready ? '1' : '0'} />
			{status === 'loading' ? (
				<p className={modern ? 'gl-empty' : inputClass} role="status" aria-busy="true">
					Loading hackatime projects...
				</p>
			) : ready ? (
				<>
					{options
						.filter((name) => selected.includes(name))
						.sort((left, right) => left.localeCompare(right))
						.map((name) => (
							<input key={name} type="hidden" name="hackatimeProject" value={name} />
						))}
					<div
						ref={pickerRef}
						className="relative"
						data-picker-open={open || undefined}
						onKeyDown={(event) => {
							if (event.key !== 'Escape' || !open) return;
							event.preventDefault();
							event.stopPropagation();
							closePicker();
							triggerRef.current?.focus();
						}}
					>
						<button
							ref={triggerRef}
							type="button"
							aria-expanded={open}
							aria-controls={pickerId}
							aria-labelledby={`${pickerId}-label`}
							onClick={() => (open ? closePicker() : setOpen(true))}
							className={`${inputClass} flex w-full items-center justify-between gap-2 text-left`}
						>
							<span className="min-w-0 flex-1 truncate">
								{selected.length ? selected.join(', ') : 'Select Hackatime projects...'}
							</span>
							<span aria-hidden="true">{open ? '▴' : '▾'}</span>
						</button>
						<div
							id={pickerId}
							hidden={!open}
							className="absolute inset-x-0 top-full z-10 mt-1 border border-govuk-border bg-govuk-white p-2 text-govuk-black shadow-md"
						>
							{open && (
								<>
									<input
										ref={searchRef}
										type="search"
										aria-label="Search Hackatime projects"
										placeholder="Search projects..."
										autoComplete="off"
										value={query}
										onChange={(event) => setQuery(event.target.value)}
										onKeyDown={(event) => {
											if (event.key === 'Enter') event.preventDefault();
										}}
										className={`${inputClass} placeholder:text-govuk-grey-4!`}
									/>
									{results.length ? (
										<ul className="mt-2 flex max-h-40 flex-col gap-1 overflow-y-auto">
											{results.map((name) => {
												const checked = selected.includes(name);
												return (
													<li key={name}>
														<label className="flex items-center gap-2 font-inconsolata text-sm">
															<input
																type="checkbox"
																checked={checked}
																disabled={checked ? locked.includes(name) : atLimit}
																onChange={(event) => {
																	const next = event.target.checked
																		? [...selected, name]
																		: selected.filter((entry) => entry !== name);
																	onChange(next);
																}}
															/>
															<span className="wrap-anywhere">
																{name}
																{locked.includes(name) && (
																	<span className="opacity-60"> (already shipped)</span>
																)}
															</span>
														</label>
													</li>
												);
											})}
										</ul>
									) : (
										<p className="mt-2 text-sm" role="status">No matching projects.</p>
									)}
								</>
							)}
						</div>
					</div>
					{atLimit && <p className={hintClass}>{maxProjects} selected, which is the maximum.</p>}
				</>
			) : status === 'notLinked' ? (
				<div className="flex flex-col items-start gap-2">
					<a href="/api/hackatime/authorize" onClick={onLink} className={linkClass}>
						Link Hackatime
					</a>
				</div>
			) : (
				<div className="flex flex-col items-start gap-2" role="status">
					<p className={hintClass}>
						{status === 'unreadable'
							? "Couldn't reach Hackatime right now. Your account is still linked."
							: 'Your Hackatime account is linked but has no projects yet. Track some time in your editor, then check again.'}
					</p>
					<button type="button" onClick={retry} className={linkClass}>
						{status === 'unreadable' ? 'Try again' : 'Check again'}
					</button>
					{status === 'linked' && selected.length > 0 && (
						<p className={hintClass}>Your selected projects are not on this Hackatime account.</p>
					)}
				</div>
			)}
		</div>
	);
}
