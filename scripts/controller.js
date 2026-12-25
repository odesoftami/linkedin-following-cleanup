(() => {
  const KEY = '__dshFollowingCleanup';
  if (window[KEY] && window[KEY].running) {
    return JSON.stringify({ alreadyRunning: true });
  }

  const cfg = window.__dshConfig || {};
  const configuredMin = Number(cfg.minDelayMs);
  const configuredMax = Number(cfg.maxDelayMs);
  const MIN_DELAY_MS = Number.isFinite(configuredMin) ? configuredMin : 1000;
  const MAX_DELAY_MS = Math.max(
    MIN_DELAY_MS,
    Number.isFinite(configuredMax) ? configuredMax : 4000
  );

  const norm = s => (s || '').replace(/\s+/g, ' ').trim();
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const delay = () =>
    MIN_DELAY_MS + Math.floor(Math.random() * (MAX_DELAY_MS - MIN_DELAY_MS + 1));

  const prior = window.__dshPrior || {};
  const state = (window[KEY] = {
    running: true,
    stop: false,
    stopReason: null,
    processed: prior.processed || 0,
    success: prior.success || 0,
    errors: prior.errors || 0,
    startedAt: Date.now(),
    last: null,
    lastError: null,
    remaining: null,
    log: []
  });

  const log = entry => {
    entry.t = Date.now();
    state.log.push(entry);
    if (state.log.length > 200) state.log.shift();
  };

  const onFollowingPage = () =>
    location.pathname.includes('/mynetwork/network-manager/people-follow/following');

  const headerText = () => {
    const match = (document.body.innerText || '').match(
      /Вы отслеживаете\s+([\d\s]+)\s+человек/
    );
    return match
      ? {
          count: parseInt(match[1].replace(/\s+/g, ''), 10),
          text: norm(match[0])
        }
      : null;
  };

  const warning = () => {
    if (
      /\/checkpoint|\/authwall|\/uas\/|\/captcha|\/challenge/i.test(
        location.pathname + location.search
      )
    ) {
      return 'URL_CHECKPOINT';
    }

    const text = document.body.innerText || '';
    const patterns = [
      /captcha/i,
      /verify you are human/i,
      /security check/i,
      /unusual activity/i,
      /suspicious activity/i,
      /temporarily restricted/i,
      /account has been restricted/i,
      /подозрительн(?:ая|ой) активност/i,
      /необычн(?:ая|ой) активност/i,
      /проверка безопасности/i,
      /подтвердите, что вы человек/i,
      /ваш аккаунт (?:был )?ограничен/i,
      /аккаунт временно ограничен/i,
      /слишком много (?:запросов|действий)/i
    ];

    for (const pattern of patterns) {
      if (pattern.test(text)) return 'WARNING_TEXT:' + pattern.source;
    }
    return null;
  };

  const visible = element => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      style.visibility !== 'hidden' &&
      style.display !== 'none'
    );
  };

  const findFollowingButton = () =>
    [...document.querySelectorAll('button')].find(
      button =>
        norm(button.innerText) === 'Отслеживаете' &&
        /перестать отслеживать/i.test(button.getAttribute('aria-label') || '') &&
        !button.disabled
    );

  const findConfirmButton = () =>
    [...document.querySelectorAll('button')].find(
      button =>
        /^Перестать отслеживать$/i.test(norm(button.innerText)) &&
        !button.disabled &&
        visible(button)
    );

  const nameOf = button => {
    const aria = button.getAttribute('aria-label') || '';
    const match = aria.match(/участника (.+?)\.?$/i);
    return match ? match[1] : aria;
  };

  const stillFollowingByName = name =>
    [...document.querySelectorAll('button')].some(
      button =>
        (button.getAttribute('aria-label') || '').includes(name) &&
        norm(button.innerText) === 'Отслеживаете'
    );

  const scrollDown = async () => {
    const main =
      document.querySelector('main#workspace') || document.querySelector('main');
    if (!main) return false;
    const before = main.scrollTop;
    main.scrollTop = main.scrollHeight;
    main.dispatchEvent(new Event('scroll', { bubbles: true }));
    window.scrollTo(0, document.documentElement.scrollHeight);
    await sleep(50);
    return main.scrollTop !== before;
  };

  const waitForOutcome = async name => {
    const started = Date.now();
    while (Date.now() - started < 12000) {
      if (state.stop) return { reason: 'STOPPED' };
      if (!onFollowingPage()) return { reason: 'WRONG_PAGE' };
      const warningReason = warning();
      if (warningReason) return { reason: warningReason };

      const confirm = findConfirmButton();
      if (confirm) {
        confirm.click();
        await sleep(delay());
        return { confirmClicked: true };
      }
      if (!stillFollowingByName(name)) return { success: true };
      await sleep(250);
    }
    return { timeout: true };
  };

  const run = async () => {
    try {
      if (!onFollowingPage()) {
        state.stopReason = 'WRONG_PAGE';
        state.stop = true;
        return;
      }

      while (!state.stop) {
        if (!onFollowingPage()) {
          state.stopReason = 'WRONG_PAGE';
          state.stop = true;
          break;
        }

        const warningReason = warning();
        if (warningReason) {
          state.stopReason = warningReason;
          state.stop = true;
          break;
        }

        const header = headerText();
        state.remaining = header ? header.count : null;
        if (header && header.count === 0) {
          state.stopReason = 'DONE';
          state.stop = true;
          break;
        }

        let button = findFollowingButton();
        if (!button) {
          await scrollDown();
          await sleep(delay());
          button = findFollowingButton();

          if (!button) {
            let found = false;
            for (let attempt = 0; attempt < 8; attempt++) {
              await sleep(delay());
              button = findFollowingButton();
              if (button) {
                found = true;
                break;
              }
              await scrollDown();
              await sleep(delay());
              button = findFollowingButton();
              if (button) {
                found = true;
                break;
              }
            }
            if (!found) {
              state.stopReason = 'NO_MORE_BUTTONS';
              state.stop = true;
              break;
            }
          }
        }

        const name = nameOf(button);
        const aria = button.getAttribute('aria-label');
        try {
          button.scrollIntoView({ block: 'center', inline: 'nearest' });
        } catch (e) {}
        const beforeCount = headerText() ? headerText().count : null;
        button.click();
        state.processed++;
        log({ name, action: 'clicked', beforeCount });
        await sleep(delay());

        let outcome = await waitForOutcome(name);

        if (outcome.reason === 'STOPPED') {
          state.stop = true;
          state.stopReason = 'STOPPED_BY_USER';
          log({ name, action: 'stopped' });
          break;
        }
        if (outcome.reason) {
          state.stopReason = outcome.reason;
          state.stop = true;
          state.errors++;
          log({ name, action: 'error', reason: outcome.reason });
          break;
        }
        if (outcome.confirmClicked) {
          outcome = await waitForOutcome(name);
          if (outcome.reason === 'STOPPED') {
            state.stop = true;
            state.stopReason = 'STOPPED_BY_USER';
            log({ name, action: 'stopped' });
            break;
          }
          if (outcome.reason) {
            state.stopReason = outcome.reason;
            state.stop = true;
            state.errors++;
            log({ name, action: 'error', reason: outcome.reason });
            break;
          }
        }

        if (outcome.success) {
          const afterCount = headerText() ? headerText().count : null;
          state.success++;
          state.last = { name, at: Date.now(), beforeCount, afterCount };
          log({ name, action: 'success', beforeCount, afterCount });
        } else {
          state.errors++;
          state.stopReason = 'VERIFY_TIMEOUT';
          state.stop = true;
          state.lastError = { name, aria, outcome };
          log({ name, action: 'error', reason: state.stopReason, aria, outcome });
          break;
        }
      }
    } catch (error) {
      state.stop = true;
      state.stopReason = 'JS_ERROR';
      state.lastError = String((error && error.stack) || error);
      log({ action: 'error', reason: 'JS_ERROR', error: state.lastError });
    } finally {
      state.running = false;
      state.finishedAt = Date.now();
      log({
        action: 'finished',
        stopReason: state.stopReason,
        processed: state.processed,
        success: state.success,
        errors: state.errors,
        remaining: state.remaining
      });
    }
  };

  run();
  return JSON.stringify({
    started: true,
    remaining: headerText() ? headerText().count : null
  });
})()
