// Verification script for StudioClip.jsx stage parsing and satellite states
import assert from 'assert';

function evaluateStage({ logs = [], status = 'processing', rankedClips = [] }) {
  const detectedFromLogs = logs.reduce((max, log) => {
    const match = String(log).match(/_clip_(\d+)\.mp4|clip\s+(\d+)/i);
    return match ? Math.max(max, Number(match[1] || match[2])) : max;
  }, 0);
  const targetClipCount = Math.max(3, Math.min(12, Math.max(detectedFromLogs, rankedClips.length, 10)));

  const allLogs = logs.join(' ').toLowerCase();

  const transcriptionPercent = logs.reduce((latest, log) => {
    const match = String(log).match(/transcrib[^%]*?(\d{1,3})%/i);
    return match ? Math.min(100, Number(match[1])) : latest;
  }, 0);

  const workerActiveSet = new Set(
    logs.flatMap(log => [
      ...String(log).matchAll(/(?:processing clip\s+(\d+)|cutting clip\s+(\d+)|render_clip.*?_clip_(\d+))/gi)
    ]).map(m => m[1] || m[2] || m[3]).filter(Boolean)
  );

  const workerReadySet = new Set(
    logs.flatMap(log => [
      ...String(log).matchAll(/(?:clip\s+(\d+)\s+(?:ready|cut|rendered|saved)|rendered clip\s+(\d+)|clip saved to.*?[\\/].*?_clip_(\d+)\.mp4)/gi)
    ]).map(m => m[1] || m[2] || m[3]).filter(Boolean)
  );
  const workerReadyCount = Math.min(targetClipCount, Math.max(rankedClips.length, workerReadySet.size));

  const subsActiveSet = new Set(
    logs.flatMap(log => [
      ...String(log).matchAll(/(?:rendering clip\s+(\d+)\s+with remotion|remotion.*?clip\s+(\d+)|subtitles?\s+for\s+clip\s+(\d+)|generating subtitles for clip\s+(\d+))/gi)
    ]).map(m => m[1] || m[2] || m[3] || m[4]).filter(Boolean)
  );

  const subsReadySet = new Set(
    logs.flatMap(log => [
      ...String(log).matchAll(/(?:captions?\s+rendered.*?_clip_(\d+)\.mp4|subtitled_.*?_clip_(\d+)\.mp4|subtitles?\s+for\s+clip\s+(\d+)\s+(?:ready|done|saved)|subtitle\s+(\d+)\s+ready)/gi)
    ]).map(m => m[1] || m[2] || m[3] || m[4]).filter(Boolean)
  );
  const subsReadyCount = Math.min(targetClipCount, Math.max(status === 'complete' ? targetClipCount : 0, subsReadySet.size));

  // Transcription & Analysis lifecycle flags
  const hasTranscribeStarted = /transcrib|whisper|parakeet|extracting audio/i.test(allLogs);
  const hasTranscribeCompleted = transcriptionPercent >= 100 || /transcription (?:complete|done|finished)|reusing (?:precomputed|the) transcript/i.test(allLogs);
  const hasAnalysisStarted = /scoring window|auto-summary pass|analyzing.*?(?:viral|highlight|scenes)|candidate clips|finding viral|found \d+ clips|shortlisted|mencari momen/i.test(allLogs) || (hasTranscribeCompleted && /viral|clip selection/i.test(allLogs));

  let currentStage = 0;
  let progress = 0.08;
  let title = 'Preparing video';

  if (status === 'complete') {
    currentStage = 5;
    progress = 1.0;
    title = 'Process completed';
  } else if (subsReadyCount >= targetClipCount || (workerReadyCount >= targetClipCount && (subsReadyCount > 0 || /remotion|subtitle|subtitles|burning captions/.test(allLogs)))) {
    currentStage = 4;
    progress = Math.min(0.96, 0.75 + (subsReadyCount / targetClipCount) * 0.2);
    title = 'Generating subtitles';
  } else if (workerReadyCount > 0 || workerActiveSet.size > 0 || /processing clip|creating clip|render_clip|membuat klip|cutting|reframe v2|analyzing scenes|neon_scribble|acquired remotion/.test(allLogs)) {
    currentStage = 3;
    progress = Math.min(0.74, 0.50 + (workerReadyCount / targetClipCount) * 0.24);
    title = 'Cutting highlight clips';
  } else if (hasAnalysisStarted || (hasTranscribeCompleted && !hasTranscribeStarted)) {
    currentStage = 2;
    progress = 0.45;
    title = 'Analyzing highlights';
  } else if (hasTranscribeStarted) {
    currentStage = 1;
    progress = transcriptionPercent > 0 ? 0.15 + (transcriptionPercent / 100 * 0.25) : 0.2;
    title = 'Transcribing audio';
  }

  const workerStates = Array.from({ length: targetClipCount }, (_, i) => {
    const clipNum = String(i + 1);
    if (currentStage > 3 || status === 'complete') return 2;
    if (currentStage < 3) return 0;
    const isReady = workerReadySet.has(clipNum) || (workerReadySet.size === 0 && i < workerReadyCount);
    if (isReady) return 2;
    if (workerActiveSet.has(clipNum)) return 1;
    if (workerActiveSet.size === 0 && i === workerReadyCount) return 1;
    return 0;
  });

  const subsStates = Array.from({ length: targetClipCount }, (_, i) => {
    const clipNum = String(i + 1);
    if (status === 'complete' || currentStage > 4) return 2;
    const isReady = subsReadySet.has(clipNum) || (subsReadySet.size === 0 && subsReadyCount > 0 && i < subsReadyCount);
    if (isReady) return 2;
    if (subsActiveSet.has(clipNum)) return 1;
    if (currentStage === 4 && i === subsReadyCount) return 1;
    if (currentStage === 3 && subsReadyCount > 0 && i === subsReadyCount) return 1;
    return 0;
  });

  return {
    currentStage,
    title,
    targetClipCount,
    workerActiveCount: workerActiveSet.size,
    workerReadyCount,
    workerStates,
    subsStates
  };
}

