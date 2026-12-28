#!/usr/bin/env bash
# Code-sign (and optionally notarize) a cetus macOS bundle.
#
# WHY THIS EXISTS, NOT a packager's built-in signer: the app bundles native
# code in Contents/Resources (the Rust addon and the `cetus` CLI). Apple's
# notary service rejects any bundle containing an unsigned or
# non-hardened-runtime executable, so we sign every nested Mach-O ourselves,
# then the nested bundles inside-out, and seal the .app last.
#
# Usage:
#   APPLE_SIGNING_IDENTITY="..." scripts/macos-sign.sh <Cetus.app | Cetus.dmg> [--harden] [--notarize]
#
#   (no flags)   plain stable signature — for LOCAL dev (Apple Development
#                identity). Enough to keep TCC grants across rebuilds.
#   --harden     hardened runtime + entitlements + secure timestamp — required
#                before notarization. Use with a "Developer ID Application" id.
#   --notarize   implies --harden; submits to Apple's notary service and staples
#                the ticket. Needs APPLE_ID / APPLE_PASSWORD / APPLE_TEAM_ID
#                (app-specific password) in the environment, or an App Store
#                Connect API key: ASC_KEY_ID / ASC_ISSUER_ID / ASC_KEY_PATH.
#   --staple-only  no signing: just staple a ticket Apple has already issued for
#                this bundle. The notary service notarizes everything inside a
#                submitted container, so once the .dmg carrying this .app is
#                accepted, the .app's own ticket exists and stapler fetches it
#                by cdhash — one Apple round-trip instead of two.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_ENTITLEMENTS="$SCRIPT_DIR/../backend/entitlements.plist"

TARGET="${1:-}"
HARDEN=0
NOTARIZE=0
STAPLE_ONLY=0
for arg in "${@:2}"; do
  case "$arg" in
    --harden)      HARDEN=1 ;;
    --notarize)    HARDEN=1; NOTARIZE=1 ;;
    --staple-only) STAPLE_ONLY=1 ;;
    *) echo "unknown flag: $arg" >&2; exit 2 ;;
  esac
done

[ -n "$TARGET" ] && [ -e "$TARGET" ] || { echo "usage: macos-sign.sh <app|dmg> [--harden] [--notarize] [--staple-only]" >&2; exit 2; }

if [ "$STAPLE_ONLY" = 1 ]; then
  # No re-signing here: the bundle must keep the exact cdhash Apple notarized.
  echo "→ Stapling Apple's existing ticket to $TARGET"
  stapled=0
  for attempt in 1 2 3 4 5; do
    if xcrun stapler staple "$TARGET"; then
      stapled=1
      break
    fi
    # The ticket is published a moment after the enclosing submission is
    # accepted, so an early staple can miss it. Wait and ask again.
    echo "  ticket not available yet (attempt $attempt); retrying in 10s"
    sleep 10
  done
  [ "$stapled" = 1 ] || { echo "no notarization ticket for $TARGET" >&2; exit 1; }
  case "$TARGET" in
    *.app|*.app/)
      echo "→ Verifying Gatekeeper acceptance"
      spctl --assess --type execute --verbose=4 "$TARGET" || true
      ;;
  esac
  echo "✓ Stapled: $TARGET"
  exit 0
fi

: "${APPLE_SIGNING_IDENTITY:?set APPLE_SIGNING_IDENTITY (see: security find-identity -v -p codesigning)}"

# Common codesign flags. Hardened runtime + a secure timestamp are mandatory for
# notarization; we skip them for plain local signing to stay fast and offline.
COMMON=(--force --sign "$APPLE_SIGNING_IDENTITY")
if [ "$HARDEN" = 1 ]; then
  COMMON+=(--options runtime --timestamp)
fi

sign_one() { # <file> [entitlements]
  local f="$1" ent="${2:-}"
  if [ "$HARDEN" = 1 ] && [ -n "$ent" ]; then
    codesign "${COMMON[@]}" --entitlements "$ent" "$f"
  else
    codesign "${COMMON[@]}" "$f"
  fi
}

