const TITLE_STOP_WORDS = new Set([
  'ft',
  'feat',
  'featuring',
  'official',
  'audio',
  'video',
  'lyric',
  'lyrics',
  'mv',
  'music',
  'hd',
  'hq',
]);

const VERSION_MODIFIER_KEYWORDS = [
  'cover',
  'covered',
  'voice',
  'karaoke',
  'instrumental',
  'koplo',
  'jandhut',
  'dangdut',
  'campursari',
  'sholawat',
  'remix',
  'rmx',
  'mashup',
  'medley',
  'parody',
  'reaction',
  'tutorial',
  'chord',
  'piano',
  'violin',
  'acoustic',
  'akustik',
  'unplugged',
  'orchestra',
  'musicbox',
  'ringtone',
  'demo',
  'remake',
  'rework',
  'flip',
  'counter',
  'balasan',
  'pov',
  'lofi',
  'sped',
  'spedup',
  'speed',
  'slow',
  'slowed',
  'fast',
  'reverb',
  'nightcore',
  'pitched',
  'chipmunk',
  '8bit',
  'chiptune',
  '8d',
  'bass',
  'bassboosted',
  'horeg',
  'funkot',
  'breakbeat',
  'dugem',
  'dj',
  'edit',
  'bootleg',
  'live',
  'version',
  'versi',
  'jedag',
  'acapella',
  'tribute',
  'snippet',
  'teaser',
];

const GENERIC_ARTIST_NAMES = new Set([
  'artis tidak diketahui',
  'unknown artist',
  'youtube music',
  'various artists',
  '',
]);

export function normalizeMatchText(input: string): string {
  return input
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripParentheticals(input: string): string {
  const stripped = input.replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\s+/g, ' ').trim();
  return stripped || input;
}

function tokenizeWords(input: string): string[] {
  const norm = normalizeMatchText(input);
  return norm ? norm.split(' ').filter(Boolean) : [];
}

function extractCoreTitleTokens(title: string): string[] {
  const primarySegment = stripParentheticals(title);
  const rawWords = tokenizeWords(primarySegment);
  const significant = rawWords.filter(
    (w) => !TITLE_STOP_WORDS.has(w) && (w.length >= 2 || rawWords.length <= 2)
  );
  if (significant.length > 0) return significant;

  const fallbackWords = tokenizeWords(title);
  return fallbackWords.filter((w) => !TITLE_STOP_WORDS.has(w));
}

const ARTIST_DESCRIPTOR_WORDS = new Set(['remix', 'official', 'topic', 'vevo']);

function extractArtistGroups(artist: string): string[][] {
  const normRaw = artist.trim();
  if (!normRaw || GENERIC_ARTIST_NAMES.has(normRaw.toLowerCase())) {
    return [];
  }

  const parts = normRaw
    .split(/,|&|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bx\b/gi)
    .map((p) => {
      const tokens = tokenizeWords(p);
      const filtered = tokens.filter((t) => !ARTIST_DESCRIPTOR_WORDS.has(t));
      return filtered.length > 0 ? filtered : tokens;
    })
    .filter((tokens) => tokens.length > 0);

  return parts;
}