console.log('🧪 Starting Verification Tests for Stage Transitions & Satellites...\n');

// TEST 1: Download finished + gemini startup log (SHOULD NOT JUMP TO STAGE 2)
{
  const res = evaluateStage({
    logs: [
      'Job queued in PostgreSQL',
      'Model: gemini-2.5-flash resolved',
      'Downloading video from YouTube...',
      '[youtube] Extracting URL: https://youtu.be/xyz',
      '[download] 100% of 45.20MiB in 00:03',
      'Downloaded video to output/xyz/video.mp4'
    ]
  });
  assert.strictEqual(res.currentStage, 0, 'Must stay in Stage 0 (Preparing video) when download completes, even if startup mentions gemini');
  console.log('✅ TEST 1 PASSED: Video download with startup gemini model stays in Stage 0 (Preparing)');
}

// TEST 2: Transcription running (SHOULD BE STAGE 1, NOT STAGE 2)
{
  const res = evaluateStage({
    logs: [
      'Model: gemini-2.5-flash resolved',
      'Downloaded video to output/xyz/video.mp4',
      'Step 3: Transcribing audio with whisper...',
      'Transcribing audio... 25%',
      'Transcribing audio... 65%'
    ]
  });
  assert.strictEqual(res.currentStage, 1, 'Must be in Stage 1 (Transcribing audio)');
  assert.strictEqual(res.title, 'Transcribing audio');
  console.log('✅ TEST 2 PASSED: Whisper transcription progress stays in Stage 1 (Transcribing audio)');
}

// TEST 3: Transcription complete + AI Analysis started (SHOULD BE STAGE 2)
{
  const res = evaluateStage({
    logs: [
      'Transcribing audio... 100%',
      'Transcription finished.',
      'Analyzing video with Gemini for viral clips...',
      'Built 10 scoring window(s).'
    ]
  });
  assert.strictEqual(res.currentStage, 2, 'Must advance to Stage 2 (Analyzing highlights)');
  assert.strictEqual(res.title, 'Analyzing highlights');
  console.log('✅ TEST 3 PASSED: Transcription completion advances to Stage 2 (Analyzing highlights)');
}

