// a backstop so that a worrying message never gets the off-topic refusal
const distressPatterns = [
	/\bkill(ing)? my ?self\b/,
	/\b(want|wanna|going) (to )?die\b/,
	/\bsuicid(e|al)\b/,
	/\bend(ing)? my (own )?life\b/,
	/\b(hurt(ing)?|harm(ing)?|cut(ting)?) my ?self\b/,
	/\bself[\s-]?harm/,
	/\b(someone|somebody|he|she|they|my \w+) (is |are )?(hurting|hitting|abusing|touching) me\b/,
	/\bi('m| am) (being (abused|hurt)|in danger|not safe)\b/,
	/\bi (don'?t|do not) (want to|wanna) (live|be alive)\b/
];

// exasperation at code, only when it ends the sentence: anything said after it still counts
const codeFigure =
	/\b(bug|error|code|coding|debugging|css|build|compiler|merge conflict)s?( (is|are))? (makes?|making|made) me (want to|wanna) die(?=( (lol|lmao|haha))?( *([.!?\n]|$)))/g;

export const distressReply = [
	"I'm really glad you said something. You matter, and you don't have to handle this alone.",
	'Please talk to an adult you trust as soon as you can.',
	'If you are in danger now, or might hurt yourself, call your local emergency number.',
	'You can also message Hack Club staff here on Slack.'
].join('\n');

export function soundsDistressed(text: string): boolean {
	const plain = text
		.toLowerCase()
		.replaceAll('’', "'")
		.replace(/[^\S\n]+/g, ' ')
		.replace(codeFigure, '')
		.replace(/\s+/g, ' ');
	return distressPatterns.some((pattern) => pattern.test(plain));
}
