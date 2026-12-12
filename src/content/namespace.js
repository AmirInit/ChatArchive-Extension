(function initializeExporterNamespace(globalScope) {
  const existing = globalScope.ChatArchive || {};
  globalScope.ChatArchive = {
    ...existing,
    version: globalScope.chrome?.runtime?.getManifest?.().version || "2.4.0"
  };
})(window);
