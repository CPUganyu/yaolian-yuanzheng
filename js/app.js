/* ==========================================================================
   一粒药的远征 · 界面与交互（v3）
   游戏规则在 engine.js，内容在 data.js。本文件只负责渲染、存档与操作反馈。
   ========================================================================== */
(function () {
  'use strict';

  const PQ = window.PHARMA_QUEST;
  const ENGINE = window.PHARMA_ENGINE;
  if (!PQ || !ENGINE) {
    console.error('游戏模块未加载：请确认 js/data.js、js/engine.js 与 js/app.js 的加载顺序。');
    return;
  }

  const { GAME, STAGES, INTERLUDES, SIDE_QUESTS } = PQ;
  const STORAGE_KEY = 'yaolian-yuanzheng-v3';
  const OLD_STORAGE_KEYS = ['yaolian-yuanzheng-v1', 'yaolian-yuanzheng-v2'];
  const SOUND_KEY = 'yaolian-yuanzheng-sound-v1';
  const TOTAL_DECISIONS = ENGINE.TOTAL_DECISIONS;
  const REDUCED_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const GRADE_COLORS = { S: '#d8f36c', A: '#d8f36c', B: '#c7eadb', C: '#f0b94d', D: '#ef6b4e' };
  const STATUS_LABELS = { pass: '通关', retry: '待复训', disqualified: '失格', bankrupt: '破产' };
  const LABELS = {
    funds: '资金',
    months: '周期',
    evidence: '证据',
    talent: '科研',
    expectation: '期待',
    trust: '信任',
    risk: '风险',
    value: '患者价值'
  };

  const state = {
    screen: 'home',
    game: null,
    saved: null,
    modalOpen: false,
    lastFocus: null,
    modalConfirm: null,
    soundOn: true,
    locked: false,
    toastTimer: null
  };
  const dom = {};
  let finaleTimer = null;

  init();

  /* ======================================================================
     初始化与事件
     ====================================================================== */

  function init() {
    cacheDom();
    cleanupOldSave();
    loadSoundPreference();
    renderHomeStatic();
    state.saved = loadSaved();
    refreshHomeCtas();
    bindEvents();
    updateSoundButton();
    handleScroll();
    showScreen('home');
  }

  function cacheDom() {
    dom.siteHeader = document.getElementById('site-header');
    dom.soundToggle = document.getElementById('sound-toggle');
    dom.soundLabel = document.getElementById('sound-label');
    dom.headerProgress = document.getElementById('header-progress');
    dom.headerProgressLabel = document.getElementById('header-progress-label');
    dom.headerProgressName = document.getElementById('header-progress-name');
    dom.headerProgressBar = document.getElementById('header-progress-bar');
    dom.screenHome = document.getElementById('screen-home');
    dom.screenGame = document.getElementById('screen-game');
    dom.screenReport = document.getElementById('screen-report');
    dom.btnStartLabel = document.getElementById('btn-start-label');
    dom.btnNew = document.getElementById('btn-new');
    dom.heroRoute = document.getElementById('hero-route');
    dom.stageGrid = document.getElementById('stage-grid');
    dom.weightList = document.getElementById('weight-list');
    dom.stageList = document.getElementById('stage-list');
    dom.railCount = document.getElementById('rail-count');
    dom.hud = document.getElementById('hud');
    dom.stageHost = document.getElementById('game-stage');
    dom.reportRoot = document.getElementById('report-root');
    dom.modalBackdrop = document.getElementById('modal-backdrop');
    dom.modal = document.getElementById('modal');
    dom.modalContent = document.getElementById('modal-content');
    dom.modalClose = document.getElementById('modal-close');
    dom.confettiLayer = document.getElementById('confetti-layer');
    dom.toast = document.getElementById('toast');
  }

  function cleanupOldSave() {
    try {
      OLD_STORAGE_KEYS.forEach((key) => localStorage.removeItem(key));
    } catch (error) {
      /* 本地存储不可用时略过 */
    }
  }

  function bindEvents() {
    window.addEventListener('scroll', handleScroll, { passive: true });
    document.addEventListener('click', handleDocumentClick);
    document.addEventListener('keydown', handleKeydown);
    dom.modalBackdrop.addEventListener('click', (event) => {
      if (event.target === dom.modalBackdrop) closeModal();
    });
  }

  function handleScroll() {
    if (!dom.siteHeader) return;
    dom.siteHeader.classList.toggle('is-scrolled', window.scrollY > 8);
  }

  function handleDocumentClick(event) {
    const target = event.target;
    if (!(target instanceof Element)) return;

    if (dom.modalBackdrop && !dom.modalBackdrop.hidden) {
      if (target.closest('#modal-close') || target.closest('[data-close-modal]')) {
        closeModal();
        return;
      }
      const difficultyButton = target.closest('[data-difficulty]');
      if (difficultyButton) {
        event.preventDefault();
        const difficultyId = difficultyButton.dataset.difficulty;
        closeModal();
        startNewGame(difficultyId);
        return;
      }
      const confirmButton = target.closest('[data-confirm]');
      if (confirmButton) {
        const proceed = confirmButton.dataset.confirm === 'yes';
        const callback = state.modalConfirm;
        if (proceed && callback) callback();
        else closeModal();
        return;
      }
      return;
    }

    if (target.closest('#btn-start') || target.closest('.js-start')) {
      event.preventDefault();
      startOrResume();
      return;
    }
    if (target.closest('#btn-new')) {
      event.preventDefault();
      askRestart();
      return;
    }
    if (target.closest('#btn-rules') || target.closest('#help-open')) {
      event.preventDefault();
      openHelp();
      return;
    }
    if (target.closest('#sound-toggle')) {
      event.preventDefault();
      toggleSound();
      return;
    }
    if (target.closest('#brand-link')) {
      event.preventDefault();
      goHome();
      return;
    }

    const optionButton = target.closest('.option-card');
    if (optionButton) {
      event.preventDefault();
      chooseOption(optionButton.dataset.optionId);
      return;
    }
    if (target.closest('#btn-next')) {
      event.preventDefault();
      continueAfterResult();
      return;
    }

    const recapButton = target.closest('[data-stage-recap]');
    if (recapButton) {
      event.preventDefault();
      openStageRecap(Number(recapButton.dataset.stageRecap));
      return;
    }

    const reportAction = target.closest('[data-report-action]');
    if (reportAction) {
      event.preventDefault();
      const action = reportAction.dataset.reportAction;
      if (action === 'replay') openDifficultyModal();
      else if (action === 'print') {
        Sound.click();
        window.print();
      } else if (action === 'home') {
        goHome();
      }
    }
  }

  function handleKeydown(event) {
    if (state.modalOpen) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeModal();
        return;
      }
      if (event.key === 'Tab') trapModalFocus(event);
      return;
    }

    if (state.screen !== 'game' || !state.game) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    if (isEditable(event.target)) return;

    const phase = state.game.phase;
    if ((phase === 'decision' || phase === 'transition') && /^[1-9]$/.test(event.key)) {
      const options = Array.from(dom.stageHost.querySelectorAll('.option-card'));
      const optionButton = options[Number(event.key) - 1];
      if (optionButton) {
        event.preventDefault();
        chooseOption(optionButton.dataset.optionId);
      }
      return;
    }

    if ((phase === 'result' || phase === 'transition-result') && event.key === 'Enter') {
      const interactive = event.target instanceof Element
        ? event.target.closest('button, a, summary, input, select, textarea, [role="button"]')
        : null;
      if (!interactive) {
        event.preventDefault();
        continueAfterResult();
      }
    }
  }

  function trapModalFocus(event) {
    const focusable = Array.from(dom.modal.querySelectorAll(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter((el) => el.getClientRects().length > 0);
    if (!focusable.length) {
      event.preventDefault();
      dom.modal.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || !dom.modal.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !dom.modal.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  function isEditable(el) {
    return el instanceof Element && Boolean(el.closest('input, textarea, select, [contenteditable="true"]'));
  }

  /* ======================================================================
     首页
     ====================================================================== */

  function renderHomeStatic() {
    dom.heroRoute.innerHTML = STAGES.map((stage, index) => `
      <li class="mission-step${index === 0 ? ' is-start' : ''}">
        <span class="mission-num">${pad2(stage.no)}</span>
        <span class="mission-name">${stage.short}</span>
        ${index === 0 ? '<span class="mission-start">START</span>' : ''}
      </li>
    `).join('');

    const stageCards = STAGES.map((stage) => `
      <article class="stage-card">
        <div class="stage-card-top">
          <span class="stage-card-no">${pad2(stage.no)}</span>
          <span class="stage-card-icon">${icon(stage.icon)}</span>
        </div>
        <p class="stage-card-tag">${stage.cardTag}</p>
        <h3>${stage.title}</h3>
        <p class="stage-card-desc">${stage.card}</p>
        <p class="stage-card-q">${stage.keyQ}</p>
      </article>
    `).join('');

    const finalCard = `
      <article class="stage-card stage-card-final">
        <div class="stage-card-top">
          <span class="stage-card-no">FIN</span>
          <span class="stage-card-icon">${icon('spark')}</span>
        </div>
        <p class="stage-card-tag">结项评定</p>
        <h3>你的 MAH 成长报告</h3>
        <p class="stage-card-desc">八维评分、${GAME.endings.length} 种结局与 ${TOTAL_DECISIONS} 个决策点复盘，带走一份能继续讨论的答案。</p>
        <button class="btn btn-lime btn-sm js-start" type="button">
          开始闯关
          ${icon('arrow', 'btn-arrow')}
        </button>
      </article>
    `;

    dom.stageGrid.innerHTML = stageCards + finalCard;
    dom.weightList.innerHTML = GAME.scoreModel.map((dim) => `
      <li><span>${dim.label}</span><strong>${fmtWeight(dim.weight)}%</strong></li>
    `).join('');
  }

  function refreshHomeCtas() {
    state.saved = loadSaved();
    const hasSave = Boolean(state.saved);
    dom.btnStartLabel.textContent = hasSave ? '继续闯关' : '开始闯关';
    dom.btnNew.hidden = !hasSave;
  }

  function startOrResume() {
    Sound.click();
    if (state.saved) {
      state.game = state.saved;
      state.saved = null;
      showScreen('game');
      renderGame();
      focusLanding();
      showToast('已恢复上次进度');
      return;
    }
    openDifficultyModal();
  }

  function startNewGame(difficultyId = 'standard') {
    const difficulty = GAME.difficulties[difficultyId] || GAME.difficulties.standard;
    state.game = ENGINE.createGame(difficulty.id);
    state.locked = false;
    saveGame();
    showScreen('game');
    renderGame();
    focusStageHeading();
    Sound.choose();
    showToast(`${difficulty.name} · 第 1 关：靶点发现与验证`);
  }

  function askRestart() {
    openModal(`
      <p class="kicker">NEW PROJECT</p>
      <h2 id="modal-title">重新开始？</h2>
      <p>当前进度会被清空，CM-107 将从靶点发现重新出发。这个操作无法撤销。</p>
      <div class="modal-actions">
        <button class="btn btn-primary" type="button" data-confirm="yes">重新开始</button>
        <button class="btn btn-ghost" type="button" data-confirm="no">保留进度</button>
      </div>
    `, () => {
      closeModal();
      openDifficultyModal();
    });
  }

  function goHome() {
    closeModal();
    showScreen('home');
    refreshHomeCtas();
    handleScroll();
    Sound.click();
  }

  function showScreen(screen) {
    state.screen = screen;
    document.body.dataset.view = screen;
    [dom.screenHome, dom.screenGame, dom.screenReport].forEach((section) => {
      if (section) section.hidden = section.dataset.screen !== screen;
    });
    dom.headerProgress.hidden = screen !== 'game';
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }

  /* ======================================================================
     存档与设置
     ====================================================================== */

  function saveGame() {
    if (!state.game) return false;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.game));
      return true;
    } catch (error) {
      if (!state.storageWarned) {
        state.storageWarned = true;
        showToast('浏览器禁止本地存储，进度仅在当前页面保留');
      }
      return false;
    }
  }

  function loadSaved() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!ENGINE.isValidGame(parsed)) {
        localStorage.removeItem(STORAGE_KEY);
        return null;
      }
      return parsed;
    } catch (error) {
      return null;
    }
  }

  function clearSaved() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
      /* 本地存储不可用时无需处理 */
    }
    state.saved = null;
  }

  function loadSoundPreference() {
    try {
      state.soundOn = localStorage.getItem(SOUND_KEY) !== 'off';
    } catch (error) {
      state.soundOn = true;
    }
  }

  function updateSoundButton() {
    dom.soundToggle.setAttribute('aria-pressed', String(state.soundOn));
    dom.soundToggle.classList.toggle('is-off', !state.soundOn);
    dom.soundToggle.title = state.soundOn ? '关闭音效' : '开启音效';
    dom.soundToggle.setAttribute('aria-label', `切换音效，当前${state.soundOn ? '开启' : '关闭'}`);
    dom.soundLabel.textContent = state.soundOn ? '音效 开' : '音效 关';
  }

  function toggleSound() {
    state.soundOn = !state.soundOn;
    try {
      localStorage.setItem(SOUND_KEY, state.soundOn ? 'on' : 'off');
    } catch (error) {
      /* 本地存储不可用时仅本次会话生效 */
    }
    updateSoundButton();
    if (state.soundOn) {
      Sound.click();
      showToast('音效已开启');
    } else {
      showToast('音效已关闭');
    }
  }

  /* ======================================================================
     游戏主界面
     ====================================================================== */

  function renderGame() {
    if (!state.game) return;
    renderRail();
    renderHud();
    renderHeaderProgress();
    renderStageArea();
  }

  function currentStage() {
    return STAGES[state.game.stageIndex];
  }

  function currentDifficulty() {
    return GAME.difficulties[state.game.difficulty] || GAME.difficulties.standard;
  }

  function currentStep() {
    return currentStage().steps[state.game.stepIndex];
  }

  function isTransitionPhase(phase = state.game.phase) {
    return phase === 'transition' || phase === 'transition-result';
  }

  function renderHeaderProgress() {
    const game = state.game;
    const difficulty = currentDifficulty();
    const percent = Math.max(0, Math.min(100, (game.history.length / TOTAL_DECISIONS) * 100));
    dom.headerProgress.hidden = false;
    dom.headerProgressBar.style.width = `${percent}%`;
    if (isTransitionPhase()) {
      const view = ENGINE.getTransitionView(game);
      dom.headerProgressLabel.textContent = `${view && view.kind === 'sidequest' ? '隐藏支线' : '经营台'} · ${difficulty.shortName}`;
      dom.headerProgressName.textContent = view ? view.title : '';
    } else {
      const stage = currentStage();
      dom.headerProgressLabel.textContent = `第 ${stage.no} / ${STAGES.length} 关 · ${difficulty.shortName}`;
      dom.headerProgressName.textContent = stage.title;
    }
  }

  function renderRail() {
    const game = state.game;
    const inTransition = isTransitionPhase();
    const uiIndex = ENGINE.getUiStageIndex(game);
    const current = STAGES[uiIndex];
    dom.railCount.textContent = `${pad2(current.no)} / ${pad2(STAGES.length)}`;

    dom.stageList.innerHTML = STAGES.map((item, index) => {
      const isCurrent = index === uiIndex;
      const isDone = index < uiIndex;
      const hasHistory = game.history.some((entry) => entry.type === 'main' && entry.stageIndex === index);
      let statusText;
      if (isCurrent) statusText = inTransition ? '准备进入' : `决策 ${game.stepIndex + 1} / ${item.steps.length}`;
      else if (isDone) statusText = hasHistory ? '点击回顾' : '已完成';
      else statusText = `${item.steps.length} 次决策`;
      const dot = isDone ? icon('check') : pad2(item.no);
      const classes = ['rail-item', isDone ? 'is-done' : '', isCurrent ? 'is-current' : ''].filter(Boolean).join(' ');
      const badge = isCurrent ? `<span class="rail-badge">${inTransition ? '待进入' : '进行中'}</span>` : '';

      return `
        <li class="${classes}">
          <button type="button" data-stage-recap="${index}" ${hasHistory ? '' : 'disabled'} ${isCurrent ? 'aria-current="step"' : ''} aria-label="第 ${item.no} 关，${item.title}${hasHistory ? '，点击回顾' : ''}">
            <span class="rail-dot" aria-hidden="true">${dot}</span>
            <span class="rail-text">
              <strong>${item.short}</strong>
              <small>${statusText}</small>
            </span>
            ${badge}
          </button>
        </li>
      `;
    }).join('');
  }

  function renderHud() {
    const stats = state.game.stats;
    const talentInfo = ENGINE.getTalentInfo(state.game);
    const talentTitle = `科研实力：${stats.talent}。当前使后续研发周期${talentInfo.timePercent >= 0 ? '缩短' : '延长'} ${Math.abs(talentInfo.timePercent)}%，关键试验成功率${talentInfo.chancePoints >= 0 ? '提高' : '降低'} ${Math.abs(talentInfo.chancePoints)} 个百分点。`;
    dom.hud.innerHTML = `
      <div class="hud-item" title="项目可用资金，单位：亿元">
        <span class="hud-label">研发资金</span>
        <span class="hud-number"><strong>${fmtMoney(stats.funds)}</strong><em>亿元</em></span>
      </div>
      <div class="hud-item" title="项目启动至今的累计月份">
        <span class="hud-label">已用时间</span>
        <span class="hud-number"><strong>${Math.round(stats.months)}</strong><em>个月</em></span>
      </div>
      ${meterHtml('talent', '科研实力', stats.talent, talentTitle)}
      ${meterHtml('expectation', '公众期待', stats.expectation, '患者与公众对药物的关注与期待；影响隐藏支线与患者侧结局')}
      ${meterHtml('trust', '公众信任', stats.trust, '患者、医生与监管对项目的信任')}
      ${meterHtml('evidence', '证据强度', stats.evidence, '靶点、临床与申报证据的扎实程度')}
      ${meterHtml('risk', '风险敞口', stats.risk, '越低越好；过高会改变审评结果与最终评级')}
      ${meterHtml('value', '患者价值', stats.value, '可及性、可负担性与真实获益')}
    `;
  }

  function meterHtml(key, label, value, tip) {
    const safeValue = clamp(Math.round(value), 0, 100);
    const alertClass = key === 'risk' && safeValue >= 65 ? ' is-alert' : '';
    return `
      <div class="hud-item${alertClass}" data-metric="${key}" title="${tip}">
        <div class="hud-top">
          <span class="hud-label">${label}</span>
          <strong>${safeValue}</strong>
        </div>
        <div class="hud-meter" role="img" aria-label="${label} ${safeValue} / 100">
          <span style="width:${safeValue}%"></span>
        </div>
      </div>
    `;
  }

  function renderStageArea() {
    const game = state.game;
    const phase = game.phase;

    if (phase === 'decision') {
      const stage = currentStage();
      dom.stageHost.innerHTML = `${stageHeadHtml(stage)}${conditionsBanner(game.stageIndex)}${decisionHtml(stage, currentStep())}`;
      return;
    }

    if (phase === 'result' && game.lastResult) {
      const stage = currentStage();
      dom.stageHost.innerHTML = `${stageHeadHtml(stage)}${conditionsBanner(game.stageIndex)}${resultHtml(game.lastResult, { kind: 'main' })}`;
      return;
    }

    if (isTransitionPhase(phase)) {
      const view = ENGINE.getTransitionView(game);
      if (!view) return;
      if (phase === 'transition') {
        dom.stageHost.innerHTML = `${transitionHeadHtml(view)}${transitionChoiceHtml(view)}`;
      } else if (game.transition.result) {
        dom.stageHost.innerHTML = `${transitionHeadHtml(view)}${resultHtml(game.transition.result, { kind: 'transition', view })}`;
      }
    }
  }

  function stageHeadHtml(stage) {
    return `
      <header class="stage-head">
        <div class="stage-index" aria-hidden="true">
          <span>STAGE</span>
          <strong>${pad2(stage.no)}</strong>
          <span>/ ${pad2(STAGES.length)}</span>
        </div>
        <div class="stage-title-wrap">
          <p class="kicker"><span class="kicker-line" aria-hidden="true"></span>${stage.short}</p>
          <h2 id="stage-heading" tabindex="-1">${stage.title}</h2>
          <p class="stage-sub">${stage.subtitle}</p>
        </div>
        <div class="stage-icon" aria-hidden="true">${icon(stage.icon)}</div>
      </header>
    `;
  }

  function conditionsBanner(stageIndex) {
    const conditions = state.game.flags.conditions || [];
    if (stageIndex < 5 || !conditions.length) return '';
    return `
      <div class="condition-banner" role="note">
        ${icon('shield')}
        <div>
          <strong>审批附带的上市后承诺</strong>
          <p>${conditions.join(' ')}</p>
        </div>
      </div>
    `;
  }

  function transitionHeadHtml(view) {
    const isSide = view.kind === 'sidequest';
    return `
      <header class="stage-head interlude-head${isSide ? ' is-sidequest' : ''}">
        <div class="stage-index" aria-hidden="true">
          <span>${isSide ? 'SIDE' : 'OPS'}</span>
          <strong>${pad2(view.index)}</strong>
          <span>/ ${pad2(view.total)}</span>
        </div>
        <div class="stage-title-wrap">
          <p class="kicker"><span class="kicker-line" aria-hidden="true"></span>${isSide ? '隐藏支线 · 特殊事件' : '经营台 · 资源配置'}</p>
          <h2 id="stage-heading" tabindex="-1">${view.title}</h2>
          <p class="stage-sub">${view.subtitle}</p>
        </div>
        <div class="stage-icon" aria-hidden="true">${icon(isSide ? 'branch' : 'briefcase')}</div>
      </header>
    `;
  }

  function decisionHtml(stage, step) {
    const index = state.game.stepIndex;
    const fog = currentDifficulty().showEffects === false;
    const lead = stage.story[0];
    const rest = stage.story.slice(1);
    const dossier = stage.file.map((row) => `
      <div class="dossier-row">
        <dt>${row.label}</dt>
        <dd>${row.value}</dd>
      </div>
    `).join('');
    const options = step.options.map((option, optionIndex) => optionHtml(option, optionIndex, 'main')).join('');
    const decisionLabel = stage.steps.length > 1
      ? `本关第 ${index + 1} / ${stage.steps.length} 个决策`
      : '本关唯一决策';

    return `
      <section class="story-card" aria-label="情境">
        <div class="story-copy">
          <p class="story-lead">${lead}</p>
          ${rest.map((paragraph) => `<p>${paragraph}</p>`).join('')}
        </div>
        <dl class="dossier" aria-label="项目档案">${dossier}</dl>
      </section>

      <details class="intel">
        <summary>
          <span class="intel-label">情报卡</span>
          <span class="intel-title">${stage.intel.title}</span>
          <span class="intel-toggle" aria-hidden="true"></span>
        </summary>
        <div class="intel-body"><p>${stage.intel.body}</p></div>
      </details>

      <section class="decision-panel" aria-labelledby="decision-title">
        <header class="plan-head">
          <div>
            <p class="kicker"><span class="kicker-line" aria-hidden="true"></span>决策 ${index + 1} / ${stage.steps.length}</p>
            <h3 id="decision-title">${step.prompt}</h3>
            <p class="plan-sub">${step.sub}</p>
          </div>
          <span class="plan-chip">${decisionLabel}</span>
        </header>
        ${fog ? '<p class="fog-note">迷雾难度：本模式不显示方案对指标的预估影响。请根据情境、文本与当前公司状态判断；行动结束后会揭示实际变化。</p>' : ''}
        <div class="options options--four" role="group" aria-label="可选方案">
          ${options}
        </div>
        <p class="decision-hint">
          ${icon('info')}
          <span>先想清楚“为什么”，再点击方案。没有撤销键，但每次后果都会告诉你为什么。</span>
        </p>
      </section>
    `;
  }

  function transitionChoiceHtml(view) {
    const count = view.options.length;
    const countClass = count >= 5 ? 'five' : count === 4 ? 'four' : count === 3 ? 'three' : 'two';
    const isSide = view.kind === 'sidequest';
    const fog = currentDifficulty().showEffects === false;
    const options = view.options.map((option, optionIndex) => optionHtml(option, optionIndex, 'transition')).join('');

    return `
      <section class="interlude-board${isSide ? ' is-sidequest' : ''}" aria-label="经营情境">
        <div class="interlude-copy">
          <p class="story-lead">${view.story[0]}</p>
          ${view.story.slice(1).map((paragraph) => `<p>${paragraph}</p>`).join('')}
        </div>
        ${transitionSnapshotHtml(view)}
      </section>

      <section class="decision-panel" aria-labelledby="decision-title">
        <header class="plan-head">
          <div>
            <p class="kicker"><span class="kicker-line" aria-hidden="true"></span>${isSide ? '支线抉择' : '经营抉择'}</p>
            <h3 id="decision-title">${view.prompt}</h3>
            <p class="plan-sub">${isSide
              ? '这条支线由你此前积累的条件触发。它替代当轮经营台，选完就继续走向下一关。'
              : fog
                ? '一次只能做一项经营动作。本模式不显示数值影响，先根据情境与当前家底判断这一轮投什么。'
                : '一次只能做一项经营动作。看资金、科研实力与公众期待的变化，再决定这一轮把资源投向哪里。'}</p>
          </div>
          <span class="plan-chip">${isSide ? '隐藏支线已触发' : `第 ${view.index} / ${view.total} 轮经营`}</span>
        </header>
        ${fog ? '<p class="fog-note">迷雾难度：本模式下经营与支线动作的数值影响不会被提前揭示；行动结束后会显示实际变化。</p>' : ''}
        <div class="options options--transition options--${countClass}" role="group" aria-label="可选方案">
          ${options}
        </div>
        <p class="decision-hint">
          ${icon('info')}
          <span>经营动作也会立即扣除资金与周期；科研实力的加成会体现在之后每个研发方案的周期与成功率上。</span>
        </p>
      </section>
    `;
  }

  function transitionSnapshotHtml(view) {
    const s = state.game.stats;
    const t = ENGINE.getTalentInfo(state.game);
    const isSide = view.kind === 'sidequest';
    return `
      <aside class="interlude-snapshot">
        <p class="kicker">${isSide ? '当前基本盘' : '经营面板'}</p>
        <dl class="snapshot-grid">
          <div><dt>可用资金</dt><dd>${fmtMoney(s.funds)}<small>亿元</small></dd></div>
          <div><dt>科研实力</dt><dd>${s.talent}<small>/ 100</small></dd></div>
          <div><dt>研发提速</dt><dd>${t.timePercent >= 0 ? '−' : '+'}${Math.abs(t.timePercent)}<small>%</small></dd></div>
          <div><dt>试验成功率</dt><dd>${t.chancePoints >= 0 ? '+' : ''}${t.chancePoints}<small>pp</small></dd></div>
        </dl>
        <p class="snapshot-note">科研实力已折算进后续研发方案的周期与成功率。公众期待 ${s.expectation} · 公众信任 ${s.trust} · 患者价值 ${s.value}。</p>
      </aside>
    `;
  }

  function optionHtml(option, index, mode) {
    const displayNumber = index + 1;
    const hasChance = typeof option.chance === 'number';
    const mainOption = mode === 'main';
    const showEffects = currentDifficulty().showEffects !== false;
    const fogTradeoff = !showEffects && !mainOption;
    const months = mainOption ? ENGINE.effectiveMonths(state.game, option.months) : option.months;
    const chance = mainOption && hasChance ? ENGINE.effectiveChance(state.game, option.chance) : null;
    const overBudget = state.game.stats.funds - (option.cost || 0) < 0;
    const chanceLabel = chance !== null ? `，成功率 ${Math.round(chance * 100)}%` : '';
    const costLabel = option.cost ? `投入 ${fmtPlain(option.cost)} 亿元，` : '';
    const effects = effectPreviewHtml(option.effects);
    const tradeoffLabel = fogTradeoff ? '迷雾' : '取舍';
    const tradeoffText = fogTradeoff
      ? '这一项不显示数值影响。先读行动说明与当前基本盘，结果会在选择后揭晓。'
      : option.tradeoff;
    const chanceTitle = chance !== null
      ? `title="已计入科研实力加成；基础成功率 ${Math.round(option.chance * 100)}%"`
      : '';

    return `
      <button class="option-card" type="button" data-option-id="${option.id}" data-option-index="${index}" data-option-mode="${mode}" aria-label="方案 ${displayNumber}：${option.title}。${costLabel}预计 ${months} 个月${chanceLabel}。">
        <span class="option-top">
          <span class="option-tag">${option.tag}</span>
          <span class="option-key" aria-hidden="true">${displayNumber}</span>
        </span>
        <h4>${option.title}</h4>
        <p class="option-summary">${option.summary}</p>
        <p class="option-tradeoff${fogTradeoff ? ' is-fog' : ''}"><span>${tradeoffLabel}</span>${tradeoffText}</p>
        <span class="option-meta">
          <span class="meta-chip">资金 ${fmtPlain(option.cost || 0)} 亿</span>
          <span class="meta-chip">周期 ${months} 个月</span>
          ${chance !== null ? `<span class="meta-chip chance-chip" ${chanceTitle}>成功率 ${Math.round(chance * 100)}%</span>` : ''}
          ${overBudget ? '<span class="meta-chip over-budget" title="资金不足时会自动触发过桥融资">资金不足 · 或触发过桥</span>' : ''}
        </span>
        ${showEffects ? `<span class="option-effects">${effects || '<em>不直接改变指标</em>'}</span>` : ''}
        <span class="option-cta">选择这条路线${icon('arrow')}</span>
      </button>
    `;
  }

  function effectPreviewHtml(effects) {
    if (!effects) return '';
    const order = ['evidence', 'talent', 'expectation', 'trust', 'risk', 'value', 'funds', 'months'];
    const chips = [];
    for (const key of order) {
      const value = effects[key];
      if (typeof value !== 'number' || Math.abs(value) < 0.005) continue;
      const direction = value > 0 ? '↑' : '↓';
      const strength = Math.abs(value) >= 8 ? 2 : 1;
      const arrow = direction.repeat(strength);
      let tone = '';
      if (key === 'risk' || key === 'months') tone = value < 0 ? ' is-good' : ' is-bad';
      else tone = value > 0 ? ' is-good' : ' is-bad';
      chips.push(`<span class="effect-chip${tone}">${LABELS[key]} ${arrow}</span>`);
    }
    return chips.join('');
  }

  function resultHtml(result, context) {
    const isMain = context.kind === 'main';
    const kicker = isMain
      ? `决策后果 · 决策 ${result.stepIndex + 1} / ${STAGES[result.stageIndex].steps.length}`
      : `${result.type === 'sidequest' ? '支线结果' : '经营结果'} · ${result.type === 'sidequest' ? '隐藏支线' : '经营台'}`;
    const chips = deltaChipsHtml(result.before, result.after);
    const roll = result.roll ? rollBannerHtml(result.roll) : '';
    const notices = (result.notices || []).map(noticeHtml).join('');
    const lessons = result.debrief.map((line) => `<li>${line}</li>`).join('');
    const next = nextStepInfo();

    return `
      <article class="result-card" data-tone="${result.tone}" aria-labelledby="result-title">
        <div class="result-stamp" aria-hidden="true">${result.stamp}</div>
        <p class="kicker"><span class="kicker-line" aria-hidden="true"></span>${kicker}</p>
        <p class="result-choice">你的选择：<strong>${result.optionTitle}</strong></p>
        <h3 id="result-title" tabindex="-1">${result.outcomeTitle}</h3>
        ${roll}
        <p class="result-outcome">${result.outcome}</p>
        <div class="delta-row" aria-label="指标变化">
          <span class="delta-label">指标变化</span>
          ${chips}
        </div>
        ${notices}
        <div class="lesson-card">
          <div>
            <p class="kicker"><span class="kicker-line" aria-hidden="true"></span>${isMain ? '研发手记' : result.type === 'sidequest' ? '支线手记' : '经营手记'}</p>
            <h4>${result.debriefTitle}</h4>
          </div>
          <ul class="lesson-list">${lessons}</ul>
        </div>
        <footer class="result-actions">
          <button class="btn btn-primary btn-lg" id="btn-next" type="button">
            ${next.label}
            ${icon('arrow', 'btn-arrow')}
          </button>
          <span class="result-next-hint">${next.hint}</span>
        </footer>
      </article>
    `;
  }

  function rollBannerHtml(roll) {
    const percent = Math.round((roll.effectiveChance || roll.chance) * 100);
    const basePercent = Math.round(roll.chance * 100);
    const talentNote = percent !== basePercent ? `（含科研实力加成，基础 ${basePercent}%）` : '';
    if (roll.success) {
      return `
        <div class="roll-banner">
          <span class="roll-icon" aria-hidden="true">${icon('check')}</span>
          <div>
            <strong>不确定性检验：这次站在了你这边</strong>
            <span>成功率 ${percent}%${talentNote} · 本局掷出了“达成”的一侧。概率不是保证，风险管理仍要覆盖不顺利的那条路。</span>
          </div>
        </div>
      `;
    }
    const failPercent = 100 - percent;
    return `
      <div class="roll-banner is-fail">
        <span class="roll-icon" aria-hidden="true">!</span>
        <div>
          <strong>不确定性检验：不利结果发生了</strong>
          <span>成功率 ${percent}%${talentNote} · 本局落入了 ${failPercent}% 的一侧。这正是为什么试验设计要预设结果不达预期时的应对。</span>
        </div>
      </div>
    `;
  }

  function noticeHtml(notice) {
    const icons = { good: '✓', warn: '!', bad: '×' };
    return `
      <div class="notice is-${notice.tone}">
        <span class="notice-icon" aria-hidden="true">${icons[notice.tone] || 'i'}</span>
        <div>
          <strong>${notice.title}</strong>
          <p>${notice.text}</p>
        </div>
      </div>
    `;
  }

  function deltaChipsHtml(before, after) {
    const items = [
      { key: 'funds', suffix: ' 亿', direction: 'flat' },
      { key: 'months', suffix: ' 月', direction: 'flat' },
      { key: 'evidence', suffix: '', direction: 'up' },
      { key: 'talent', suffix: '', direction: 'up' },
      { key: 'expectation', suffix: '', direction: 'up' },
      { key: 'trust', suffix: '', direction: 'up' },
      { key: 'risk', suffix: '', direction: 'down' },
      { key: 'value', suffix: '', direction: 'up' }
    ];
    const chips = [];
    items.forEach((item) => {
      const delta = after[item.key] - before[item.key];
      if (Math.abs(delta) < 0.005) return;
      const rounded = item.key === 'funds' ? round2(delta) : Math.round(delta);
      if (rounded === 0) return;
      const arrow = rounded > 0 ? '↑' : '↓';
      let toneClass = '';
      if (item.direction === 'up') toneClass = rounded > 0 ? ' is-good' : ' is-bad';
      else if (item.direction === 'down') toneClass = rounded < 0 ? ' is-good' : ' is-bad';
      const valueText = item.key === 'funds'
        ? `${arrow} ${fmtPlain(Math.abs(rounded))}${item.suffix}`
        : `${arrow} ${Math.abs(rounded)}${item.suffix}`;
      chips.push(`<span class="delta-chip${toneClass}">${LABELS[item.key]} ${valueText}</span>`);
    });
    return chips.join('');
  }

  function nextStepInfo() {
    const game = state.game;
    if (game.phase === 'transition-result') {
      const nextStage = STAGES[Math.min(STAGES.length - 1, game.transition.boundary + 1)];
      return {
        label: `进入第 ${nextStage.no} 关 · ${nextStage.short}`,
        hint: `下一关：${nextStage.title}`
      };
    }
    const stage = currentStage();
    if (game.stepIndex < stage.steps.length - 1) {
      return {
        label: '继续本关 · 下一决策',
        hint: '本关还有一个关键决策，它会把前面的选择带进最终审评。'
      };
    }
    if (game.stageIndex < STAGES.length - 1) {
      return {
        label: '继续 · 进入经营阶段',
        hint: `下一件事：第 ${game.stageIndex + 1} 轮经营；或者，一封意外的来信。`
      };
    }
    return {
      label: '查看结项评定',
      hint: '所有决策已记录，去生成你的 MAH 成长报告。'
    };
  }

  /* ======================================================================
     选择与推进
     ====================================================================== */

  function chooseOption(optionId) {
    const game = state.game;
    if (!game || state.locked) return;
    const phase = game.phase;
    if (phase !== 'decision' && phase !== 'transition') return;

    state.locked = true;
    Sound.choose();
    const result = phase === 'decision'
      ? ENGINE.chooseMain(game, optionId)
      : ENGINE.chooseTransition(game, optionId);
    state.locked = false;
    if (!result) return;

    saveGame();
    renderGame();
    scrollToTop(true);
    focusResultTitle();
    window.setTimeout(() => {
      if (result.tone === 'good') Sound.good();
      else if (result.tone === 'bad') Sound.bad();
      else Sound.neutral();
    }, 160);
  }

  function continueAfterResult() {
    const game = state.game;
    if (!game || state.locked) return;
    const phase = game.phase;
    if (phase !== 'result' && phase !== 'transition-result') return;

    const wasTransition = phase === 'transition-result';
    state.locked = true;
    Sound.click();
    const outcome = ENGINE.continueAfterResult(game);
    if (outcome.finished) {
      state.locked = false;
      finishGame();
      return;
    }
    saveGame();
    state.locked = false;
    renderGame();
    scrollToTop(false);
    focusStageHeading();
    if (wasTransition) showToast(`第 ${currentStage().no} 关：${currentStage().title}`);
  }

  /* ======================================================================
     结项评定
     ====================================================================== */

  function finishGame() {
    if (!state.game) return;
    const report = ENGINE.computeReport(state.game);
    clearSaved();
    showScreen('report');
    renderReport(report);
    window.clearTimeout(finaleTimer);
    finaleTimer = window.setTimeout(() => {
      if (report.passed) {
        Sound.win();
        launchConfetti();
      } else {
        Sound.neutral();
      }
    }, 220);
    window.requestAnimationFrame(() => {
      const title = dom.reportRoot.querySelector('#report-title');
      if (title) title.focus({ preventScroll: true });
    });
  }

  function renderReport(report) {
    const s = report.stats;
    const flags = report.flags;
    const ending = report.ending;
    const color = report.passed ? GRADE_COLORS[report.grade] : '#ef6b4e';
    const endingIndex = GAME.endings.findIndex((item) => item.id === ending.id) + 1;
    const statusLabel = STATUS_LABELS[report.status] || (report.passed ? '通关' : '待复训');
    const statusClass = report.status === 'pass' ? 'is-pass' : report.status === 'retry' ? 'is-fail' : 'is-disqualified';
    const expertMissed = Boolean(report.expert && report.expert.required && !report.expert.clear && report.grade !== 'D' && report.status === 'retry');
    let gradeText = `评级 ${report.grade} · 结项评定`;
    if (report.status === 'disqualified' || report.status === 'bankrupt') gradeText = `评级不计 · ${statusLabel}`;
    else if (expertMissed) gradeText = `评级 ${report.grade} · 未达专家线`;
    const sealLetter = report.status === 'disqualified' ? '!' : report.status === 'bankrupt' ? '×' : report.grade;
    const sealTag = report.status === 'pass'
      ? 'PASS'
      : report.status === 'retry'
        ? (expertMissed ? 'SHORT' : 'RETRY')
        : report.status === 'disqualified'
          ? 'VOID'
          : 'BROKE';
    const pathClass = report.pathTone === 'good' ? '' : report.pathTone === 'warn' ? ' is-warn' : ' is-bad';
    const pathIcon = report.pathTone === 'good' ? '✓' : report.pathTone === 'warn' ? '!' : '×';
    const pathNote = flags.approvalPath === 'standard'
      ? '获益-风险评估支持批准，CM-107 按标准审评路径获批上市。'
      : flags.approvalPath === 'conditional'
        ? '获益-风险总体支持，但附条件批准附带了上市后研究承诺。'
        : flags.approvalPath === 'remediated'
          ? '收到完整回复函（CRL）后补充研究并完成整改，重新申报后获批。'
          : '尚未完成审评。';
    const conditionsHtml = flags.conditions.length
      ? `<ul class="condition-list">${flags.conditions.map((text) => `<li>${text}</li>`).join('')}</ul>`
      : '';

    const dimsHtml = report.dims.map((dim) => `
      <li class="dim-${dim.key}">
        <div class="dim-head">
          <span>${dim.label}</span>
          <em>权重 ${fmtWeight(dim.weight)}%</em>
        </div>
        <div class="dim-bar" aria-hidden="true"><span style="width:${clamp(dim.score, 0, 100)}%"></span></div>
        <div class="dim-foot">
          <span>${dim.hint}</span>
          <strong>${Math.round(dim.score)}</strong>
        </div>
      </li>
    `).join('');

    const journalHtml = report.history.map((entry, index) => {
      const toneClass = entry.tone === 'bad' ? ' is-bad' : entry.tone === 'neutral' ? ' is-neutral' : '';
      return `
        <li class="journal-item">
          <span class="journal-index" aria-hidden="true">${pad2(index + 1)}</span>
          <div class="journal-body">
            <div class="journal-meta">
              <span class="tone-dot${toneClass}" aria-hidden="true"></span>
              <span>${historyMeta(entry)}</span>
              <span>${entry.stamp}</span>
            </div>
            <strong>${entry.optionTitle}</strong>
            <small>${entry.outcomeTitle}</small>
          </div>
        </li>
      `;
    }).join('');

    const trialText = flags.trialReadout === 'missed'
      ? '未达主要终点'
      : flags.trialReadout === 'met'
        ? '达到主要终点'
        : '未记录';

    const focus = report.focus && report.focus.item
      ? (() => {
          const entry = report.focus.item;
          const isReview = report.focus.mode === 'review';
          return `
            <section class="report-focus" aria-labelledby="focus-title">
              <div>
                <p class="kicker"><span class="kicker-line" aria-hidden="true"></span>${isReview ? 'REFLECTION' : 'HIGHLIGHT'}</p>
                <h2 id="focus-title">${isReview ? '最值得复盘的一步' : '本局最亮的一步'}</h2>
              </div>
              <div>
                <p class="focus-step">${historyMeta(entry)}</p>
                <h3>${entry.prompt}</h3>
                <p class="focus-choice">你的选择：<strong>${entry.optionTitle}</strong></p>
                <p class="focus-outcome">结果：${entry.outcomeTitle} · ${entry.stamp}</p>
                ${isReview ? '' : '<p class="focus-praise">这一步在证据、信任、患者价值与风险控制之间取得了很好的平衡。把这种思路带入下一局。</p>'}
              </div>
            </section>
          `;
        })()
      : '';

    const sideQuestLog = report.sideQuestLog || [];
    const sideQuestHtml = sideQuestLog.length
      ? `<ul class="sidequest-list">${sideQuestLog.map((log) => `
          <li>
            <p class="sidequest-title">${log.title}</p>
            <p class="sidequest-choice">你的选择：${log.optionTitle}</p>
            <p class="sidequest-outcome">结果：${log.outcomeTitle}</p>
          </li>
        `).join('')}</ul>`
      : '<p class="sidequest-empty">本局没有触发隐藏支线。留意科研实力、公众期待、信任、风险与捷径次数——某些条件会打开完全不同的剧情。</p>';

    const advice = buildReportAdvice(report);
    const expertHtml = report.expert && report.expert.required
      ? `
        <section class="expert-brief${report.expert.clear ? ' is-clear' : ''}" aria-label="专家模式通关条件">
          <div class="expert-brief-head">
            <p class="kicker">EXPERT CLEARANCE</p>
            <strong>专家通关条件</strong>
            <span>${report.expert.baseClear ? '✓' : '○'} ${report.expert.base || '标准审评获批 · 零过桥 · 达到通关线'}</span>
          </div>
          <ul class="expert-route-list">
            ${report.expert.routes.map((route) => `
              <li class="${route.met ? 'is-met' : ''}">
                <span class="expert-route-mark" aria-hidden="true">${route.met ? '✓' : '○'}</span>
                <div><strong>${route.name}</strong><small>${route.description}</small></div>
              </li>
            `).join('')}
          </ul>
          <p class="expert-brief-note">${report.expert.clear
            ? '本局已达成专家通关线。'
            : report.status === 'disqualified' || report.status === 'bankrupt'
              ? `本局状态为“${statusLabel}”，专家资格不成立。`
              : `尚未满足：${[
                  report.expert.baseClear ? null : '基础门槛（标准获批 · 零过桥 · 达到通关线）',
                  report.expert.anyRoute ? null : '至少一条极限路线'
                ].filter(Boolean).join(' 与 ')}。`}</p>
        </section>
      `
      : '';
    const takeaways = [
      '靶点验证看因果证据，不看故事大小。选择性、安全窗与成药性，要一起进入立项判断。',
      '科研实力会复利：它让后续研发更快、关键试验更有把握，但必须用现金和时间去换。',
      '经营也是研发：患者共研、数据治理与现金流会影响证据、信任和风险；隐藏支线往往奖励长期主义。',
      '上市不是终点：获益-风险动态变化，药物警戒与可及性是 MAH 持续的法定责任。'
    ];

    dom.reportRoot.innerHTML = `
      <div class="report">
        <section class="report-hero" style="--grade-color:${color}" aria-labelledby="report-title">
          <div class="report-watermark" aria-hidden="true">${sealLetter}</div>
          <div class="report-hero-grid">
            <div>
              <p class="kicker kicker-light"><span class="kicker-line" aria-hidden="true"></span>PROJECT CLOSEOUT · CM-107</p>
              <div class="report-status-row">
                <span class="report-status ${statusClass}">${statusLabel}</span>
                <span class="report-grade-text">${gradeText}</span>
                <span class="report-difficulty">${report.difficulty.name}</span>
                <span class="report-ending-count">结局 ${endingIndex} / ${GAME.endings.length}</span>
              </div>
              <h1 id="report-title" tabindex="-1">${ending.title}</h1>
              <p class="report-line">${ending.line}</p>
              <p class="report-summary">${ending.summary}</p>
              <ul class="report-facts" aria-label="项目摘要">
                <li><small>审评路径</small><strong>${report.approvalLabel}</strong></li>
                <li><small>项目周期</small><strong>${Math.round(s.months)} 个月</strong></li>
                <li><small>账上资金</small><strong>${fmtMoney(s.funds)} 亿元</strong></li>
                <li><small>过桥融资</small><strong>${flags.bridgeCount} 次</strong></li>
              </ul>
            </div>
            <div class="report-score-wrap">
              <div class="score-ring" style="--score:${report.total}; --grade-color:${color}" role="img" aria-label="综合得分 ${report.total} 分，满分 100 分">
                <div class="score-ring-inner">
                  <span class="score-number">${report.total}</span>
                  <span class="score-total">/ 100</span>
                  <small>综合得分</small>
                </div>
              </div>
              <div class="grade-seal" aria-hidden="true"><span>${sealLetter}</span><small>${sealTag}</small></div>
            </div>
          </div>
        </section>

        ${expertHtml}

        <div class="report-grid">
          <section class="report-card report-dims" aria-labelledby="dims-title">
            <header class="report-card-head">
              <div>
                <p class="kicker">SCORECARD</p>
                <h2 id="dims-title">八维评分</h2>
              </div>
              <span class="report-note">加权总分 · 通关线 ${report.passLine || report.thresholds.C}</span>
            </header>
            <ul class="dim-list">${dimsHtml}</ul>
            <p class="report-card-note">总分按未取整的维度得分加权后四舍五入；页面显示的是各维度取整值。各维度权重之和为 100%。</p>
          </section>

          <section class="report-card report-review" aria-labelledby="review-title">
            <header class="report-card-head">
              <div>
                <p class="kicker">REGULATORY PATH</p>
                <h2 id="review-title">审评与上市</h2>
              </div>
              <span class="report-note">CM-107</span>
            </header>
            <div class="path-box${pathClass}">
              <span class="path-icon" aria-hidden="true">${pathIcon}</span>
              <div>
                <strong>${report.approvalLabel}</strong>
                <p>${pathNote}</p>
              </div>
            </div>
            ${conditionsHtml}
            <dl class="review-facts">
              <div><dt>关键试验读出</dt><dd>${trialText}</dd></div>
              <div><dt>项目总周期</dt><dd>${Math.round(s.months)} 个月</dd></div>
              <div><dt>期末账上资金</dt><dd>${fmtMoney(s.funds)} 亿元</dd></div>
              <div><dt>过桥融资</dt><dd>${flags.bridgeCount} 次</dd></div>
            </dl>
            <div class="review-tip">
              <span class="review-tip-label">下一步建议</span>
              <p>${advice}</p>
            </div>
          </section>
        </div>

        ${focus}

        <section class="report-card report-sidequests" aria-labelledby="sidequest-title">
          <header class="report-card-head">
            <div>
              <p class="kicker">SIDE QUESTS</p>
              <h2 id="sidequest-title">隐藏支线档案</h2>
            </div>
            <span class="report-note">本局触发 ${sideQuestLog.length} / ${SIDE_QUESTS.length}</span>
          </header>
          ${sideQuestHtml}
        </section>

        <section class="report-card report-journal" aria-labelledby="journal-title">
          <header class="report-card-head">
            <div>
              <p class="kicker">DECISION LOG</p>
              <h2 id="journal-title">${TOTAL_DECISIONS} 次决策日志</h2>
            </div>
            <span class="report-note">${report.history.length} / ${TOTAL_DECISIONS} 条记录</span>
          </header>
          <ol class="journal-list">${journalHtml}</ol>
        </section>

        <section class="report-card report-takeaways" aria-labelledby="takeaways-title">
          <header class="report-card-head">
            <div>
              <p class="kicker"><span class="kicker-line" aria-hidden="true"></span>TAKEAWAYS</p>
              <h2 id="takeaways-title">带走这四件事</h2>
            </div>
          </header>
          <ol class="takeaway-list">
            ${takeaways.map((text, index) => `<li><span class="takeaway-num" aria-hidden="true">0${index + 1}</span><p>${text}</p></li>`).join('')}
          </ol>
        </section>

        <div class="report-actions">
          <button class="btn btn-primary btn-lg" type="button" data-report-action="replay">
            再玩一次 ${icon('arrow', 'btn-arrow')}
          </button>
          <button class="btn btn-ghost" type="button" data-report-action="print">
            ${icon('file')} 打印 / 保存报告
          </button>
          <button class="btn btn-quiet" type="button" data-report-action="home">回到首页</button>
        </div>
        <p class="report-disclaimer">本报告来自教学模拟，所有公司、药物、数据与事件均为虚构，不构成医疗、监管或投资建议。</p>
      </div>
    `;
  }

  function historyMeta(entry) {
    if (entry.type === 'main') {
      const stage = STAGES[entry.stageIndex];
      return `第 ${stage.no} 关 · 决策 ${entry.stepIndex + 1} / ${stage.steps.length}`;
    }
    if (entry.type === 'sidequest') return `隐藏支线 · ${entry.title || '特殊事件'}`;
    return `经营台 · 第 ${entry.boundary + 1} 轮`;
  }

  function buildReportAdvice(report) {
    if (report.status === 'disqualified') {
      return '本局被判定为数据失格：再高的分数，也不能抵消数据完整性的问题。请回看“数据不够漂亮”的支线——主要终点、统计分析计划与原始记录，都不能成为结果不好看时的可选项。';
    }
    if (report.status === 'bankrupt') {
      return '公司进入了破产保护：高息债务与连续过桥把未来的选择权交给了债权人。下一局把现金安全垫、投资节奏与融资成本放在同一张表里，不把“过桥”当成常规预算。';
    }
    if (report.expert && report.expert.required && !report.expert.clear) {
      const gaps = [];
      if (!report.expert.baseClear) gaps.push('基础门槛（标准获批、零过桥、达到通关线）');
      if (!report.expert.anyRoute) gaps.push('极限路线（证据驱动、患者驱动或全球授权，至少一条）');
      return `专家模式未达极限线。还差：${gaps.join('；') || '专家资格条件'}。先补最薄弱的那一项，再重走关键决策；这比单纯追求高分更重要。`;
    }
    if (report.grade === 'S') {
      return '八维表现均衡，且守住了标准审评与财务纪律。下一局可以尝试“更少资源、同样证据”的路线，比较不同方案在资金、科研与时间效率上的差别。';
    }
    const weakest = report.dims.slice().sort((a, b) => a.score - b.score)[0];
    const adviceMap = {
      evidence: '证据仍是当前最值得补的短板。回看靶点验证、临床设计与申报资料：哪些“加速”换来的，是后续审评更大的不确定性？',
      talent: '科研实力偏低，说明团队能力没有成为你的杠杆。越早招募与培养，越能在后续多个关卡同时缩短周期、提高关键试验成功率。',
      trust: '信任修复往往比补数据更慢。审评沟通、上市后风险沟通与患者可及性，是最值得优先补上的三件事。',
      expectation: '公众期待偏低。患者共研、透明的进展沟通与真实世界证据，能让需要药物的人更早看见并理解你的产品。',
      riskControl: '风险敞口偏高。上市后监测与风险最小化不能等到信号“坐实”；回看哪些环节把本可管理的问题拖成了危机。',
      value: '患者价值偏低。价格、医保准入与患者援助的设计，决定药物能否真正惠及需要的人。',
      finance: '资金使用效率偏低。你为同样的结果付出了更高代价；回看成本与时间安排，区分“必要投入”和“可避免的返工”。',
      time: '周期偏长。不是每一步都要最快，但关键路径上的等待、补做与返工，值得逐项复盘。'
    };
    return adviceMap[weakest ? weakest.key : 'evidence'] || '继续复盘关键决策，把证据、风险与可及性放在同一张桌子上权衡。';
  }

  /* ======================================================================
     弹窗
     ====================================================================== */

  function openDifficultyModal() {
    const order = GAME.difficultyOrder || Object.keys(GAME.difficulties);
    const cards = order.map((id) => {
      const difficulty = GAME.difficulties[id];
      const stats = difficulty.startStats;
      const isExpert = id === 'expert';
      const rules = isExpert && difficulty.clearRules
        ? `<div class="difficulty-clear">
            <strong>极限通关条件</strong>
            <p>${difficulty.clearRules.base}</p>
            <ul>${difficulty.clearRules.routes.map((route) => `<li><b>${route.name}</b>：${route.description}</li>`).join('')}</ul>
          </div>`
        : `<div class="difficulty-clear"><p>${difficulty.showEffects
            ? '所有方案都会显示对八项指标的预估影响与资金周期。'
            : '选择时不显示各方案的数值影响；结果页仍会展示实际变化。'}</p></div>`;
      return `
        <article class="difficulty-card difficulty-card--${id}">
          <div class="difficulty-top">
            <span class="difficulty-tag">${difficulty.tag}</span>
            <span class="difficulty-mode${difficulty.showEffects ? '' : ' is-hidden'}">${difficulty.showEffects ? '显示数值影响' : '隐藏数值影响'}</span>
          </div>
          <h3>${difficulty.name}</h3>
          <p class="difficulty-desc">${difficulty.description}</p>
          <dl class="difficulty-facts">
            <div><dt>起始资金</dt><dd>${fmtPlain(stats.funds)} 亿</dd></div>
            <div><dt>科研实力</dt><dd>${stats.talent}</dd></div>
            <div><dt>起始信任</dt><dd>${stats.trust}</dd></div>
            <div><dt>通关线</dt><dd>${difficulty.thresholds.C} 分</dd></div>
          </dl>
          ${rules}
          <button class="btn ${isExpert ? 'btn-lime' : 'btn-primary'} difficulty-start" type="button" data-difficulty="${difficulty.id}">
            以${difficulty.name}开始
            ${icon('arrow', 'btn-arrow')}
          </button>
        </article>
      `;
    }).join('');

    Sound.click();
    openModal(`
      <p class="kicker">NEW PROJECT</p>
      <h2 id="modal-title">选择难度</h2>
      <p class="modal-lead">同一个 CM-107，三种生存条件。难度只影响新开局；继续游玩时，会沿用存档里已有的难度。</p>
      <div class="difficulty-grid">${cards}</div>
      <div class="modal-actions">
        <button class="btn btn-ghost" type="button" data-close-modal>再想想</button>
      </div>
      <p class="modal-note">标准模式是课堂默认难度。专家模式不显示数值影响，只保留三条被认可的极限通关路线。</p>
    `, null, 'wide');
  }

  function openHelp() {
    const weights = GAME.scoreModel.map((dim) => `${dim.label} ${fmtWeight(dim.weight)}%`).join('、');
    const difficultyOrder = GAME.difficultyOrder || Object.keys(GAME.difficulties);
    const difficultyBullets = difficultyOrder.map((id) => {
      const difficulty = GAME.difficulties[id];
      const stats = difficulty.startStats;
      return `<li><strong>${difficulty.name}</strong>：起始资金 ${fmtPlain(stats.funds)} 亿、科研实力 ${stats.talent}、信任 ${stats.trust}；通关线 ${difficulty.thresholds.C} 分。${difficulty.showEffects ? '选项显示数值影响。' : '选项不显示数值影响。'}${difficulty.clearRules ? `需在“${difficulty.clearRules.base}”基础上达成以下任一极限路线：${difficulty.clearRules.routes.map((route) => `<b>${route.name}</b>（${route.description}）`).join('、')}。` : ''}</li>`;
    }).join('');
    const thresholdBullets = difficultyOrder.map((id) => {
      const difficulty = GAME.difficulties[id];
      const t = difficulty.thresholds;
      return `<li><strong>${difficulty.name}</strong>：C ≥ ${t.C}、B ≥ ${t.B}、A ≥ ${t.A}、S ≥ ${t.S}。</li>`;
    }).join('');
    Sound.click();
    openModal(`
      <p class="kicker">HOW TO PLAY</p>
      <h2 id="modal-title">玩法说明</h2>
      <p>你是青禾生物 CM-107 的项目总负责人，同时也是这家药企的经营者。你要在有限的预算与时间里，把一款口服选择性 JAK1 抑制剂从靶点推向患者，并让公司“活下来、走得远”。</p>

      <h3>一局怎么走</h3>
      <ul>
        <li><strong>7 大关卡、${TOTAL_DECISIONS} 个决策点</strong>：9 次研发决策 + 6 轮经营台或隐藏支线。每关的核心决策有 <strong>4 个方案</strong>，经营台最多有 <strong>5 个方案</strong>。</li>
        <li>每关先读情境与情报卡，再选择方案。花费与周期立即扣除；不同选择会改变八项公司指标。</li>
        <li>第 4 关与第 7 关各有两次决策；第 4 关的关键试验可能达到、也可能未达主要终点，成功率还会受到科研实力影响。</li>
      </ul>

      <h3>开局选择难度</h3>
      <ul>${difficultyBullets}</ul>
      <p>难度只影响新开局的初始资源、数值显示方式与专家门槛；存档会记住你已经选择的难度，游戏中不能中途更改。</p>

      <h3>八项公司指标</h3>
      <ul>
        <li><strong>研发资金</strong>：各难度初始资金见上。资金不足会自动触发过桥融资——能继续，但风险、信任和周期都会付出代价；连续过桥或高息债务会让公司进入破产保护。</li>
        <li><strong>已用时间</strong>：累计月份，影响时间效率评分。</li>
        <li><strong>科研实力</strong>：每比 40 高 1 点，后续研发周期缩短约 0.5%、关键试验成功率提高约 0.2 个百分点（周期最多 −30% / +20%；成功率区间 35%–95%）。</li>
        <li><strong>证据强度</strong>：越扎实，审评越有底气。</li>
        <li><strong>公众期待</strong>：患者与公众对药物的关注和期待；会影响患者侧选择、隐藏支线与结局。</li>
        <li><strong>公众信任</strong>：对患者、医生与监管的透明和承诺。</li>
        <li><strong>风险敞口</strong>：越低越好；风险过高会改变审评结果与最终评级。</li>
        <li><strong>患者价值</strong>：可及性、可负担性与真实获益。</li>
      </ul>

      <h3>经营台：每关之后的公司回合</h3>
      <p>每完成一关，你都会进入一次经营台，<strong>只能选一个动作</strong>：</p>
      <ul>
        <li><strong>招募科研骨干</strong>：科研实力 +10，资金 −0.8 亿、周期 +2 个月。越早招，后续研发的周期红利越大。</li>
        <li><strong>患者组织共研</strong>：公众期待 +8、信任 +4、患者价值 +3，资金 −0.4 亿、周期 +2 个月。</li>
        <li><strong>当轮特别项目</strong>：每轮不同，通常针对当前阶段最缺的能力（平台、临床网络、数据核查、药物警戒等）。</li>
        <li><strong>引入产业基金</strong>：资金 +1.8 亿、公众期待 +2，周期 +4 个月；仅在资金少于 4.5 亿时出现，且整局只能用一次。</li>
        <li><strong>暂不行动，专注执行</strong>：不花钱、不加时，也不获得加成。</li>
      </ul>

      <h3>隐藏支线</h3>
      <p>游戏中有 <strong>${SIDE_QUESTS.length} 条隐藏支线</strong>，不会一开始告诉你触发条件。它们会在特定关卡之间出现，并<strong>替代当轮经营台</strong>——可能是患者来信、匿名举报、核心团队辞呈，也可能是海外授权邀约、竞争对手抢跑、数据完整性的危险提议、现金流危机，或高价上市后的可及性风暴。</p>
      <p>留意科研实力、公众期待、信任、风险、捷径次数、现金与关键决策：不同的经营方式，会打开不同的剧情，也会带来破产、数据失格等不同走向。</p>

      <h3>审评与通关</h3>
      <p>第 5 关结束时，系统根据当时的<strong>证据强度、风险敞口</strong>与关键试验结果，决定<strong>标准审评获批、附条件批准</strong>或<strong>完整回复函（CRL）后整改获批</strong>。即使收到 CRL，项目也会继续，但会多花时间与资金。</p>
      <p>结项时按八个维度加权：${weights}。总分四舍五入到整数；不同难度使用不同的通关线与评级线：</p>
      <ul>${thresholdBullets}</ul>
      <p>所有难度下，S 级都要求标准审评获批且没有触发过桥融资。专家模式还必须在标准获批、零过桥的基础上达成三条极限路线之一。</p>
      <p>不同评级、指标组合与关键选择会解锁<strong>${GAME.endings.length} 种结局</strong>。高信任、高科研、高期待或高风险，都可能把你带向不同的结局；而连续过桥可能让公司破产，篡改数据会让成绩被判失格，裁员与团队流失则可能让公司无人掌舵。</p>

      <h3>操作</h3>
      <ul>
        <li>鼠标或触屏点击方案；键盘按 <strong>1–5</strong> 选择，按 <strong>Enter</strong> 继续。</li>
        <li>进度自动保存在当前浏览器中；下次打开可点“继续闯关”。</li>
        <li>点击左侧“研发航线”里已完成的关卡，可以回顾当时的研发决策、经营选择与研发手记。</li>
      </ul>

      <div class="modal-callout">
        <strong>课堂使用小贴士</strong>
        通关后别急着关掉。报告里的“最值得复盘的一步”、隐藏支线档案和 ${TOTAL_DECISIONS} 条决策日志，适合做小组复盘：当时为什么这样选？如果重来，你会改变哪一步？
      </div>
      <div class="modal-callout">
        <strong>教学声明</strong>
        本游戏中的公司、药物、数据与事件均为虚构，规则做了教学简化，不构成医疗、监管或投资建议。
      </div>
    `);
  }

  function openStageRecap(stageIndex) {
    const game = state.game;
    if (!game || !STAGES[stageIndex]) return;
    const stage = STAGES[stageIndex];
    const mainEntries = game.history.filter((entry) => entry.type === 'main' && entry.stageIndex === stageIndex);
    const transitionEntry = game.history.find((entry) => (entry.type === 'management' || entry.type === 'sidequest') && entry.boundary === stageIndex);
    if (!mainEntries.length && !transitionEntry) return;

    const parts = [];
    mainEntries.forEach((entry) => {
      const step = stage.steps[entry.stepIndex];
      parts.push(`
        <article class="recap-item">
          <h3>${entry.prompt}</h3>
          <p><span class="recap-label">你的选择</span> ${entry.optionTitle}</p>
          <p><span class="recap-label">结果</span> ${entry.outcomeTitle} · ${entry.stamp}</p>
          <div class="recap-debrief">
            <span class="recap-label">研发手记</span>
            <ul>${step.debrief.map((line) => `<li>${line}</li>`).join('')}</ul>
          </div>
        </article>
      `);
    });

    if (transitionEntry) {
      let title = '';
      let prompt = transitionEntry.prompt;
      let debrief = [];
      if (transitionEntry.type === 'sidequest') {
        const quest = SIDE_QUESTS.find((item) => item.id === transitionEntry.questId);
        title = quest ? `隐藏支线 · ${quest.title}` : '隐藏支线';
        debrief = quest ? quest.debrief : [];
      } else {
        const interlude = INTERLUDES[transitionEntry.boundary];
        title = '经营台 · 资源配置';
        prompt = interlude ? interlude.prompt : prompt;
        debrief = interlude ? interlude.debrief : [];
      }
      parts.push(`
        <article class="recap-item">
          <h3>${title}</h3>
          <p><span class="recap-label">情境</span> ${prompt}</p>
          <p><span class="recap-label">你的选择</span> ${transitionEntry.optionTitle}</p>
          <p><span class="recap-label">结果</span> ${transitionEntry.outcomeTitle} · ${transitionEntry.stamp}</p>
          <div class="recap-debrief">
            <span class="recap-label">手记</span>
            <ul>${debrief.map((line) => `<li>${line}</li>`).join('')}</ul>
          </div>
        </article>
      `);
    }

    if (stageIndex === 4 && game.flags.approvalPath) {
      parts.push(`
        <article class="recap-item">
          <h3>审评结果</h3>
          <p>${GAME.approvalLabels[game.flags.approvalPath]}</p>
          ${game.flags.conditions.length ? `<p>${game.flags.conditions.join(' ')}</p>` : ''}
        </article>
      `);
    }

    Sound.click();
    openModal(`
      <p class="kicker">STAGE ${pad2(stage.no)} · RECAP</p>
      <h2 id="modal-title">${stage.title}</h2>
      <p>${stage.subtitle}</p>
      <div class="recap-list">${parts.join('')}</div>
      <div class="modal-actions">
        <button class="btn btn-primary" type="button" data-close-modal>知道了，继续闯关</button>
      </div>
    `);
  }

  function openModal(html, onConfirm, variant) {
    state.lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    state.modalConfirm = typeof onConfirm === 'function' ? onConfirm : null;
    dom.modalContent.innerHTML = html;
    dom.modal.classList.toggle('modal--wide', variant === 'wide');
    dom.modalBackdrop.hidden = false;
    state.modalOpen = true;
    document.body.classList.add('modal-open');
    dom.modal.scrollTop = 0;
    dom.modal.focus({ preventScroll: true });
    window.requestAnimationFrame(() => dom.modalClose.focus({ preventScroll: true }));
  }

  function closeModal() {
    if (!dom.modalBackdrop || dom.modalBackdrop.hidden) return;
    dom.modalBackdrop.hidden = true;
    dom.modal.classList.remove('modal--wide');
    state.modalOpen = false;
    state.modalConfirm = null;
    document.body.classList.remove('modal-open');
    const last = state.lastFocus;
    state.lastFocus = null;
    if (last && document.contains(last)) last.focus({ preventScroll: true });
  }

  /* ======================================================================
     音效、彩带、提示与辅助
     ====================================================================== */

  const Sound = (() => {
    let context = null;

    function getContext() {
      if (!state.soundOn) return null;
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return null;
      if (!context) {
        try {
          context = new AudioContextClass();
        } catch (error) {
          return null;
        }
      }
      if (context.state === 'suspended') context.resume().catch(() => {});
      return context;
    }

    function tone(frequency, delay, duration, type = 'sine', volume = 0.035) {
      const ctx = getContext();
      if (!ctx) return;
      try {
        const start = ctx.currentTime + delay;
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();
        oscillator.type = type;
        oscillator.frequency.setValueAtTime(frequency, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(volume, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        oscillator.connect(gain);
        gain.connect(ctx.destination);
        oscillator.start(start);
        oscillator.stop(start + duration + 0.06);
      } catch (error) {
        /* 音频失败不影响游戏 */
      }
    }

    return {
      click() { tone(560, 0, 0.07, 'triangle', 0.022); },
      choose() {
        tone(440, 0, 0.09, 'triangle', 0.028);
        tone(660, 0.07, 0.11, 'triangle', 0.025);
      },
      good() {
        [523.25, 659.25, 783.99].forEach((frequency, index) => tone(frequency, index * 0.095, 0.24, 'triangle', 0.03));
      },
      bad() {
        [293.66, 233.08, 185].forEach((frequency, index) => tone(frequency, index * 0.11, 0.27, 'sine', 0.034));
      },
      neutral() {
        tone(440, 0, 0.13, 'sine', 0.026);
        tone(554.37, 0.1, 0.16, 'sine', 0.02);
      },
      win() {
        [392, 523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => tone(frequency, index * 0.11, 0.36, 'triangle', 0.032));
      }
    };
  })();

  function launchConfetti() {
    if (REDUCED_MOTION) return;
    const colors = ['#d8f36c', '#ef6b4e', '#f0b94d', '#b7dce8', '#f6f1e5', '#126b5b'];
    dom.confettiLayer.innerHTML = '';
    for (let i = 0; i < 86; i += 1) {
      const piece = document.createElement('i');
      piece.className = 'confetti';
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.background = colors[Math.floor(Math.random() * colors.length)];
      piece.style.setProperty('--x', `${(Math.random() * 2 - 1) * 20}vw`);
      piece.style.setProperty('--r', `${Math.round(Math.random() * 720 - 360)}deg`);
      piece.style.setProperty('--d', `${(Math.random() * 2.2 + 2.4).toFixed(2)}s`);
      piece.style.setProperty('--delay', `${(Math.random() * 0.55).toFixed(2)}s`);
      piece.style.width = `${Math.random() < 0.35 ? 6 : 8}px`;
      piece.style.height = `${Math.random() < 0.35 ? 10 : 15}px`;
      piece.style.opacity = '0';
      dom.confettiLayer.appendChild(piece);
    }
    window.setTimeout(() => {
      dom.confettiLayer.innerHTML = '';
    }, 5400);
  }

  function showToast(message) {
    if (!dom.toast) return;
    dom.toast.textContent = message;
    dom.toast.classList.add('is-visible');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => {
      dom.toast.classList.remove('is-visible');
    }, 2200);
  }

  function focusLanding() {
    const game = state.game;
    if (!game) return;
    if (game.phase === 'result' || game.phase === 'transition-result') focusResultTitle();
    else focusStageHeading();
  }

  function focusStageHeading() {
    window.requestAnimationFrame(() => {
      const heading = dom.stageHost.querySelector('#stage-heading');
      if (heading) heading.focus({ preventScroll: true });
    });
  }

  function focusResultTitle() {
    window.requestAnimationFrame(() => {
      const title = dom.stageHost.querySelector('#result-title');
      if (title) title.focus({ preventScroll: true });
    });
  }

  function scrollToTop(smooth) {
    window.scrollTo({
      top: 0,
      left: 0,
      behavior: smooth && !REDUCED_MOTION ? 'smooth' : 'auto'
    });
  }

  function icon(name, extraClass = '') {
    return `<svg class="icon${extraClass ? ` ${extraClass}` : ''}" aria-hidden="true" focusable="false"><use href="#icon-${name}"></use></svg>`;
  }

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function round2(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  function fmtMoney(value) {
    return Number(value).toFixed(1);
  }

  function fmtWeight(value) {
    return Number(value).toFixed(1).replace(/\.0$/, '');
  }

  function fmtPlain(value) {
    return Number(value).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  }

})();
