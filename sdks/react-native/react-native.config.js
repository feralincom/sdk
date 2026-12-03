// Autolinking: Android köprüsü aşağıdaki paketle, iOS köprüsü paket kökündeki feralin-react-native.podspec ile bağlanır.
module.exports = {
  dependency: {
    platforms: {
      ios: {},
      android: {
        sourceDir: "./android",
        packageImportPath: "import com.feralin.reactnative.FeralinReactPackage;",
        packageInstance: "new FeralinReactPackage()",
      },
    },
  },
};