export function scoreStrictTrackMatch(
  expectedTitle: string,
  expectedArtist: string,
  candTitle: string,
  candArtist: string,
  category?: string
): number {
  const expTitleClean = expectedTitle.trim();
  const candTitleClean = candTitle.trim();
  if (!expTitleClean || !candTitleClean) return -1;

  const expTitleTokens = extractCoreTitleTokens(expTitleClean);
  if (expTitleTokens.length === 0) return -1;

  const candTitleBaseTokens = tokenizeWords(stripParentheticals(candTitleClean));
  const candTitleAllTokens = tokenizeWords(candTitleClean);
  const candTitleCounts = new Map<string, number>();
  for (const tok of candTitleAllTokens) {
    candTitleCounts.set(tok, (candTitleCounts.get(tok) || 0) + 1);
  }
  const candTitleJoined = candTitleAllTokens.join('');
  const usedJoinedCounts = new Map<string, number>();

  let titleHits = 0;
  for (const token of expTitleTokens) {
    const exactLeft = candTitleCounts.get(token) || 0;
    if (exactLeft > 0) {
      candTitleCounts.set(token, exactLeft - 1);
      titleHits++;
    } else if (token.length >= 4 && candTitleJoined.includes(token)) {
      const totalOccurrences = candTitleJoined.split(token).length - 1;
      const alreadyUsed = usedJoinedCounts.get(token) || 0;
      const exactUsed = candTitleAllTokens.filter((t) => t === token).length;
      if (totalOccurrences > exactUsed + alreadyUsed) {
        usedJoinedCounts.set(token, alreadyUsed + 1);
        titleHits++;
      }
    }
  }

  const requiredHits =
    expTitleTokens.length <= 3
      ? expTitleTokens.length
      : Math.ceil(expTitleTokens.length * 0.8);

  if (titleHits < requiredHits) {
    return -1;
  }

  const expectedModifierSet = new Set([
    ...tokenizeWords(expectedTitle),
    ...tokenizeWords(expectedArtist),
  ]);
  const candModifierTokens = [
    ...candTitleAllTokens,
    ...tokenizeWords(candArtist),
  ];

  const catLower = (category || '').toLowerCase();
  const isCategoryRemix =
    catLower.includes('jedag') ||
    catLower.includes('dj_remix') ||
    catLower.includes('dj_edm_jj') ||
    catLower.includes('remix');
  const isExpectedRemixOrDj =
    expectedModifierSet.has('remix') ||
    expectedModifierSet.has('dj') ||
    expectedModifierSet.has('jedag') ||
    expectedModifierSet.has('jedug') ||
    expectedModifierSet.has('breakbeat') ||
    expectedModifierSet.has('funkot') ||
    expectedModifierSet.has('koplo') ||
    isCategoryRemix;

  for (const kw of VERSION_MODIFIER_KEYWORDS) {
    if (
      isExpectedRemixOrDj &&
      (kw === 'bass' ||
        kw === 'edit' ||
        kw === 'dj' ||
        kw === 'remix' ||
        kw === 'rmx' ||
        kw === 'koplo' ||
        kw === 'jedag' ||
        kw === 'version' ||
        kw === 'versi')
    ) {
      continue;
    }
    if (!expectedModifierSet.has(kw) && candModifierTokens.includes(kw)) {
      return -1;
    }
  }

  // 3. Strict Artist Validation: at least one expected artist group must match
  // either in candidate artist or in candidate title (common on YouTube uploads).
  const artistGroups = extractArtistGroups(expectedArtist);
  const candArtistTokens = tokenizeWords(candArtist);
  const candArtistSet = new Set(candArtistTokens);
  const candArtistJoined = candArtistTokens.join('');
  const combinedSet = new Set([...candArtistTokens, ...candTitleAllTokens]);
  const combinedJoined = `${candArtistJoined}${candTitleJoined}`;

  let matchedArtistInField = false;
  let matchedArtistAnywhere = false;

  if (artistGroups.length === 0) {
    matchedArtistAnywhere = true;
  } else {
    for (const group of artistGroups) {
      const groupJoined = group.join('');
      const inArtistField =
        group.every((tok) => candArtistSet.has(tok)) ||
        (groupJoined.length >= 4 && candArtistJoined.includes(groupJoined));
      if (inArtistField) {
        matchedArtistInField = true;
        matchedArtistAnywhere = true;
        break;
      }

      const anywhere =
        group.every((tok) => combinedSet.has(tok)) ||
        (groupJoined.length >= 4 && combinedJoined.includes(groupJoined));
      if (anywhere) {
        matchedArtistAnywhere = true;
      }
    }
  }

  if (!matchedArtistAnywhere) {
    return -1;
  }

  // 4. Rank verified matches cleanly
  let score = 50;
  score += Math.round((titleHits / expTitleTokens.length) * 30);

  const expNormBase = normalizeMatchText(stripParentheticals(expTitleClean));
  const candNormBase = normalizeMatchText(stripParentheticals(candTitleClean));
  if (expNormBase === candNormBase) {
    score += 40;
  } else if (candNormBase.startsWith(expNormBase)) {
    score += 20;
  }

  if (matchedArtistInField) {
    score += 25;
  } else {
    score += 10;
  }

  const extraWords = Math.max(0, candTitleBaseTokens.length - expTitleTokens.length);
  score -= Math.min(20, extraWords * 3);

  return Math.max(1, score);
}

