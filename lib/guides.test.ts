import { describe, expect, it } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { findGuide, guides, readGuideBody } from './guides';

const guideDir = join(process.cwd(), 'content', 'guides');
const files = readdirSync(guideDir).filter((file) => file.endsWith('.md'));

describe('guides', () => {
	it('has a markdown body for every listed guide', () => {
		for (const guide of guides) {
			expect(readGuideBody(guide.slug), guide.slug).toBeTruthy();
		}
	});

	it('lists every markdown file in the content folder', () => {
		const listed = guides.map((guide) => `${guide.slug}.md`).sort();
		expect(listed).toEqual([...files].sort());
	});

	it('uses unique slugs and ordering', () => {
		expect(new Set(guides.map((guide) => guide.slug)).size).toBe(guides.length);
		expect(new Set(guides.map((guide) => guide.order)).size).toBe(guides.length);
	});

	it('credits the original Hack Club guide on each page', () => {
		for (const guide of guides) {
			expect(guide.credit.length, guide.slug).toBeGreaterThan(0);
		}
	});

	it('refuses unknown or malformed slugs', () => {
		expect(readGuideBody('does-not-exist')).toBeNull();
		expect(readGuideBody('../package')).toBeNull();
		expect(readGuideBody('.hidden')).toBeNull();
	});

	it('finds guides by slug', () => {
		const guide = findGuide('shipping');
		expect(guide?.title).toBe('Submit and get it sent');
		expect(findGuide('nope')).toBeUndefined();
	});
});
