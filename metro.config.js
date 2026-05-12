const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');

/**
 * Metro configuration sans Babel
 * Utilise Hermes pour la transpilation
 */
const config = {
  transformer: {
    getTransformOptions: async () => ({
      transform: {
        experimentalImportSupport: false,
        inlineRequires: true,
      },
    }),
    babelTransformerPath: null, // Désactive Babel
  },
  resolver: {
    sourceExts: ['js', 'jsx', 'ts', 'tsx', 'json'],
    platforms: ['ios', 'android', 'native', 'web'],
  },
  serializer: {
    getModulesRunBeforeMainModule: () => [],
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
