#!/usr/bin/env python3
"""Fabrique un kit SSH autonome depuis un binaire Linux déjà vérifié."""
import argparse
import base64
import hashlib
import io
from pathlib import Path
import re
import shlex
import tarfile

ROOT = Path(__file__).resolve().parents[1]
FILES = ['deploy/install_profiles.py', 'deploy/api.nginx.conf', 'deploy/nukestrat-api.service',
         'dist-api/nukestrat-api']


def package(host, target, licenses):
    # Le kit utilise le client SSH du propriétaire et ne reçoit aucun secret.
    if not re.fullmatch(r'[a-z0-9][a-z0-9.-]{1,250}[a-z0-9]', host):
        raise ValueError('Domaine incorrect')
    if not re.fullmatch(r'root@[A-Za-z0-9][A-Za-z0-9.-]*', target):
        raise ValueError('Destination attendue au format root@serveur')
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w:gz') as archive:
        for name in FILES:
            archive.add(ROOT / name, arcname=name, recursive=False)
        for name in ['Go', 'bbolt', 'x-crypto', 'x-sys']:
            archive.add(licenses / (name + '.txt'), arcname='licences/' + name + '.txt', recursive=False)
    payload = buf.getvalue()
    digest = hashlib.sha256(payload).hexdigest()
    remote = f"""set -eu
umask 077
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
base64 -d > kit.tar.gz
echo "{digest}  kit.tar.gz" | sha256sum -c -
tar -xzf kit.tar.gz
python3 -I deploy/install_profiles.py {host}"""
    header = f"""#!/bin/sh
# NukeStrat · Réparation des profils sur {host}
# Diagnostic seul avec --check. Ce fichier ne contient aucun mot de passe.
set -eu
case "${{1-}}" in
  --check|'') ;;
  *) echo "Usage : sh $0 [--check]" >&2; exit 2 ;;
esac
echo 'Connexion SSH à {target} pour {host}'
# Sur le serveur, décompresser dans un dossier privé et vérifier le contenu avant installation.
sed '1,/^__NUKESTRAT_KIT__$/d' "$0" | ssh -T {target} {shlex.quote(remote)} "${{1-}}"
exit 0
__NUKESTRAT_KIT__
"""
    return header.encode() + base64.encodebytes(payload)


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('host')
    cli.add_argument('target')
    cli.add_argument('licenses', type=Path)
    cli.add_argument('destination', type=Path)
    args = cli.parse_args()
    args.destination.write_bytes(package(args.host, args.target, args.licenses))
