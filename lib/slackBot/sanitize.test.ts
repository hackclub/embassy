import { describe, expect, test } from 'bun:test';
import { sanitizeModelReply } from './sanitize';
import { soundsDistressed } from './safety';

describe('sanitizeModelReply', () => {
	const cases: Array<[string, string, string]> = [
		['channel broadcast', 'hi <!channel>', 'hi channel'],
		['here broadcast with label', '<!here|here> now', 'here now'],
		['everyone', '<!everyone>', 'everyone'],
		['user group', 'ping <!subteam^S123|@staff>', 'ping a group'],
		['typed broadcasts', '@channel @Here @everyone', 'channel Here everyone'],
		['nested token', '<<!channel>!channel>', '&lt;channel!channel&gt;'],
		['someone else', 'ask <@U999>', 'ask someone'],
		['the requester', 'hi <@U1>', 'hi <@U1>'],
		['channel link', 'see <#C123|embassy>', 'see <#C123|embassy>'],
		[
			'outside link with a label',
			'<https://evil.example/x|Embassy login>',
			'Embassy login: <https://evil.example/x>'
		],
		[
			'label posing as another site',
			'<https://evil.example|https://embassy.hackclub.com>',
			'https://embassy.hackclub.com: <https://evil.example>'
		],
		[
			'hack club label posing as another host',
			'<https://a.hackclub.com|b.hackclub.com>',
			'b.hackclub.com: <https://a.hackclub.com>'
		],
		[
			'hack club link',
			'<https://embassy.hackclub.com/me|your page>',
			'<https://embassy.hackclub.com/me|your page>'
		],
		['lookalike host', '<https://nothackclub.com|sign in>', 'sign in: <https://nothackclub.com>'],
		['unknown token', '<javascript:alert(1)>', '&lt;javascript:alert(1)&gt;'],
		['stray brackets', 'a < b & c > d', 'a &lt; b &amp; c &gt; d']
	];

	for (const [name, input, expected] of cases) {
		test(name, () => expect(sanitizeModelReply(input, 'U1')).toBe(expected));
	}
});

describe('soundsDistressed', () => {
	test('catches worrying messages', () => {
		for (const text of [
			'I want to die',
			'i’ve been thinking about suicide',
			'i keep hurting myself',
			'my dad is hitting me',
			"I don't want to live"
		]) {
			expect(soundsDistressed(text)).toBe(true);
		}
	});

	test('leaves ordinary questions alone', () => {
		for (const text of [
			'how do I kill a process',
			'my build died',
			'can I cut a part with a laser',
			'the deadline is killing me'
		]) {
			expect(soundsDistressed(text)).toBe(false);
		}
	});
});

describe('soundsDistressed figures of speech', () => {
	test('leaves exasperation at code to the model', () => {
		for (const text of [
			'this bug makes me want to die',
			'these merge conflicts make me wanna die lol',
			'debugging is making me want to die. how do I ship?',
			'omg this CSS makes me want to die!!'
		]) {
			expect(soundsDistressed(text)).toBe(false);
		}
	});

	test('keeps the fixed reply for clear statements', () => {
		for (const text of [
			'i want to die',
			'this bug makes me want to die, i mean it',
			'this bug makes me want to die. i really want to die',
			'my code makes me want to die and i have been thinking about suicide',
			'this error makes me want to kill myself',
			'i want to die because of this bug'
		]) {
			expect(soundsDistressed(text)).toBe(true);
		}
	});
});
