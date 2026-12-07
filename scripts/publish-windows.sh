#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────
# JP Patches — publish the Windows half of a release.
#
# Usage:  ./scripts/publish-windows.sh <version>
# Example: ./scripts/publish-windows.sh 0.9.3
#
# Run this AFTER release.sh, once the Build Windows installer workflow
# has finished for the "chore: cut vX.Y.Z" commit that release.sh pushed.
#
# What it does:
#   1. Finds the successful Windows build for this version's tag commit
#   2. Downloads the signed installer artifact
#   3. Attaches .exe + .blockmap + latest.yml to vX.Y.Z   (auto-update feed)
#   4. Creates vX.Y.Z-win-preview with the .exe           (the site's button)
#   5. Verifies the Mac download button still resolves to this version
#
# WHY TWO UPLOADS, AND WHY --prerelease ON THE SECOND
# The same installer goes to two places on purpose. Windows installs read
# latest.yml from the REGULAR release to auto-update. The site's PC button
# goes through the relay, which resolves the newest *-win-preview tag
# (relay/worker.js latestWinExeUrl). Keeping them separate is what makes
# site downloads and auto-updates countable apart from each other.
#
# The preview release MUST be --prerelease. GitHub picks "latest" as the
# newest non-draft, non-prerelease release — so a plain preview tag created
# after vX.Y.Z becomes "latest", and it holds only the .exe. The Mac button
# points at releases/latest/download/JP-Patches.dmg, so it then 302s to a
# GitHub 404 and the relay still counts the press as a download. That
# happened on 5 Dec 2026 and had to be repaired by hand. Marking the preview
# as a prerelease makes it structurally impossible. The relay is unaffected:
# latestWinExeUrl reads the full /releases list, which includes prereleases.
# ─────────────────────────────────────────────────────────────────

set -euo pipefail

VERSION="${1:-}"
if [[ -z "$VERSION" ]]; then
  echo "Usage: ./scripts/publish-windows.sh <version>"
  echo "Example: ./scripts/publish-windows.sh 0.9.3"
  exit 1
fi
if ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "❌ Version must be semver (e.g. 0.9.3). Got: '$VERSION'"
  exit 1
fi

TAG="v$VERSION"
PREVIEW_TAG="$TAG-win-preview"
REPO="danielspils/JP-Patches-App"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.."

command -v gh >/dev/null || { echo "❌ gh not found."; exit 1; }

echo "═══ Publishing Windows for $TAG ═══"
echo ""

# ─── 1. The release must already exist ────────────────────────────
if ! gh release view "$TAG" >/dev/null 2>&1; then
  echo "❌ Release $TAG does not exist. Run ./scripts/release.sh $VERSION first."
  exit 1
fi
if gh release view "$PREVIEW_TAG" >/dev/null 2>&1; then
  echo "❌ $PREVIEW_TAG already exists. Delete it first if you are redoing this."
  exit 1
fi
echo "✓ $TAG exists, $PREVIEW_TAG does not"

# ─── 2. Find the Windows build for this tag's commit ──────────────
TAG_SHA="$(git rev-list -n1 "$TAG")"
echo "── Looking for the Windows build of ${TAG_SHA:0:7} ──"
RUN_ID="$(gh run list --repo "$REPO" --workflow=build-windows.yml \
            --limit 30 --json databaseId,headSha,status,conclusion \
            -q "[.[] | select(.headSha==\"$TAG_SHA\" and .status==\"completed\" and .conclusion==\"success\")][0].databaseId")"
if [[ -z "$RUN_ID" || "$RUN_ID" == "null" ]]; then
  echo "❌ No successful Windows build found for ${TAG_SHA:0:7}."
  echo "   It may still be running — check the Actions tab, then re-run this."
  exit 1
fi
echo "✓ run $RUN_ID"

# ─── 3. Download the artifact ─────────────────────────────────────
WORKDIR="$(mktemp -d)"
trap 'rm -rf "$WORKDIR"' EXIT
echo "── Downloading the installer ──"
gh run download "$RUN_ID" --repo "$REPO" -n jp-patches-windows-installer -D "$WORKDIR"

EXE="$WORKDIR/JP-Patches-$VERSION-x64-win.exe"
[[ -f "$EXE" ]] || { echo "❌ Expected $EXE in the artifact. Got:"; ls -la "$WORKDIR"; exit 1; }
echo "✓ $(basename "$EXE") ($(du -h "$EXE" | cut -f1))"

# ─── 4. Confirmation ──────────────────────────────────────────────
echo ""
echo "About to:"
echo "  1. Attach exe + blockmap + latest.yml to $TAG   (Windows auto-update)"
echo "  2. Create $PREVIEW_TAG as a PRERELEASE with the exe  (site PC button)"
echo ""
read -p "Proceed? [y/N] " -n 1 -r
echo ""
[[ "$REPLY" =~ ^[Yy]$ ]] || { echo "Aborted. Nothing was changed."; exit 0; }

# ─── 5. Attach to the regular release ─────────────────────────────
echo "── Attaching the auto-update feed to $TAG ──"
gh release upload "$TAG" "$WORKDIR"/* --repo "$REPO"
echo "✓ attached"

# ─── 6. The preview tag, as a prerelease ──────────────────────────
echo "── Creating $PREVIEW_TAG (prerelease) ──"
gh release create "$PREVIEW_TAG" "$EXE" --repo "$REPO" \
  --title "$VERSION — Windows preview" \
  --notes "Windows build of $VERSION. Release notes: https://github.com/$REPO/releases/tag/$TAG" \
  --prerelease
echo "✓ created"

# ─── 7. Prove the Mac button still works ──────────────────────────
# The whole reason for --prerelease. Assert rather than trust it.
echo "── Verifying the Mac download button ──"
LATEST_TAG="$(gh release view --repo "$REPO" --json tagName -q .tagName)"
if [[ "$LATEST_TAG" != "$TAG" ]]; then
  echo "❌ GitHub now calls '$LATEST_TAG' the latest release, not $TAG."
  echo "   The Mac download button is BROKEN. Repair with:"
  echo "     gh release edit $TAG --latest"
  exit 1
fi
REDIRECT="$(curl -sI -o /dev/null -w '%{redirect_url}' \
  "https://github.com/$REPO/releases/latest/download/JP-Patches.dmg")"
case "$REDIRECT" in
  *"/download/$TAG/JP-Patches.dmg") echo "✓ Mac button → $TAG" ;;
  *) echo "❌ Mac button resolves to: $REDIRECT"; exit 1 ;;
esac

echo ""
echo "═══ Windows published for $TAG ═══"
echo "  $TAG            — both platforms, both feeds"
echo "  $PREVIEW_TAG    — prerelease, site PC button"
