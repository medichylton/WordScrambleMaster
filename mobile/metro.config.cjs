const { getDefaultConfig } = require("expo/metro-config");

/** @type {import("expo/metro-config").MetroConfig} */
const config = getDefaultConfig(__dirname);

// Node's type stripper resolves the .ts extension. Metro does not, so drop it here.
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName.endsWith(".ts") && !moduleName.endsWith(".d.ts")) {
    moduleName = moduleName.slice(0, -3);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
