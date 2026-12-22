import type { SlackMessage } from "@/lib/slack";

type Wording = (who: string, streak: number) => string;

// custom emoji here exist in the Hack Club workspace
const milestoneWordings: Record<number, Wording[]> = {
	3: [
		(who) => `yooo ${who} is 3 days in :yay: a streak is born`,
		(who) => `3 days in a row for ${who}!! keep it goingggg :fire:`,
		(who) => `ok ${who} i see you, 3 day streak :eyes: :yay:`
	],
	5: [
		(who) => `YAYAYAY ${who} just hit their 5 day streak :yay:`,
		(who) => `5 DAYS!! ${who} is on fireee :fire: :yay-dance:`,
		(who) => `high five ${who}, thats 5 days straight :blobhaj_party:`
	],
	7: [
		(who) => `A WHOLE WEEK!!! ${who} did 7 days in a row :yay-excited:`,
		(who) => `7 for 7 omg, ${who} did not miss a single day :rac_woah:`,
		(who) => `${who} just finished a full week streak, everyone say yayyyy :heidi-yay:`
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

export function buildStreakShoutout(input: {
	slackId: string;
	streak: number;
	personalBest: boolean;
	variant: number;
}): SlackMessage {
	const wordings = milestoneWordings[input.streak] ?? bigWordings;
	const wording = wordings[input.variant % wordings.length]!;
	const line = wording(`<@${input.slackId}>`, input.streak);
	const text = input.personalBest ? `${line}\nthats their best streak ever btw :yay-clap:` : line;
	return {
		text,
		blocks: [{ type: 'section', text: { type: 'mrkdwn', text } }]
	};
}
