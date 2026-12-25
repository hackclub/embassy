import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { hasPalette, themeIds } from './themes';
import { THEME_INIT_SCRIPT, THEME_STORAGE_KEY, readPreference, resolveTheme } from './ThemeToggle';

const css = readFileSync(new URL('../../app/themes.css', import.meta.url), 'utf8');

function colorsOf(id: string): Map<string, string> {
	const block = css.match(new RegExp(`^\\[data-theme="${id}"\\] \\{([^}]*)\\}`, 'm'))?.[1] ?? '';
	const pairs = [...block.matchAll(/--theme(\w+):\s*(#[0-9a-f]{6});/gi)];
	return new Map(pairs.map((pair) => [pair[1] ?? '', pair[2] ?? '']));
}

function luminance(hex: string): number {
	const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => {
		const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
		return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first: string, second: string): number {
	const [dark = 0, light = 0] = [luminance(first), luminance(second)].sort((a, b) => a - b);
	return (light + 0.05) / (dark + 0.05);
}

const readable = [
	['Ink', 'Page'],
	['Ink', 'Panel'],
	['Soft', 'Page'],
	['Soft', 'Panel'],
	['CardInk', 'Card'],
	['CardInk', 'Inner'],
	['OnTint', 'Tint']
] as const;

describe('theme colors', () => {
	test.each(themeIds)('%s has its tile', (id) => {
		expect([...colorsOf(id).keys()]).toEqual(expect.arrayContaining(['Page', 'Card', 'Pixel']));
	});

	test.each(themeIds.filter(hasPalette))('%s is complete and readable', (id) => {
		const colors = colorsOf(id);
		expect(colors.size).toBe(10);
		for (const [ink, ground] of readable) {
			const ratio = contrast(colors.get(ink) ?? '', colors.get(ground) ?? '');
			expect(`${ink} on ${ground} ${ratio >= 4.5}`).toBe(`${ink} on ${ground} true`);
		}
	});
});

function openPage(stored: string | null, prefersDark: boolean) {
	const listeners: Record<string, (event: { key: string | null }) => void> = {};
	const system = {
		matches: prefersDark,
		addEventListener: (_: string, run: () => void) => {
			listeners.system = run;
		}
	};
	const page = { stored, dark: false, theme: null as string | null, scheme: '' };
	const style = {
		set colorScheme(value: string) {
			page.scheme = value;
		}
	};
	const documentElement = {
		classList: {
			toggle: (_: string, on: boolean) => {
				page.dark = on;
			}
		},
		setAttribute: (_: string, value: string) => {
			page.theme = value;
		},
		removeAttribute: () => {
			page.theme = null;
		},
		style
	};
	const window = {
		localStorage: { getItem: (key: string) => (key === THEME_STORAGE_KEY ? page.stored : null) },
		matchMedia: () => system,
		addEventListener: (_: string, run: (event: { key: string | null }) => void) => {
			listeners.storage = run;
		}
	};
	new Function('window', 'document', THEME_INIT_SCRIPT)(window, { documentElement });
	return { page, system, listeners };
}

describe('the look before the first paint', () => {
	test.each([
		[null, false, false, null],
		[null, true, true, null],
		['light', true, false, null],
		['dark', false, true, null],
		['mocha', false, true, 'mocha'],
		['latte', true, false, 'latte'],
		['nonsense', false, false, null],
		['toString', true, true, null]
	] as const)('stored %p with a dark system %p', (stored, prefersDark, dark, theme) => {
		const { page } = openPage(stored, prefersDark);
		expect(page).toEqual({ stored, dark, theme, scheme: dark ? 'dark' : 'light' });
	});

	test('follows the system and other tabs while the page is open', () => {
		const { page, system, listeners } = openPage(null, false);
		system.matches = true;
		listeners.system?.({ key: null });
		expect(page).toMatchObject({ dark: true, theme: null });
		page.stored = 'latte';
		listeners.storage?.({ key: 'something else' });
		expect(page.theme).toBeNull();
		listeners.storage?.({ key: THEME_STORAGE_KEY });
		expect(page).toMatchObject({ dark: false, theme: 'latte' });
	});
});

test('an unknown stored choice follows the system', () => {
	expect(resolveTheme('mocha', false)).toBe('mocha');
	expect(readPreference('mocha')).toBe('mocha');
	for (const stored of ['nonsense', null]) {
		expect(resolveTheme(stored, false)).toBe('light');
		expect(resolveTheme(stored, true)).toBe('dark');
		expect(readPreference(stored)).toBe('system');
	}
});
