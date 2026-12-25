(() => {
  const state = window.__dshFollowingCleanup;
  let saved = null;
  try {
    const raw = localStorage.getItem('__dshFollowingCleanupSaved');
    saved = raw ? JSON.parse(raw) : null;
  } catch (e) {}

  const text = document.body.innerText || '';
  const headerMatch = text.match(/Вы отслеживаете\s+([\d\s]+)\s+человек/);
  const warning =
    /captcha|verify you are human|security check|unusual activity|suspicious activity|temporarily restricted|account has been restricted|подозрительн(?:ая|ой) активност|необычн(?:ая|ой) активност|проверка безопасности|подтвердите, что вы человек|ваш аккаунт (?:был )?ограничен|аккаунт временно ограничен|слишком много (?:запросов|действий)/i.test(
      text
    ) ||
    /\/checkpoint|\/authwall|\/uas\/|\/captcha|\/challenge/i.test(
      location.pathname + location.search
    );

  return JSON.stringify({
    url: location.href,
    title: document.title,
    ready: document.readyState,
    hasMain: !!(document.querySelector('main#workspace') || document.querySelector('main')),
    header: headerMatch
      ? parseInt(headerMatch[1].replace(/\s+/g, ''), 10)
      : null,
    followingButtons: [...document.querySelectorAll('button')].filter(
      button => (button.innerText || '').trim() === 'Отслеживаете'
    ).length,
    followButtons: [...document.querySelectorAll('button')].filter(
      button => (button.innerText || '').trim() === 'Отслеживать'
    ).length,
    warning,
    state: state
      ? {
          running: state.running,
          stopReason: state.stopReason,
          processed: state.processed,
          success: state.success,
          errors: state.errors,
          remaining: state.remaining,
          last: state.last,
          lastError: state.lastError
        }
      : null,
    saved,
    persister: !!window.__dshPersistTimer
  });
})()
