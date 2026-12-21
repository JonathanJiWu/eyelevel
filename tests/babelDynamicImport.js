// Jest runs CommonJS without --experimental-vm-modules, where a native import()
// throws. Turn `import(x)` into a deferred require so lazily loaded modules
// (the word filter's obscenity) work in tests.
module.exports = function dynamicImportToRequire({ types: t }) {
  return {
    visitor: {
      CallExpression(path) {
        if (!t.isImport(path.node.callee)) return;
        const load = t.arrowFunctionExpression([], t.callExpression(t.identifier("require"), path.node.arguments));
        path.replaceWith(
          t.callExpression(t.memberExpression(t.callExpression(t.memberExpression(t.identifier("Promise"), t.identifier("resolve")), []), t.identifier("then")), [load]),
        );
      },
    },
  };
}
