(() => {
  const save = () => {
    const state = window.__dshFollowingCleanup;
    if (!state) return;
    try {
      localStorage.setItem(
        '__dshFollowingCleanupSaved',
        JSON.stringify({
          processed: state.processed,
          success: state.success,
          errors: state.errors,
          remaining: state.remaining,
          stopReason: state.stopReason,
          updatedAt: Date.now()
        })
      );
    } catch (e) {}
  };

  if (window.__dshPersistTimer) clearInterval(window.__dshPersistTimer);
  window.__dshPersistTimer = setInterval(save, 500);
  save();
  return 'persister-on';
})()
