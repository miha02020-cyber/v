import type { MultiInstrumentDef, OnlineSoundItem } from '../types/daw';

const TONEJS_BASE = 'https://tonejs.github.io/audio';
const INSTRUMENTS_BASE = 'https://cdn.jsdelivr.net/gh/nbrosowsky/tonejs-instruments@master/samples';

const DRUM_KITS: Array<{ id: string; label: string }> = [
  { id: 'CR78', label: 'Roland CR-78' },
  { id: 'LINN', label: 'LinnDrum' },
  { id: 'R8', label: 'Roland R-8' },
  { id: 'Techno', label: 'Techno 909' },
  { id: 'acoustic-kit', label: 'Acoustic Kit' },
  { id: 'KPR77', label: 'Korg KPR-77' },
  { id: '4OP-FM', label: '4OP-FM Drums' },
  { id: 'breakbeat8', label: 'Breakbeat 8' },
  { id: 'breakbeat9', label: 'Breakbeat 9' },
  { id: 'breakbeat13', label: 'Breakbeat 13' },
  { id: 'Stark', label: 'Stark Kit' },
  { id: 'Kit3', label: 'Studio Kit 3' },
  { id: 'Kit8', label: 'Electronic Kit 8' },
  { id: 'Bongos', label: 'Bongo Percussion' },
];

const KIT_PIECES: Array<{ file: string; ua: string }> = [
  { file: 'kick', ua: 'Бочка (Kick)' },
  { file: 'snare', ua: 'Малий (Snare)' },
  { file: 'hihat', ua: 'Хет (Hi-Hat)' },
  { file: 'tom1', ua: 'Том 1' },
  { file: 'tom2', ua: 'Том 2' },
  { file: 'tom3', ua: 'Том 3' },
];