export function isStrictTrackMatch(
  expectedTitle: string,
  expectedArtist: string,
  candTitle: string,
  candArtist: string
): boolean {
  return scoreStrictTrackMatch(expectedTitle, expectedArtist, candTitle, candArtist) >= 0;
}

export const HARD_MAX_DURATION_DIFF_SEC = 35;

const COMPILATION_OR_MULTI_SONG_PATTERNS: Array<{ re: RegExp; keyRe: RegExp }> = [
  { re: /\bfull\s*album\b/i, keyRe: /\bfull\s*album\b/i },
  { re: /\bcompilation\b/i, keyRe: /\bcompilation\b/i },
  { re: /\bkompilasi\b/i, keyRe: /\bkompilasi\b/i },
  { re: /\bplaylist\b/i, keyRe: /\bplaylist\b/i },
  { re: /\b(?:part|pt\.?)\s*[2-9]\b/i, keyRe: /\b(?:part|pt\.?)\s*[2-9]\b/i },
  { re: /\bmedley\b/i, keyRe: /\bmedley\b/i },
  { re: /\bmash\s*up\b/i, keyRe: /\bmash\s*up\b/i },
  { re: /\bnon[\s-]?stop\b/i, keyRe: /\bnon[\s-]?stop\b/i },
  { re: /\bkumpulan\s+lagu\b/i, keyRe: /\bkumpulan\s+lagu\b/i },
  { re: /\blagu\s+terbaik\b/i, keyRe: /\blagu\s+terbaik\b/i },
  { re: /\bmixtape\b/i, keyRe: /\bmixtape\b/i },
  { re: /\balbum\s+mix\b/i, keyRe: /\balbum\s+mix\b/i },
  { re: /\bfull\s+tracklist\b/i, keyRe: /\bfull\s+tracklist\b/i },
  { re: /\b[1-9]\s*(?:hours?|jam)\b/i, keyRe: /\b[1-9]\s*(?:hours?|jam)\b/i },
];

export function isCompilationOrMultiSongCandidate(
  expectedTitle: string,
  expectedArtist: string,
  candTitle: string,
  candUploader = ''
): boolean {
  const expectedCombined = `${expectedTitle} ${expectedArtist}`.toLowerCase();
  const candCombined = `${candTitle} ${candUploader}`.toLowerCase();

  for (const { re, keyRe } of COMPILATION_OR_MULTI_SONG_PATTERNS) {
    if (re.test(candCombined) && !keyRe.test(expectedCombined)) {
      return true;
    }
  }

  // Strip parentheticals/brackets for separator inspection so e.g. "(Slowed + Reverb)" or "(feat. X & Y)" are checked cleanly
  const candBase = stripParentheticals(candTitle).trim();
  const expTitleHasPlus = /\+/.test(expectedTitle) || /\+/.test(expectedArtist);
  if (/\s+\+\s+/.test(candBase) && !expTitleHasPlus) {
    return true;
  }

  const expHasSlash = /\//.test(expectedTitle) || /\//.test(expectedArtist);
  if (/\s+\/\s+/.test(candBase) && !expHasSlash) {
    return true;
  }

  // Reject " & " inside a single-song candidate title (e.g. "Interaksi & Monokrom")
  // while preserving legitimate artist collaborations ("Lady Gaga & Bruno Mars - Die With A Smile")
  // and songs whose own expected title contains "&" ("Garam & Madu").
  if (/\s+&\s+/.test(candBase) && !expectedTitle.includes('&')) {
    const dashMatch = candBase.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (dashMatch) {
      const lhs = dashMatch[1].trim();
      const rhs = dashMatch[2].trim();
      const rhsTokens = tokenizeWords(rhs);
      const expTitleTokens = extractCoreTitleTokens(expectedTitle);
      const rhsLooksLikeSongTitle =
        expTitleTokens.length > 0 &&
        expTitleTokens.some((tok) => rhsTokens.includes(tok));
      const lhsHasAmp = /\s+&\s+/.test(lhs);
      const rhsHasAmp = /\s+&\s+/.test(rhs);

      if (rhsLooksLikeSongTitle) {
        // Right side is the song title; reject if the song title itself joins two songs with " & "
        if (rhsHasAmp) return true;
        // If left side has " & ", only allow when expectedArtist itself has collaboration markers
        if (
          lhsHasAmp &&
          !/(&|,|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\band\b|\/|\bx\b)/i.test(expectedArtist)
        ) {
          return true;
        }
      } else {
        // Ambiguous dash split with " & " in title
        return true;
      }
    } else {
      // No "Artist - Title" separator and candidate title has " & " when expectedTitle does not
      return true;
    }
  }

  return false;
}

