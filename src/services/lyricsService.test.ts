import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildLineWordTimings,
  buildServerWordTimeline,
  computeExactEnhancedWordProgress,
  filterMandarinLyricLines,
  filterMandarinPlainLyrics,
  hasCjkMetadata,
  isStrictLyricRecordMatch,
  parseKrcLyrics,
  parseLrcLyrics,
  parseYrcLyrics,
  pickBestSearchMatch,
  resolveLineWordSchedules,
  sanitizeLyricsResultForLanguage,
} from './lyricsService';
import {
  createInitialAutoSyncAnchorState,
  createInitialKaraokeTrackerState,
  stepAutoVocalOnsetAlignment,
  stepKaraokeWordTracker,
} from './karaokeSync';
import type { VocalBandMetrics } from '../audio/soundclubEngine';

function makeVocal(overrides: Partial<VocalBandMetrics> = {}): VocalBandMetrics {
  return {
    energy: 0.2,
    peak: 0.35,
    bassEnergy: 0.1,
    vocalDelta: 0,
    spectralFlux: 0,
    ambientFloor: 0.06,
    isVocalActive: true,
    isVocalBurst: false,
    sustainedIntensity: 0,
    hasLiveAudioData: true,
    ...overrides,
  };
}

test('parseLrcLyrics supports <mm:ss.xx>, inline [mm:ss.xx] word tags, and multi-tag lines', () => {
  const angleLrc = `[00:10.00] <00:10.00>Tell <00:10.40>me <00:10.80>why <00:11.50>`;
  const parsedAngle = parseLrcLyrics(angleLrc);
  assert.equal(parsedAngle.length, 1);
  assert.equal(parsedAngle[0].text, 'Tell me why');
  assert.equal(parsedAngle[0].words?.length, 3);
  assert.equal(parsedAngle[0].words?.[0].startTime, 10.0);
  assert.equal(parsedAngle[0].words?.[0].endTime, 10.4);
  assert.equal(parsedAngle[0].words?.[2].startTime, 10.8);
  assert.equal(parsedAngle[0].words?.[2].endTime, 11.5);

  const inlineBracketLrc = `[00:20.00]Say [00:20.50]it [00:20.90]now [00:21.40]`;
  const parsedBracket = parseLrcLyrics(inlineBracketLrc);
  assert.equal(parsedBracket.length, 1);
  assert.equal(parsedBracket[0].text, 'Say it now');
  assert.equal(parsedBracket[0].words?.length, 3);
  assert.equal(parsedBracket[0].words?.[1].startTime, 20.5);
  assert.equal(parsedBracket[0].words?.[1].endTime, 20.9);

  const multiLeadingLrc = `[00:15.00][01:15.00]Chorus line`;
  const parsedMulti = parseLrcLyrics(multiLeadingLrc);
  assert.equal(parsedMulti.length, 2);
  assert.equal(parsedMulti[0].time, 15);
  assert.equal(parsedMulti[1].time, 75);
});

test('parseLrcLyrics merges contiguous syllable tags into whole words with exact syllable keyframes', () => {
  const sylLrc = `[00:12.00]<00:12.00>to<00:12.20>ge<00:12.40>ther <00:12.80>now <00:13.20>`;
  const parsed = parseLrcLyrics(sylLrc);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].text, 'together now');
  assert.equal(parsed[0].words?.length, 2);
  const together = parsed[0].words?.[0];
  assert.ok(together);
  assert.equal(together.text, 'together');
  assert.equal(together.syllables?.length, 3);

  const meta = buildLineWordTimings(parsed[0].text, parsed[0].words);
  const progMidFirstSyl = computeExactEnhancedWordProgress(meta.words[0], 12.1);
  const progMidSecondSyl = computeExactEnhancedWordProgress(meta.words[0], 12.3);
  assert.ok(progMidFirstSyl > 0.05 && progMidFirstSyl < 0.25);
  assert.ok(progMidSecondSyl > 0.25 && progMidSecondSyl < 0.55);
});

test('pickBestSearchMatch strongly prioritizes word-synced Enhanced LRC over plain line-synced LRC', () => {
  const match = pickBestSearchMatch(
    [
      {
        trackName: 'Sunset',
        artistName: 'Niki',
        duration: 200,
        syncedLyrics: '[00:10.00]Line one\n[00:14.00]Line two',
      },
      {
        trackName: 'Sunset',
        artistName: 'Niki',
        duration: 200,
        syncedLyrics: '[00:10.00]<00:10.00>Line <00:10.40>one\n[00:14.00]<00:14.00>Line <00:14.40>two',
      },
    ],
    'Sunset',
    'Niki',
    200
  );
  assert.ok(match?.syncedLyrics?.includes('<00:10.00>'));
});

