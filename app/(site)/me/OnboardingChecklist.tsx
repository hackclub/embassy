import Link from 'next/link';
import { dismissOnboardingAction } from '@/app/actions/onboarding';
import { loadOnboarding } from '@/lib/onboardingFacts';
import type { OnboardingStep } from '@/lib/onboarding';
import { MetalFinish, cardClass, guidesMetal } from './cardFinish';

const actionClass =
	'shrink-0 rounded-xl bg-govuk-black px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-85 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue dark:bg-[#ecebe8] dark:text-[#0b0c0c]';

export default async function OnboardingChecklist({ userId }: { userId: string }) {
	const onboarding = await loadOnboarding(userId);
	if (!onboarding?.visible) return null;
	const { steps, doneCount, nextStep } = onboarding.progress;

	return (
		<section aria-labelledby="onboardingHeading" className={`${cardClass} mt-6`}>
			<MetalFinish layers={guidesMetal} />
			<div className="flex flex-wrap items-baseline justify-between gap-2">
				<h2 id="onboardingHeading" className="font-pixel-hackers text-xl leading-tight">
					First steps
				</h2>
				<p className="text-sm tabular-nums">
					{doneCount} of {steps.length} done
				</p>
			</div>
			<ol className="mt-3 grid gap-2">
				{steps.map((step) => (
					<ChecklistRow key={step.key} step={step} isNext={step.key === nextStep?.key} />
				))}
			</ol>
			<form action={dismissOnboardingAction} className="mt-3 text-right">
				<button
					type="submit"
					className="text-sm underline underline-offset-2 hover:opacity-70 focus-visible:outline-3 focus-visible:outline-govuk-blue"
				>
					hide this list
				</button>
			</form>
		</section>
	);
}

function ChecklistRow({ step, isNext }: { step: OnboardingStep; isNext: boolean }) {
	return (
		<li
			className={`flex flex-wrap items-center gap-3 rounded-xl p-3 ${isNext ? 'bg-white/70 dark:bg-black/30' : ''}`}
		>
			<span
				aria-hidden="true"
				className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border border-current text-xs ${step.done ? 'bg-govuk-black text-white dark:bg-[#ecebe8] dark:text-[#0b0c0c]' : ''}`}
			>
				{step.done ? '✓' : ''}
			</span>
			<div className="min-w-0 flex-1 basis-48">
				<p className={`font-medium ${step.done ? 'line-through opacity-60' : ''}`}>
					{step.title}
					<span className="sr-only">{step.done ? ' (done)' : ' (to do)'}</span>
				</p>
				{!step.done && <p className="text-sm opacity-80">{step.description}</p>}
			</div>
			{isNext && <StepAction step={step} />}
		</li>
	);
}

function StepAction({ step }: { step: OnboardingStep }) {
	if (step.external) {
		return (
			<a href={step.href} target="_blank" rel="noreferrer" className={actionClass}>
				{step.actionLabel}
			</a>
		);
	}
	// api routes like the hackatime oauth start need a full navigation, not a client one
	if (step.href.startsWith('/api/')) {
		return (
			<a href={step.href} className={actionClass}>
				{step.actionLabel}
			</a>
		);
	}
	return (
		<Link href={step.href} className={actionClass}>
			{step.actionLabel}
		</Link>
	);
}