export function isExcludedNonStudioStreamCandidate(
  expectedTitle: string,
  expectedArtist: string,
  candTitle: string,
  candUploader: string,
  category?: string,
  allowOfficialMusicVideo = false
): boolean {
  if (
    isCompilationOrMultiSongCandidate(
      expectedTitle,
      expectedArtist,
      candTitle,
      candUploader
    )
  ) {
    return true;
  }

  const expectedCombined = `${expectedTitle} ${expectedArtist}`.toLowerCase();
  const candLower = candTitle.toLowerCase();
  const uploaderLower = candUploader.toLowerCase();
  const candCombined = `${candLower} ${uploaderLower}`;
  const catLower = (category || '').toLowerCase();
  const isJedagCategory =
    catLower.includes('jedag') || catLower.includes('dj_remix') || catLower.includes('remix');

  const requestedVideo =
    /\b(music video|official video|official music video|video klip|mv|short film|teaser)\b/i.test(
      expectedCombined
    ) || /\bm\s*\/\s*v\b/i.test(expectedCombined);
  const requestedLive = /\blive\b/i.test(expectedCombined);
  const requestedRemix = isJedagCategory || /\b(remix|dj|rmx|koplo|jedag)\b/i.test(expectedCombined);
  const requestedCover = /\bcover\b/i.test(expectedCombined);

  if (
    !requestedVideo &&
    (candLower.includes('short film') ||
      /\bteaser\b/i.test(candCombined) ||
      (!allowOfficialMusicVideo &&
        (candLower.includes('official music video') ||
          candLower.includes('music video') ||
          candLower.includes('official video') ||
          candLower.includes('video klip') ||
          /\bmv\b/i.test(candTitle) ||
          /\bm\s*\/\s*v\b/i.test(candTitle))))
  ) {
    return true;
  }
  if (!requestedLive && /\blive\b/i.test(candCombined)) {
    return true;
  }
  if (!requestedRemix && /\b(remix|rmx|koplo|jedag)\b/i.test(candCombined)) {
    return true;
  }
  if (
    !requestedCover &&
    /\b(cover|covered|ai\s*cover|voice|versi|version|karaoke|instrumental|acoustic|akustik|slowed|reverb|sped\s*up|nightcore|pitched|chipmunk|8d)\b/i.test(
      candCombined
    )
  ) {
    if (!/\b(cover|covered|ai\s*cover|voice|versi|version|karaoke|instrumental|acoustic|akustik|slowed|reverb|sped\s*up|nightcore|pitched|chipmunk|8d)\b/i.test(expectedCombined)) {
      return true;
    }
  }

  return false;
}

const OFFICIAL_RECORD_LABELS = [
  'juni records',
  'hits records',
  'starhits',
  'dc production',
  'dc. production',
  'royal music',
  'rc music',
  'aneka safari',
  'samudra record',
  'perdana record',
  'proaktif',
  'hp music',
  'black champ',
  'pelita utama',
  'musicblast',
  'khatulistiwa',
  'musica studios',
  'musica studio',
  'trinity optima',
  'sony music',
  'universal music',
  'warner music',
  'tuluscompany',
  'tulus company',
  'sun eater',
  'suneater',
  'aquarius musikindo',
  'nagaswara',
  'ascada musik',
  'emotion entertainment',
  '88rising',
  'republic records',
  'atlantic records',
  'columbia records',
  'interscope',
  'yg entertainment',
  'theblacklabel',
  'vevo',
];

