/**
 * Keeps the Android build within the memory of Expo's free build servers:
 * - compile native code for 64-bit ARM only (every current Android phone);
 * - fewer parallel Gradle workers and a fixed heap, so the daemon is not killed.
 */
const { withGradleProperties } = require('expo/config-plugins');

const SETTINGS = {
  reactNativeArchitectures: 'arm64-v8a',
  'org.gradle.jvmargs': '-Xmx3584m -XX:MaxMetaspaceSize=768m -XX:+HeapDumpOnOutOfMemoryError -Dfile.encoding=UTF-8',
  'org.gradle.workers.max': '2',
  'org.gradle.parallel': 'false',
};

module.exports = function withLeanAndroidBuild(config) {
  return withGradleProperties(config, (cfg) => {
    for (const [key, value] of Object.entries(SETTINGS)) {
      const existing = cfg.modResults.find((p) => p.type === 'property' && p.key === key);
      if (existing) existing.value = value;
      else cfg.modResults.push({ type: 'property', key, value });
    }
    return cfg;
  });
};
