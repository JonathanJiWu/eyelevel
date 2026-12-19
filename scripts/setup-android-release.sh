#!/usr/bin/env bash
# One-time setup of the key that signs eyelevel's Android releases, on Linux
# or macOS. Run it on your own computer, signed in to the GitHub CLI
# (https://cli.github.com: on Fedora `sudo dnf install gh`, then
# `gh auth login`):
#
#   git clone https://github.com/JonathanJiWu/eyelevel || git -C eyelevel pull
#   bash eyelevel/scripts/setup-android-release.sh
#
# It:
#  - makes a release key with a long random password (or reuses
#    ~/eyelevel-release.p12 if you already have one), and saves the key and
#    its password in your home folder, for you to back up;
#  - sets up the repository's android-release environment: only master and
#    v* tags may use it;
#  - gives the key and password to that environment as secrets, which only
#    the release job can read and nobody can view again.
# The key never leaves your computer except to GitHub. It stops rather than
# replace a key GitHub already has: phones only install updates signed with
# the key the app already has. See DEPLOYMENT.md, "Android releases on GitHub".
set -euo pipefail

REPO=${REPO:-JonathanJiWu/eyelevel}
ENVIRONMENT=android-release
KEY=${KEY:-$HOME/eyelevel-release.p12}
PASSWORD_FILE=${PASSWORD_FILE:-$HOME/eyelevel-release-password.txt}

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
stop() {
  printf '\n\033[1;31m%s\033[0m\n' "$*" >&2
  exit 1
}

say "Setting up the Android release key for $REPO"

command -v gh > /dev/null || stop "The GitHub CLI isn't installed. On Fedora: sudo dnf install gh (macOS: brew install gh). Then run gh auth login, and this again."
command -v openssl > /dev/null || stop "openssl isn't installed. On Fedora: sudo dnf install openssl"
gh auth status --hostname github.com > /dev/null 2>&1 || stop "Sign in to GitHub first: gh auth login (choose GitHub.com, then log in with a web browser). Then run this again."
[ "$(gh api "repos/$REPO" --jq .permissions.admin 2> /dev/null)" = "true" ] ||
  stop "The GitHub account you're signed in with can't change $REPO's settings. Sign in as the repository's owner: gh auth login"

# Never replace a key GitHub already has.
if gh secret list --env "$ENVIRONMENT" --repo "$REPO" 2> /dev/null | awk '{print $1}' | grep -qx ANDROID_KEYSTORE_BASE64; then
  stop "The $ENVIRONMENT environment already has a release key. Replacing it would stop updates from installing over the app people have. If you really mean to (no release has used it yet), delete the ANDROID_KEYSTORE_BASE64 secret at https://github.com/$REPO/settings/environments and run this again."
fi

umask 077
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

if [ -f "$KEY" ]; then
  say "Using your existing key, $KEY"
  if [ -f "$PASSWORD_FILE" ]; then
    password=$(< "$PASSWORD_FILE")
  else
    read -rsp "Its password: " password
    echo
  fi
  export KEY_PASSWORD=$password
  openssl pkcs12 -in "$KEY" -passin env:KEY_PASSWORD -nokeys -out "$work/cert.pem" 2> /dev/null ||
    stop "That password doesn't open $KEY. Run this again with the right one."
else
  say "Making a new release key"
  # Letters and digits only, so it's easy to keep in a password manager.
  password=$(openssl rand -hex 24)
  export KEY_PASSWORD=$password
  # RSA 4096, valid for 30 years (Google Play wants a key that outlives 2033).
  # Made the same way as the throwaway key every Android build signs with
  # (.github/workflows/android.yml), so CI keeps proving this kind of key works.
  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:4096 -quiet -out "$work/key.pem"
  openssl req -x509 -key "$work/key.pem" -sha256 -days 10950 -subj "/CN=eyelevel" \
    -addext keyUsage=critical,digitalSignature -addext extendedKeyUsage=codeSigning -out "$work/cert.pem"
  # The same choices as current OpenSSL's defaults, spelled out so a future
  # default can't produce a keystore Android's tools can't read.
  openssl pkcs12 -export -name eyelevel -inkey "$work/key.pem" -in "$work/cert.pem" \
    -keypbe AES-256-CBC -certpbe AES-256-CBC -macalg sha256 \
    -passout env:KEY_PASSWORD -out "$KEY"
  printf '%s\n' "$password" > "$PASSWORD_FILE"
  chmod 600 "$KEY" "$PASSWORD_FILE"
  echo "Saved the key as $KEY and its password in $PASSWORD_FILE"
fi
fingerprint=$(openssl x509 -in "$work/cert.pem" -noout -fingerprint -sha256 | sed 's/^.*=//')

say "Setting up the $ENVIRONMENT environment (only master and v* tags may use it)"
gh api -X PUT "repos/$REPO/environments/$ENVIRONMENT" --input - > /dev/null << 'JSON'
{"deployment_branch_policy": {"protected_branches": false, "custom_branch_policies": true}}
JSON
existing=$(gh api "repos/$REPO/environments/$ENVIRONMENT/deployment-branch-policies" \
  --jq '.branch_policies[] | "\(.type // "branch"):\(.name)"' 2> /dev/null || true)
for rule in branch:master "tag:v*"; do
  if ! grep -qxF "$rule" <<< "$existing"; then
    gh api -X POST "repos/$REPO/environments/$ENVIRONMENT/deployment-branch-policies" \
      -f type="${rule%%:*}" -f name="${rule#*:}" > /dev/null
  fi
done

say "Giving the key to GitHub"
base64 < "$KEY" | tr -d '\n' | gh secret set ANDROID_KEYSTORE_BASE64 --env "$ENVIRONMENT" --repo "$REPO"
printf '%s' "$password" | gh secret set ANDROID_KEYSTORE_PASSWORD --env "$ENVIRONMENT" --repo "$REPO"

say "Done."
cat << EOF
  Releases are now signed with your key (certificate SHA-256 $fingerprint).

  Back up these two files now, for example in a password manager such as
  KeePassXC, or on a drive you keep safe:
    $KEY
    $PASSWORD_FILE
  GitHub never shows a secret again. Without the key, no later version can
  install over the app, and everyone would have to reinstall it. Once the
  password is in your password manager, you can delete the password file.
EOF
