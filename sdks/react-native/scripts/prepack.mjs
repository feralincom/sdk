// npm pack öncesi: JS derlenir, iOS çekirdeği (sdks/swift/Sources/Feralin) ios/Feralin altına kopyalanır ve Android çekirdeği paket
// içindeki yerel Maven deposuna konur. Maven Central ve CocoaPods yayını olmadığından temiz kurulum çekirdekleri buradan alır.
// Hiçbir uzak registry'ye yükleme yapılmaz. Kullanım: node scripts/prepack.mjs [--ios-only]
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { cpSync, existsSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const android = join(root, "../android");
const repo = join(root, "android/maven-repo");
const iosOnly = process.argv.includes("--ios-only");

function fail(message) {
  console.error(`HATA: ${message}`);
  process.exit(1);
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.status !== 0) {
    console.error(`HATA: ${command} ${args.join(" ")}`);
    process.exit(result.status ?? 1);
  }
}

// Swift çekirdeği köprüyle aynı pod modülünde derlenir (feralin-react-native.podspec); kopya depoda tutulmaz.
function vendorSwift() {
  const source = join(root, "../swift/Sources/Feralin");
  const target = join(root, "ios/Feralin");
  if (!existsSync(source)) {
    // Sitedeki kaynak arşivinde depo yoktur; çekirdek arşive ios/Feralin olarak hazır konur (apps/marketing/scripts/sdk-packages.mjs).
    if (existsSync(join(target, "FeralinClient.swift")) && existsSync(join(target, "Resources/PrivacyInfo.xcprivacy"))) {
      console.log(`iOS çekirdeği pakette hazır: ${target}`);
      return;
    }
    fail(`Swift çekirdeği bulunamadı: ${source}`);
  }
  rmSync(target, { recursive: true, force: true });
  cpSync(source, target, { recursive: true });
  if (!existsSync(join(target, "Resources/PrivacyInfo.xcprivacy"))) fail("PrivacyInfo.xcprivacy kopyalanmadı");
  const files = readdirSync(target).filter((name) => name.endsWith(".swift"));
  if (!files.includes("FeralinClient.swift")) fail("FeralinClient.swift kopyalanmadı");
  console.log(`iOS çekirdeği kopyalandı: ${files.length} Swift dosyası → ${target}`);
}

// Paket pnpm çalışma alanı dışındadır (react-native eş bağımlılığı kilit dosyasını büyütmesin); tsc depo kökünden gelir.
const tsc = createRequire(join(root, "../../package.json")).resolve("typescript/bin/tsc");
run(process.execPath, [tsc, "-p", "tsconfig.json"], root);
vendorSwift();
if (!iosOnly) {
  rmSync(repo, { recursive: true, force: true });
  const gradlew = process.platform === "win32" ? "cmd.exe" : "./gradlew";
  // cmd.exe geçerli dizini aramayabilir (NoDefaultCurrentDirectoryInExePath); tam yol verilir.
  const prefix = process.platform === "win32" ? ["/d", "/c", join(android, "gradlew.bat")] : [];
  run(gradlew, [...prefix, ":feralin:publishReleasePublicationToLocalVendorRepository", `-PferalinVendorRepo=${repo}`, "--console=plain", "-q"], android);
  console.log(`çekirdek yerel depoda: ${repo}`);
}
