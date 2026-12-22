import type { SlackMessage } from "@/lib/slack";

type Wording = (who: string, streak: number) => string;

// custom emoji here exist in the Hack Club workspace
const milestoneWordings: Record<number, Wording[]> = {
	3: [
		(who) => `yooo ${who} is 3 days in :yay: a streak is born`,
		(who) => `3 days in a row for ${who}!! keep it goingggg :fire:`,
		(who) => `ok ${who} i see you, 3 day streak :eyes: :yay:`,
		(who) => `${who} showed up 3 days in a row, love to see it :yay-clap:`,
		(who) => `day 3 for ${who} and theyre just getting started :rac_woah:`,
		(who) => `3 for 3!! go ${who} go :yay-dance:`
	],
	5: [
		(who) => `YAYAYAY ${who} just hit their 5 day streak :yay:`,
		(who) => `5 DAYS!! ${who} is on fireee :fire: :yay-dance:`,
		(who) => `high five ${who}, thats 5 days straight :blobhaj_party:`,
		(who) => `${who} has been building for 5 days straight, so cool :heidi-yay:`,
		(who) => `5 day streak!! ${who} is locked in :rac_woah: :yay:`
	],
	7: [
		(who) => `A WHOLE WEEK!!! ${who} did 7 days in a row :yay-excited:`,
		(who) => `7 for 7 omg, ${who} did not miss a single day :rac_woah:`,
		(who) => `${who} just finished a full week streak, everyone say yayyyy :heidi-yay:`,
		(who) => `7 days of building in a row, ${who} is on a roll :yay-dance: :fire:`
	],
	14: [
		(who) => `TWO WEEKS. ${who} has not stopped building for 14 days :woah-dino:`,
		(who) => `14 day streak for ${who} whaaaat :rac_woah: :yay:`,
		(who) => `${who} is 2 weeks deep and still going, actually insane :fire:`
	],
	30: [
		(who) => `30 DAYS!!!! ${who} built every day for a MONTH :tbh_confettiyay:`,
		(who) => `a whole month streak?? ${who} how :woah-dino: :yay:`,
		(who) => `everyone stop what youre doing, ${who} just hit 30 days :blobhaj_party: :blobhaj_party:`
	],
	50: [
		(who) => `FIFTY. DAYS. ${who} is built different :rac_woah: :fire:`,
		(who) => `YAYAYAYAY ${who} hit a 50 day streak, halfway to 100!! :yay-dance:`,
		(who) => `50 days in a row from ${who}, im so proud :heidi-yay:`
	],
	100: [
		(who) => `ONE HUNDRED DAYS!!!!! ${who} YOU LEGEND :100: :tbh_confettiyay: :yay:`,
		(who) => `100 DAY STREAK. ${who}. im speechless :woah-dino: :100:`,
		(who) => `YAYAYAYAYAY ${who} JUST HIT 100 DAYS :yay: :yay: :yay:`
	]
};

const bigWordings: Wording[] = [
	(who, streak) => `${streak} DAYS?!?! ${who} is unstoppable :fire: :yay:`,
	(who, streak) => `${who} is on day ${streak} and im running out of words :rac_woah:`,
	(who, streak) => `YAYAYAY ${who} hit ${streak} days in a row, how is this real :woah-dino:`
];

const nameless = (line: string) => line.replace(/<@\w+>/g, '');

export function buildStreakShoutout(input: {
	slackId: string;
	streak: number;
	personalBest: boolean;
	variant: number;
	previousText?: string | null;
}): SlackMessage {
	const wordings = milestoneWordings[input.streak] ?? bigWordings;
	const lineFor = (variant: number) =>
		wordings[variant % wordings.length]!(`<@${input.slackId}>`, input.streak);
	const picked = lineFor(input.variant);
	const repeats = nameless(picked) === nameless(input.previousText?.split('\n')[0] ?? '');
	const line = repeats ? lineFor(input.variant + 1) : picked;
	const text = input.personalBest ? `${line}\nthats their best streak ever btw :yay-clap:` : line;
	return {
		text,
		blocks: [{ type: 'section', text: { type: 'mrkdwn', text } }]
	};
}
