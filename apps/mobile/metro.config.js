// npm-workspaces monorepo: Metro also watches and resolves from the workspace root.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];
// Hierarchical lookup stays enabled: npm nests a dependency when the hoisted
// version does not satisfy it (react-native-reanimated needs semver 7, semver 6
// is hoisted), and disabling the lookup hides those nested copies.

module.exports = config;
