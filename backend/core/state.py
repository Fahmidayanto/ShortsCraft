import asyncio
import itertools
from typing import Dict, Any
from core.config import MAX_CONCURRENT_JOBS

# Application State
job_queue = asyncio.PriorityQueue()
_job_seq = itertools.count()
jobs: Dict[str, Dict[str, Any]] = {}
thumbnail_sessions: Dict[str, Dict[str, Any]] = {}
publish_jobs: Dict[str, Dict[str, Any]] = {}  # {publish_id: {status, result, error}}
concurrency_semaphore = asyncio.Semaphore(MAX_CONCURRENT_JOBS)
_stopping: bool = False


def is_stopping() -> bool:
    global _stopping
    return _stopping


def set_stopping(val: bool = True) -> None:
    global _stopping
    _stopping = val


def enqueue_job(job_id: str, priority: int = 2):
    job_queue.put_nowait((priority, next(_job_seq), job_id))

