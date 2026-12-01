(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PF2EDyingAndRecovery = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function clampInt(val, min, max) {
    const n = Math.floor(Number(val) || 0);
    return Math.max(min, Math.min(max, n));
  }

  /**
   * Максимальное значение Dying до смерти: 4 - Doomed (минимум 1).
   */
  function getMaxDying(doomedValue = 0) {
    const doomed = clampInt(doomedValue, 0, 3);
    return Math.max(1, 4 - doomed);
  }

  /**
   * КС проверки восстановления (Recovery Check) по PF2e Remastered: 10 + текущее значение Dying.
   */
  function getRecoveryCheckDC(dyingValue = 1) {
    return 10 + clampInt(dyingValue, 1, 4);
  }

  /**
   * Вычисляет результат проверки восстановления (1d20 без модификаторов против DC = 10 + dying).
   */
  function resolveRecoveryCheck({
    d20,
    dyingValue = 1,
    woundedValue = 0,
    doomedValue = 0
  }) {
    const roll = clampInt(d20, 1, 20);
    const currentDying = clampInt(dyingValue, 1, 4);
    const currentWounded = clampInt(woundedValue, 0, 3);
    const currentDoomed = clampInt(doomedValue, 0, 3);
    const maxDying = getMaxDying(currentDoomed);
    const dc = getRecoveryCheckDC(currentDying);

    let degree = 1; // 0: critFailure, 1: failure, 2: success, 3: critSuccess
    if (roll >= dc + 10) degree = 3;
    else if (roll >= dc) degree = 2;
    else if (roll <= dc - 10) degree = 0;
    else degree = 1;

    if (roll === 20) degree = Math.min(3, degree + 1);
    if (roll === 1) degree = Math.max(0, degree - 1);

    const OUTCOME_KEYS = ["critFailure", "failure", "success", "critSuccess"];
    const DELTAS = [2, 1, -1, -2];
    const delta = DELTAS[degree];
    const newDying = Math.max(0, currentDying + delta);

    let stabilized = false;
    let dead = false;
    let newWounded = currentWounded;

    if (newDying === 0) {
      stabilized = true;
      newWounded = Math.min(3, currentWounded + 1);
    } else if (newDying >= maxDying) {
      dead = true;
    }

    return {
      d20: roll,
      dc,
      degree,
      outcomeKey: OUTCOME_KEYS[degree],
      delta,
      previousDying: currentDying,
      newDying,
      maxDying,
      previousWounded: currentWounded,
      newWounded,
      stabilized,
      dead
    };
  }

  /**
   * Вычисляет изменения Dying / Wounded / Unconscious / Dead при изменении HP актёра.
   */
  function evaluateHpTransition({
    prevHp,
    newHp,
    isCritical = false,
    currentDying = 0,
    currentWounded = 0,
    currentDoomed = 0
  }) {
    const before = Math.max(0, Math.floor(Number(prevHp) || 0));
    const after = Math.max(0, Math.floor(Number(newHp) || 0));
    const dying = clampInt(currentDying, 0, 4);
    const wounded = clampInt(currentWounded, 0, 3);
    const doomed = clampInt(currentDoomed, 0, 3);
    const maxDying = getMaxDying(doomed);
    const crit = Boolean(isCritical);

    // 1. Персонаж упал с HP > 0 в 0 HP
    if (before > 0 && after === 0) {
      const gain = crit ? 2 : 1;
      const newDying = gain + wounded;
      const dead = newDying >= maxDying;
      return {
        changed: true,
        reason: "dropped-to-zero",
        newDying: dead ? maxDying : newDying,
        maxDying,
        newWounded: wounded,
        addUnconscious: !dead,
        removeUnconscious: false,
        dead
      };
    }

    // 2. Персонаж уже при 0 HP получает новый урон (dying > 0 и crit или повторный удар)
    if (before === 0 && after === 0 && dying > 0) {
      const gain = crit ? 2 : 1;
      const newDying = dying + gain;
      const dead = newDying >= maxDying;
      return {
        changed: true,
        reason: "damaged-while-dying",
        newDying: dead ? maxDying : newDying,
        maxDying,
        newWounded: wounded,
        addUnconscious: !dead,
        removeUnconscious: false,
        dead
      };
    }

    // 3. Персонаж при 0 HP получил лечение (after > 0)
    if (before === 0 && after > 0) {
      const hadDying = dying > 0;
      const newWounded = hadDying ? Math.min(3, wounded + 1) : wounded;
      return {
        changed: hadDying,
        reason: "healed-from-zero",
        newDying: 0,
        maxDying,
        newWounded,
        addUnconscious: false,
        removeUnconscious: true,
        dead: false
      };
    }

    return {
      changed: false,
      reason: "none",
      newDying: dying,
      maxDying,
      newWounded: wounded,
      addUnconscious: false,
      removeUnconscious: false,
      dead: dying >= maxDying && after === 0
    };
  }

  return {
    getMaxDying,
    getRecoveryCheckDC,
    resolveRecoveryCheck,
    evaluateHpTransition
  };
});
