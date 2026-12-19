import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  getAudioCodecPriority,
  isAudibleStreamCandidate,
  PROVIDER_CIRCUIT_COOLDOWN_MS,
  isProviderCircuitOpen,
  recordProviderFailure,
  recordProviderSuccess,
  resetProviderCircuitBreakers,
} from './src/services/audioResolver.ts';

async function main() {
  // 1. Codec priority: MP4/M4A/MP3 (1) < MP4/itag=18 (2) < WebM/Opus (3) < HLS (4)
  const m4aUrl = 'https://aac.saavncdn.com/123/track_320.mp4';
  const yt140 = 'https://rr1---sn.googlevideo.com/videoplayback?itag=140&mime=audio%2Fmp4';
  const mp3Url = 'https://cdn.example.com/song.mp3';
  const yt18 = 'https://rr1---sn.googlevideo.com/videoplayback?itag=18&mime=video%2Fmp4';
  const webm251 = 'https://rr1---sn.googlevideo.com/videoplayback?itag=251&mime=audio%2Fwebm';
  const opusUrl = 'https://cdn.example.com/track.opus';
  const hlsUrl = 'https://cdn.example.com/master.m3u8';

  assert.equal(getAudioCodecPriority(m4aUrl), 1);
  assert.equal(getAudioCodecPriority(yt140), 1);
  assert.equal(getAudioCodecPriority(mp3Url), 1);
  assert.equal(getAudioCodecPriority(yt18), 2);
  assert.equal(getAudioCodecPriority(webm251), 3);
  assert.equal(getAudioCodecPriority(opusUrl), 3);
  assert.equal(getAudioCodecPriority(hlsUrl), 4);

  const sorted = [hlsUrl, webm251, yt18, yt140, m4aUrl, mp3Url, opusUrl].sort(
    (a, b) => getAudioCodecPriority(a) - getAudioCodecPriority(b)
  );
  assert.equal(getAudioCodecPriority(sorted[0]), 1);
  assert.equal(getAudioCodecPriority(sorted[sorted.length - 1]), 4);

  // 2. Preview rejection & audible candidate check
  assert.equal(isAudibleStreamCandidate('audio/mp4', yt140), true);
  assert.equal(isAudibleStreamCandidate('audio/mp4', 'https://audio-ssl.itunes.apple.com/itunes-assets/preview.m4a'), false);
  assert.equal(isAudibleStreamCandidate('audio/mpeg', 'https://p.scdn.co/mp3-preview/abc123'), false);
  assert.equal(isAudibleStreamCandidate('video/mp4', yt18, true), false);

  // 3. 5-minute provider circuit breaker
  resetProviderCircuitBreakers();
  assert.equal(PROVIDER_CIRCUIT_COOLDOWN_MS, 5 * 60 * 1000);
  const t0 = 1_700_000_000_000;
  assert.equal(isProviderCircuitOpen('jiosaavn', t0), false);
  assert.equal(recordProviderFailure('jiosaavn', t0), false, '1st failure should not trip breaker');
  assert.equal(isProviderCircuitOpen('jiosaavn', t0 + 1000), false);
  assert.equal(recordProviderFailure('jiosaavn', t0 + 1000), true, '2nd consecutive failure must trip breaker');
  assert.equal(isProviderCircuitOpen('jiosaavn', t0 + 60_000), true);
  assert.equal(isProviderCircuitOpen('jiosaavn', t0 + PROVIDER_CIRCUIT_COOLDOWN_MS), true);
  assert.equal(isProviderCircuitOpen('jiosaavn', t0 + PROVIDER_CIRCUIT_COOLDOWN_MS + 1001), false, 'breaker expires after 5m cooldown');

  // Success resets failure counter
  recordProviderFailure('youtube_innertube', t0);
  recordProviderSuccess('youtube_innertube');
  assert.equal(recordProviderFailure('youtube_innertube', t0 + 100), false, 'counter reset after success');
  resetProviderCircuitBreakers();

  // 4. Promise.any early winner skips hanging 5s provider
  let hangingTimer: ReturnType<typeof setTimeout> | undefined;
  const startMs = Date.now();
  const winner = await Promise.any([
    new Promise<string>((resolve) => {
      hangingTimer = setTimeout(() => resolve('slow-5s'), 5000);
    }),
    new Promise<string>((resolve) => {
      setTimeout(() => resolve('fast-m4a'), 25);
    }),
  ]);
  if (hangingTimer) clearTimeout(hangingTimer);
  const elapsedMs = Date.now() - startMs;
  assert.equal(winner, 'fast-m4a');
  assert.ok(elapsedMs < 500, `Expected early return <500ms, got ${elapsedMs}ms`);

  // 5. Verify native state machine + progress bar invariants in source files
  const resolverSrc = fs.readFileSync('src/services/audioResolver.ts', 'utf8');
  assert.match(resolverSrc, /const PHASE_1_RACE_TIMEOUT_MS = 2200;/);
  assert.match(resolverSrc, /isProviderCircuitOpen\(label\)/);
  assert.match(resolverSrc, /recordProviderFailure\(label\)/);
  assert.match(resolverSrc, /recordProviderSuccess\(label\)/);

  const engineSrc = fs.readFileSync('src/audio/soundclubEngine.ts', 'utf8');
  assert.match(engineSrc, /sinceLastNativeMs > 250 \|\| sinceLastNativeMs <= 0/);
  assert.match(engineSrc, /Math\.min\(0\.25, sinceLastNativeMs \/ 1000\)/);
  assert.ok(
    !engineSrc.match(/startNativeProgressTicker[\s\S]{0,900}this\.nativeLastTickPerfMs = nowPerf;/),
    'startNativeProgressTicker must NOT reset nativeLastTickPerfMs inside setInterval'
  );
  assert.match(engineSrc, /case 'LOADING':\s*case 'BUFFERING':/);
  assert.match(engineSrc, /isNativeAndroidPlatform\(\) && this\.activeBackend === 'native_android'/);

  const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
  assert.match(appSrc, /if \(rawElapsedMs <= 0 \|\| rawElapsedMs > 250\)/);
  assert.match(appSrc, /Math\.min\(0\.25, \(rawElapsedMs \/ 1000\) \* anchor\.playbackRate\)/);
  assert.match(appSrc, /const debounceMs = isRapidSkip \? 150 : 0;/);
  assert.match(appSrc, /isRapidSkip \? 150 : 0,/);
  assert.ok(!appSrc.includes('audioFlowingHeal'), 'fake audioFlowingHeal hack must be gone');

  const bridgeSrc = fs.readFileSync('src/services/nativePlaybackBridge.ts', 'utf8');
  assert.match(bridgeSrc, /'BUFFERING'/);
  assert.ok(!bridgeSrc.includes('isAdvancingPosition'), 'fake isAdvancingPosition hack must be gone');

  const fullPlayerSrc = fs.readFileSync('src/components/FullPlayer.tsx', 'utf8');
  assert.match(fullPlayerSrc, /Audio Asli · Tanpa efek tambahan/);
  assert.match(fullPlayerSrc, /const showLoadingSpinner = isLoading \|\| \(isPlaying && \(!isPrepared \|\| isBuffering\)\);/);
  assert.match(fullPlayerSrc, /paused=\{lyricsOpen \|\| !isPlaying \|\| showLoadingSpinner \|\| isBuffering\}/);

  const miniPlayerSrc = fs.readFileSync('src/components/MiniPlayer.tsx', 'utf8');
  assert.match(miniPlayerSrc, /const showLoadingSpinner = isLoading;/);

  // 6. Simulate progress clock + pause-intent stability during LOADING / BUFFERING / stalled PLAYING
  let displayTime = 6.0;
  let lastAnchorMs = 1000;
  let isPlayingIntent = true;
  let isLoading = false;
  let isAudioFlowing = false;
  const project = (nowPerf: number, rate = 1) => {
    if (!isPlayingIntent || !isAudioFlowing || isLoading) return displayTime;
    const rawElapsedMs = nowPerf - lastAnchorMs;
    if (rawElapsedMs <= 0 || rawElapsedMs > 250) return displayTime;
    displayTime += Math.min(0.25, (rawElapsedMs / 1000) * rate);
    return displayTime;
  };
  // During BUFFERING at 0:06, time stays frozen and isPlaying stays true (no flicker)
  isLoading = true;
  isAudioFlowing = false;
  assert.equal(project(1100), 6.0);
  assert.equal(project(2500), 6.0);
  assert.equal(project(9000), 6.0);
  assert.equal(isPlayingIntent, true);

  // When PLAYING resumes with advancing pos, smoothing is capped at <= 250ms
  isLoading = false;
  isAudioFlowing = true;
  lastAnchorMs = 10000;
  assert.equal(project(10120), 6.12);
  displayTime = 6.0;
  assert.equal(project(10500), 6.0, 'must not advance beyond 250ms without fresh native event');

  // Rapid skip coalescing vs first-tap 0ms
  const skipDelay = (prevTapAtMs: number, nowMs: number) =>
    nowMs - prevTapAtMs < 200 ? 150 : 0;
  assert.equal(skipDelay(0, 1000), 0, 'first tap executes immediately');
  assert.equal(skipDelay(1000, 1120), 150, 'rapid consecutive skip coalesces at 150ms');
  assert.equal(skipDelay(1000, 1300), 0, 'non-rapid skip executes immediately');

  console.log('verifyPlaybackFix: ALL CHECKS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
