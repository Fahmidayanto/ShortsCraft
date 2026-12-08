"""Exercise the cancellation route and process-tree termination."""
import ast
from pathlib import Path
import subprocess
import sys
import time
import unittest
from unittest.mock import AsyncMock, Mock, patch

import psutil


class StudioCancelTest(unittest.IsolatedAsyncioTestCase):
    def _load_route_and_helpers(self):
        root = Path(__file__).resolve().parents[1]
        target = root / 'routers' / 'jobs.py'
        if not target.exists():
            target = root / 'app.py'
        tree = ast.parse(target.read_text(encoding='utf-8'))
        nodes = [n for n in tree.body if isinstance(n, (ast.AsyncFunctionDef, ast.FunctionDef)) and n.name in ('cancel_job', '_kill_process_tree', 'run_job')]
        for node in nodes:
            node.decorator_list = []
            if isinstance(node, ast.AsyncFunctionDef) and node.name == 'cancel_job':
                node.args.defaults = [ast.Constant(value=None)]
                for arg in node.args.args:
                    arg.annotation = None
        module = ast.Module(body=nodes, type_ignores=[])
        ast.fix_missing_locations(module)
        return target, module

    def _base_namespace(self):
        class HTTPException(Exception):
            def __init__(self, status_code, detail=None):
                self.status_code = status_code
                self.detail = detail
                super().__init__(detail)

        return {
            'subprocess': subprocess,
            'sys': sys,
            'Request': object,
            'Depends': lambda x: None,
            'get_current_job_owner': None,
            'JobOwnerGuard': object,
            'HTTPException': HTTPException,
            'print': Mock(),
        }

    async def test_cancellation_requires_owner_before_stopping_worker(self):
        source, module = self._load_route_and_helpers()
        worker = Mock()
        worker.poll.return_value = None
        worker.pid = 99999
        job = {'process': worker, 'status': 'processing', 'logs': []}
        owner_check = AsyncMock(side_effect=PermissionError('not the owner'))
        kill_mock = Mock()

        namespace = self._base_namespace()
        namespace.update({
            'jobs': {'job-a': job},
            '_resolve_guard': lambda req, g: owner_check,
        })
        exec(compile(module, str(source), 'exec'), namespace)
        # Mock _kill_process_tree after module definition
        namespace['_kill_process_tree'] = kill_mock
        request = object()

        with self.assertRaises(PermissionError):
            await namespace['cancel_job']('job-a', request)

        kill_mock.assert_not_called()
        self.assertEqual(job['status'], 'processing')

        # When authorized, _kill_process_tree is called
        owner_check.side_effect = None
        result = await namespace['cancel_job']('job-a', request)
        kill_mock.assert_called_once_with(worker)
        self.assertEqual(result['status'], 'cancelled')
        self.assertEqual(job['status'], 'failed')
        self.assertIn("Job cancelled by user.", job['logs'])

    async def test_run_job_skips_cancelled_job(self):
        source, module = self._load_route_and_helpers()
        job = {'status': 'failed', 'logs': []}
        popen_mock = Mock()

        namespace = self._base_namespace()
        mock_sub = Mock()
        mock_sub.Popen = popen_mock
        namespace.update({
            'jobs': {'job-queued': job},
            'subprocess': mock_sub,
            '_resolve_guard': lambda req, g: AsyncMock(),
        })
        exec(compile(module, str(source), 'exec'), namespace)

        job_data = {'cmd': ['dummy'], 'env': {}, 'output_dir': '/tmp'}
        await namespace['run_job']('job-queued', job_data)

        popen_mock.assert_not_called()
        self.assertEqual(job['status'], 'failed')

    def test_kill_process_tree_kills_real_child_processes(self):
        source, module = self._load_route_and_helpers()
        namespace = self._base_namespace()
        exec(compile(module, str(source), 'exec'), namespace)
        _kill_process_tree = namespace['_kill_process_tree']

        # Spawn a python parent process that in turn spawns a child process
        code = 'import subprocess, time, sys; p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"]); time.sleep(60)'
        parent_proc = subprocess.Popen([sys.executable, "-c", code])
        time.sleep(1.0)

        ps_parent = psutil.Process(parent_proc.pid)
        children = ps_parent.children(recursive=True)
        self.assertTrue(len(children) >= 1, "Child process should have been spawned")
        child_pids = [c.pid for c in children]

        # Call _kill_process_tree
        _kill_process_tree(parent_proc, timeout=2.0)

        # Verify parent and all children are dead
        self.assertFalse(psutil.pid_exists(parent_proc.pid), "Parent process should be dead")
        for cpid in child_pids:
            self.assertFalse(psutil.pid_exists(cpid), f"Child process {cpid} should be dead")


if __name__ == '__main__':
    unittest.main()
