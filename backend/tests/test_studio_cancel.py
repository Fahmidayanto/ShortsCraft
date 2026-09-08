"""Exercise the cancellation route without loading the video/ML runtime."""
import ast
from pathlib import Path
import unittest
from unittest.mock import AsyncMock, Mock


class StudioCancelTest(unittest.IsolatedAsyncioTestCase):
    async def test_cancellation_requires_owner_before_stopping_worker(self):
        source = Path(__file__).resolve().parents[1] / 'app.py'
        tree = ast.parse(source.read_text(encoding='utf-8'))
        route = next(n for n in tree.body if isinstance(n, ast.AsyncFunctionDef) and n.name == 'cancel_job')
        route.decorator_list = []
        route.args.args[1].annotation = None
        worker = Mock()
        worker.poll.return_value = None
        job = {'process': worker, 'status': 'processing', 'logs': []}
        owner_check = AsyncMock(side_effect=PermissionError('not the owner'))
        namespace = {'jobs': {'job-a': job}, '_assert_job_owner': owner_check}
        exec(compile(ast.Module(body=[route], type_ignores=[]), str(source), 'exec'), namespace)
        request = object()
        with self.assertRaises(PermissionError):
            await namespace['cancel_job']('job-a', request)
        worker.terminate.assert_not_called()
        self.assertEqual(job['status'], 'processing')
        owner_check.side_effect = None
        result = await namespace['cancel_job']('job-a', request)
        worker.terminate.assert_called_once()
        self.assertEqual(result['status'], 'cancelled')
        self.assertEqual(job['status'], 'failed')


if __name__ == '__main__':
    unittest.main()
