#!/usr/bin/env bash
# Regenerate every Cetus icon asset from scripts/icons/icons.py and install it.
# Needs python3, node (with the repo's sharp) and macOS iconutil.
# Not generated here: ios/App/CetusGlass.icon/icon.json (layer settings) and the
# ring geometry inlined in src/components/chat/glyph-backdrop.tsx.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
python3 "$root/scripts/icons/build.py" "$out"
(cd "$root" && node scripts/icons/raster.cjs "$out")
mv "$out/iconset" "$out/icon.iconset"
iconutil -c icns -o "$out/icon.icns" "$out/icon.iconset"
install_to() { cp "$out/$1" "$root/$2"; echo "  $2"; }
echo "Installing:"
install_to icon.icns backend/icons/icon.icns
install_to icon.ico backend/icons/icon.ico
install_to backend-icon.png backend/icons/icon.png
install_to src-app-icon.png src/app/icon.png
install_to docs-logo.png docs/logo.png
install_to docs-logo.png website/assets/logo.png
install_to ios-icon-1024.png ios/App/Assets.xcassets/AppIcon.appiconset/icon-1024.png
install_to ios-logo.png ios/App/Assets.xcassets/Logo.imageset/logo.png
install_to brand-cetus.svg public/brands/cetus.svg
install_to brand-cetus.svg website/assets/brands/cetus.svg
install_to remote-icon.svg backend/remote/icon.svg
install_to cetus-mark.svg ios/App/CetusGlass.icon/Assets/cetus-mark.svg
install_to cetus-outline.svg website/assets/cetus-outline.svg