notarize() { # <file: .zip or .dmg> <staple-target>
  local submit="$1" staple_target="$2"
  local auth
  if [ -n "${ASC_KEY_PATH:-}" ]; then
    auth=(--key "$ASC_KEY_PATH" --key-id "${ASC_KEY_ID:?}" --issuer "${ASC_ISSUER_ID:?}")
  else
    : "${APPLE_ID:?--notarize needs APPLE_ID}"
    : "${APPLE_PASSWORD:?--notarize needs APPLE_PASSWORD (app-specific password)}"
    : "${APPLE_TEAM_ID:?--notarize needs APPLE_TEAM_ID}"
    auth=(--apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" --team-id "$APPLE_TEAM_ID")
  fi
  echo "→ Submitting to Apple notary service (this can take a few minutes)…"
  xcrun notarytool submit "$submit" "${auth[@]}" --wait
  echo "→ Stapling ticket to $staple_target"
  xcrun stapler staple "$staple_target"
}

case "$TARGET" in
  *.dmg)
    sign_one "$TARGET"
    [ "$NOTARIZE" = 1 ] && notarize "$TARGET" "$TARGET"
    ;;
  *.app|*.app/)
    APP="${TARGET%/}"
    MAIN_BIN_DIR="$APP/Contents/MacOS"
    # Every Mach-O file under the bundle, EXCLUDING the main binary in
    # Contents/MacOS/ (sealed when we sign the .app itself below) and those of
    # the nested frameworks and helper apps, for the same reason: codesign
    # treats a bundle's main binary as the whole bundle, so signing one here
    # seals files other workers are still rewriting ("No such file or
    # directory"). Found by magic number (one `file` per file took minutes over
    # ~10k files), and signed in parallel: what's left are plain files, so order
    # doesn't matter — only the seals below come after their contents. Each
    # --timestamp signature waits on Apple's timestamp server.
    export APPLE_SIGNING_IDENTITY HARDEN APP
    find "$APP" -type f ! -path "$MAIN_BIN_DIR/*" -print0 |
      perl -0ne 'chomp;
        next if m{/Contents/Frameworks/(?:.*/)?([^/]+)\.framework/(?:Versions/[^/]+/)?\1$}
          || m{/Contents/Frameworks/(?:.*/)?([^/]+)\.app/Contents/MacOS/\1$};
        open(my $h, "<", $_) or next; read($h, my $m, 8) == 8 or next;
        my ($magic, $n) = unpack("a4 N", $m);
        print "$_\0" if $magic =~ /^(\xcf\xfa\xed\xfe|\xce\xfa\xed\xfe|\xfe\xed\xfa\xcf|\xfe\xed\xfa\xce)$/
          || ($magic eq "\xca\xfe\xba\xbe" && $n > 0 && $n < 20);' |
      xargs -0 -n 1 -P 8 bash -c '
        f="$1"
        args=(--force --sign "$APPLE_SIGNING_IDENTITY")
        [ "$HARDEN" = 1 ] && args+=(--options runtime --timestamp)
        echo "  sign: ${f#$APP/}"
        codesign "${args[@]}" "$f"' _
    # Then the nested bundles Electron ships (frameworks, helper apps), deepest
    # first, so each one's seal covers the binaries signed above. Helper apps
    # run renderer/GPU code and need the same JIT entitlements as the app.
    if [ -d "$APP/Contents/Frameworks" ]; then
      find "$APP/Contents/Frameworks" -depth \( -name '*.framework' -o -name '*.app' \) -print |
        while IFS= read -r b; do
          case "$b" in
            *.app) echo "  seal helper: ${b#$APP/}"; sign_one "$b" "$APP_ENTITLEMENTS" ;;
            *)     echo "  seal framework: ${b#$APP/}"; sign_one "$b" ;;
          esac
        done
    fi
    # Seal the bundle last (this signs Contents/MacOS/<main> with app entitlements).
    echo "→ Sealing $APP"
    sign_one "$APP" "$APP_ENTITLEMENTS"
    codesign --verify --deep --strict --verbose=2 "$APP"
    if [ "$NOTARIZE" = 1 ]; then
      ZIP="${APP%.app}.notarize.zip"
      /usr/bin/ditto -c -k --keepParent "$APP" "$ZIP"
      notarize "$ZIP" "$APP"
      rm -f "$ZIP"
      echo "→ Verifying Gatekeeper acceptance"
      spctl --assess --type execute --verbose=4 "$APP" || true
    fi
    ;;
  *) echo "target must be a .app or .dmg: $TARGET" >&2; exit 2 ;;
esac

echo "✓ Signed: $TARGET"
