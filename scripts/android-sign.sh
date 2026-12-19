#!/usr/bin/env bash
# Signs an Android APK with the release key, then checks it the way a phone
# will.
#
#   bash scripts/android-sign.sh <in.apk> <out.apk>
#
# The key comes from the environment (in CI, the android-release
# environment's secrets), never from the repository:
#   ANDROID_KEYSTORE_BASE64    the keystore file (.pfx, .p12 or .jks), base64-encoded
#   ANDROID_KEYSTORE_PASSWORD  its password
#   ANDROID_KEY_ALIAS          optional: which key, if the keystore holds several
#   ANDROID_KEY_PASSWORD       optional: the key's own password, if it differs
#
# Uses apksigner and zipalign from the newest Android build-tools under
# $ANDROID_HOME. See "Android releases on GitHub" in DEPLOYMENT.md.
set -euo pipefail

if [ $# -ne 2 ]; then
  echo "usage: $0 <in.apk> <out.apk>" >&2
  exit 2
fi
in=$1
out=$2

fail() {
  rm -f "$out"
  echo "::error title=Android signing::$1" >&2
  exit 1
}

if [ -z "${ANDROID_KEYSTORE_BASE64:-}" ] || [ -z "${ANDROID_KEYSTORE_PASSWORD:-}" ]; then
  fail "No release key. Add the secrets ANDROID_KEYSTORE_BASE64 and ANDROID_KEYSTORE_PASSWORD to the android-release environment (Settings → Environments). See DEPLOYMENT.md, Android releases on GitHub."
fi

sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
tools=
if [ -n "$sdk" ]; then
  tools=$(printf '%s\n' "$sdk"/build-tools/*/ | sort -V | tail -n 1)
  tools=${tools%/}
fi
if [ -z "$tools" ] || [ ! -x "$tools/apksigner" ] || [ ! -x "$tools/zipalign" ]; then
  fail "No Android build-tools under \$ANDROID_HOME/build-tools."
fi
echo "Android build-tools $(basename "$tools")"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
keystore=$work/release-key
if ! printf '%s' "$ANDROID_KEYSTORE_BASE64" | tr -d '[:space:]' | base64 --decode > "$keystore" 2> /dev/null || [ ! -s "$keystore" ]; then
  fail "ANDROID_KEYSTORE_BASE64 isn't a base64-encoded keystore. Copy it again (DEPLOYMENT.md, Android releases on GitHub)."
fi

key=(--ks "$keystore" --ks-pass env:ANDROID_KEYSTORE_PASSWORD)
if [ -n "${ANDROID_KEY_ALIAS:-}" ]; then
  key+=(--ks-key-alias "$ANDROID_KEY_ALIAS")
fi
if [ -n "${ANDROID_KEY_PASSWORD:-}" ]; then
  key+=(--key-pass env:ANDROID_KEY_PASSWORD)
fi

# Replaces the build's signature with v2 and v3 signatures, which is what
# Android 7.0 and newer (the app's minimum) check; entries keep their
# alignment. JAR (v1) signing would only add size, and v4 is for streaming
# installs over adb. No input: apksigner would otherwise ask for a password it
# can't find.
rm -f "$out"
if ! "$tools/apksigner" sign "${key[@]}" --v1-signing-enabled false --v4-signing-enabled false \
  --out "$out" "$in" < /dev/null; then
  fail "apksigner couldn't sign with this key (see above). Check ANDROID_KEYSTORE_PASSWORD; set ANDROID_KEY_ALIAS if the keystore holds several keys, and ANDROID_KEY_PASSWORD if the key has a password of its own."
fi

# Verifies for every Android version the app supports, with one signer.
if ! certs=$("$tools/apksigner" verify --print-certs "$out"); then
  fail "The signed APK doesn't verify."
fi
subject=$(sed -n 's/^.*certificate DN: //p' <<< "$certs" | sort -u)
digest=$(sed -n 's/^.*certificate SHA-256 digest: //p' <<< "$certs" | sort -u)
# Google sign-in's Android OAuth client asks for the SHA-1 (DEPLOYMENT.md).
sha1=$(sed -n 's/^.*certificate SHA-1 digest: //p' <<< "$certs" | sort -u | sed 's/../&:/g; s/:$//' | tr 'a-f' 'A-F')
if [ -z "$digest" ] || [ "$(wc -l <<< "$digest")" -ne 1 ]; then
  fail "Expected exactly one signer. apksigner reported: $certs"
fi
# Android's debug key is public: anyone could sign an "update" with it.
if grep -q "CN=Android Debug" <<< "$subject"; then
  fail "That's Android's public debug key, not a release key."
fi
# Native libraries stay aligned for phones with 16 KB memory pages.
if ! "$tools/zipalign" -c -P 16 4 "$out" > /dev/null; then
  fail "The signed APK isn't aligned (zipalign -c -P 16 4)."
fi

echo "Signed by: $subject"
echo "Certificate SHA-256: $digest"
echo "Certificate SHA-1: $sha1"
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "cert_sha256=$digest" >> "$GITHUB_OUTPUT"
  echo "cert_sha1=$sha1" >> "$GITHUB_OUTPUT"
fi
