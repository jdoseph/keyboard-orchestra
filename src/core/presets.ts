export type PresetId = 'gettysburg' | 'pangram' | 'dickinson';

export interface Preset {
  id: PresetId;
  title: string;
  author: string;
  text: string;
}

export const PRESETS: ReadonlyArray<Preset> = [
  {
    id: 'gettysburg',
    title: 'Gettysburg Address',
    author: 'Abraham Lincoln, 1863',
    text:
      'Four score and seven years ago our fathers brought forth on this continent, a new nation, ' +
      'conceived in Liberty, and dedicated to the proposition that all men are created equal.\n\n' +
      'Now we are engaged in a great civil war, testing whether that nation, or any nation so ' +
      'conceived and so dedicated, can long endure.',
  },
  {
    id: 'pangram',
    title: 'Pangram Suite',
    author: 'Traditional',
    text:
      'The quick brown fox jumps over a lazy dog.\n' +
      'Sphinx of black quartz, judge my vow.\n' +
      'Pack my box with five dozen liquor jugs.',
  },
  {
    id: 'dickinson',
    title: '“Hope” is the thing with feathers',
    author: 'Emily Dickinson, 1891',
    text:
      '“Hope” is the thing with feathers —\n' +
      'That perches in the soul —\n' +
      'And sings the tune without the words —\n' +
      'And never stops — at all —\n\n' +
      'And sweetest — in the Gale — is heard —\n' +
      'And sore must be the storm —\n' +
      'That could abash the little Bird\n' +
      'That kept so many warm —',
  },
];

export function isPresetId(v: unknown): v is PresetId {
  return typeof v === 'string' && PRESETS.some((p) => p.id === v);
}

export function getPreset(id: string): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}
