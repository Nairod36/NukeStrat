import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import package_profiles as kit


class KitTest(unittest.TestCase):
    def test_bad_host(self):
        for host, destination in [('a;uname', 'root@server'), ('abc.test', 'root@server;date')]:
            with self.assertRaises(ValueError):
                kit.package(host, destination, Path('.'))

    def test_ssh_transfer_and_integrity(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for name in kit.FILES:
                path = root / name
                path.parent.mkdir(exist_ok=True)
                path.write_text('import sys\nprint("site", *sys.argv[1:])\n')
            for name in ['Go', 'bbolt', 'x-crypto', 'x-sys']:
                (root / (name + '.txt')).write_text('licence')
            with patch.object(kit, 'ROOT', root):
                payload = kit.package('jeu.example', 'root@server', root)
            # Simuler exclusivement le transport. Le script de destination est un témoin sans effet.
            stub = root / 'ssh'
            stub.write_text('#!/bin/sh\n[ "$1 $2" = "-T root@server" ] || exit 3\nshift 2\nexec sh -c "$*"\n')
            stub.chmod(0o700)
            shell = root / 'Mon correctif.sh'
            def invoke(blob, *args):
                shell.write_bytes(blob)
                return subprocess.run(['sh', str(shell), *args], env=dict(os.environ,
                    TMPDIR=folder, PATH=folder + ':' + os.environ['PATH']), capture_output=True, text=True)
            result = invoke(payload, '--check')
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn('site jeu.example --check', result.stdout)
            self.assertIn('site jeu.example', invoke(payload).stdout)
            self.assertNotEqual(invoke(payload[:-20]).returncode, 0)
            self.assertNotEqual(invoke(payload, 'bad').returncode, 0)
            self.assertFalse(any(root.glob('tmp.*')))