// Curated 150+ extra verified real internet samples from tonejs.github.io/audio/berklee/
const BERKLEE_PACKS: Array<{
  cat: OnlineSoundItem['category'];
  sub: string;
  items: Array<[string, string]>;
}> = [
  {
    cat: 'drums',
    sub: 'Claps & Percussion',
    items: [
      ['Clap1.mp3', 'Клеп 1 (Studio Clap)'],
      ['Clap2.mp3', 'Клеп 2 (Tight Clap)'],
      ['Clap3.mp3', 'Клеп 3 (Room Clap)'],
      ['china_cymbal1.mp3', 'Тарілка China 1'],
      ['china_cymbal2.mp3', 'Тарілка China 2'],
      ['bowed_cymbal_1.mp3', 'Смичкова тарілка 1'],
      ['bowed_cymbal_2.mp3', 'Смичкова тарілка 2'],
      ['war_drum_1.mp3', 'Військовий барабан (War Drum)'],
      ['thunder_drum_1.mp3', 'Громовий барабан 1'],
      ['thunder_drum_2.mp3', 'Громовий барабан 2'],
      ['timbale_glitch_1.mp3', 'Тімбалес Глітч 1'],
      ['timbale_glitch_2.mp3', 'Тімбалес Глітч 2'],
      ['woodblock_pitched-do.mp3', 'Вудблок (Do)'],
      ['woodblock_pitched-mi.mp3', 'Вудблок (Mi)'],
      ['woodblock_pitched-sol.mp3', 'Вудблок (Sol)'],
      ['woodblock_pitched-ti.mp3', 'Вудблок (Ti)'],
      ['wooden_clap1.mp3', 'Дерев’яний клеп 1'],
      ['wooden_clap2.mp3', 'Дерев’яний клеп 2'],
      ['woodenclaps+rattle1.mp3', 'Маракас + Клеп 1'],
      ['balloon_drumming1.mp3', 'Перкусія Bass Pop 1'],
      ['balloon_drumming2.mp3', 'Перкусія Bass Pop 2'],
      ['bang_wood_on_metal1.mp3', 'Удар дерево/метал 1'],
      ['bang_wood_on_metal2.mp3', 'Удар дерево/метал 2'],
    ],
  },
  {
    cat: 'bass',
    sub: 'Бас-семпли (FM / Analog)',
    items: [
      ['FM_doublebass.mp3', 'FM Double Bass 1'],
      ['FM_doublebass2.mp3', 'FM Double Bass 2'],
      ['FM_doublebass3.mp3', 'FM Double Bass 3'],
      ['FM_doublebass4.mp3', 'FM Double Bass 4'],
      ['weird_saw_1.mp3', 'Saw Acid Bass'],
      ['Analogsynth2_low.mp3', 'Analog Sub Bass Low'],
      ['Analogsynth_octaves_low.mp3', 'Analog Octaves Bass'],
      ['Shortsynth_low.mp3', 'Short Punch Bass'],
      ['theremin_low_1.mp3', 'Theremin Sub Low'],
    ],
  },
  {
    cat: 'synth',
    sub: 'Analog & FM Synths',
    items: [
      ['Analogsynth2_lowmid.mp3', 'Analog Synth Low-Mid'],
      ['Analogsynth2_mid.mp3', 'Analog Synth Mid'],
      ['Analogsynth2_highmid.mp3', 'Analog Synth High-Mid'],
      ['Analogsynth2_high.mp3', 'Analog Synth High'],
      ['Analogsynth_octaves_mid.mp3', 'Analog Octaves Mid'],
      ['Analogsynth_octaves_high.mp3', 'Analog Octaves High'],
      ['FM_dubhit1.mp3', 'FM Dub Chord 1'],
      ['FM_dubhit2.mp3', 'FM Dub Chord 2'],
      ['FM_dubhit3.mp3', 'FM Dub Chord 3'],
      ['FM_beat.mp3', 'FM Beat Hit'],
      ['FM_long.mp3', 'FM Long Drone'],
      ['Shortsynth_mid.mp3', 'Short Synth Stab'],
      ['Shortsynth_mid2.mp3', 'Short Synth Stab 2'],
      ['Shortsynth_high.mp3', 'Short Synth High'],
      ['Longsynth1.mp3', 'Ambient Pad 1'],
      ['Longsynth2.mp3', 'Ambient Pad 2'],
      ['Longsynth3.mp3', 'Ambient Pad 3'],
      ['Longsynth4.mp3', 'Ambient Pad 4'],
      ['Longsynth5.mp3', 'Ambient Pad 5'],
      ['Longsynth6.mp3', 'Ambient Pad 6'],
      ['arpeggio1.mp3', 'Арпеджіо 1'],
      ['arpeggio2.mp3', 'Арпеджіо 2'],
      ['arpeggio3crazy.mp3', 'Арпеджіо Crazy'],
      ['arpeggio_shortFX1.mp3', 'Арпеджіо FX 1'],
      ['arpeggio_shortFX2.mp3', 'Арпеджіо FX 2'],
      ['wacky_synth1.mp3', 'Wacky Synth 1'],
      ['wacky_synth2.mp3', 'Wacky Synth 2'],
      ['wacky_synth3.mp3', 'Wacky Synth 3'],
      ['wacky_synth4.mp3', 'Wacky Synth 4'],
      ['casiohorn1.mp3', 'Casio Horn 1'],
      ['casiohorn2.mp3', 'Casio Horn 2'],
      ['casiohorn_glissando1.mp3', 'Casio Glissando'],
      ['theremin_octave_1.mp3', 'Терменвокс Octave'],
      ['theremin_reverb_1.mp3', 'Терменвокс Reverb'],
      ['theremin_wow_1.mp3', 'Терменвокс Wow'],
    ],
  },
  {
    cat: 'synth',
    sub: 'Дзвони, Калімба та Струни',
    items: [
      ['Kalimba_1.mp3', 'Калімба 1'],
      ['Kalimba_2.mp3', 'Калімба 2'],
      ['Kalimba_3.mp3', 'Калімба 3'],
      ['Kalimba_4.mp3', 'Калімба 4'],
      ['Pling1.mp3', 'Pling Bell 1'],
      ['Pling2.mp3', 'Pling Bell 2'],
      ['Pling3.mp3', 'Pling Bell 3'],
      ['bell1.mp3', 'Дзвін Studio 1'],
      ['bell2.mp3', 'Дзвін Studio 2'],
      ['bell3.mp3', 'Дзвін Studio 3'],
      ['templebell1.mp3', 'Храмовий дзвін 1'],
      ['templebell2.mp3', 'Храмовий дзвін 2'],
      ['templebell3.mp3', 'Храмовий дзвін 3'],
      ['bowl_bell.mp3', 'Співаюча чаша 1'],
      ['bowl_bell2.mp3', 'Співаюча чаша 2'],
      ['tinybell1.mp3', 'Міні-дзвіночок 1'],
      ['tinybell2.mp3', 'Міні-дзвіночок 2'],
      ['chime_1.mp3', 'Чаймс (Chime 1)'],
      ['chime_2.mp3', 'Чаймс (Chime 2)'],
      ['wind_chimes_1.mp3', 'Вітряні дзвіночки'],
      ['bass_string1.mp3', 'Бас-струна 1'],
      ['bass_string2.mp3', 'Бас-струна 2'],
      ['bass_string3.mp3', 'Бас-струна 3'],
      ['violin_bounce1.mp3', 'Скрипка Spiccato 1'],
      ['violin_scratch1.mp3', 'Скрипка Scratch FX'],
      ['wineglasstone1.mp3', 'Кришталевий келих 1'],
      ['wineglasstone2.mp3', 'Кришталевий келих 2'],
      ['tuning_fork.mp3', 'Камертон'],
    ],
  },
  {
    cat: 'synth',
    sub: 'Вокал, Хор та Вокодер',
    items: [
      ['ahntone_c2.mp3', 'Хор Ahn C2'],
      ['ahntone_c3.mp3', 'Хор Ahn C3'],
      ['ahntone_c4.mp3', 'Хор Ahn C4'],
      ['ahntone_c5.mp3', 'Хор Ahn C5'],
      ['vocal_synth1.mp3', 'Вокал-синт 1'],
      ['vocal_synth2.mp3', 'Вокал-синт 2'],
      ['vocal_synth3.mp3', 'Вокал-синт 3'],
      ['vocal_hum_1.mp3', 'Вокальний гул 1'],
      ['voclongchord.mp3', 'Вокодер Акорд 1'],
      ['voclongchord2.mp3', 'Вокодер Акорд 2'],
      ['vocoder1.mp3', 'Вокодер Голос 1'],
      ['vocoder2_short.mp3', 'Вокодер Короткий'],
      ['vocoder4_long.mp3', 'Вокодер Довгий'],
      ['thisIsTheSoundOfAVocoder.mp3', 'Vocoder Phrase FX'],
      ['up_down_vocals_1.mp3', 'Вокал Up/Down'],
    ],
  },
  {
    cat: 'fx',
    sub: 'Sci-Fi, Лазери та Вініл',
    items: [
      ['Resonant_FM_laser1.mp3', 'FM Лазер 1'],
      ['Resonant_FM_laser2.mp3', 'FM Лазер 2'],
      ['Resonant_FM_laser3.mp3', 'FM Лазер 3'],
      ['Cool_WhaleFX_Analog1.mp3', 'Deep Analog Sweep 1'],
      ['Cool_WhaleFX_Analog2.mp3', 'Deep Analog Sweep 2'],
      ['alien_1.mp3', 'Чужий FX 1'],
      ['alien_2.mp3', 'Чужий FX 2'],
      ['ufo_fly_by1.mp3', 'НЛО Проліт 1'],
      ['ufo_fly_by2.mp3', 'НЛО Проліт 2'],
      ['alarm1.mp3', 'Сигнал тривоги 1'],
      ['ambient_policesiren.mp3', 'Сирена Ambient'],
      ['vinyl_hit_1.mp3', 'Вініловий удар 1'],
      ['vinyl_hit_2.mp3', 'Вініловий удар 2'],
      ['whistle1.mp3', 'Свист 1'],
      ['whistle2.mp3', 'Свист 2'],
    ],
  },
  {
    cat: 'fx',
    sub: 'Удари, Скло, Метал та Природа',
    items: [
      ['GlassBreak1.mp3', 'Розбите скло 1'],
      ['GlassBreak2.mp3', 'Розбите скло 2'],
      ['DoorSlam1.mp3', 'Удар дверей 1'],
      ['DroppingCoins1.mp3', 'Монети 1'],
      ['DroppingCoins2.mp3', 'Монети 2'],
      ['Metal_on_the_ground_1.mp3', 'Дзвін металу 1'],
      ['LOUDmetal_bars1.mp3', 'Важкий метал 1'],
      ['thunder1.mp3', 'Грім 1'],
      ['thunder2.mp3', 'Грім 2'],
      ['water_bubbles1.mp3', 'Бульбашки води 1'],
      ['water_hit1.mp3', 'Плескіт води 1'],
      ['watersplash1.mp3', 'Сплеск води'],
      ['waterfall.mp3', 'Водоспад'],
      ['waves_small.mp3', 'Хвилі моря'],
      ['underground-ambience.mp3', 'Підземний ембіент'],
      ['train1.mp3', 'Потяг (Train FX)'],
      ['techno_sequence2.mp3', 'Техно секвенція 2'],
      ['techno_sequence3.mp3', 'Техно секвенція 3'],
    ],
  },
];

