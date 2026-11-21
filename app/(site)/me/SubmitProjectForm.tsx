'use client';

import AutoGrowTextarea from './AutoGrowTextarea';
import HardwareShipFields from './HardwareShipFields';
import ImageUpload from './ImageUpload';
import { SubmitError } from './SubmitError';
import type { ProjectCardData } from './ProjectCard';
import './submitForm.css';

export type ShipFields = {
	description: string;
	githubUrl: string;
	demoUrl: string;
	journalUrl: string;
	journalHours: string;
	aiDeclaration: string;
	note: string;
	thumbnails: string[];
};

export const emptyShipFields: ShipFields = {
	description: '',
	githubUrl: '',
	demoUrl: '',
	journalUrl: '',
	journalHours: '',
	aiDeclaration: '',
	note: '',
	thumbnails: []
};

export default function SubmitProjectForm({
	project,
	trackedHours,
	fields,
	onFieldsChange,
	pending,
	disabled,
	error,
	errorCode,
	onSubmit,
	onEditProject
}: {
	project: ProjectCardData;
	trackedHours: string;
	fields: ShipFields;
	onFieldsChange: (patch: Partial<ShipFields>) => void;
	pending: boolean;
	disabled: boolean;
	error: string | null;
	errorCode: string | null;
	onSubmit: () => Promise<void>;
	onEditProject: () => void;
}) {
	const isHardware = project.track === 'hardware';
	const isTeam = (project.members?.length ?? 0) > 1;
	const hackatimeMissing = project.hackatimeProjects.length === 0;
	const fieldId = (name: string) => `ship-${name}-${project.id}`;
	const hintId = (name: string) => `ship-${name}-hint-${project.id}`;

	return (
		<div className="submit-form">
			<dl className="submit-summary">
				<dt>Time tracked</dt>
				<dd>{trackedHours}</dd>
			</dl>

			{!project.description && (
				<div className="submit-field">
					<label htmlFor={fieldId('description')} className="submit-label">
						Description
					</label>
					<p id={hintId('description')} className="submit-hint">
						What your project does, in a sentence or two.
					</p>
					<AutoGrowTextarea
						id={fieldId('description')}
						rows={2}
						value={fields.description}
						onChange={(event) => onFieldsChange({ description: event.target.value })}
						aria-describedby={hintId('description')}
						className="submit-input"
					/>
				</div>
			)}

			{!project.githubUrl && (
				<div className="submit-field">
					<label htmlFor={fieldId('github')} className="submit-label">
						Code URL
					</label>
					<p id={hintId('github')} className="submit-hint">
						A public repository, like https://github.com/you/your-project
					</p>
					<input
						id={fieldId('github')}
						type="url"
						value={fields.githubUrl}
						onChange={(event) => onFieldsChange({ githubUrl: event.target.value })}
						aria-describedby={hintId('github')}
						className="submit-input"
					/>
				</div>
			)}

			{isHardware && (
				<HardwareShipFields
					projectId={project.id}
					askJournalUrl={!project.journalUrl}
					hoursRequired={hackatimeMissing}
					journalUrl={fields.journalUrl}
					onJournalUrlChange={(journalUrl) => onFieldsChange({ journalUrl })}
					journalHours={fields.journalHours}
					onJournalHoursChange={(journalHours) => onFieldsChange({ journalHours })}
				/>
			)}

			{!isHardware && !project.demoUrl && (
				<div className="submit-field">
					<label htmlFor={fieldId('demo')} className="submit-label">
						Demo URL
					</label>
					<p id={hintId('demo')} className="submit-hint">
						Where a reviewer can try it, like https://your-project.demo.dev
					</p>
					<input
						id={fieldId('demo')}
						type="url"
						value={fields.demoUrl}
						onChange={(event) => onFieldsChange({ demoUrl: event.target.value })}
						aria-describedby={hintId('demo')}
						className="submit-input"
					/>
				</div>
			)}

			{!project.thumbnailUrl && (
				<div className="submit-field">
					<ImageUpload
						prefix="thumbnails"
						label="Thumbnail"
						description="One image of your project. You need this to submit."
						max={1}
						value={fields.thumbnails}
						onChange={(thumbnails) => onFieldsChange({ thumbnails })}
						fieldClass="submit-input"
						labelClass="submit-label"
						descriptionClass="submit-hint"
					/>
				</div>
			)}

			{!project.aiDeclaration && (
				<div className="submit-field">
					<label htmlFor={fieldId('ai')} className="submit-label">
						AI declaration (optional)
					</label>
					<p id={hintId('ai')} className="submit-hint">
						If you used AI to help build this, say which tools and what for.
					</p>
					<AutoGrowTextarea
						id={fieldId('ai')}
						rows={2}
						value={fields.aiDeclaration}
						onChange={(event) => onFieldsChange({ aiDeclaration: event.target.value })}
						aria-describedby={hintId('ai')}
						className="submit-input"
					/>
				</div>
			)}

			{hackatimeMissing && (
				<div className="submit-inset">
					<p>
						{isHardware
							? 'Hardware can ship without Hackatime. Your reviewer sets your hours from your build. Link a project if you tracked time.'
							: 'No Hackatime project is linked, so your hours cannot be verified.'}
					</p>
					<button type="button" className="submit-link" onClick={onEditProject}>
						Link a Hackatime project
					</button>
				</div>
			)}

			<div className="submit-field">
				<label htmlFor={fieldId('note')} className="submit-label">
					Note to reviewer (optional)
				</label>
				<p id={hintId('note')} className="submit-hint">
					Anything your reviewer should know, like where to look or what to try.
				</p>
				<AutoGrowTextarea
					id={fieldId('note')}
					rows={3}
					value={fields.note}
					maxLength={2000}
					onChange={(event) => onFieldsChange({ note: event.target.value })}
					aria-describedby={hintId('note')}
					className="submit-input"
				/>
			</div>

			{isTeam && (
				<div className="submit-inset">
					<p>
						This submits the whole team. Every teammate is reviewed together, and each is paid
						for their own hours.
					</p>
				</div>
			)}

			{error ? (
				<div className="submit-error">
					<SubmitError
						error={error}
						code={errorCode ?? undefined}
						onFixHackatime={onEditProject}
						onEditProject={onEditProject}
					/>
				</div>
			) : null}

			<form action={onSubmit}>
				<button type="submit" className="submit-button" disabled={pending || disabled}>
					{pending ? 'Submitting…' : 'Submit for review'}
				</button>
			</form>
		</div>
	);
}
