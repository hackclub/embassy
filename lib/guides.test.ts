import { describe, expect, it } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { findGuide, guideHeadings, guides, readGuideBody } from './guides';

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

	it('builds heading anchors from level-two headings outside code', () => {
		const markdown = [
			'## Pick an *idea*',
			'text',
			'```sh',
			'## not a heading',
			'```',
			'### too deep',
			'## Push to `main` ##'
		].join('\n');
		expect(guideHeadings(markdown)).toEqual([
			{ id: 'pick-an-idea', text: 'Pick an idea' },
			{ id: 'push-to-main', text: 'Push to main' }
		]);
	});

	it('gives every real guide heading a unique anchor', () => {
		for (const guide of guides) {
			const ids = guideHeadings(readGuideBody(guide.slug) ?? '').map((heading) => heading.id);
			expect(new Set(ids).size, guide.slug).toBe(ids.length);
			expect(
				ids.every((anchorId) => anchorId.length > 0),
				guide.slug
			).toBe(true);
		}
	});

	it('finds guides by slug', () => {
		const guide = findGuide('readme');
		expect(guide?.title).toBe('Write a README that ships');
		expect(findGuide('nope')).toBeUndefined();
	});
});