export const ONLINE_SOUNDS: OnlineSoundItem[] = [
  // 14 Real Drum Kits from tonejs.github.io/audio
  ...DRUM_KITS.flatMap((kit) =>
    KIT_PIECES.map((piece) => ({
      id: `drum-${kit.id}-${piece.file}`,
      name: `${kit.label} · ${piece.ua}`,
      category: 'drums' as const,
      subcategory: kit.label,
      url: `${TONEJS_BASE}/drum-samples/${kit.id}/${piece.file}.mp3`,
      tags: ['drum', kit.id.toLowerCase(), piece.file],
    }))
  ),

  // Extra One-Shot Drums from drum-samples root
  {
    id: 'drum-djembe',
    name: 'Джембе (Djembe Hit)',
    category: 'drums',
    subcategory: 'Claps & Percussion',
    url: `${TONEJS_BASE}/drum-samples/Djembe.mp3`,
    tags: ['percussion', 'djembe'],
  },
  {
    id: 'drum-hihat-short',
    name: 'Короткий Хет (Crisp Hat)',
    category: 'drums',
    subcategory: 'Claps & Percussion',
    url: `${TONEJS_BASE}/drum-samples/hihat-short.mp3`,
    tags: ['hihat', 'hat'],
  },

  // 130+ Berklee curated sounds
  ...BERKLEE_PACKS.flatMap((pack) =>
    pack.items.map(([file, label]) => ({
      id: `brk-${file.replace(/[^a-zA-Z0-9]/g, '-')}`,
      name: label,
      category: pack.cat,
      subcategory: pack.sub,
      url: `${TONEJS_BASE}/berklee/${file}`,
      tags: [pack.cat, pack.sub.toLowerCase(), file.toLowerCase()],
    }))
  ),

  // Loops & Breaks
  {
    id: 'loop-break-12',
    name: 'Breakbeat Loop 12',
    category: 'loops',
    subcategory: 'Drum Loops',
    url: `${TONEJS_BASE}/drum-samples/loops/break12.mp3`,
    tags: ['loop', 'breakbeat'],
  },
  {
    id: 'loop-break-28',
    name: 'Breakbeat Loop 28',
    category: 'loops',
    subcategory: 'Drum Loops',
    url: `${TONEJS_BASE}/drum-samples/loops/break28.mp3`,
    tags: ['loop', 'breakbeat'],
  },
  {
    id: 'loop-break-29',
    name: 'Breakbeat Loop 29',
    category: 'loops',
    subcategory: 'Drum Loops',
    url: `${TONEJS_BASE}/drum-samples/loops/break29.mp3`,
    tags: ['loop', 'breakbeat'],
  },
  {
    id: 'loop-blueyellow',
    name: 'BlueYellow Groove Loop',
    category: 'loops',
    subcategory: 'Drum Loops',
    url: `${TONEJS_BASE}/drum-samples/loops/blueyellow.mp3`,
    tags: ['loop', 'groove'],
  },
  {
    id: 'loop-cool-7',
    name: 'Groove Loop 7',
    category: 'loops',
    subcategory: 'Drum Loops',
    url: `${TONEJS_BASE}/drum-samples/loops/coolloop7.mp3`,
    tags: ['loop', 'groove'],
  },
  {
    id: 'loop-ominous',
    name: 'Ominous Beat Loop',
    category: 'loops',
    subcategory: 'Drum Loops',
    url: `${TONEJS_BASE}/drum-samples/loops/ominous.mp3`,
    tags: ['loop', 'dark'],
  },
  {
    id: 'loop-organ-chords',
    name: 'Organ Echo Chords',
    category: 'loops',
    subcategory: 'Melodic Loops',
    url: `${TONEJS_BASE}/drum-samples/loops/organ-echo-chords.mp3`,
    tags: ['loop', 'organ', 'chords'],
  },
  {
    id: 'loop-conga',
    name: 'Conga Rhythm Loop',
    category: 'loops',
    subcategory: 'Drum Loops',
    url: `${TONEJS_BASE}/drum-samples/conga-rhythm.mp3`,
    tags: ['loop', 'conga'],
  },
  {
    id: 'loop-handdrum',
    name: 'Hand Drum Loop',
    category: 'loops',
    subcategory: 'Drum Loops',
    url: `${TONEJS_BASE}/drum-samples/handdrum-loop.mp3`,
    tags: ['loop', 'percussion'],
  },
  {
    id: 'loop-chords',
    name: 'Synth Chords Loop',
    category: 'loops',
    subcategory: 'Melodic Loops',
    url: `${TONEJS_BASE}/loop/chords.mp3`,
    tags: ['loop', 'chords'],
  },
  {
    id: 'loop-bass',
    name: 'Deep Bass Loop',
    category: 'bass',
    subcategory: 'Басові лупи',
    url: `${TONEJS_BASE}/loop/bass.mp3`,
    tags: ['loop', 'bass'],
  },
  {
    id: 'loop-drone',
    name: 'Ambient Drone Loop',
    category: 'loops',
    subcategory: 'Melodic Loops',
    url: `${TONEJS_BASE}/loop/drone.mp3`,
    tags: ['loop', 'drone'],
  },

  // Real Convolution Impulse Responses (for Reverb Plugin)
  {
    id: 'ir-berlin-tunnel',
    name: 'IR: Берлінський тунель (Hall)',
    category: 'ir',
    subcategory: 'Reverb IRs',
    url: `${TONEJS_BASE}/impulse-responses/berlin_tunnel_ir.wav`,
    tags: ['reverb', 'ir', 'hall'],
  },
  {
    id: 'ir-matrix-1',
    name: 'IR: Matrix Studio Room',
    category: 'ir',
    subcategory: 'Reverb IRs',
    url: `${TONEJS_BASE}/impulse-responses/matrix-reverb1.mp3`,
    tags: ['reverb', 'ir', 'room'],
  },
  {
    id: 'ir-matrix-4',
    name: 'IR: Matrix Large Hall',
    category: 'ir',
    subcategory: 'Reverb IRs',
    url: `${TONEJS_BASE}/impulse-responses/matrix-reverb4.mp3`,
    tags: ['reverb', 'ir', 'hall'],
  },
  {
    id: 'ir-spring',
    name: 'IR: Пружинний реверб (Spring)',
    category: 'ir',
    subcategory: 'Reverb IRs',
    url: `${TONEJS_BASE}/impulse-responses/feedback-spring.mp3`,
    tags: ['reverb', 'ir', 'spring'],
  },
  {
    id: 'ir-cosmic',
    name: 'IR: Космічний простір (Cosmic)',
    category: 'ir',
    subcategory: 'Reverb IRs',
    url: `${TONEJS_BASE}/impulse-responses/cosmic-ping-long.mp3`,
    tags: ['reverb', 'ir', 'ambient'],
  },
  {
    id: 'ir-backslap',
    name: 'IR: Backslap Studio',
    category: 'ir',
    subcategory: 'Reverb IRs',
    url: `${TONEJS_BASE}/impulse-responses/backslap1.mp3`,
    tags: ['reverb', 'ir'],
  },
];

