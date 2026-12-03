#!/usr/bin/env bash
# React Native iOS köprüsünün React'ten bağımsız çekirdeğini (ios/Bridge/FeralinReactBridge.swift) Feralin Swift çekirdeğiyle derler ve
# test/ios/BridgeTests.swift testlerini koşar. React, UIKit ve Xcode gerekmez; Linux'ta (WSL, Swift 6.x) ya da macOS'ta çalışır.
# ios/Module (FeralinReactNative.swift, FeralinReactNative.m) React başlıkları ister: burada DERLENMEZ, Mac'te Xcode ile derlenir.
# Kullanım: bash sdks/react-native/scripts/check-ios-bridge.sh   (SWIFT_BIN verilirse PATH'in önüne eklenir)
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
sdks="$(cd "$here/.." && pwd)"
if [ -n "${SWIFT_BIN:-}" ]; then export PATH="$SWIFT_BIN:$PATH"; fi
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/Sources/FeralinReactBridgeCheck" "$work/Tests/FeralinReactBridgeCheckTests"
cp -r "$sdks/swift/Sources/Feralin" "$work/Sources/Feralin"
cp "$here/ios/Bridge/FeralinReactBridge.swift" "$work/Sources/FeralinReactBridgeCheck/"
cp "$here/test/ios/BridgeTests.swift" "$work/Tests/FeralinReactBridgeCheckTests/"
cat > "$work/Package.swift" <<'PKG'
// swift-tools-version:5.9
import PackageDescription
let package = Package(
    name: "FeralinReactBridgeCheck",
    platforms: [.iOS(.v14), .macOS(.v11)],
    targets: [
        .target(name: "Feralin", resources: [.copy("Resources/PrivacyInfo.xcprivacy")]),
        .target(name: "FeralinReactBridgeCheck", dependencies: ["Feralin"]),
        .testTarget(name: "FeralinReactBridgeCheckTests", dependencies: ["FeralinReactBridgeCheck", "Feralin"]),
    ]
)
PKG
cd "$work"
swift build
swift test
