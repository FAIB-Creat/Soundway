import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HARD_MAX_DURATION_DIFF_SEC,
  isCompilationOrMultiSongCandidate,
  isStrictTrackMatch,
  isStrictVerifiedStreamDuration,
  scoreStrictTrackMatch,
  selectStudioAudioCandidates,
} from './trackMatching';

test('rejects unrelated fallback songs with partial title overlap or wrong artist', () => {
  // Saavn partial-word bug: "Garam Garam Chilaka" matched "garam" when looking for "Garam & Madu"
  assert.equal(
    isStrictTrackMatch('Garam & Madu', 'Tenxi, Naykilla & Jemsii', 'Garam Garam Chilaka', 'S. Thaman'),
    false
  );

  // Saavn fake cover artists for popular Western songs
  assert.equal(
    isStrictTrackMatch('Die With A Smile', 'Lady Gaga & Bruno Mars', 'Die With A Smile', 'Nyae'),
    false
  );
  assert.equal(
    isStrictTrackMatch('APT.', 'ROSÉ & Bruno Mars', 'APT (Piano Version)', 'Capybara Piano'),
    false
  );
  assert.equal(
    isStrictTrackMatch('Birds of a Feather', 'Billie Eilish', 'BIRDS OF A FEATHER', 'Muwano'),
    false
  );
  assert.equal(
    isStrictTrackMatch('Espresso', 'Sabrina Carpenter', 'Espresso (Sped Up)', 'skyemane'),
    false
  );

  // Unrelated cover / koplo / remix when user picked the original studio track
  assert.equal(
    isStrictTrackMatch(
      'Sial',
      'Mahalini',
      'y2mate.com - SIAL MAHALINI WIDIA COVER AP MUSIK JANDHUT',
      'gleaam'
    ),
    false
  );
  assert.equal(
    isStrictTrackMatch(
      'APT.',
      'ROSÉ & Bruno Mars',
      'Rosé, Bruno Mars - APT en otros NIVELES (DJ michbuze Bachata Remix 2025)',
      'DJ michbuze'
    ),
    false
  );
  assert.equal(
    isStrictTrackMatch(
      'Die With A Smile',
      'Lady Gaga & Bruno Mars',
      'Lady Gaga, Bruno Mars - Die With A Smile - Cover (Violin)',
      'Claudia The Violinist'
    ),
    false
  );
  assert.equal(
    isStrictTrackMatch(
      'Birds of a Feather',
      'Billie Eilish',
      'Billie Eilish - Birds of A Feather (The Magno Music Project RMX)',
      'The Magno Music Project'
    ),
    false
  );
});

test('accepts authentic original song matches across iTunes and Piped', () => {
  assert.equal(
    isStrictTrackMatch(
      'Garam & Madu',
      'Tenxi, Naykilla & Jemsii',
      'Garam & Madu (Sakit Dadaku)',
      'Tenxi, Jemsii & Naykilla'
    ),
    true
  );
  assert.equal(
    isStrictTrackMatch(
      'Garam & Madu',
      'Tenxi, Naykilla & Jemsii',
      'Garam & Madu (Sakit Dadaku)',
      'Tenxi'
    ),
    true
  );
  assert.equal(
    isStrictTrackMatch(
      'Die With A Smile',
      'Lady Gaga & Bruno Mars',
      'Lady Gaga, Bruno Mars - Die With A Smile (Lyrics)',
      'LandsXScapes'
    ),
    true
  );
  assert.equal(
    isStrictTrackMatch(
      'Satu Bulan',
      'Bernadya',
      'Bernadya Satu Bulan Lirik',
      'nilams'
    ),
    true
  );
  assert.equal(
    isStrictTrackMatch('APT.', 'ROSÉ & Bruno Mars', 'APT.', 'ROSÉ & Bruno Mars'),
    true
  );
  assert.equal(
    isStrictTrackMatch('Komang', 'Raim Laode', 'Komang', 'RaimLaodeVEVO'),
    true
  );
  assert.equal(
    isStrictTrackMatch(
      'Untungnya, Hidup Harus Tetap Berjalan',
      'Bernadya',
      'Untungnya, Hidup Harus Tetap Berjalan',
      'Bernadya'
    ),
    true
  );
});