// 20 Real Chromatic Multi-Sampled Instruments from nbrosowsky/tonejs-instruments
export const ONLINE_MULTI_INSTRUMENTS: MultiInstrumentDef[] = [
  {
    id: 'piano',
    name: 'Рояль (Grand Piano)',
    category: 'Клавішні',
    baseUrl: `${INSTRUMENTS_BASE}/piano`,
    notes: ['C2', 'Fs2', 'C3', 'Fs3', 'C4', 'Fs4', 'C5', 'Fs5', 'C6'],
  },
  {
    id: 'organ',
    name: 'Орган (Church Organ)',
    category: 'Клавішні',
    baseUrl: `${INSTRUMENTS_BASE}/organ`,
    notes: ['C2', 'Fs2', 'C3', 'Fs3', 'C4', 'Fs4', 'C5', 'Fs5'],
  },
  {
    id: 'harmonium',
    name: 'Фісгармонія (Harmonium)',
    category: 'Клавішні',
    baseUrl: `${INSTRUMENTS_BASE}/harmonium`,
    notes: ['C2', 'Fs2', 'C3', 'Fs3', 'C4', 'Fs4', 'C5'],
  },
  {
    id: 'bass-electric',
    name: 'Бас-гітара (Electric Bass)',
    category: 'Бас і Гітари',
    baseUrl: `${INSTRUMENTS_BASE}/bass-electric`,
    notes: ['Cs1', 'G1', 'Cs2', 'G2', 'Cs3', 'G3', 'Cs4', 'G4'],
  },
  {
    id: 'guitar-acoustic',
    name: 'Акустична гітара',
    category: 'Бас і Гітари',
    baseUrl: `${INSTRUMENTS_BASE}/guitar-acoustic`,
    notes: ['D2', 'G2', 'C3', 'F3', 'A3', 'D4', 'G4', 'C5'],
  },
  {
    id: 'guitar-electric',
    name: 'Електрогітара',
    category: 'Бас і Гітари',
    baseUrl: `${INSTRUMENTS_BASE}/guitar-electric`,
    notes: ['Cs2', 'Fs2', 'C3', 'Fs3', 'C4', 'Fs4', 'C5', 'A5'],
  },
  {
    id: 'guitar-nylon',
    name: 'Класична гітара (Nylon)',
    category: 'Бас і Гітари',
    baseUrl: `${INSTRUMENTS_BASE}/guitar-nylon`,
    notes: ['E2', 'A2', 'D3', 'G3', 'Cs4', 'Fs4', 'B4', 'E5'],
  },
  {
    id: 'violin',
    name: 'Скрипка (Violin)',
    category: 'Струнні',
    baseUrl: `${INSTRUMENTS_BASE}/violin`,
    notes: ['G3', 'C4', 'G4', 'C5', 'G5', 'C6', 'G6'],
  },
  {
    id: 'cello',
    name: 'Віолончель (Cello)',
    category: 'Струнні',
    baseUrl: `${INSTRUMENTS_BASE}/cello`,
    notes: ['C2', 'G2', 'C3', 'G3', 'C4', 'G4', 'C5'],
  },
  {
    id: 'contrabass',
    name: 'Контрабас (Contrabass)',
    category: 'Струнні',
    baseUrl: `${INSTRUMENTS_BASE}/contrabass`,
    notes: ['G1', 'C2', 'Fs2', 'A2', 'Cs3', 'Gs3'],
  },
  {
    id: 'harp',
    name: 'Арфа (Orchestral Harp)',
    category: 'Струнні',
    baseUrl: `${INSTRUMENTS_BASE}/harp`,
    notes: ['E1', 'G1', 'D2', 'A2', 'C3', 'E3', 'A4', 'C5', 'D6'],
  },
  {
    id: 'flute',
    name: 'Флейта (Flute)',
    category: 'Духові',
    baseUrl: `${INSTRUMENTS_BASE}/flute`,
    notes: ['C4', 'E4', 'A4', 'C5', 'E5', 'A5', 'C6'],
  },
  {
    id: 'clarinet',
    name: 'Кларнет (Clarinet)',
    category: 'Духові',
    baseUrl: `${INSTRUMENTS_BASE}/clarinet`,
    notes: ['D3', 'F3', 'As3', 'D4', 'F4', 'As4', 'D5', 'F5'],
  },
  {
    id: 'saxophone',
    name: 'Саксофон (Saxophone)',
    category: 'Духові',
    baseUrl: `${INSTRUMENTS_BASE}/saxophone`,
    notes: ['D3', 'G3', 'C4', 'E4', 'A4', 'C5', 'F5'],
  },
  {
    id: 'trumpet',
    name: 'Труба (Trumpet)',
    category: 'Мідні',
    baseUrl: `${INSTRUMENTS_BASE}/trumpet`,
    notes: ['F3', 'A3', 'C4', 'F4', 'G4', 'As4', 'D5', 'F5'],
  },
  {
    id: 'trombone',
    name: 'Тромбон (Trombone)',
    category: 'Мідні',
    baseUrl: `${INSTRUMENTS_BASE}/trombone`,
    notes: ['As1', 'F2', 'C3', 'F3', 'C4', 'F4'],
  },
  {
    id: 'french-horn',
    name: 'Валторна (French Horn)',
    category: 'Мідні',
    baseUrl: `${INSTRUMENTS_BASE}/french-horn`,
    notes: ['A1', 'Ds2', 'G2', 'A3', 'C4', 'F5'],
  },
  {
    id: 'tuba',
    name: 'Туба (Tuba)',
    category: 'Мідні',
    baseUrl: `${INSTRUMENTS_BASE}/tuba`,
    notes: ['F1', 'As1', 'F2', 'As2', 'D3', 'F3'],
  },
  {
    id: 'bassoon',
    name: 'Фагот (Bassoon)',
    category: 'Духові',
    baseUrl: `${INSTRUMENTS_BASE}/bassoon`,
    notes: ['G2', 'A2', 'C3', 'G3', 'A3', 'C4', 'E4', 'G4'],
  },
  {
    id: 'xylophone',
    name: 'Ксилофон (Xylophone)',
    category: 'Ударно-мелодійні',
    baseUrl: `${INSTRUMENTS_BASE}/xylophone`,
    notes: ['G4', 'C5', 'G5', 'C6', 'G6', 'C7'],
  },
];

