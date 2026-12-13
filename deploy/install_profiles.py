#!/usr/bin/env python3
"""Installer les profils pour un site NukeStrat HTTPS déjà servi par nginx."""
import argparse
import os
from pathlib import Path
import platform
import re
import select
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time
import urllib.request

HERE = Path(__file__).resolve().parent
UNIT = 'nukestrat-api.service'
INCLUDE = Path('/etc/nukestrat/api.nginx.conf')
ENV = INCLUDE.with_name('api.env')
BINARY = Path('/opt/nukestrat/nukestrat-api')
UNIT_FILE = Path('/etc/systemd/system') / UNIT
LOCAL = 'http://127.0.0.1:8788/api/me'


def run(*cmd):
    return subprocess.run(cmd, check=True, stdout=subprocess.PIPE, text=True).stdout


def site_block(source, host):
    """Limiter l'édition aux blocs serveur TLS explicites et non ambigus."""
    # Garder les positions dans le fichier original, ignorer commentaires et accolades citées.
    text = re.sub(r'''(?:\#[^\n]*|"[^"\n]*"|'[^'\n]*')''', lambda m: ' ' * len(m[0]), source)
    for start in re.finditer(r'(?m)^([ \t]*)server\s*\{', text):
        depth = 1
        for match in re.finditer('[{}]', text[start.end():]):
            depth += 1 if match[0] == '{' else -1
            if depth:
                continue
            block = text[start.end():start.end()+match.start()]
            names = re.findall(r'\bserver_name\s+([^;{}]+);', block)
            tls = re.findall(r'\blisten\s+([^;{}]+);', block)
            if (any(host in n.split() for n in names)
                    and any('ssl' in l.split() and l.split()[0].split(':')[-1] == '443' for l in tls)):
                yield start.end(), start[1] + '    ', block
            break


def configure(files, host):
    hits = [(f, pos, indent, body) for f, source in files.items()
            for pos, indent, body in site_block(source, host)]
    if len(hits) != 1:
        raise RuntimeError("Il faut un seul bloc nginx avec server_name exact et listen 443 ssl. Voir deploy/README.md.")
    site, pos, indent, body = hits[0]
    directive = 'include ' + str(INCLUDE) + ';'
    if directive in body:
        return site, files[site]
    if re.search(r'\blocation\s+[^{};]*?/(api|internal)(?:/|\s|$)', body):
        raise RuntimeError("Règle /api ou /internal existante dans " + str(site) + ". Vérification manuelle nécessaire.")
    return site, files[site][:pos] + '\n' + indent + directive + files[site][pos:]


def nginx_files():
    config = run('nginx', '-T')
    sources = {}
    for name in re.findall(r'^# configuration file (/.+):$', config, re.M):
        path = Path(name).resolve()
        if Path('/etc/nginx') in path.parents and path.is_file():
            sources[path] = path.read_text()
    return sources


def local_api(origin):
    try:
        # Refuser une simple page HTML, même avec un code HTTP 200.
        check = urllib.request.Request(LOCAL, headers={'Origin': origin})
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(check, timeout=2) as res:
            return (res.url == LOCAL and res.status == 200 and
                    res.headers.get_content_type() == 'application/json' and res.read(100).strip() == b'null')
    except OSError:
        return False


def https_api(host, *, diagnose=False):
    result = subprocess.run(['curl', '-q', '--noproxy', '*', '--silent', '--show-error', '--max-time', '5',
                             '--resolve', host + ':443:127.0.0.1', '-H', 'Origin: https://' + host,
                             '-w', '\n%{http_code} %{content_type}', 'https://' + host + '/api/me'],
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors='replace')
    data, _, status = result.stdout.rpartition('\n')
    ok = (result.returncode == 0 and status.split(';')[0].strip().lower() == '200 application/json'
          and data.strip() == 'null')
    if diagnose and not ok:
        reason = result.stderr.strip() if result.returncode else 'HTTP ' + status
        print('HTTPS local sur 127.0.0.1:443 —', reason[:250], file=sys.stderr)
    return ok


def client_check():
    """Le client SSH vérifie le domaine public pendant que la sauvegarde est disponible."""
    print('NUKESTRAT_VERIFY_PROFILES', flush=True)
    if not select.select([sys.stdin], [], [], 60)[0]:
        raise RuntimeError('Délai dépassé pour la vérification depuis le client SSH.')
    if os.read(sys.stdin.fileno(), 1) != b'Y':
        raise RuntimeError('Le client SSH n’a pas confirmé la réponse JSON publique de /api/me.')


def wait_for(check, value):
    for _ in range(12):
        if check(value):
            return True
        time.sleep(.5)
    return False


def atomic(path, content, mode):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        tmp = Path(f.name)
        try:
            f.write(content)
            f.flush()
            os.fchmod(f.fileno(), mode)
            os.replace(tmp, path)
        finally:
            tmp.unlink(missing_ok=True)


