(function initializeExporterNamespace(globalScope) {
  const existing = globalScope.ChatArchive || {};
  globalScope.ChatArchive = {
    ...existing,
    version: globalScope.chrome?.runtime?.getManifest?.().version || "2.1.0"
  };
})(window);
