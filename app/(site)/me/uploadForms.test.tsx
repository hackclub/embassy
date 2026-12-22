import { beforeEach, describe, expect, it, mock } from 'bun:test';
import * as React from 'react';

type Node = React.ReactElement<Record<string, unknown> & { children?: React.ReactNode }>;

let effects: (() => void)[];
let refs: { current: unknown }[];
let refIndex: number;
const setState = mock<(value: unknown) => void>(() => undefined);

mock.module('react', () => ({
	...React,
	useId: () => 'id',
	useState: (value: unknown) => [value, setState],
	useRef: (value: unknown) => (refs[refIndex++] ??= { current: value }),
	useEffect: (effect: () => void) => effects.push(effect)
}));

const save = mock<() => Promise<{ error?: string }>>(async () => ({}));
mock.module('@/app/actions/journal', () => ({
	createJournalEntry: save,
	updateJournalEntry: save
}));

let finishUpload: (url: string) => void;
mock.module('@/app/(site)/me/uploadImage', () => ({
	MAX_IMAGE_BYTES: 1000,
	uploadImageFile: () => new Promise<string>((resolve) => (finishUpload = resolve))
}));

const { default: JournalEntryForm } = await import('@/app/(site)/me/journal/journalEntryForm');
const { default: ImageUpload } = await import('@/app/(site)/me/ImageUpload');

function find(node: React.ReactNode, type: string): Node | null {
	if (Array.isArray(node)) {
		return node.reduce<Node | null>((found, child) => found ?? find(child, type), null);
	}
	if (!React.isValidElement(node)) return null;
	const element = node as Node;
	return element.type === type ? element : find(element.props.children, type);
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
	effects = [];
	refs = [];
	refIndex = 0;
	setState.mockClear();
});

describe('journal entry form', () => {
	it('can be saved again after the connection drops', async () => {
		save.mockImplementationOnce(async () => {
			throw new TypeError('fetch failed');
		});
		const tree = JournalEntryForm({
			projectId: 'one',
			entry: null,
			onDone: () => undefined,
			onCancel: () => undefined
		});
		const onSubmit = find(tree, 'form')?.props.onSubmit as (event: object) => void;
		onSubmit({ preventDefault: () => undefined });
		await settle();

		expect(setState.mock.calls.map(([value]) => value)).toContain(false);
		expect(setState).toHaveBeenLastCalledWith(expect.stringContaining('Try again'));
	});
});

describe('image upload', () => {
	it('keeps a picture removed while another one was uploading', async () => {
		const onChange = mock<(urls: string[]) => void>(() => undefined);
		const render = (value: string[]) => {
			refIndex = 0;
			effects = [];
			const tree = ImageUpload({ prefix: 'journals', value, onChange });
			effects.forEach((effect) => effect());
			return tree;
		};

		const tree = render(['/first']);
		const choose = find(tree, 'input')?.props.onChange as (event: object) => void;
		choose({ target: { files: [{ size: 1 }] } });
		render([]);
		finishUpload('/second');
		await settle();

		expect(onChange).toHaveBeenLastCalledWith(['/second']);
	});
});
