#!/usr/bin/env bash
set -euo pipefail

# Linux x64 install & uninstall verification for .deb and .AppImage packages.
# Usage: ./scripts/test-install-linux.sh <bundle_dir>

BUNDLE_DIR="${1:-target/release/bundle}"

echo "[linux-pkg-test] Inspecting bundle directory: ${BUNDLE_DIR}"

DEB_FILE="$(find "${BUNDLE_DIR}" -type f -name '*.deb' | head -n 1 || true)"
if [[ -n "${DEB_FILE}" ]]; then
  echo "[linux-pkg-test] Found .deb: ${DEB_FILE}"
  dpkg-deb --info "${DEB_FILE}"
  dpkg-deb --contents "${DEB_FILE}" | head -n 30

  echo "[linux-pkg-test] Installing .deb package..."
  sudo dpkg -i "${DEB_FILE}" || sudo apt-get install -f -y

  if ! command -v return >/dev/null 2>&1 && [[ ! -x /usr/bin/return ]]; then
    echo "[linux-pkg-test] ERROR: installed binary /usr/bin/return not found" >&2
    exit 1
  fi
  echo "[linux-pkg-test] Verified installed binary exists."

  PKG_NAME="$(dpkg-deb -f "${DEB_FILE}" Package)"
  echo "[linux-pkg-test] Uninstalling ${PKG_NAME}..."
  sudo dpkg -r "${PKG_NAME}"

  if [[ -x /usr/bin/return ]]; then
    echo "[linux-pkg-test] ERROR: /usr/bin/return still present after uninstall" >&2
    exit 1
  fi
  echo "[linux-pkg-test] .deb install + uninstall test PASSED."
else
  echo "[linux-pkg-test] WARNING: No .deb artifact found under ${BUNDLE_DIR}."
fi

APPIMAGE_FILE="$(find "${BUNDLE_DIR}" -type f -name '*.AppImage' | head -n 1 || true)"
if [[ -n "${APPIMAGE_FILE}" ]]; then
  echo "[linux-pkg-test] Found AppImage: ${APPIMAGE_FILE}"
  chmod +x "${APPIMAGE_FILE}"

  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "${TMP_DIR}"' EXIT
  (
    cd "${TMP_DIR}"
    "${APPIMAGE_FILE}" --appimage-extract >/dev/null
    test -x squashfs-root/AppRun
    test -f squashfs-root/usr/bin/return || test -x squashfs-root/usr/bin/return-ui
  )
  echo "[linux-pkg-test] AppImage extraction + executable verification PASSED."
else
  echo "[linux-pkg-test] WARNING: No .AppImage artifact found under ${BUNDLE_DIR}."
fi
