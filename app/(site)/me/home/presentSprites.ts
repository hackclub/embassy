// one character is one block, a dot is empty. the ice colors are the ones of the flake medal
export const palette: Record<string, string> = {
	o: '#2a1620',
	r: '#ec3750',
	l: '#ff7a86',
	d: '#b8283f',
	k: '#6e1527',
	w: '#f6f1e7',
	s: '#d9d0bf',
	i: '#d3ebf5',
	c: '#84b3ca',
	t: '#477a97'
};

export const lidSprite = [
	'...oooo.....oooo...',
	'..owwwwoo.oowwwwo..',
	'..owddwowwwowddwo..',
	'..oosswwwwwwwssoo..',
	'oooooooswwwsooooooo',
	'ollllllwwwslllllldo',
	'orrrrrrwwwsrrrrrddo',
	'ooooooooooooooooooo'
];

// starts under the lid: the first three rows are the open mouth, lit from inside
export const bodyTop = 5;
export const bodySprite = [
	'.ooooooooooooooooo.',
	'.okkkkkkkkkkkkkkko.',
	'.okkctkiiwiiktckko.',
	'.olllllllllllllldo.',
	'.olrrrrrrirrrrrddo.',
	'.olrrrriririrrrddo.',
	'.olrrrrriiirrrrddo.',
	'.olrrriiiwiiirrddo.',
	'.olrrrrriiirrrrddo.',
	'.olrrrriririrrrddo.',
	'.olrrrrrrirrrrrddo.',
	'.olrrrrrrrrrrrrddo.',
	'.odddddddddddddddo.',
	'.ooooooooooooooooo.'
];

// a day off the calendar, for the longer embassy
export const daySprite = [
	'..oo.....oo..',
	'oowwooooowwoo',
	'olwwlllllwwlo',
	'orrrrrrrrrrdo',
	'ooooooooooooo',
	'owwwwwwwwwwso',
	'owwrrrrrrwwso',
	'owwwwwwrrwwso',
	'owwwwwrrwwwso',
	'owwwwrrwwwwso',
	'owwwwrrwwwwso',
	'owwwwwwwwwwso',
	'ossssssssssso',
	'ooooooooooooo'
];
