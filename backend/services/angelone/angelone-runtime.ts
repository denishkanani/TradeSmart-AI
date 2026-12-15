type CleanupHandler = () => void;

const cleanupHandlers = new Set<CleanupHandler>();

export function registerAngelOneCleanup(handler: CleanupHandler): void {
  cleanupHandlers.add(handler);
}

export function shutdownAngelOneRuntime(): void {
  for (const cleanup of cleanupHandlers) {
    try {
      cleanup();
    } catch {
      // Continue cleaning other runtime resources.
    }
  }

  cleanupHandlers.clear();
}