test('parseKrcLyrics parses KuGou KRC syllable tags, merges contiguous syllables, and keeps plain LRC Line-Only (zero math guessing)', () => {
  const sampleKrc = [
    '[ti:Evaluasi]',
    '[ar:Hindia]',
    '[5000,1200]<0,400,0>作词: Hindia',
    '[12000,2600]<0,250,0>to<250,250,0>ge<500,300,0>ther <850,450,0>now<1400,1000,0>!',
    '[15000,2200]<0,500,0>Shine <500,700,0>bright',
  ].join('\n');

  const krcLines = parseKrcLyrics(sampleKrc);
  assert.equal(krcLines.length, 2);
  assert.equal(krcLines[0].time, 12);
  assert.equal(krcLines[0].text, 'together now!');
  assert.equal(krcLines[0].words?.length, 2);
  assert.equal(krcLines[0].words?.[0].text, 'together');
  assert.equal(krcLines[0].words?.[0].syllables?.length, 3);
  assert.equal(krcLines[0].words?.[0].startTime, 12.0);
  assert.equal(krcLines[0].words?.[0].endTime, 12.8);
  assert.ok((krcLines[0].words?.[1].endTime ?? 0) < krcLines[1].time);

  // Plain LRC keeps hasEnhancedTimestamps=false while supplying syllable-weighted slots for UI sweep
  const plainMeta = buildLineWordTimings('I wanna tell you, tell you');
  assert.equal(plainMeta.hasEnhancedTimestamps, false);
  assert.equal(plainMeta.words.length, 6);
  assert.equal(resolveLineWordSchedules(plainMeta, 10.0, 2.6).length, 6);
});

test('KaraokeTracker drives word progress strictly from real wordStartMs & wordDurationMs with zero math estimation', () => {
  const parsed = parseLrcLyrics('[00:10.00]<00:10.00>Hold <00:10.50>me <00:11.00>close <00:11.80>');
  const meta = buildLineWordTimings(parsed[0].text, parsed[0].words);
  const schedules = resolveLineWordSchedules(meta, 10.0, 1.8);
  const state = createInitialKaraokeTrackerState();

  const startRes = stepKaraokeWordTracker(state, {
    lineIndex: 0,
    wordMeta: meta,
    schedules,
    calibratedTime: 10.25,
    dtSec: 0.016,
    nowMs: 1000,
    frozen: false,
    vocal: makeVocal({ energy: 0.04, peak: 0.05, ambientFloor: 0.06, isVocalActive: false }),
  });
  assert.equal(startRes.isHoldingOnGate, false);
  assert.ok(Math.abs(startRes.wordProgresses[0] - 0.5) < 0.01);
  assert.equal(startRes.wordProgresses[1], 0);

  const midCloseRes = stepKaraokeWordTracker(state, {
    lineIndex: 0,
    wordMeta: meta,
    schedules,
    calibratedTime: 11.4,
    dtSec: 0.016,
    nowMs: 1200,
    frozen: false,
    vocal: makeVocal({ isVocalActive: true, sustainedIntensity: 0.85 }),
  });
  assert.equal(midCloseRes.wordProgresses[0], 1);
  assert.equal(midCloseRes.wordProgresses[1], 1);
  assert.ok(Math.abs(midCloseRes.wordProgresses[2] - 0.5) < 0.01);
});

test('parseYrcLyrics parses NetEase word/syllable YRC timestamps, skips metadata/credits, and clamps cleanly', () => {
  const sampleYrc = [
    '{"t":0,"c":[{"tx":"作词: Test Writer"}]}',
    '[5000,1400](5000,300,0)作词: Test Writer',
    '[12000,2600](12000,250,0)to(12250,250,0)ge(12500,300,0)ther (12850,450,0)now(13400,1000,0)!',
    '[15000,2200](15000,500,0)Shine (15500,700,0)bright',
  ].join('\n');

  const lines = parseYrcLyrics(sampleYrc);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].time, 12);
  assert.equal(lines[0].text, 'together now!');
  assert.equal(lines[0].words?.length, 2);
  assert.equal(lines[0].words?.[0].text, 'together');
  assert.equal(lines[0].words?.[0].syllables?.length, 3);
  assert.equal(lines[0].words?.[0].startTime, 12.0);
  assert.equal(lines[0].words?.[0].endTime, 12.8);
  assert.ok((lines[0].words?.[1].endTime ?? 0) < lines[1].time);
});

