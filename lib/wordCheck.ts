// a basic filter shared by anything makers type in public; extend the two lists as needed

// matched only as a whole word, because they also sit inside innocent ones
const wholeWords = [
  'anal',
  'anus',
  'arse',
  'ass',
  'asshole',
  'bastard',
  'bitch',
  'boob',
  'boobs',
  'cock',
  'coon',
  'cum',
  'cunt',
  'dick',
  'dildo',
  'dyke',
  'fag',
  'kike',
  'kys',
  'nazi',
  'nude',
  'nudes',
  'penis',
  'piss',
  'porn',
  'pussy',
  'rape',
  'rapist',
  'sex',
  'sexy',
  'shit',
  'slut',
  'spic',
  'tit',
  'tits',
  'tranny',
  'twat',
  'vagina',
  'wank',
  'whore'
];

// matched anywhere inside a word, so only add ones no ordinary word contains
const anywhere = [
  'bitches',
  'blowjob',
  'bullshit',
  'cocksuck',
  'faggot',
  'fuck',
  'hitler',
  'kkk',
  'nigga',
  'nigger',
  'pedophile',
  'pornhub',
  'retard',
  'shithead'
];

const lookalikes: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's'
};

const wholeWordSet = new Set(wholeWords);

function unmask(word: string): string {
  return word.replace(/[013457@$]/g, (character) => lookalikes[character] ?? character);
}

function isOffensive(word: string): boolean {
  const plain = unmask(word);
  // trailing digits are decoration: "shit99" is still the word
  const trimmed = unmask(word.replace(/\d+$/, ''));
  return (
    wholeWordSet.has(plain) ||
    wholeWordSet.has(trimmed) ||
    anywhere.some((banned) => plain.includes(banned))
  );
}

export function containsOffensiveWord(text: string): boolean {
  return text
    .toLowerCase()
    .split(/\s+/)
    .some((chunk) => {
      const parts = chunk.split(/[^a-z0-9@$]+/).filter(Boolean);
      // the joined form catches spelling a word out with separators
      return [...parts, parts.join('')].some(isOffensive);
    });
}

// for names nobody has to use, where blocking an innocent one costs nothing
export function hidesOffensiveWord(name: string): boolean {
  if (containsOffensiveWord(name)) return true;
  const joined = unmask(name.toLowerCase()).replace(/[^a-z]/g, '');
  return wholeWords.some((word) => word.length > 3 && joined.includes(word));
}
