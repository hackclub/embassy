import { startTransition, useEffect, useRef, type ComponentProps } from 'react';

// react resets a form after its action even when the action returns an error, so submit by hand.
// pass the state of a create form as clearOn to empty it once something was saved
export function useKeptForm(dispatch: (data: FormData) => void, clearOn?: { ok?: unknown; saved?: boolean }) {
	const ref = useRef<HTMLFormElement>(null);
	useEffect(() => {
		if (clearOn?.ok || clearOn?.saved) ref.current?.reset();
	}, [clearOn]);

	const onSubmit: NonNullable<ComponentProps<'form'>['onSubmit']> = (event) => {
		event.preventDefault();
		const { submitter } = event.nativeEvent as unknown as { submitter: HTMLElement | null };
		const data = new FormData(event.currentTarget, submitter);
		startTransition(() => dispatch(data));
	};

	// action stays for a submit that happens before hydration
	return { ref, action: dispatch, onSubmit };
}