test('buildServerWordTimeline preserves Line-Only LRC without guessing and populates wordTimeline from authentic KRC/YRC words', () => {
  const plainLines = parseLrcLyrics(
    ['[00:10.00]Wait for the drop', '[00:26.00]Back again'].join('\n')
  );
  const plainTimeline = buildServerWordTimeline(plainLines, 180);
  assert.equal(plainTimeline.hasEnhancedWords, false);
  assert.equal(plainTimeline.syncedLines.length, 2);
  assert.equal(plainTimeline.wordTimeline.length, 0);
  assert.equal(plainTimeline.syncedLines[0].words, undefined);

  const krcLines = parseKrcLyrics(
    ['[10000,3500]<0,400,0>Wait <400,400,0>for <800,400,0>the <1200,1800,0>drop', '[26000,2000]<0,600,0>Back <600,900,0>again'].join('\n')
  );
  const krcTimeline = buildServerWordTimeline(krcLines, 180);
  assert.equal(krcTimeline.hasEnhancedWords, true);
  assert.equal(krcTimeline.syncedLines.length, 2);
  assert.equal(krcTimeline.wordTimeline.length, 6);
  assert.equal(krcTimeline.wordTimeline[0].lineIndex, 0);
  assert.equal(krcTimeline.wordTimeline[4].lineIndex, 1);

  const lastWordLine0 = krcTimeline.wordTimeline[3];
  assert.equal(lastWordLine0.word, 'drop');
  assert.ok(lastWordLine0.end <= 13.5, `expected end <= 13.5, got ${lastWordLine0.end}`);
});

test('stepAutoVocalOnsetAlignment keeps autoSyncOffset locked at 0 without shifting authoritative clock', () => {
  const anchor = createInitialAutoSyncAnchorState('track_exact', 10.0);
  const res = stepAutoVocalOnsetAlignment(anchor, {
    audioTimeSec: 11.1,
    firstWordStartSec: 10.0,
    frozen: false,
    vocal: makeVocal({ energy: 0.28, peak: 0.45, isVocalActive: true, isVocalBurst: true }),
  });
  assert.equal(res.locked, true);
  assert.equal(res.autoSyncOffset, 0);
});

test('CJK Mandarin guard blocks leaked Chinese lines on non-CJK songs and server NetEase excludes tv=1/tlyric', () => {
  const mixedLines = parseLrcLyrics(
    [
      "[00:05.00]<00:05.00>Iqro' <00:05.50>bacalah",
      '[00:08.00]<00:08.00>两人向他跪拜',
      '[00:12.00]<00:12.00>Dengan <00:12.50>nama <00:13.00>Tuhanmu',
    ].join('\n')
  );

  // Non-CJK song must drop all Mandarin lines while keeping original lines intact
  assert.equal(hasCjkMetadata("Iqro'", 'Sabyan'), false);
  const sanitized = sanitizeLyricsResultForLanguage(
    {
      syncedLines: mixedLines,
      plainLyrics: "Iqro' bacalah\n两人向他跪拜\nDengan nama Tuhanmu",
      wordTimeline: buildServerWordTimeline(mixedLines).wordTimeline,
      wordLevelSource: 'enhanced_lrc',
    },
    "Iqro'",
    'Sabyan'
  );
  assert.equal(sanitized.syncedLines.length, 2);
  assert.equal(sanitized.syncedLines.some((l) => /[\u4e00-\u9fff]/.test(l.text)), false);
  assert.equal(/[\u4e00-\u9fff]/.test(sanitized.plainLyrics), false);
  assert.equal(sanitized.wordTimeline?.some((w) => /[\u4e00-\u9fff]/.test(w.word)), false);

  // Genuine CJK track keeps its CJK lyrics
  assert.equal(hasCjkMetadata('青花瓷', '周杰伦'), true);
  const cjkKept = filterMandarinLyricLines(mixedLines, '青花瓷', '周杰伦');
  assert.equal(cjkKept.length, 3);
  assert.ok(filterMandarinPlainLyrics('两人向他跪拜', '青花瓷', '周杰伦').includes('两人向他跪拜'));

  // Server must not request &tv=1 or read tlyric / ytlrc
  const serverSource = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.equal(serverSource.includes('&tv=1'), false);
  assert.equal(serverSource.includes('lyricData?.tlyric'), false);
  assert.equal(serverSource.includes('lyricData?.ytlrc'), false);
});