const NOTE_MAP: Record<string, number> = {
  C: 0,
  Cs: 1,
  D: 2,
  Ds: 3,
  E: 4,
  F: 5,
  Fs: 6,
  G: 7,
  Gs: 8,
  A: 9,
  As: 10,
  B: 11,
};

export function noteNameToMidi(name: string): number {
  const m = name.match(/^([A-G]s?)(\d)$/);
  if (!m) return 60;
  const semitone = NOTE_MAP[m[1]] ?? 0;
  const octave = Number(m[2]);
  return (octave + 1) * 12 + semitone;
}

export function findClosestInstrumentSample(
  inst: MultiInstrumentDef,
  targetMidi: number
): { url: string; rootMidi: number } {
  let bestNote = inst.notes[0];
  let bestMidi = noteNameToMidi(bestNote);
  let bestDist = Math.abs(targetMidi - bestMidi);

  for (let i = 1; i < inst.notes.length; i++) {
    const m = noteNameToMidi(inst.notes[i]);
    const dist = Math.abs(targetMidi - m);
    if (dist < bestDist) {
      bestDist = dist;
      bestMidi = m;
      bestNote = inst.notes[i];
    }
  }

  return {
    url: `${inst.baseUrl}/${bestNote}.mp3`,
    rootMidi: bestMidi,
  };
}