test('allows remixes only when the requested track itself is a remix or DJ track', () => {
  assert.equal(
    isStrictTrackMatch('Nemen (Remix)', 'GildCoustic', 'Nemen Remix Full Bass', 'GildCoustic'),
    true
  );
  assert.equal(
    isStrictTrackMatch('DJ Malam Pagi', 'Saixse Remix', 'DJ Malam Pagi Saixse', 'Saixse'),
    true
  );
});

test('ranks exact studio version higher than live or extended subtitle variants', () => {
  const exactScore = scoreStrictTrackMatch('Satu Bulan', 'Bernadya', 'Satu Bulan', 'Bernadya');
  const lyricScore = scoreStrictTrackMatch(
    'Satu Bulan',
    'Bernadya',
    'Bernadya Satu Bulan Lirik',
    'nilams'
  );
  assert.ok(exactScore > lyricScore);
});

test('blocks compilation / multi-song videos and enforces hard +-35s duration ceiling against officialDuration', () => {
  assert.equal(HARD_MAX_DURATION_DIFF_SEC, 35);

  // Reject compilation / multi-song joining patterns for single songs like Interaksi - Tulus (170s)
  assert.equal(
    isCompilationOrMultiSongCandidate('Interaksi', 'Tulus', 'Tulus - Interaksi & Monokrom', 'Musik Indo'),
    true
  );
  assert.equal(
    isCompilationOrMultiSongCandidate('Interaksi', 'Tulus', 'Interaksi + Hati-Hati di Jalan', 'Tulus'),
    true
  );
  assert.equal(
    isCompilationOrMultiSongCandidate('Interaksi', 'Tulus', 'Tulus - Interaksi / Monokrom', 'Indo Music'),
    true
  );
  assert.equal(
    isCompilationOrMultiSongCandidate('Interaksi', 'Tulus', 'Tulus Full Album Terbaik', 'Indo'),
    true
  );
  assert.equal(
    isCompilationOrMultiSongCandidate('Interaksi', 'Tulus', 'Tulus - Interaksi Compilation', 'Indo'),
    true
  );
  assert.equal(
    isCompilationOrMultiSongCandidate('Interaksi', 'Tulus', 'Tulus - Interaksi Playlist', 'Indo'),
    true
  );
  assert.equal(
    isCompilationOrMultiSongCandidate('Interaksi', 'Tulus', 'Interaksi Part 2 - Tulus', 'Tulus'),
    true
  );

  // Allow legitimate "&" in expected title or matching collaboration artist
  assert.equal(
    isCompilationOrMultiSongCandidate('Garam & Madu', 'Tenxi, Naykilla & Jemsii', 'Garam & Madu (Sakit Dadaku)', 'Tenxi'),
    false
  );
  assert.equal(
    isCompilationOrMultiSongCandidate(
      'Die With A Smile',
      'Lady Gaga & Bruno Mars',
      'Lady Gaga & Bruno Mars - Die With A Smile',
      'LadyGagaVEVO'
    ),
    false
  );

  // 446s (7:26) video MUST be rejected for Interaksi - Tulus (officialDuration = 170s)
  assert.equal(isStrictVerifiedStreamDuration(446, 170), false);
  assert.equal(isStrictVerifiedStreamDuration(206, 170), false);
  assert.equal(isStrictVerifiedStreamDuration(134, 170), false);
  assert.equal(isStrictVerifiedStreamDuration(0, 170), false);
  assert.equal(isStrictVerifiedStreamDuration(205, 170), true);
  assert.equal(isStrictVerifiedStreamDuration(135, 170), true);
  assert.equal(isStrictVerifiedStreamDuration(174, 170), true);
  assert.equal(isStrictVerifiedStreamDuration(167, 170), true);

  // selectStudioAudioCandidates rejects 446s compilation & "&" joiners and selects only <=4s studio match
  const candidates = selectStudioAudioCandidates(
    [
      {
        vid: 'comp_446',
        title: 'Tulus - Interaksi',
        uploader: 'Kompilasi Santai',
        rawDuration: 446,
      },
      {
        vid: 'joined_songs',
        title: 'Tulus - Interaksi & Hati-Hati di Jalan',
        uploader: 'Musik Indo',
        rawDuration: 170,
      },
      {
        vid: 'topic_172',
        title: 'Interaksi',
        uploader: 'Tulus - Topic',
        rawDuration: 172,
      },
    ],
    'Interaksi',
    'Tulus',
    170,
    4
  );
  assert.deepEqual(
    candidates.map((c) => c.videoId),
    ['topic_172']
  );
});
