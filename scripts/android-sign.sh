#!/usr/bin/env bash
# Signs an Android APK, or a Google Play app bundle, with the release key,
# then checks it the way a phone (or Google Play) will.
#
#   bash scripts/android-sign.sh <in.apk> <out.apk>
#   bash scripts/android-sign.sh <in.aab> <out.aab>
#
# The key comes from the environment (in CI, the android-release
# environment's secrets), never from the repository:
#   ANDROID_KEYSTORE_BASE64    the keystore file (.pfx, .p12 or .jks), base64-encoded
#   ANDROID_KEYSTORE_PASSWORD  its password
#   ANDROID_KEY_ALIAS          optional: which key, if the keystore holds several
#   ANDROID_KEY_PASSWORD       optional: the key's own password, if it differs
#
# APKs: apksigner and zipalign from the newest Android build-tools under
# $ANDROID_HOME. Bundles: jarsigner and keytool from the JDK. See "Android
# releases on GitHub" and "Google Play" in DEPLOYMENT.md.
set -euo pipefail

if [ $# -ne 2 ]; then
  echo "usage: $0 <in.apk|in.aab> <out.apk|out.aab>" >&2
  exit 2
fi
in=$1
out=$2
case "$in" in
  *.aab) kind=bundle ;;
  *.apk) kind=apk ;;
  *)
    echo "usage: $0 <in.apk|in.aab> <out.apk|out.aab>" >&2
    exit 2
    ;;
esac

fail() {
  rm -f "$out"
  echo "::error title=Android signing::$1" >&2
  exit 1
}

# Writes the keystore from ANDROID_KEYSTORE_BASE64 to $keystore, in a folder
# removed on exit.
decode_keystore() {
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  keystore=$work/release-key
  if ! printf '%s' "$ANDROID_KEYSTORE_BASE64" | tr -d '[:space:]' | base64 --decode > "$keystore" 2> /dev/null || [ ! -s "$keystore" ]; then
    fail "ANDROID_KEYSTORE_BASE64 isn't a base64-encoded keystore. Copy it again (DEPLOYMENT.md, Android releases on GitHub)."
  fi
}

# Prints the signer and passes its fingerprints on to later CI steps.
report_signer() {
  echo "Signed by: $1"
  echo "Certificate SHA-256: $2"
  echo "Certificate SHA-1: $3"
  if [ -n "${GITHUB_OUTPUT:-}" ]; then
    echo "cert_sha256=$2" >> "$GITHUB_OUTPUT"
    echo "cert_sha1=$3" >> "$GITHUB_OUTPUT"
  fi
}

# A Google Play app bundle is a JAR-signed zip: jarsigner signs it. Gradle has
# already signed it with Android's debug key, so that signature comes off
# first; otherwise the bundle would carry two signers.
sign_bundle() {
  if ! command -v jarsigner > /dev/null || ! command -v keytool > /dev/null; then
    fail "No jarsigner or keytool: a JDK must be on the PATH to sign an app bundle."
  fi
  decode_keystore
  local alias=${ANDROID_KEY_ALIAS:-}
  if [ -z "$alias" ]; then
    # The first private key in the keystore (a .pfx from Windows names it with a GUID).
    alias=$(keytool -list -v -keystore "$keystore" -storepass:env ANDROID_KEYSTORE_PASSWORD 2> /dev/null \
      | awk -F': ' '/^Alias name:/ { name = $2 } /^Entry type: PrivateKeyEntry/ { print name; exit }' || true)
    [ -n "$alias" ] || fail "No private key in the keystore, or ANDROID_KEYSTORE_PASSWORD is wrong."
  fi
  cp "$in" "$work/unsigned.aab"
  zip -q -d "$work/unsigned.aab" 'META-INF/*.SF' 'META-INF/*.RSA' 'META-INF/*.EC' 'META-INF/*.DSA' 'META-INF/MANIFEST.MF' > /dev/null 2>&1 || true
  local key=(-keystore "$keystore" -storepass:env ANDROID_KEYSTORE_PASSWORD)
  if [ -n "${ANDROID_KEY_PASSWORD:-}" ]; then
    key+=(-keypass:env ANDROID_KEY_PASSWORD)
  fi
  rm -f "$out"
  if ! jarsigner "${key[@]}" -sigalg SHA256withRSA -digestalg SHA-256 -signedjar "$out" "$work/unsigned.aab" "$alias" < /dev/null > /dev/null; then
    fail "jarsigner couldn't sign the bundle with this key (see above). Check ANDROID_KEYSTORE_PASSWORD; set ANDROID_KEY_ALIAS if the keystore holds several keys, and ANDROID_KEY_PASSWORD if the key has a password of its own."
  fi
  if ! jarsigner -verify "$out" 2> /dev/null | grep -q '^jar verified'; then
    fail "The signed bundle doesn't verify."
  fi
  local certs subject sha256 sha1
  certs=$(keytool -printcert -jarfile "$out" 2> /dev/null || true)
  if [ "$(grep -c '^Signer #' <<< "$certs")" -ne 1 ]; then
    fail "Expected exactly one signer. keytool reported: $certs"
  fi
  subject=$(sed -n 's/^Owner: //p' <<< "$certs" | head -n 1)
  # Android's debug key is public: anyone could sign an "update" with it.
  if grep -q "CN=Android Debug" <<< "$subject"; then
    fail "That's Android's public debug key, not a release key."
  fi
  sha256=$(sed -n 's/^[[:space:]]*SHA256: //p' <<< "$certs" | head -n 1 | tr -d ':' | tr 'A-F' 'a-f')
  sha1=$(sed -n 's/^[[:space:]]*SHA1: //p' <<< "$certs" | head -n 1)
  [ -n "$sha256" ] || fail "keytool didn't report the certificate: $certs"
  report_signer "$subject" "$sha256" "$sha1"
}

if [ -z "${ANDROID_KEYSTORE_BASE64:-}" ] || [ -z "${ANDROID_KEYSTORE_PASSWORD:-}" ]; then
  fail "No release key. Add the secrets ANDROID_KEYSTORE_BASE64 and ANDROID_KEYSTORE_PASSWORD to the android-release environment (Settings → Environments). See DEPLOYMENT.md, Android releases on GitHub."
fi

if [ "$kind" = bundle ]; then
  sign_bundle
  exit 0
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

decode_keystore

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

report_signer "$subject" "$digest" "$sha1"
