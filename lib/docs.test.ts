import { describe, expect, it } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CREDITS_PER_HOUR, zineCreditsPerHour } from './constants';
import { docs, sectionId } from './docs';
import { embassyEndText } from './embassyEnd';
import { findGuide, guideHeadings, readGuideBody } from './guides';
import { minimumShipSeconds } from './submission-accounting';

const docDir = join(process.cwd(), 'content', 'docs');
const bodyOf = (slug: string) => readFileSync(join(docDir, `${slug}.mdx`), 'utf8');
const slugs = docs.map((doc) => doc.slug);

function anchorsIn(body: string): string[] {
	const reasons = [...body.matchAll(/<Reason id="([^"]+)"/g)].map((match) => match[1] ?? '');
	const headings = [...body.matchAll(/^#{2,3} (.+)$/gm)].map((match) => sectionId(match[1] ?? ''));
	return [...headings, ...reasons];
}

describe('docs', () => {
	it('lists every page once', () => {
		expect(slugs.map((slug) => `${slug}.mdx`).sort()).toEqual(readdirSync(docDir).sort());
	});

	it('only links to pages and sections that exist', () => {
		for (const slug of slugs) {
			for (const [link, section, target = '', anchor] of bodyOf(slug).matchAll(
				/(?<!!\[[^\]]*)\]\(\/(docs|guides)\/([^)#?]+)(?:#([^)]+))?\)/g
			)) {
				const isDoc = section === 'docs';
				expect(isDoc ? slugs.includes(target) : !!findGuide(target), `${slug}: ${link}`).toBe(true);
				if (!anchor) continue;
				const anchors = isDoc
					? anchorsIn(bodyOf(target))
					: guideHeadings(readGuideBody(target) ?? '').map((heading) => heading.id);
				expect(anchors, `${slug}: ${link}`).toContain(anchor);
			}
		}
	});

	it('gives every section its own link', () => {
		for (const slug of slugs) {
			const anchors = anchorsIn(bodyOf(slug));
			expect(new Set(anchors).size, slug).toBe(anchors.length);
		}
	});

	it('keeps the reason links that review notes already use', () => {
		expect(anchorsIn(bodyOf('sentBack'))).toEqual(
			expect.arrayContaining([
				'privateRepo',
				'missingFiles',
				'poorReadme',
				'noSteps',
				'aiReadme',
				'noDemo',
				'deadDemo',
				'doesNotRun',
				'unclearHours',
				'tutorialCopy',
				'incompleteModel',
				'unclearWiring',
				'missingFirmware'
			])
		);
	});

	it('only plays videos that exist', () => {
		for (const { video } of docs) {
			if (!video) continue;
			expect(existsSync(join(process.cwd(), 'public', video.src)), video.src).toBe(true);
			expect(existsSync(join(process.cwd(), 'public', video.poster)), video.poster).toBe(true);
		}
	});

	it('only shows pictures that exist', () => {
		for (const slug of slugs) {
			for (const [, picture = ''] of bodyOf(slug).matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
				expect(existsSync(join(process.cwd(), 'public', picture)), `${slug}: ${picture}`).toBe(true);
			}
		}
	});

	it('states the same numbers as the code', () => {
		const stampsPage = bodyOf('stamps');
		expect(stampsPage).toContain(`${CREDITS_PER_HOUR} stamps per hour`);
		expect(stampsPage).toContain(`${zineCreditsPerHour} stamps per hour if your reviewer accepts your zine`);
		const hours = minimumShipSeconds / 3600;
		expect(bodyOf('shippingSoftware')).toContain(`at least ${hours} hours`);
		expect(bodyOf('help')).toContain(`${embassyEndText().replace(/\D/g, '')} February`);
	});
});
