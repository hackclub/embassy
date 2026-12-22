import { httpUrlSchema } from '@/lib/http-url';
import { resolvePublicImageUrl } from '@/lib/r2-public-url';
import type { SlackBlock, SlackMessage } from '@/lib/slack';
import { escapeMakerText, flattenText, isUnfitToRepeat, truncateText } from './safeText';

const titleLimit = 80;
const descriptionLimit = 140;

type Wording = (who: string, title: string) => string;

// custom emoji here exist in the Hack Club workspace
const regularWordings: Wording[] = [
	(who, title) => `YAYAY ${who} just shipped ${title} :yay:`,
	(who, title) => `new ship!! ${who} made ${title}, go check it out :eyes:`,
	(who, title) => `ooooh ${who} just shipped ${title} :rac_woah:`,
	(who, title) => `${title} is out!!! gg ${who} :blobhaj_party:`,
	(who, title) => `everyone look what ${who} made, its ${title} :yay-excited:`
];

const firstShipWordings: Wording[] = [
	(who, title) =>
		`:yay: *FIRST SHIP ALERT* :yay:\n${who} just shipped their very first project, ${title}!!! go give them some love`,
	(who, title) =>
		`YAYAYAYAY ${who} shipped ${title} and its their *first project ever* :tbh_confettiyay: welcome to the club!!`,
	(who, title) =>
		`omg everyone say hi to ${who}, they just shipped their *first project* :heidi-yay: its called ${title}`
];

const milestoneWordings = new Map<number, Wording[]>([
	[
		5,
		[
			(who, title) => `*5 SHIPS!!* ${who} just dropped ${title} :yay-dance:`,
			(who, title) => `${who} shipped ${title} and thats number *5* already :fire: :yay:`
		]
	],
	[
		10,
		[
			(who, title) => `*TEN SHIPS.* ${who} does not stop, this one is ${title} :rac_woah:`,
			(who, title) => `YAYAYAY ${who} hit *10 ships* with ${title} :blobhaj_party: :yay:`
		]
	],
	[
		25,
		[
			(who, title) => `*25 SHIPS????* ${who} just shipped ${title}, actual legend :woah-dino:`,
			(who, title) => `${who} shipped ${title}, their *25th project* omggg :tbh_confettiyay:`
		]
	]
]);

function joinNames(slackIds: string[]): string {
	const mentions = slackIds.map((slackId) => `<@${slackId}>`);
	const last = mentions.pop() ?? '';
	return mentions.length > 0 ? `${mentions.join(', ')} and ${last}` : last;
}

function publicLink(value: string | null): string | null {
	const parsed = httpUrlSchema.safeParse(value);
	return parsed.success ? parsed.data : null;
}

function pictureUrl(value: string | null): string | null {
	const link = publicLink(resolvePublicImageUrl(value) ?? null);
	return link?.startsWith('https://') ? link : null;
}

function linkButton(actionId: string, label: string, url: string) {
	return {
		type: 'button',
		action_id: actionId,
		text: { type: 'plain_text', text: label },
		url
	};
}

export function buildShipShoutout(input: {
	slackIds: string[];
	title: string;
	description: string | null;
	demoUrl: string | null;
	githubUrl: string | null;
	thumbnailUrl: string | null;
	// only given when one person is named, so first and nth lines read right
	shipNumber: number | null;
	random?: () => number;
}): SlackMessage {
	const random = input.random ?? Math.random;
	const flatTitle = flattenText(input.title);
	const title =
		flatTitle && !isUnfitToRepeat(flatTitle) ? truncateText(flatTitle, titleLimit) : null;
	const boldTitle = title ? `*${escapeMakerText(title.replaceAll('*', ''))}*` : 'a new project';

	const wordings =
		input.shipNumber === 1
			? firstShipWordings
			: (milestoneWordings.get(input.shipNumber ?? 0) ?? regularWordings);
	const wording = wordings[Math.floor(random() * wordings.length)] ?? wordings[0]!;
	const headline = wording(joinNames(input.slackIds), boldTitle);

	const flatDescription = flattenText(input.description ?? '');
	const description =
		flatDescription && !isUnfitToRepeat(flatDescription)
			? escapeMakerText(truncateText(flatDescription, descriptionLimit))
			: null;

	const image = pictureUrl(input.thumbnailUrl);
	const section: SlackBlock = {
		type: 'section',
		text: {
			type: 'mrkdwn',
			text: description ? `${headline}\n>${description}` : headline,
			verbatim: true
		},
		...(image
			? {
					accessory: {
						type: 'image',
						image_url: image,
						alt_text: title
							? `picture of ${title.replace(/[<>]/g, '').replaceAll('@', '@\u200b')}`
							: 'project picture'
					}
				}
			: {})
	};

	const demo = publicLink(input.demoUrl);
	const code = publicLink(input.githubUrl);
	const buttons = [
		...(demo ? [linkButton('shoutout_demo', 'Demo', demo)] : []),
		...(code ? [linkButton('shoutout_code', 'Code', code)] : [])
	];

	return {
		text: headline,
		blocks: buttons.length > 0 ? [section, { type: 'actions', elements: buttons }] : [section]
	};
}
