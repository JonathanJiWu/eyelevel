/**
 * Packages the app loads with import() (the word filter's obscenity) must
 * reach the website and the Android app as the same file the unit tests run.
 * Jest turns import() into require() (tests/babelDynamicImport.js), so the
 * tests load a package's "require" build, while Metro resolves import() with
 * the "import" condition. For obscenity that was an ES module wrapper that
 * throws in the bundle, so on the website the filter never loaded and no new
 * account finished setting up (see metro.config.js).
 */
import fs from "fs";
import path from "path";
import { resolve, type CustomResolver, type ResolutionContext } from "@expo/metro/metro-resolver";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const metroConfig = require("../../metro.config.js") as {
  resolver: Pick<ResolutionContext, "sourceExts" | "unstable_conditionNames" | "unstable_conditionsByPlatform" | "unstable_enablePackageExports"> & {
    assetExts: string[];
    resolverMainFields: string[];
    resolveRequest?: CustomResolver | null;
  };
};

const ROOT = path.join(__dirname, "../..");

/** Package names passed to import() in the app's code (relative paths are the app's own files). */
function lazyPackages(dir = ROOT, found = new Set<string>()): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && (dir !== ROOT || ["app", "src"].includes(entry.name))) lazyPackages(full, found);
    else if (dir !== ROOT && /\.tsx?$/.test(entry.name)) {
      for (const [, name] of fs.readFileSync(full, "utf8").matchAll(/\bimport\(\s*["']([^."'][^"']*)["']\s*\)/g)) found.add(name);
    }
  }
  return [...found].sort();
}

const readJson = (file: string) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

const lookup: ResolutionContext["fileSystemLookup"] = (file) => {
  try {
    return { exists: true, type: fs.statSync(file).isDirectory() ? "d" : "f", realPath: fs.realpathSync(file) };
  } catch {
    return { exists: false };
  }
};

/** What Metro gives a resolver for an import() in src/lib/moderation.ts, with this project's settings. */
function importContext(platform: string): ResolutionContext {
  const { resolver } = metroConfig;
  return {
    allowHaste: false,
    assetExts: new Set(resolver.assetExts),
    customResolverOptions: {},
    disableHierarchicalLookup: false,
    doesFileExist: (file) => {
      const found = lookup(file);
      return found.exists && found.type === "f";
    },
    extraNodeModules: null,
    dev: false,
    getPackage: readJson,
    getPackageForModule: (modulePath) => {
      for (let dir = modulePath; dir !== path.dirname(dir); dir = path.dirname(dir)) {
        const packageJson = readJson(path.join(dir, "package.json"));
        if (packageJson) return { packageJson, rootPath: dir, packageRelativePath: path.relative(dir, modulePath) };
        if (path.basename(path.dirname(dir)) === "node_modules") return null;
      }
      return null;
    },
    isESMImport: true,
    fileSystemLookup: lookup,
    mainFields: resolver.resolverMainFields,
    originModulePath: path.join(ROOT, "src/lib/moderation.ts"),
    nodeModulesPaths: [],
    preferNativePlatform: platform !== "web",
    resolveAsset: () => null,
    redirectModulePath: (modulePath) => modulePath,
    resolveHasteModule: () => null,
    resolveHastePackage: () => null,
    resolveRequest: metroConfig.resolver.resolveRequest,
    sourceExts: resolver.sourceExts,
    unstable_conditionNames: resolver.unstable_conditionNames,
    unstable_conditionsByPlatform: resolver.unstable_conditionsByPlatform,
    unstable_enablePackageExports: resolver.unstable_enablePackageExports,
    unstable_incrementalResolution: false,
    unstable_logWarning: () => undefined,
  };
}

describe("packages loaded with import()", () => {
  it("are found in the app's code", () => {
    expect(lazyPackages()).toContain("obscenity");
  });

  it.each(["web", "android"])("reach the %s bundle as the file the unit tests run", (platform) => {
    for (const name of lazyPackages()) {
      expect({ name, ...resolve(importContext(platform), name, platform) }).toEqual({ name, type: "sourceFile", filePath: require.resolve(name) });
    }
  });

  it("still need metro.config.js's override: without it the website gets obscenity's ES module wrapper", () => {
    // If this fails, obscenity's package changed (the override may be unneeded), or
    // Metro's did and importContext no longer reaches its package "exports" handling.
    const metroDefault = resolve({ ...importContext("web"), resolveRequest: null }, "obscenity", "web");
    expect(metroDefault).toEqual({ type: "sourceFile", filePath: path.join(ROOT, "node_modules/obscenity/dist/index.mjs") });
  });
});
