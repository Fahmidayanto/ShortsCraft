export function nearestTrackingSample(samples, sourceTime, maxDelta = 0.35) {
  if (!Array.isArray(samples) || !samples.length || !Number.isFinite(sourceTime)) return null;

  let best = null;
  let bestDelta = Infinity;
  for (const sample of samples) {
    const delta = Math.abs(Number(sample.source_time) - sourceTime);
    if (Number.isFinite(delta) && delta < bestDelta) {
      best = sample;
      bestDelta = delta;
    }
  }
  return bestDelta <= maxDelta ? best : null;
}

export function stableTrackingSample(samples, lastDetected, sourceTime, matchDelta = 0.9, holdDelta = 1.25) {
  const detectedSamples = Array.isArray(samples)
    ? samples.filter(sample => Array.isArray(sample?.faces) && sample.faces.length > 0)
    : [];

  return nearestTrackingSample(detectedSamples, sourceTime, matchDelta)
    || nearestTrackingSample(lastDetected ? [lastDetected] : [], sourceTime, holdDelta)
    || nearestTrackingSample(samples, sourceTime, matchDelta);
}

export function updateTrackingLock(lock, sample, clearAfter = 3) {
  if (Array.isArray(sample?.faces) && sample.faces.length > 0) {
    return { tracking: sample, misses: 0 };
  }

  const misses = (lock?.misses || 0) + 1;
  return {
    tracking: misses >= clearAfter ? null : (lock?.tracking || null),
    misses,
  };
}

export function activeTrackingFaces(sample) {
  return Array.isArray(sample?.faces)
    ? sample.faces.filter(face => face?.active === true)
    : [];
}
