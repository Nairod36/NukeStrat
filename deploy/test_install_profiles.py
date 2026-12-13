import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import install_profiles as setup


class ProfilesTest(unittest.TestCase):
    host = 'jeu.example'
    conf = '''
server { listen 80; server_name jeu.example; return 301 https://$host$request_uri; }
server {
    listen [::]:443 ssl http2;
    server_name www.jeu.example jeu.example;
    location = /play { proxy_pass http://127.0.0.1:8787; }
    location / { try_files $uri /index.html; }
}
server { listen 443 ssl; server_name admin.example; }
'''

    def test_selects_only_game_tls_and_is_idempotent(self):
        path, output = setup.configure({'site': self.conf}, self.host)
        self.assertEqual(path, 'site')
        self.assertEqual(output.count(str(setup.INCLUDE)), 1)
        self.assertIn('server {\n    include ' + str(setup.INCLUDE) + ';\n    listen [::]', output)
        self.assertEqual(setup.configure({path: output}, self.host)[1], output)
        self.assertIn('location = /play { proxy_pass http://127.0.0.1:8787; }', output)

    def test_refuses_ambiguous_names_and_existing_locations(self):
        for text in [self.conf + self.conf, self.conf.replace('jeu.example', 'monjeu.example'),
                     self.conf.replace('location /', 'location ^~ /api/'),
                     self.conf.replace('listen [::]:443 ssl', '# listen 443 ssl')]:
            with self.assertRaises(RuntimeError):
                setup.configure({'site': text}, self.host)

    def test_rollback_after_failed_https(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            conf = root / 'game'
            conf.write_text(self.conf)
            saved = root / 'rollback'
            saved.mkdir()
            include = root / 'api.conf'
            with patch.object(setup, 'INCLUDE', include), patch.object(setup, 'nginx_files', return_value={conf: self.conf}), \
                    patch.object(setup.shutil, 'which', return_value='ok'), patch.object(setup, 'run') as run, \
                    patch.object(setup, 'https_api', return_value=False), patch.object(setup, 'local_api', return_value=True), \
                    patch.object(setup, 'wait_for', return_value=False), patch.object(setup.os, 'geteuid', return_value=0), \
                    patch.object(setup.subprocess, 'run'), patch.object(setup.tempfile, 'mkdtemp', return_value=str(saved)), \
                    patch.object(setup, 'platform') as platform:
                platform.system.return_value = 'Linux'
                with self.assertRaisesRegex(RuntimeError, 'HTTPS'):
                    setup.install(self.host, False)
                self.assertEqual(conf.read_text(), self.conf)
                self.assertFalse(include.exists())
                run.assert_called_with('systemctl', 'reload', 'nginx')

    def test_missing_client_confirmation_rolls_back_fresh_install(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            site = root / 'game'
            site.write_text(self.conf)
            files = {key: root / key for key in ('BINARY', 'ENV', 'INCLUDE', 'UNIT_FILE')}
            files['ENV'].write_text('NS_ORIGIN=https://jeu.example\nNS_ADMIN_ID=conserver\n')
            binary = root / 'dist-api' / 'BINARY'
            binary.parent.mkdir()
            binary.write_bytes(b'\x7fELF\x02\x01' + bytes(12) + b'\x3e\x00')
            here = root / 'deploy'
            here.mkdir()
            for name in [setup.UNIT, 'api.nginx.conf']:
                (here / name).write_bytes(b'test')
            saved = root / 'backup'
            saved.mkdir()
            with patch.multiple(setup, HERE=here, **files), \
                    patch.object(setup, 'nginx_files', return_value={site: self.conf}), \
                    patch.object(setup, 'https_api', return_value=False), \
                    patch.object(setup, 'local_api', side_effect=[False, True]), \
                    patch.object(setup, 'client_check', side_effect=RuntimeError('Refus client')), \
                    patch.object(setup.os, 'geteuid', return_value=0), \
                    patch.object(setup.shutil, 'which', return_value='ok'), \
                    patch.object(setup.tempfile, 'mkdtemp', return_value=str(saved)), \
                    patch.object(setup, 'platform') as platform, patch.object(setup, 'run') as run, \
                    patch.object(setup.subprocess, 'run') as command:
                platform.system.return_value = 'Linux'
                platform.machine.return_value = 'x86_64'
                command.return_value.returncode = 1
                with self.assertRaisesRegex(RuntimeError, 'Refus client'):
                    setup.install(self.host, False, verify_client=True)
                command.assert_any_call(['systemctl', 'stop', setup.UNIT])
                command.assert_any_call(['systemctl', 'disable', setup.UNIT])
                run.assert_called_with('systemctl', 'reload', 'nginx')
            self.assertEqual(site.read_text(), self.conf)
            self.assertIn('NS_ADMIN_ID=conserver', files['ENV'].read_text())
            for key in ['BINARY', 'INCLUDE', 'UNIT_FILE']:
                self.assertFalse(files[key].exists())


if __name__ == '__main__':
    unittest.main()
