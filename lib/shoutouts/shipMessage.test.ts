import { describe, expect, test } from 'bun:test';
import { parseBroadcastMentions, parseBroadcastMentionsDeep } from '@/lib/slack';
import { buildShipShoutout } from './shipMessage';

const base = {
	slackIds: ['U1'],
	title: 'Robot arm',
	description: 'It waves at you.',
	demoUrl: 'https://example.com/demo',
	githubUrl: 'https://github.com/maker/arm',
	thumbnailUrl: 'https://example.com/arm.png',
	shipNumber: 2,
	random: () => 0
};

function build(overrides: Partial<Parameters<typeof buildShipShoutout>[0]> = {}) {
	const message = buildShipShoutout({ ...base, ...overrides });
	return { message, raw: JSON.stringify(message) };
}

describe('buildShipShoutout', () => {
	test('names the maker, the project, the line, the picture and both links', () => {
		const { message, raw } = build();
		expect(message.text).toContain('<@U1>');
		expect(message.text).toContain('*Robot arm*');
		expect(raw).toContain('It waves at you.');
		expect(raw).toContain('https://example.com/arm.png');
		expect(raw).toContain('https://example.com/demo');
		expect(raw).toContain('https://github.com/maker/arm');
	});

	test('has its own lines for the first, 5th, 10th and 25th ship', () => {
		expect(build({ shipNumber: 1 }).message.text).toContain('first');
		expect(build({ shipNumber: 5 }).message.text).toMatch(/5 SHIPS|\*5\*/);
		expect(build({ shipNumber: 10 }).message.text).toMatch(/TEN SHIPS|\*10 ships\*/);
		expect(build({ shipNumber: 25 }).message.text).toMatch(/25 SHIPS|\*25th project\*/);
	});

	test('picks another wording with another random number', () => {
		expect(build({ random: () => 0.99 }).message.text).not.toBe(build().message.text);
	});

	test('names a whole team', () => {
		const { message } = build({ slackIds: ['U1', 'U2', 'U3'], shipNumber: null });
		expect(message.text).toContain('<@U1>, <@U2> and <@U3>');
	});

	test('cannot be made to ping anyone', () => {
		const attack = '<!channel> @channel @here @everyone <@U999> <!here|x> a&b';
		const { message } = build({ title: attack, description: attack });
		const sent = JSON.stringify({
			text: parseBroadcastMentions(message.text),
			blocks: parseBroadcastMentionsDeep(message.blocks)
		});
		expect(sent).not.toContain('<!');
		expect(sent).not.toContain('<@U999>');
		expect(sent).not.toMatch(/@(channel|here|everyone)/);
		expect(sent).toContain('a&amp;b');
	});

	test('collapses newlines and cuts long text', () => {
		const { raw } = build({ description: `one\n\ntwo ${'x'.repeat(400)}` });
		expect(raw).toContain('one two');
		expect(raw).not.toContain('x'.repeat(140));
	});

	test.each([
		'what the fuck',
		'mail me at kid@example.com',
		'call +1 (555) 123-4567'
	])('drops an unfit description: %s', (description) => {
		expect(build({ description }).raw).not.toContain('\\n>');
	});

	test('replaces an unfit title and its alt text', () => {
		const { message, raw } = build({ title: 'fuck this' });
		expect(message.text).toContain('a new project');
		expect(raw).not.toContain('fuck');
		expect(raw).toContain('project picture');
	});

	test('keeps only public http links and https pictures', () => {
		const { message, raw } = build({
			demoUrl: 'javascript:alert(1)',
			githubUrl: 'http://localhost:3000/code',
			thumbnailUrl: 'http://example.com/arm.png'
		});
		expect(message.blocks).toHaveLength(1);
		expect(raw).not.toContain('accessory');
	});

	test('shows only the code button when there is no demo', () => {
		const { raw } = build({ demoUrl: null });
		expect(raw).not.toContain('shoutout_demo');
		expect(raw).toContain('shoutout_code');
	});
});
