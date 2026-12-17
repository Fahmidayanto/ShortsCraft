/**
 * Extracts structured stage tag, clean message, and optional elapsed time
 * from backend job log lines such as "[AGENT HOOK] Still reviewing... (45s)".
 */
export function parseJobStage(lastLog, status) {
  if (status === 'queued') {
    return {
      stage: 'QUEUED',
      message: 'Waiting for an available worker slot',
      elapsed: null,
    };
  }

  const raw = String(lastLog || '').trim();
  if (!raw) {
    return {
      stage: 'RUNNING',
      message: 'Preparing video pipeline...',
      elapsed: null,
    };
  }

  const normalized = raw.replace(/^[^\w[]+/, '');
  const stageMatch = normalized.match(/^\[([^\]]+)\]\s*(.*)$/);
  const stage = stageMatch ? stageMatch[1].trim().toUpperCase() : 'PIPELINE';
  let body = stageMatch ? stageMatch[2].trim() : normalized;

  const elapsedMatch = body.match(/\((\d+s|\d+m(?:\s*\d+s)?)\)\s*$/i);
  const elapsed = elapsedMatch ? elapsedMatch[1] : null;
  if (elapsedMatch) {
    body = body.slice(0, elapsedMatch.index).trim();
  }

  const cleaned = body.replace(/(?:\/?[\w.-]+\/)+[\w.-]+/g, '').trim();

  return {
    stage,
    message: cleaned || 'Processing video...',
    elapsed,
  };
}