export function isOfficialArtistOrLabelChannel(
  candUploader: string,
  expectedArtist: string,
  candTitle = ''
): boolean {
  const uploader = (candUploader || '').trim();
  if (!uploader) return true;
  const groups = extractArtistGroups(expectedArtist);
  if (groups.length === 0) return true;

  const chanTokens = tokenizeWords(uploader);
  const chanSet = new Set(chanTokens);
  const chanJoined = chanTokens.join('');
  const chanLower = uploader.toLowerCase();

  for (const grp of groups) {
    const grpJoined = grp.join('');
    if (
      grp.every((tok) => chanSet.has(tok)) ||
      (grpJoined.length >= 3 && chanJoined.includes(grpJoined))
    ) {
      return true;
    }
  }

  if (OFFICIAL_RECORD_LABELS.some((lbl) => chanLower.includes(lbl))) {
    const titleTokens = tokenizeWords(candTitle);
    const titleSet = new Set(titleTokens);
    const titleJoined = titleTokens.join('');
    if (chanLower.includes('vevo')) return true;
    for (const grp of groups) {
      const grpJoined = grp.join('');
      if (
        grp.every((tok) => titleSet.has(tok)) ||
        (grpJoined.length >= 3 && titleJoined.includes(grpJoined))
      ) {
        return true;
      }
    }
  }

  return false;
}

export function buildStudioStreamSearchQueries(
  title: string,
  artist: string
): string[] {
  const cleanTitle = stripParentheticals(title) || title.trim();
  const primaryArtist = artist
    .split(/,|&|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bx\b/i)[0]
    .trim();

  const queries: string[] = [];
  if (primaryArtist && cleanTitle) {
    queries.push(`${primaryArtist} - ${cleanTitle} Topic`);
    queries.push(`${cleanTitle} ${primaryArtist} Official Audio`);
    queries.push(`${primaryArtist} - ${cleanTitle} Official Audio`);
    queries.push(`${primaryArtist} - ${cleanTitle}`);
  } else if (cleanTitle) {
    queries.push(`${cleanTitle} Official Audio`);
    queries.push(cleanTitle);
  }
  return Array.from(new Set(queries.map((q) => q.trim()).filter(Boolean)));
}

export function scoreAudioSourceAffinity(
  candTitle: string,
  candUploader: string,
  expectedTitle = ''
): number {
  const lowerTitle = candTitle.toLowerCase();
  const lowerUploader = candUploader.toLowerCase();
  const expectedRequestedVideo =
    /\b(music video|official video|official music video|video klip|mv|short film|teaser)\b/i.test(
      expectedTitle
    ) || /\bm\s*\/\s*v\b/i.test(expectedTitle);

  let delta = 0;

  if (/\s*-\s*topic\b/i.test(lowerUploader) || lowerUploader.endsWith('- topic')) {
    delta += 100;
  } else if (lowerUploader.includes('topic') || lowerUploader.includes('vevo') || lowerUploader.includes('official') || OFFICIAL_RECORD_LABELS.some((l) => lowerUploader.includes(l))) {
    delta += 100;
  }

  if (lowerTitle.includes('official audio')) {
    delta += 52;
  } else if (
    lowerTitle.includes('official lyric') ||
    lowerTitle.includes('lyric video') ||
    lowerTitle.includes('lyrics') ||
    lowerTitle.includes('lirik') ||
    /\(audio\)|\[audio\]/i.test(candTitle)
  ) {
    delta += 22;
  }

  if (
    !expectedRequestedVideo &&
    (lowerTitle.includes('official music video') ||
      lowerTitle.includes('music video') ||
      lowerTitle.includes('official video') ||
      lowerTitle.includes('video klip') ||
      lowerTitle.includes('short film') ||
      /\bmv\b/i.test(candTitle) ||
      /\bm\s*\/\s*v\b/i.test(candTitle) ||
      /\bteaser\b/i.test(lowerTitle))
  ) {
    delta -= 120;
  }

  return delta;
}

export interface StudioCandidateInput {
  vid: string;
  title: string;
  uploader: string;
  rawDuration: number;
}

export interface RankedStudioCandidate {
  videoId: string;
  duration: number;
  score: number;
}

export function isWithinStrictDurationTolerance(
  streamDuration: number,
  referenceDuration: number,
  maxToleranceSec = 1.5
): boolean {
  if (
    !Number.isFinite(streamDuration) ||
    streamDuration <= 20 ||
    !Number.isFinite(referenceDuration) ||
    referenceDuration <= 20
  ) {
    return true;
  }
  return Math.abs(streamDuration - referenceDuration) <= maxToleranceSec;
}

export function isStrictVerifiedStreamDuration(
  streamDuration: number,
  officialDuration: number,
  maxToleranceSec = HARD_MAX_DURATION_DIFF_SEC
): boolean {
  if (!Number.isFinite(officialDuration) || officialDuration <= 20) {
    return Number.isFinite(streamDuration) && streamDuration > 20;
  }
  if (!Number.isFinite(streamDuration) || streamDuration <= 20) {
    return false;
  }
  const ceiling = Math.min(maxToleranceSec, HARD_MAX_DURATION_DIFF_SEC);
  return Math.abs(streamDuration - officialDuration) <= ceiling;
}