class Changes:
    def __init__(self):
        self.backup = Path(tempfile.mkdtemp(prefix='nukestrat-profils-', dir='/var/backups'))
        self.saved = {}
        print('Sauvegarde privée', self.backup)

    def put(self, path, data, mode):
        if path.is_symlink():
            raise RuntimeError('Lien inattendu ' + str(path))
        prior = None
        if path.exists():
            if path.stat().st_uid != os.getuid():
                raise RuntimeError('Fichier non géré par root ' + str(path))
            prior = self.backup / (str(len(self.saved)) + '-' + path.name)
            shutil.copy2(path, prior)
        self.saved[path] = prior
        atomic(path, data, mode)

    def rollback(self):
        for path, prior in reversed(list(self.saved.items())):
            if prior is None:
                path.unlink(missing_ok=True)
            else:
                atomic(path, prior.read_bytes(), stat.S_IMODE(prior.stat().st_mode))


def install(host, dry_run, verify_client=False):
    origin = 'https://' + host
    if os.geteuid() != 0 or platform.system() != 'Linux':
        raise RuntimeError('Utiliser root sur le serveur Linux.')
    for tool in ['curl', 'nginx', 'systemctl']:
        if not shutil.which(tool):
            raise RuntimeError('Commande manquante ' + tool)
    run('systemctl', 'is-active', 'nginx')
    if https_api(host, diagnose=True):
        if verify_client and not dry_run:
            client_check()
        print('Profils déjà accessibles sur HTTPS. Aucune modification.')
        return
    existing = local_api(origin)
    print('API Go locale', 'disponible' if existing else 'injoignable ou origine refusée')
    files = nginx_files()
    site, edited = configure(files, host)
    print('Site HTTPS', site)
    binary = HERE.parent / 'dist-api' / BINARY.name
    if not existing:
        if ENV.exists() and ('NS_ORIGIN=' + origin) not in ENV.read_text().splitlines():
            raise RuntimeError('Vérifier NS_ORIGIN dans ' + str(ENV) + '. Fichier conservé.')
        if UNIT_FILE.exists() and UNIT_FILE.read_bytes() != (HERE / UNIT).read_bytes():
            raise RuntimeError('Unité personnalisée détectée. Vérifier ' + str(UNIT_FILE))
        if not binary.is_file():
            raise RuntimeError('Compiler dist-api/nukestrat-api avant cette étape.')
        with binary.open('rb') as executable:
            elf = executable.read(20)
        machine = {'x86_64': 62, 'aarch64': 183}.get(platform.machine())
        if elf[:6] != b'\x7fELF\x02\x01' or int.from_bytes(elf[18:20], 'little') != machine:
            raise RuntimeError('Binaire incompatible avec ce serveur. Recompiler pour ' + platform.machine())
        if subprocess.run(['systemctl', 'is-active', '--quiet', UNIT]).returncode == 0:
            raise RuntimeError("L’API tourne déjà mais ne répond pas pour cette origine. Vérifier NS_ORIGIN et les journaux.")
    if dry_run:
        print('Simulation terminée. Aucun changement.')
        return
    if not existing and not ENV.exists() and ENV.is_symlink():
        raise RuntimeError('Vérifier le lien vers api.env.')
    backup = Changes()
    started = reloaded = False
    enabled = subprocess.run(['systemctl', 'is-enabled', '--quiet', UNIT], stderr=subprocess.DEVNULL).returncode == 0
    try:
        backup.put(INCLUDE, (HERE / 'api.nginx.conf').read_bytes(), 0o644)
        if edited != files[site]:
            backup.put(site, edited.encode(), stat.S_IMODE(site.stat().st_mode))
        run('nginx', '-t')
        if not existing:
            if not ENV.exists():
                backup.put(ENV, ('NS_ORIGIN=' + origin + '\nNS_ROOMS_PORT=8787\nNS_ADMIN_ID=\n').encode(), 0o600)
            backup.put(BINARY, binary.read_bytes(), 0o755)
            backup.put(UNIT_FILE, (HERE / UNIT).read_bytes(), 0o644)
            run('systemctl', 'daemon-reload')
            started = True
            run('systemctl', 'enable', '--now', UNIT)
            if not wait_for(local_api, origin):
                raise RuntimeError('Pas de réponse de l’API locale. Consulter journalctl -u ' + UNIT)
        reloaded = True
        run('systemctl', 'reload', 'nginx')
        if verify_client:
            client_check()
        elif not wait_for(https_api, host):
            https_api(host, diagnose=True)
            raise RuntimeError('Échec du contrôle HTTPS local sur /api/me.')
    except BaseException:
        # Une rupture SSH peut aussi fermer les sorties avant le retour arrière.
        if started:
            subprocess.run(['systemctl', 'stop', UNIT])
            if not enabled:
                subprocess.run(['systemctl', 'disable', UNIT])
        backup.rollback()
        if started:
            run('systemctl', 'daemon-reload')
        if reloaded:
            run('nginx', '-t')
            run('systemctl', 'reload', 'nginx')
        print('Configuration précédente restaurée.', file=sys.stderr)
        raise
    print('Profils accessibles sur', origin + '/api/me', 'avec une réponse JSON. Salons inchangés.')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('host')
    cli.add_argument('--check', action='store_true', help='Diagnostic sans modification')
    cli.add_argument('--verify-client', action='store_true', help='Réservé à repair_profiles.sh')
    args = cli.parse_args()
    if not re.fullmatch(r'[a-z0-9][a-z0-9.-]{1,250}[a-z0-9]', args.host):
        cli.error('Nom de domaine seul, sans protocole ni port.')
    try:
        if args.verify_client:
            signal.signal(signal.SIGHUP, signal.SIG_IGN)
        install(args.host, args.check, args.verify_client)
    except (OSError, RuntimeError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
