# React Native iOS yerel modülü (CocoaPods; autolinking bu dosyayı paket kökünde bulur). Feralin Swift çekirdeği CocoaPods'ta ayrıca
# yayımlanmadığından kaynakları pakete kopyalanır (ios/Feralin, scripts/prepack.mjs; sdks/capacitor ile aynı kalıp) ve köprüyle aynı
# modülde derlenir. En düşük iOS sürümü Swift çekirdeğiyle aynıdır (sdks/swift/Package.swift); React Native'in kendi alt sınırı daha
# yüksekse uygulama hedefi onu belirler.
require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

Pod::Spec.new do |s|
  s.name = 'feralin-react-native'
  s.version = package['version']
  s.summary = package['description']
  s.license = package['license']
  s.homepage = 'https://feralin.com'
  s.author = 'Feralin'
  s.source = { :git => 'https://github.com/feralincom/sdk.git', :tag => "sdks/react-native/v#{s.version}" }
  s.source_files = 'ios/**/*.{h,m,swift}'
  s.resource_bundles = { 'FeralinReactNativePrivacy' => ['ios/Feralin/Resources/PrivacyInfo.xcprivacy'] }
  s.ios.deployment_target = '14.0'
  s.swift_version = '5.9'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }

  # React Native 0.71+ bağımlılıkları (eski ve Yeni Mimari) bu yardımcıyla ekler; yoksa yalnız React-Core.
  if respond_to?(:install_modules_dependencies, true)
    install_modules_dependencies(s)
  else
    s.dependency 'React-Core'
  end
end
