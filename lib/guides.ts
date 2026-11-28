import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Guide {
	slug: string;
	title: string;
	description: string;
	minutes: number;
	order: number;
	credit: string;
}

const guideDir = join(process.cwd(), 'content', 'guides');

export const guides: Guide[] = [
	{
		slug: 'start-a-project',
		title: 'Start a project',
		description: 'Pick an idea you will not get bored of, set up a repo, and log the hours.',
		minutes: 6,
		order: 1,
		credit: 'Topics from the Horizons guides and the Embassy review gates.'
	},
	{
		slug: 'git-and-github',
		title: 'Git and GitHub',
		description: 'Clone a repo, commit like a person who will read their own history, and push.',
		minutes: 7,
		order: 2,
		credit: 'Inspired by the Horizons git guide by Phthallo (originally for HCTG).'
	},
	{
		slug: 'readme',
		title: 'Write a README that ships',
		description: 'The file reviewers read first, and the most common reason a project comes back.',
		minutes: 6,
		order: 3,
		credit: 'Inspired by the Horizons README guide by Violet.'
	},
	{
		slug: 'website',
		title: 'Build a website',
		description: 'HTML, CSS and somewhere to host it, from a blank file to a link people can open.',
		minutes: 8,
		order: 4,
		credit: 'Inspired by the Horizons Tribute guide by Phthallo.'
	},
	{
		slug: 'flask',
		title: 'A web app with Flask',
		description: 'Routes, templates and CSS in Python, then somewhere to run it.',
		minutes: 9,
		order: 5,
		credit: 'Inspired by the Horizons Flask guide by Mustafa.'
	},
	{
		slug: 'godot',
		title: 'A platformer in Godot',
		description: 'Scenes, a player, tiles and a camera, then an export for itch.io.',
		minutes: 10,
		order: 6,
		credit: 'Inspired by the Horizons Godot guide by Estella Gu (originally for Jumpstart).'
	},
	{
		slug: 'gamemaker',
		title: 'A game in GameMaker',
		description: 'Sprites, objects, rooms and collisions without drowning in menus.',
		minutes: 10,
		order: 7,
		credit:
			'Inspired by the Horizons GameMaker guide by Rishabh Agarwal (Campfire Overdrive), transcribed by JakeOJeff.'
	},
	{
		slug: 'hardware',
		title: 'Hardware projects',
		description: 'What counts, how to log build time, and what to ship for a review.',
		minutes: 7,
		order: 8,
		credit: 'Inspired by the Horizons hardware guidelines and the Highway journal template (acon).'
	},
	{
		slug: 'shipping',
		title: 'Submit and get it sent',
		description:
			'The Embassy review, the things that get projects rejected, and how shipping works.',
		minutes: 8,
		order: 9,
		credit: 'Topics from the Horizons shipping guide, rewritten for Embassy.'
	},
	{
		slug: 'more-resources',
		title: 'More resources',
		description: 'Extra reading for games, graphics and hardware when a guide is not enough.',
		minutes: 3,
		order: 10,
		credit: 'Inspired by the Horizons more resources page, compiled by Violet and noob.'
	}
];

const slugPattern = /^[a-z0-9-]+$/;

export function findGuide(slug: string): Guide | undefined {
	return guides.find((guide) => guide.slug === slug);
}

export function readGuideBody(slug: string): string | null {
	if (!slugPattern.test(slug) || !findGuide(slug)) return null;
	try {
		const raw = readFileSync(join(guideDir, `${slug}.md`), 'utf8').trim();
		// the page header already shows the title, so drop the duplicated h1
		return raw.replace(/^#\s+.*\n+/, '');
	} catch {
		return null;
	}
}

export type GuideHeading = { id: string; text: string };

export function headingId(text: string): string {
	return text
		.toLowerCase()
		.replace(/[`*_]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

// only level-two headings, skipping anything inside fenced code
export function guideHeadings(markdown: string): GuideHeading[] {
	const headings: GuideHeading[] = [];
	let inFence = false;
	for (const line of markdown.split('\n')) {
		if (line.trimStart().startsWith('```')) inFence = !inFence;
		if (inFence) continue;
		const match = /^##\s+(.+?)\s*#*\s*$/.exec(line);
		if (!match?.[1]) continue;
		const text = match[1].replace(/[`*_]/g, '');
		headings.push({ id: headingId(text), text });
	}
	return headings;
}
