#!/bin/bash
# Exécution sur le Mac ou le poste Linux qui ouvre déjà la connexion SSH.
set -euo pipefail
export LC_ALL=C
if [[ $# != 2 || ! $1 =~ ^root@[a-zA-Z0-9][a-zA-Z0-9.-]*$ || ! $2 =~ ^[a-z0-9][a-z0-9.-]*[a-z0-9]$ ]]; then
    echo "Usage : bash $0 root@serveur jeu.example" >&2
    exit 2
fi
target=$1
host=$2
origin=https://$host
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

# Pas de cookie, de redirection ni de certificat ignoré. Une page HTML 200 est un échec.
public_api() {
    local status
    status=$(curl -q -sS --max-time 10 --proto '=https' -H "Origin: $origin" \
        -H 'Cache-Control: no-cache' -w '%{http_code} %{content_type}' \
        -o "$work/body" "$origin/api/me") || return 1
    echo "Contrôle public de /api/me — HTTP $status" >&2
    [[ "${status%%;*}" == '200 application/json' ]] &&
        awk 'NF {lines++; if (NF != 1 || $1 != "null") bad=1} END {exit (bad || lines != 1)}' "$work/body"
}

if public_api; then
    echo 'Les profils répondent déjà. Clique sur Réessayer.'
    exit 0
fi

cd "$(dirname "$0")/.."
# Transmettre seulement les sources nécessaires, sans configuration locale ni base de données.
COPYFILE_DISABLE=1 tar -czf "$work/sources" api/{go.mod,go.sum,main.go,monitor.go,auth.go} \
    deploy/{install_profiles.py,api.nginx.conf,nukestrat-api.service}
size=$(wc -c < "$work/sources" | tr -d ' ')
digest=$(shasum -a 256 < "$work/sources" | cut -d' ' -f1)

# Bash 3.2 sur macOS interprète les parenthèses du case si le bloc est
# placé dans une substitution de commande. Écrire le texte avant de le lire.
cat > "$work/remote" <<'REMOTE'
set -eu
umask 077
d=$(mktemp -d)
trap 'rm -rf -- "$d"' EXIT
cd "$d"
head -c "$size" > sources.tgz
echo "$digest  sources.tgz" | sha256sum -c -
tar -xzf sources.tgz

# Si le service est déjà opérationnel, on peut réparer nginx sans compiler.
if ! python3 -I -c 'import sys; sys.path.insert(0,"deploy"); import install_profiles as p; sys.exit(not p.local_api("https://"+sys.argv[1]))' "$host"; then
    case "$(uname -m)" in
        x86_64)  arch=amd64; sum=174b28eaedab04ef98bf14ee72d24122d14f66fcde618c76028b61d9f88fff91 ;;
        aarch64) arch=arm64; sum=6646f0fca41f88090aef3ebbfc2b93a80b33c329f16f8a140302809eea0ebbdb ;;
        *) echo 'Architecture non prise en charge.' >&2; exit 1 ;;
    esac
    echo 'Compilation temporaire de l’API Go sur le serveur…'
    curl -q -fsSL --proto '=https' --max-time 240 "https://go.dev/dl/go1.27.5.linux-$arch.tar.gz" -o go.tgz
    echo "$sum  go.tgz" | sha256sum -c -
    tar -xzf go.tgz
    export GOPATH="$d/modules" GOCACHE="$d/cache" GOMAXPROCS=2 GOTOOLCHAIN=local
    mkdir dist-api
    (cd api && CGO_ENABLED=0 ../go/bin/go build -mod=readonly -buildvcs=false -trimpath -o ../dist-api/nukestrat-api .) </dev/null
fi
# Les répertoires de service doivent rester traversables par DynamicUser.
umask 022
python3 -I -u deploy/install_profiles.py "$host" --verify-client
REMOTE
remote=$(cat "$work/remote")

# Une seule connexion SSH. Le client garde le canal ouvert pour confirmer le contrôle
# depuis l'extérieur. Une fermeture sans confirmation déclenche la restauration.
mkfifo "$work/input"
ssh -T -o ConnectTimeout=15 "$target" "host=$host; size=$size; digest=$digest; $remote" < "$work/input" | {
    exec 3>"$work/input"
    cat "$work/sources" >&3
    while IFS= read -r line; do
        if [[ "$line" != NUKESTRAT_VERIFY_PROFILES ]]; then
            printf '%s\n' "$line"
            continue
        fi
        result=N
        for attempt in 1 2 3 4; do
            if public_api; then result=Y; break; fi
            sleep 1
        done
        printf '%s' "$result" >&3
    done
}