export function selectStudioAudioCandidates(
  rawItems: StudioCandidateInput[],
  expectedTitle: string,
  expectedArtist: string,
  expectedDuration = 0,
  maxDurationDiffSec = 10,
  category?: string
): RankedStudioCandidate[] {
  const effectiveMaxDiff = Math.min(maxDurationDiffSec, HARD_MAX_DURATION_DIFF_SEC);
  const studioPool: RankedStudioCandidate[] = [];

  for (const item of rawItems) {
    if (!item.vid || !item.title) continue;
    if (item.rawDuration > 0 && item.rawDuration < 70) continue;

    const baseScore = scoreStrictTrackMatch(
      expectedTitle,
      expectedArtist,
      item.title,
      item.uploader,
      category
    );
    if (baseScore < 0) continue;

    if (!isOfficialArtistOrLabelChannel(item.uploader, expectedArtist, item.title)) {
      continue;
    }

    if (
      isExcludedNonStudioStreamCandidate(
        expectedTitle,
        expectedArtist,
        item.title,
        item.uploader,
        category
      )
    ) {
      continue;
    }

    // Studio Duration Matching within effectiveMaxDiff (<= 35s ceiling, preferring closer matches)
    let durationBonus = 0;
    if (expectedDuration > 20) {
      if (item.rawDuration > 0) {
        const diff = Math.abs(item.rawDuration - expectedDuration);
        if (diff > effectiveMaxDiff) {
          continue;
        }
        durationBonus =
          diff <= 1.5
            ? 70
            : diff <= 4
            ? 55
            : diff <= 10
            ? 35
            : Math.max(4, Math.round(25 - diff));
      } else {
        durationBonus = -25;
      }
    }

    const affinity = scoreAudioSourceAffinity(
      item.title,
      item.uploader,
      expectedTitle
    );

    studioPool.push({
      videoId: item.vid,
      duration: item.rawDuration >= 70 ? Math.round(item.rawDuration) : 0,
      score: baseScore + affinity + durationBonus,
    });
  }

  const nonOriginalRejectRe =
    /\b(cover|covered|ai\s*cover|aicover|\bai\b|chord|kunci\s+gitar|tutorial|reaction|parody|tribute|karaoke|minus\s*one|instrumental|no\s*vocals|fingerstyle|piano|violin|biola|gitar|guitar|angklung|suling|sax|saxophone|flute|male\s*ver|female\s*ver|cewe|cowo|reggae|ska|punk|pop\s*punk|metal|rock|bossa|jazz|lofi|lo[\s-]?fi|koplo|dangdut|campursari|horeg|funkot|breakbeat|dugem|remix|rmx|dj|sped\s*up|speed\s*up|slowed|reverb|nightcore|8d|mashup|medley|bootleg|flip|remake|rework|unplugged|orchestra|music\s*box|ringtone|demo|counter|balasan|chipmunk|pitched)\b/i;
  const expectedTextLower = `${expectedTitle} ${expectedArtist}`;
  const expectedAllowsNonOriginal = nonOriginalRejectRe.test(expectedTextLower);

  const scoreLyricFallbackBonus = (title: string): number => {
    const t = title.toLowerCase();
    if (/\b(official\s+audio|audio\s+hd|hq\s+audio)\b/i.test(t)) return 30;
    if (/\b(lirik|lyric|lyrics|audio)\b/i.test(t)) return 18;
    return 0;
  };

  if (studioPool.length === 0 && expectedDuration > 20) {
    // Tier 2: Official artist/label Music Videos whose runtime closely matches the studio track (<= 6s diff)
    const mvMaxDiff = Math.min(6, effectiveMaxDiff);
    for (const item of rawItems) {
      if (!item.vid || !item.title || item.rawDuration < 70) continue;
      const diff = Math.abs(item.rawDuration - expectedDuration);
      if (diff > mvMaxDiff) continue;
      const baseScore = scoreStrictTrackMatch(
        expectedTitle,
        expectedArtist,
        item.title,
        item.uploader,
        category
      );
      if (baseScore < 0) continue;
      if (!isOfficialArtistOrLabelChannel(item.uploader, expectedArtist, item.title)) {
        continue;
      }
      if (
        isExcludedNonStudioStreamCandidate(
          expectedTitle,
          expectedArtist,
          item.title,
          item.uploader,
          category,
          true
        )
      ) {
        continue;
      }
      const durationBonus = diff <= 1.5 ? 70 : diff <= 4 ? 55 : 40;
      const affinity = scoreAudioSourceAffinity(
        item.title,
        item.uploader,
        expectedTitle
      );
      studioPool.push({
        videoId: item.vid,
        duration: Math.round(item.rawDuration),
        score: baseScore + affinity + durationBonus,
      });
    }
  }

  if (studioPool.length === 0) {
    // Tier 3: Exact-title + exact-artist clean lyric/audio re-uploads (any channel) strictly within <= 4s studio duration
    const maxDiffTier3 = expectedDuration > 20 ? Math.min(4, effectiveMaxDiff) : effectiveMaxDiff;
    for (const item of rawItems) {
      if (!item.vid || !item.title) continue;
      if (item.rawDuration > 0 && item.rawDuration < 70) continue;
      if (expectedDuration > 20) {
        if (item.rawDuration <= 0) continue;
        if (Math.abs(item.rawDuration - expectedDuration) > maxDiffTier3) continue;
      }
      if (!expectedAllowsNonOriginal && nonOriginalRejectRe.test(`${item.title} ${item.uploader}`)) {
        continue;
      }
      const baseScore = scoreStrictTrackMatch(
        expectedTitle,
        expectedArtist,
        item.title,
        item.uploader,
        category
      );
      if (baseScore < 0) continue;
      if (
        isExcludedNonStudioStreamCandidate(
          expectedTitle,
          expectedArtist,
          item.title,
          item.uploader,
          category,
          false
        )
      ) {
        continue;
      }
      const diff = expectedDuration > 20 ? Math.abs(item.rawDuration - expectedDuration) : 0;
      const durationBonus = expectedDuration > 20 ? (diff <= 1.5 ? 70 : 55) : 10;
      const lyricBonus = scoreLyricFallbackBonus(item.title);
      const terjemahanPenalty = /\bterjemahan\b/i.test(item.title) ? -12 : 0;
      studioPool.push({
        videoId: item.vid,
        duration: item.rawDuration >= 70 ? Math.round(item.rawDuration) : 0,
        score: baseScore + durationBonus + lyricBonus + terjemahanPenalty,
      });
    }
  }

  if (studioPool.length === 0 && expectedDuration > 20) {
    // Tier 4: Final safety net — clean lyric/audio uploads within <= 6s OR official channel MV within <= 15s
    for (const item of rawItems) {
      if (!item.vid || !item.title || item.rawDuration < 70) continue;
      const diff = Math.abs(item.rawDuration - expectedDuration);
      const isOfficial = isOfficialArtistOrLabelChannel(item.uploader, expectedArtist, item.title);
      const maxAllowed = isOfficial ? Math.min(15, effectiveMaxDiff) : Math.min(6, effectiveMaxDiff);
      if (diff > maxAllowed) continue;
      if (!expectedAllowsNonOriginal && nonOriginalRejectRe.test(`${item.title} ${item.uploader}`)) {
        continue;
      }
      const baseScore = scoreStrictTrackMatch(
        expectedTitle,
        expectedArtist,
        item.title,
        item.uploader,
        category
      );
      if (baseScore < 0) continue;
      if (
        isExcludedNonStudioStreamCandidate(
          expectedTitle,
          expectedArtist,
          item.title,
          item.uploader,
          category,
          isOfficial
        )
      ) {
        continue;
      }
      const durationBonus = Math.max(4, Math.round(45 - diff * 1.5));
      const officialBonus = isOfficial ? 40 : 0;
      const lyricBonus = scoreLyricFallbackBonus(item.title);
      const terjemahanPenalty = /\bterjemahan\b/i.test(item.title) ? -12 : 0;
      studioPool.push({
        videoId: item.vid,
        duration: Math.round(item.rawDuration),
        score: baseScore + durationBonus + officialBonus + lyricBonus + terjemahanPenalty,
      });
    }
  }

  return studioPool.sort((a, b) => b.score - a.score);
}


