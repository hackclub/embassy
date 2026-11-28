import { describe, expect, test } from 'bun:test';
import { searchHackatimeProjects } from './hackatimeProjectSearch';

const projects = ['alert-bot', 'embassy-web', 'The Embassy', 'Embassy', 'site-builder'];

describe('searchHackatimeProjects', () => {
	test('ranks similar project names first when the search is empty', () => {
		expect(searchHackatimeProjects(projects, ' ', 'Embassy')).toEqual([
			'Embassy',
			'embassy-web',
			'The Embassy',
			'alert-bot',
			'site-builder'
		]);
	});

	test('uses alphabetical order when there is no query or title', () => {
		expect(searchHackatimeProjects(projects, '', '')).toEqual([
			'alert-bot',
			'Embassy',
			'embassy-web',
			'site-builder',
			'The Embassy'
		]);
	});

	test('normalizes case, accents, separators and surrounding whitespace', () => {
		expect(searchHackatimeProjects(projects, ' EmBÀssy Web  ', '')).toEqual(['embassy-web']);
	});

	test('matches prefixes and substrings with the project title as a tie breaker', () => {
		expect(searchHackatimeProjects(projects, 'emb', 'Embassy Web')).toEqual([
			'embassy-web',
			'Embassy',
			'The Embassy'
		]);
		expect(searchHackatimeProjects(projects, 'builder', 'Embassy')).toEqual(['site-builder']);
	});

	test('supports typos and transposed letters', () => {
		expect(searchHackatimeProjects(projects, 'embsasy', 'Embassy')).toEqual([
			'Embassy',
			'embassy-web',
			'The Embassy'
		]);
		expect(searchHackatimeProjects(projects, 'embasy', '')).toEqual([
			'Embassy',
			'embassy-web',
			'The Embassy'
		]);
	});

	test('matches typos in project name suffixes and interior substrings', () => {
		expect(searchHackatimeProjects(projects, 'buildre', '')).toEqual(['site-builder']);
		expect(searchHackatimeProjects(['websitebuilderbeta', 'buildre'], 'buildre', '')).toEqual([
			'buildre',
			'websitebuilderbeta'
		]);
	});

	test('returns no unrelated options for an unmatched or very short query', () => {
		expect(searchHackatimeProjects(projects, 'zzz', 'Embassy')).toEqual([]);
		expect(searchHackatimeProjects(projects, 'x', '')).toEqual([]);
		expect(searchHackatimeProjects(projects, '???', '')).toEqual([]);
		expect(searchHackatimeProjects([], '', 'Embassy')).toEqual([]);
	});
});
