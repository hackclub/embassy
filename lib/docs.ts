import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { headingId } from './guides';

export type DocCredit = { name: string; href: string };

export const docGroups = ['ship it', 'track your time', 'good to know'] as const;
export type DocGroup = (typeof docGroups)[number];

export type DocVideo = { src: string; poster: string; title: string; seconds: number };

export interface Doc {
	slug: string;
	title: string;
	description: string;
	group: DocGroup;
	picture: string;
	video?: DocVideo;
	credits?: DocCredit[];
}

const alexDocs = { name: 'hwdocs by Alex', href: 'https://hwdocs.hackclub.dev' };
const yswsGuide = {
	name: 'the YSWS submission guide',
	href: 'https://hackclub.gitbook.io/ysws-project-submission-guidelines/BLBRN8LIfoCZhFV6oMNR/what-makes-a-project-shipped'
};

function falloutPage(path: string): DocCredit {
	return { name: 'Fallout', href: `https://fallout.hackclub.com/docs/${path}` };
}

export const docs: Doc[] = [
	{
		slug: 'whatIsShipping',
		title: 'What shipping is',
		description: 'Making your project something other people can see and use.',
		group: 'ship it',
		picture: '/embassy-passport-straight.png',
		credits: [falloutPage('requirements/what-is-shipping'), alexDocs]
	},
	{
		slug: 'shippingSoftware',
		title: 'Shipping software',
		description: 'Your repo, your demo link and pressing submit.',
		group: 'ship it',
		picture: '/start/cutWebsite.webp',
		credits: [yswsGuide, falloutPage('requirements/submitting-design')]
	},
	{
		slug: 'shippingHardware',
		title: 'Shipping hardware',
		description: 'What goes in the repo and what you can submit.',
		group: 'ship it',
		picture: '/start/cutBlinky.webp',
		credits: [falloutPage('requirements/submitting-design')]
	},
	{
		slug: 'hackatime',
		title: 'Hackatime',
		description: 'How your coding hours get counted.',
		group: 'track your time',
		picture: '/start/laptopGame.webp'
	},
	{
		slug: 'journaling',
		title: 'Journaling',
		description: 'Writing down what you built, for hardware.',
		group: 'track your time',
		picture: '/start/hackpad.webp',
		credits: [falloutPage('project-resources/good-journaling'), alexDocs]
	},
	{
		slug: 'lapse',
		title: 'Lapse',
		description: 'Timelapses of you building.',
		group: 'track your time',
		picture: '/start/lapse.webp',
		credits: [falloutPage('project-resources/how-to-timelapse')]
	},
	{
		slug: 'sentBack',
		title: 'If it comes back',
		description: 'Why projects get returned and how to fix it.',
		group: 'good to know',
		picture: '/start/cutArcade.webp',
		credits: [falloutPage('project-resources/fix-my-project'), alexDocs, yswsGuide]
	},
	{
		slug: 'stamps',
		title: 'Stamps and the shop',
		description: 'What you earn and how ordering works.',
		group: 'good to know',
		picture: '/start/stamp.webp',
		credits: [
			falloutPage('requirements/fallout-zine'),
			{ name: 'the Hack Club magazine', href: 'https://magazine.hackclub.com' }
		]
	},
	{
		slug: 'medals',
		title: 'Medals',
		description: 'What they are and how you get them.',
		group: 'good to know',
		picture: '/badges/flake.png',
		video: {
			src: '/guides/medals/intro.mp4',
			poster: '/guides/medals/poster.webp',
			title: 'Introduction to the medals, no sound',
			seconds: 25.95
		}
	},
	{
		slug: 'help',
		title: 'FAQ and help',
		description: 'Quick answers, and where to ask.',
		group: 'good to know',
		picture: '/home/pilotSalute.webp',
		credits: [falloutPage('i-need-help')]
	}
];

export function findDoc(slug: string): Doc | undefined {
	return docs.find((doc) => doc.slug === slug);
}

export function readDocBody(slug: string): string | null {
	if (!findDoc(slug)) return null;
	try {
		return readFileSync(join(process.cwd(), 'content', 'docs', `${slug}.mdx`), 'utf8').trim();
	} catch {
		return null;
	}
}

// the number in "2. Pictures" stays out of the link, so sections can be reordered
export function sectionId(title: string): string {
	return headingId(title.replace(/^\d+\.\s*/, ''));
}

export function docsAround(slug: string): { before?: Doc; after?: Doc } {
	const at = docs.findIndex((doc) => doc.slug === slug);
	return at === -1 ? {} : { before: docs[at - 1], after: docs[at + 1] };
}
