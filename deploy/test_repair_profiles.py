import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import install_profiles as install


class PublicCheck(unittest.TestCase):
    def test_system_bash_syntax(self):
        script = Path(__file__).resolve().with_name('repair_profiles.sh')
        subprocess.run(['/bin/bash', '-n', str(script)], check=True)

    def test_response_required(self):
        for value in (b'N', b'', b'Y'):
            with self.subTest(value=value), tempfile.TemporaryFile() as reply:
                reply.write(value)
                reply.seek(0)
                with patch.object(sys, 'stdin', reply), patch('builtins.print'):
                    if value == b'Y':
                        install.client_check()
                    else:
                        with self.assertRaises(RuntimeError):
                            install.client_check()
        with patch.object(install.select, 'select', return_value=([], [], [])), patch('builtins.print'):
            with self.assertRaisesRegex(RuntimeError, 'Délai'):
                install.client_check()

    def test_curl_reports_local_error_without_page_contents(self):
        for status, error, detail in [(7, 'Connexion refusée', 'refusée'), (0, '', '200 text/html')]:
            result = subprocess.CompletedProcess([], status, 'page privée\n200 text/html', error)
            with patch.object(install.subprocess, 'run', return_value=result), patch('builtins.print') as log:
                self.assertFalse(install.https_api('jeu.example', diagnose=True))
                self.assertIn(detail, str(log.call_args))
                self.assertNotIn('privée', str(log.call_args))

    def test_ssh_round_trip(self):
        # Le transport de test décompresse les vraies sources mais n'installe aucun service.
        with tempfile.TemporaryDirectory() as folder:
            here = Path(folder)
            def stub(name, script):
                f = here / name
                f.write_text('#!/bin/sh\nset -eu\n' + script)
                f.chmod(0o700)

            stub('curl', r"""
while [ "$1" != -o ]; do shift; done
if [ ! -f "$TEST_DIR/start" ]; then
    touch "$TEST_DIR/start"
    echo '<html>' > "$2"
    echo '200 text/html'
else
    echo "$REPLY" > "$2"
    echo "$STATUS"
fi
""")
            stub('sleep', 'exit 0')
            stub('ssh', r"""
[ "$1 $2 $3 $4" = "-T -o ConnectTimeout=15 root@server" ] || exit 3
cd "$TEST_DIR"
sh -n -c "$5"
case "$5" in
    *'case "$(uname -m)" in'*'--verify-client'*) ;;
    *) exit 4 ;;
esac
size=$(printf '%s' "$5" | sed -n '1s/.*size=\([0-9]*\);.*/\1/p')
head -c "$size" > source.tgz
tar -xzf source.tgz
test -f api/go.sum && test -f deploy/api.nginx.conf
python3 -c 'from deploy.install_profiles import client_check; client_check()'
""")
            script = Path(__file__).resolve().with_name('repair_profiles.sh')
            for status, reply, ok in [('200 application/json; charset=utf-8', 'null', True),
                                      ('200 text/html', 'null', False),
                                      ('200 application/json', 'n ull', False),
                                      ('502 application/json', 'null', False)]:
                (here / 'start').unlink(missing_ok=True)
                env = dict(os.environ, TEST_DIR=folder, TMPDIR=folder, REPLY=reply, STATUS=status,
                           PATH=folder + ':' + os.environ['PATH'])
                r = subprocess.run(['bash', str(script), 'root@server', 'jeu.example'],
                                   env=env, capture_output=True, text=True, timeout=12)
                self.assertIn('HTTP ' + status, r.stderr)
                self.assertEqual(r.returncode == 0, ok, r.stderr)