// TEST 4: Parallel Worker Clips running (ALL 10 SATELLITES MUST BE STATE 1 ACTIVE)
{
  const logs = [
    'Found 10 clips!',
    'Processing Clip 1: 0s - 30s',
    'Processing Clip 2: 35s - 65s',
    'Processing Clip 3: 70s - 100s',
    'Processing Clip 4: 105s - 135s',
    'Processing Clip 5: 140s - 170s',
    'Processing Clip 6: 175s - 205s',
    'Processing Clip 7: 210s - 240s',
    'Processing Clip 8: 245s - 275s',
    'Processing Clip 9: 280s - 310s',
    'Processing Clip 10: 315s - 345s'
  ];
  const res = evaluateStage({ logs });
  assert.strictEqual(res.currentStage, 3, 'Must be in Stage 3 (Cutting highlight clips)');
  assert.strictEqual(res.workerActiveCount, 10, 'All 10 clips must be registered in workerActiveSet');
  assert.deepStrictEqual(res.workerStates, [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 'All 10 satellites must have state 1 (active/pulsing blue)');
  console.log('✅ TEST 4 PASSED: Parallel Processing Clip 1..10 turns ALL 10 satellites blue (state 1)');
}

// TEST 5: Clip 4 completes first while others are still running
{
  const logs = [
    'Processing Clip 1: 0s - 30s',
    'Processing Clip 2: 35s - 65s',
    'Processing Clip 3: 70s - 100s',
    'Processing Clip 4: 105s - 135s',
    'Processing Clip 5: 140s - 170s',
    'Clip saved to output/job/video_clip_4.mp4',
    'Clip 4 ready'
  ];
  const res = evaluateStage({ logs });
  assert.strictEqual(res.currentStage, 3);
  // Clip 4 (index 3) should be state 2 (done-green), others state 1 (active)
  assert.strictEqual(res.workerStates[3], 2, 'Clip 4 must be state 2 (done)');
  assert.strictEqual(res.workerStates[0], 1, 'Clip 1 must be state 1 (active)');
  assert.strictEqual(res.workerStates[1], 1, 'Clip 2 must be state 1 (active)');
  assert.strictEqual(res.workerStates[2], 1, 'Clip 3 must be state 1 (active)');
  assert.strictEqual(res.workerStates[4], 1, 'Clip 5 must be state 1 (active)');
  console.log('✅ TEST 5 PASSED: Out-of-order completion: Clip 4 turns green (state 2) while other workers remain blue (state 1)');
}

// TEST 6: All clips ready -> Stage 4 (Remotion Subtitles) + concurrent subtitle render
{
  const logs = [
    'Clip 1 ready', 'Clip 2 ready', 'Clip 3 ready', 'Clip 4 ready', 'Clip 5 ready',
    'Clip 6 ready', 'Clip 7 ready', 'Clip 8 ready', 'Clip 9 ready', 'Clip 10 ready',
    'Rendering clip 1 with Remotion 3D...',
    'Rendering clip 2 with Remotion 3D...'
  ];
  const res = evaluateStage({ logs });
  assert.strictEqual(res.currentStage, 4, 'Must advance to Stage 4 (Generating subtitles)');
  assert.strictEqual(res.subsStates[0], 1, 'Clip 1 subtitle must be state 1 (active)');
  assert.strictEqual(res.subsStates[1], 1, 'Clip 2 subtitle must be state 1 (active)');
  assert.strictEqual(res.subsStates[2], 0, 'Clip 3 subtitle must be state 0 (pending)');
  console.log('✅ TEST 6 PASSED: Remotion concurrent subtitle slots light up active in Post 5');
}

console.log('\n🎉 ALL 6 VERIFICATION TESTS PASSED PERFECTLY!\n');