test('stepKaraokeWordTracker never stalls at 50% on final syllable during sustained singing', () => {
  const parsed = parseLrcLyrics(
    '[00:10.00]<00:10.00>Kau <00:10.45>yang <00:10.90>terindah <00:11.65>'
  );
  const meta = buildLineWordTimings(parsed[0].text, parsed[0].words);
  const schedules = resolveLineWordSchedules(meta, 10.0, 4.0);
  const state = createInitialKaraokeTrackerState();

  // Simulate 60fps progression across the whole line while singer is sustaining notes
  let lastRes = stepKaraokeWordTracker(state, {
    lineIndex: 0,
    wordMeta: meta,
    schedules,
    calibratedTime: 10.01,
    dtSec: 0.016,
    nowMs: 1000,
    frozen: false,
    vocal: makeVocal({ isVocalActive: true, energy: 0.3, sustainedIntensity: 0.8 }),
    nextLineStartTime: 14.5,
  });

  for (let ms = 16; ms <= 1650; ms += 16) {
    lastRes = stepKaraokeWordTracker(state, {
      lineIndex: 0,
      wordMeta: meta,
      schedules,
      calibratedTime: 10.01 + ms / 1000,
      dtSec: 0.016,
      nowMs: 1000 + ms,
      frozen: false,
      vocal: makeVocal({ isVocalActive: true, energy: 0.32, sustainedIntensity: 0.82 }),
      nextLineStartTime: 14.5,
    });
  }

  // At t = 11.66s (end of last word "terindah"), all words must reach 100%
  assert.equal(lastRes.wordProgresses[0], 1);
  assert.equal(lastRes.wordProgresses[1], 1);
  assert.equal(lastRes.wordProgresses[2], 1);
});

test('isStrictLyricRecordMatch and pickBestSearchMatch reject wrong artist, wrong title, and >10s duration mismatch', () => {
  const validRecord = {
    trackName: 'Komang',
    artistName: 'Raim Laode',
    duration: 222,
    syncedLyrics: '[00:10.00]Dari kejauhan tergambar cerita tentang kita',
  };
  assert.equal(isStrictLyricRecordMatch(validRecord, 'Komang', 'Raim Laode', 225), true);
  assert.equal(isStrictLyricRecordMatch(validRecord, 'Komang', 'Raim Laode', 232), true);
  assert.equal(isStrictLyricRecordMatch(validRecord, 'Komang', 'Raim Laode', 233), false);

  // Wrong artist must be rejected even if title & duration match
  assert.equal(
    isStrictLyricRecordMatch(
      {
        trackName: 'Komang',
        artistName: 'Cover Band Lain',
        duration: 222,
        syncedLyrics: '[00:10.00]Lirik salah artis',
      },
      'Komang',
      'Raim Laode',
      222
    ),
    false
  );

  // Wrong title must be rejected
  assert.equal(
    isStrictLyricRecordMatch(
      {
        trackName: 'Sialan',
        artistName: 'Raim Laode',
        duration: 222,
        syncedLyrics: '[00:10.00]Lirik salah judul',
      },
      'Komang',
      'Raim Laode',
      222
    ),
    false
  );

  // Duration difference > 10s must be rejected
  assert.equal(
    isStrictLyricRecordMatch(
      {
        trackName: 'Komang',
        artistName: 'Raim Laode',
        duration: 250,
        syncedLyrics: '[00:10.00]Versi remix durasi jauh berbeda',
      },
      'Komang',
      'Raim Laode',
      222
    ),
    false
  );

  // pickBestSearchMatch returns null when only mismatched records exist
  const noMatch = pickBestSearchMatch(
    [
      {
        trackName: 'Komang',
        artistName: 'Penyanyi Salah',
        duration: 222,
        syncedLyrics: '[00:10.00]Salah artis',
      },
      {
        trackName: 'Komang',
        artistName: 'Raim Laode',
        duration: 260,
        syncedLyrics: '[00:10.00]Durasi terlalu jauh',
      },
    ],
    'Komang',
    'Raim Laode',
    222
  );
  assert.equal(noMatch, null);
});


