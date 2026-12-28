/* ==========================================================================
   一粒药的远征 · 规则引擎（v3）
   纯规则模块：不依赖 DOM，可由浏览器和 Node 自检脚本共同使用。
   加载顺序：data.js → engine.js → app.js
   ========================================================================== */
(function () {
  'use strict';

  function createEngine(PQ) {
    const { GAME, STAGES, MANAGEMENT, INTERLUDES, SIDE_QUESTS } = PQ;

    const STAT_KEYS = ['funds', 'months', 'evidence', 'talent', 'expectation', 'trust', 'risk', 'value'];
    const VITAL_KEYS = ['evidence', 'talent', 'expectation', 'trust', 'risk', 'value'];
    const TOTAL_MAIN_STEPS = STAGES.reduce((sum, stage) => sum + stage.steps.length, 0);
    const TOTAL_DECISIONS = TOTAL_MAIN_STEPS + INTERLUDES.length;

    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
    const pad2 = (value) => String(value).padStart(2, '0');

    /* ------------------------------ 基础状态 ------------------------------ */

    function getDifficultyConfig(difficultyId) {
      const difficulties = GAME.difficulties || {};
      return difficulties[difficultyId] || difficulties.standard || {
        id: 'standard',
        name: '标准模式',
        shortName: '标准',
        startStats: GAME.startStats,
        thresholds: GAME.thresholds,
        showEffects: true
      };
    }

    function getDifficulty(game) {
      return getDifficultyConfig(game && game.difficulty);
    }

    function createGame(difficultyId) {
      const difficulty = getDifficultyConfig(difficultyId || 'standard');
      return {
        version: 3,
        difficulty: difficulty.id,
        stageIndex: 0,
        stepIndex: 0,
        phase: 'decision',
        stats: { ...difficulty.startStats },
        flags: {
          bridgeCount: 0,
          approvalPath: null,
          trialReadout: null,
          conditions: [],
          shortcutCount: 0,
          sideQuests: [],
          patientPartner: false,
          transparent: false,
          coverUp: false,
          financed: false,
          externalTarget: false,
          highPrice: false,
          fastFollow: false,
          differentiated: false,
          upright: false,
          dataFabrication: false,
          highDebt: false,
          layoffs: false,
          licensedOut: false,
          priceCut: false,
          talentExodus: false,
          bankrupt: false
        },
        history: [],
        lastResult: null,
        transition: null
      };
    }

    function isValidGame(game) {
      if (!game || game.version !== 3) return false;
      if (!game.difficulty || !GAME.difficulties || !GAME.difficulties[game.difficulty]) return false;
      if (!game.stats || !game.flags || !Array.isArray(game.history)) return false;
      if (!Number.isInteger(game.stageIndex) || game.stageIndex < 0 || game.stageIndex >= STAGES.length) return false;
      const stage = STAGES[game.stageIndex];
      if (!Number.isInteger(game.stepIndex) || game.stepIndex < 0 || game.stepIndex >= stage.steps.length) return false;
      if (!['decision', 'result', 'transition', 'transition-result'].includes(game.phase)) return false;
      if (game.phase === 'result' && !game.lastResult) return false;
      if (game.phase === 'transition' || game.phase === 'transition-result') {
        if (!game.transition || !['management', 'sidequest'].includes(game.transition.type)) return false;
        if (!Number.isInteger(game.transition.boundary) || game.transition.boundary < 0 || game.transition.boundary >= INTERLUDES.length) return false;
        if (game.phase === 'transition-result' && !game.transition.result) return false;
      }
      if (!Array.isArray(game.flags.conditions) || !Array.isArray(game.flags.sideQuests)) return false;
      for (const key of STAT_KEYS) {
        if (!Number.isFinite(game.stats[key])) return false;
      }
      return true;
    }

    /* ------------------------------ 数值与效果 ------------------------------ */

    function applyEffects(game, effects) {
      if (!effects) return;
      for (const key of STAT_KEYS) {
        if (typeof effects[key] === 'number') game.stats[key] += effects[key];
      }
    }

    function clampStats(game) {
      const stats = game.stats;
      stats.funds = round2(stats.funds);
      stats.months = Math.max(0, Math.round(stats.months));
      for (const key of VITAL_KEYS) stats[key] = clamp(Math.round(stats[key]), 0, 100);
    }

    function timeFactorForTalent(talent) {
      return clamp(1 - (talent - 40) * 0.005, 0.70, 1.20);
    }

    function chanceBonusForTalent(talent) {
      return (talent - 40) * 0.002;
    }

    function getTalentInfo(game) {
      const talent = game.stats.talent;
      const factor = timeFactorForTalent(talent);
      return {
        timeFactor: factor,
        timePercent: Math.round((1 - factor) * 100),
        chanceBonus: chanceBonusForTalent(talent),
        chancePoints: Math.round(chanceBonusForTalent(talent) * 1000) / 10
      };
    }

    function effectiveMonths(game, baseMonths) {
      if (!baseMonths) return 0;
      return Math.max(1, Math.round(baseMonths * timeFactorForTalent(game.stats.talent)));
    }

    function effectiveChance(game, baseChance) {
      return clamp(baseChance + chanceBonusForTalent(game.stats.talent), 0.35, 0.95);
    }

    function settleFinances(game, notices) {
      let guard = 0;
      while (game.stats.funds < 0 && guard < 5) {
        const bridge = GAME.bridges;
        game.stats.funds += bridge.amount;
        game.stats.risk += bridge.risk;
        game.stats.trust -= bridge.trust;
        game.stats.months += bridge.months;
        game.flags.bridgeCount += 1;
        if (notices) {
          notices.push({
            kind: 'bridge',
            tone: 'warn',
            title: '过桥融资启动',
            text: `账面资金不足，自动启动 ${bridge.amount} 亿元过桥融资：风险敞口 +${bridge.risk}、公众信任 −${bridge.trust}、周期 +${bridge.months} 个月。过桥能救急，但会写进最终评定。`
          });
        }
        guard += 1;
      }
      const insolvency = GAME.insolvency;
      const insolvent = game.stats.funds < 0
        || game.flags.bridgeCount >= insolvency.bridges
        || (game.flags.highDebt && game.flags.bridgeCount >= insolvency.highDebtAndBridges);
      if (insolvent && !game.flags.bankrupt) {
        game.flags.bankrupt = true;
        if (notices) {
          notices.push({
            kind: 'bankrupt',
            tone: 'bad',
            title: '资不抵债的警报',
            text: '连续的过桥融资与高息债务让公司进入破产保护程序。债权人将接管经营，最终结局会记为“公司破产”。'
          });
        }
      }
    }

    function evaluateReview(game, notices) {
      const flags = game.flags;
      const evidence = clamp(Math.round(game.stats.evidence), 0, 100);
      const risk = clamp(Math.round(game.stats.risk), 0, 100);
      const missed = flags.trialReadout === 'missed';
      const rule = GAME.review;

      let path = 'remediated';
      if (!missed) {
        if (evidence >= rule.standard.minEvidence && risk <= rule.standard.maxRisk) {
          path = 'standard';
        } else if (evidence >= rule.conditional.minEvidence && risk <= rule.conditional.maxRisk) {
          path = 'conditional';
        }
      }

      if (path === 'standard') {
        flags.approvalPath = 'standard';
        notices.push({
          kind: 'review',
          tone: 'good',
          title: '审评决定｜批准上市',
          text: '获益-风险评估支持批准。CM-107 获得上市许可，批准路径为标准审评。'
        });
        return;
      }

      if (path === 'conditional') {
        applyEffects(game, { months: 6, funds: -0.3, risk: 3, trust: -2 });
        flags.approvalPath = 'conditional';
        flags.conditions.push('附条件批准：上市后 24 个月内完成一项随机对照长期安全性研究，并每年提交进展报告。');
        notices.push({
          kind: 'review',
          tone: 'warn',
          title: '审评决定｜附条件批准',
          text: '获益-风险评估总体支持，但监管要求上市后 24 个月内完成一项随机对照长期安全性研究，并每年提交进展报告。审评附带条件，周期增加 6 个月，资金同步承压。'
        });
        return;
      }

      applyEffects(game, { months: 12, funds: -0.8, evidence: 8, risk: -10, trust: -6, value: -2 });
      flags.approvalPath = 'remediated';
      flags.conditions.push('整改后获批：补充确证性研究并通过资料核查；上市后继续提交长期安全性数据。');
      const reason = missed
        ? '关键试验的主要终点未达统计学显著，当前证据不足以支持批准。'
        : '综合证据强度、科研与风险控制水平，当前资料不足以支持批准。';
      notices.push({
        kind: 'review',
        tone: 'bad',
        title: '审评决定｜完整回复函（CRL）',
        text: `${reason}项目收到完整回复函（CRL）：补充研究、完善质量与风险管理资料后重新申报。12 个月后，CM-107 获批上市；周期、资金与信任的代价都已记入评定。`
      });
    }

    function qualityOf(effects) {
      if (!effects) return 0;
      return (
        (effects.evidence || 0) * 0.6 +
        (effects.trust || 0) * 0.35 +
        (effects.value || 0) * 0.3 -
        (effects.risk || 0) * 0.55 +
        (effects.talent || 0) * 0.4 +
        (effects.expectation || 0) * 0.25 +
        (effects.funds || 0) * 0.9 -
        (effects.months || 0) * 0.04
      );
    }

    /* ------------------------------ 主决策 ------------------------------ */

    function currentStage(game) {
      return STAGES[game.stageIndex];
    }

    function currentStep(game) {
      return currentStage(game).steps[game.stepIndex];
    }

    function chooseMain(game, optionId, rng) {
      if (!game || game.phase !== 'decision') return null;
      const stage = currentStage(game);
      const step = currentStep(game);
      const option = step.options.find((item) => item.id === optionId);
      if (!option) return null;
      const random = typeof rng === 'function' ? rng : Math.random;

      const before = { ...game.stats };
      let roll = null;
      let success = true;
      if (typeof option.chance === 'number') {
        success = random() < effectiveChance(game, option.chance);
        roll = { chance: option.chance, success, effectiveChance: effectiveChance(game, option.chance) };
      }

      const activeEffects = success ? option.effects : (option.failEffects || option.effects);
      game.stats.funds -= option.cost;
      game.stats.months += effectiveMonths(game, option.months);
      applyEffects(game, activeEffects);
      if (option.shortcut) game.flags.shortcutCount += 1;
      if (option.flag) game.flags[option.flag] = true;
      if (step.setsTrialReadout) game.flags.trialReadout = success ? 'met' : 'missed';

      const notices = [];
      if (step.id === 'review-1') evaluateReview(game, notices);
      settleFinances(game, notices);
      clampStats(game);

      const choiceScore = qualityOf(activeEffects);
      let impact = choiceScore;
      const reviewBad = notices.some((notice) => notice.kind === 'review' && notice.tone === 'bad');
      const reviewWarn = notices.some((notice) => notice.kind === 'review' && notice.tone === 'warn');
      if (reviewBad) impact -= 22;
      if (reviewWarn) impact -= 6;
      if (roll && !roll.success) impact -= 7;

      let tone;
      if (reviewBad || (roll && !roll.success)) tone = 'bad';
      else if (reviewWarn) tone = 'neutral';
      else if (roll && roll.success) tone = impact >= 4 ? 'good' : 'neutral';
      else tone = impact >= 4 ? 'good' : impact <= -3 ? 'bad' : 'neutral';

      let stamp;
      if (reviewBad) stamp = '审评受挫';
      else if (reviewWarn) stamp = '附带条件';
      else if (roll && !roll.success) stamp = '未达预期';
      else if (roll && roll.success) stamp = impact >= 4 ? '有惊无险' : '顺利达成';
      else if (impact >= 4) stamp = '稳健推进';
      else if (impact <= -3) stamp = '后果显现';
      else stamp = '决策已生效';

      const outcomeTitle = success ? option.outcomeTitle : (option.failTitle || option.outcomeTitle);
      const outcome = success ? option.outcome : (option.failOutcome || option.outcome);

      const result = {
        type: 'main',
        stageIndex: game.stageIndex,
        stepIndex: game.stepIndex,
        optionId: option.id,
        optionTitle: option.title,
        optionTag: option.tag,
        outcomeTitle,
        outcome,
        roll,
        notices,
        before,
        after: { ...game.stats },
        debriefTitle: step.debriefTitle,
        debrief: step.debrief.slice(),
        tone,
        stamp,
        impactScore: round2(impact),
        choiceScore: round2(choiceScore)
      };

      game.lastResult = result;
      game.phase = 'result';
      game.history.push({
        type: 'main',
        stageIndex: game.stageIndex,
        stepIndex: game.stepIndex,
        stageTitle: stage.title,
        stepId: step.id,
        prompt: step.prompt,
        optionId: option.id,
        optionTitle: option.title,
        optionTag: option.tag,
        outcomeTitle,
        tone,
        stamp,
        impactScore: result.impactScore,
        choiceScore: result.choiceScore
      });
      return result;
    }

    /* ------------------------------ 触发条件 ------------------------------ */

    function readValue(game, key) {
      if (key.indexOf('flags.') === 0) return game.flags[key.slice(6)];
      return game.stats[key];
    }

    function testCondition(game, condition) {
      const left = readValue(game, condition.key);
      const right = condition.value;
      switch (condition.op) {
        case '>=': return left >= right;
        case '>': return left > right;
        case '<=': return left <= right;
        case '<': return left < right;
        case '==': return left === right;
        default: return false;
      }
    }

    function testTrigger(game, trigger) {
      if (!trigger) return false;
      if (trigger.all) return trigger.all.every((condition) => testCondition(game, condition));
      if (trigger.any) return trigger.any.some((condition) => testCondition(game, condition));
      return testCondition(game, trigger);
    }

    function sideQuestForBoundary(game, boundary) {
      for (const quest of SIDE_QUESTS) {
        if (quest.boundary !== boundary) continue;
        if (game.flags.sideQuests.includes(quest.id)) continue;
        if (testTrigger(game, quest.trigger)) return quest;
      }
      return null;
    }

    /* ------------------------------ 经营台与隐藏支线 ------------------------------ */

    function managementOptions(game, boundary) {
      const interlude = INTERLUDES[boundary];
      const byId = (id) => MANAGEMENT.find((action) => action.id === id);
      const options = [];
      const recruit = byId('recruit');
      const patient = byId('patient');
      const finance = byId('finance');
      const skip = byId('skip');
      if (recruit) options.push(recruit);
      if (patient) options.push(patient);
      if (interlude && interlude.special) options.push(interlude.special);
      if (finance && !game.flags.financed) {
        const threshold = finance.availableWhen && typeof finance.availableWhen.fundsBelow === 'number'
          ? finance.availableWhen.fundsBelow
          : Infinity;
        if (game.stats.funds < threshold) options.push(finance);
      }
      if (skip) options.push(skip);
      return options;
    }

    function startTransition(game, boundary) {
      const quest = sideQuestForBoundary(game, boundary);
      if (quest) {
        game.flags.sideQuests.push(quest.id);
        game.transition = { type: 'sidequest', boundary, questId: quest.id, result: null };
      } else {
        game.transition = { type: 'management', boundary, questId: null, result: null };
      }
      game.phase = 'transition';
      game.lastResult = null;
    }

    function getTransitionView(game) {
      if (!game || !game.transition) return null;
      const { type, boundary, questId } = game.transition;
      const nextStage = STAGES[boundary + 1];

      if (type === 'sidequest') {
        const quest = SIDE_QUESTS.find((item) => item.id === questId);
        if (!quest) return null;
        return {
          kind: 'sidequest',
          questId: quest.id,
          boundary,
          index: boundary + 1,
          total: INTERLUDES.length,
          title: quest.title,
          subtitle: quest.subtitle,
          prompt: quest.prompt,
          story: quest.story,
          options: quest.options,
          debriefTitle: quest.debriefTitle,
          debrief: quest.debrief,
          tagline: '隐藏支线已触发',
          nextStage
        };
      }

      const interlude = INTERLUDES[boundary];
      if (!interlude) return null;
      return {
        kind: 'management',
        questId: null,
        boundary,
        index: boundary + 1,
        total: INTERLUDES.length,
        title: interlude.title,
        subtitle: interlude.subtitle,
        prompt: interlude.prompt,
        story: interlude.story,
        options: managementOptions(game, boundary),
        debriefTitle: interlude.debriefTitle,
        debrief: interlude.debrief,
        tagline: '经营台',
        nextStage
      };
    }

    function chooseTransition(game, optionId) {
      if (!game || game.phase !== 'transition') return null;
      const view = getTransitionView(game);
      if (!view) return null;
      const option = view.options.find((item) => item.id === optionId);
      if (!option) return null;
      const before = { ...game.stats };
      game.stats.funds -= option.cost || 0;
      game.stats.months += option.months || 0;
      applyEffects(game, option.effects);
      if (option.flag) game.flags[option.flag] = true;
      if (option.once) game.flags[option.once] = true;
      if (option.shortcut) game.flags.shortcutCount += 1;
      const notices = [];
      settleFinances(game, notices);
      clampStats(game);

      const choiceScore = qualityOf(option.effects);
      const impact = choiceScore;
      let tone = impact >= 4 ? 'good' : impact <= -3 ? 'bad' : 'neutral';
      let stamp = impact >= 4 ? '稳健推进' : impact <= -3 ? '后果显现' : '决策已生效';
      const result = {
        type: view.kind,
        boundary: game.transition.boundary,
        optionId: option.id,
        optionTitle: option.title,
        optionTag: option.tag || '',
        outcomeTitle: option.outcomeTitle,
        outcome: option.outcome,
        notices,
        before,
        after: { ...game.stats },
        debriefTitle: view.debriefTitle,
        debrief: view.debrief.slice(),
        tone,
        stamp,
        impactScore: round2(impact),
        choiceScore: round2(choiceScore),
        title: view.title,
        prompt: view.prompt
      };
      game.transition.result = result;
      game.phase = 'transition-result';
      game.history.push({
        type: view.kind,
        boundary: game.transition.boundary,
        questId: game.transition.questId || null,
        title: view.title,
        prompt: view.prompt,
        optionId: option.id,
        optionTitle: option.title,
        optionTag: option.tag || '',
        outcomeTitle: option.outcomeTitle,
        tone,
        stamp,
        impactScore: result.impactScore,
        choiceScore: result.choiceScore
      });
      return result;
    }

    /* ------------------------------ 流程推进 ------------------------------ */

    function continueAfterResult(game) {
      if (!game) return { finished: false };
      if (game.phase === 'result') {
        const stage = currentStage(game);
        if (game.stepIndex < stage.steps.length - 1) {
          game.stepIndex += 1;
          game.phase = 'decision';
          game.lastResult = null;
          return { finished: false, phase: 'decision' };
        }
        if (game.stageIndex < STAGES.length - 1) {
          startTransition(game, game.stageIndex);
          return { finished: false, phase: 'transition' };
        }
        return { finished: true, phase: 'finish' };
      }

      if (game.phase === 'transition-result') {
        const boundary = game.transition.boundary;
        game.stageIndex = Math.min(STAGES.length - 1, boundary + 1);
        game.stepIndex = 0;
        game.phase = 'decision';
        game.transition = null;
        game.lastResult = null;
        return { finished: false, phase: 'decision' };
      }

      return { finished: false, phase: game.phase };
    }

    /* ------------------------------ 结项与结局 ------------------------------ */

    function selectEnding(report) {
      const { grade, stats: s, flags: f } = report;
      const find = (id) => GAME.endings.find((ending) => ending.id === id) || GAME.endings[GAME.endings.length - 1];
      const insolvent = f.bankrupt
        || f.bridgeCount >= GAME.insolvency.bridges
        || (f.highDebt && f.bridgeCount >= GAME.insolvency.highDebtAndBridges);

      if (f.dataFabrication) return find('fabrication');
      if (insolvent) return find('bankruptcy');
      if (report.expert && report.expert.required && !report.expert.clear && grade !== 'D') return find('unfinished');

      if (grade === 'S') {
        if (s.trust >= 99 && s.value >= 97) return find('patient-guardian');
        if (s.talent >= 80 && s.evidence >= 90) return find('science-ceo');
        if (s.expectation >= 99 && s.trust >= 95) return find('expectation-master');
        return find('gold-mah');
      }

      if (grade === 'D') {
        if (f.coverUp) return find('cover-up');
        if (f.talentExodus || f.layoffs || s.talent < 25) return find('talent-collapse');
        if (s.trust < 40) return find('trust-crisis');
        if (s.evidence < 55) return find('evidence-deficit');
        return find('unfinished');
      }

      if (f.licensedOut) return find('overseas-partner');
      if (s.talent >= 80 && s.evidence >= 90) return find('science-ceo');
      if (s.expectation >= 90 && s.trust >= 85) return find('expectation-master');
      if (s.trust >= 92 && s.value >= 85) return find('patient-friend');
      if (s.talent >= 75 && s.evidence >= 80) return find('research-pioneer');
      if (f.financed && s.funds >= 2.5 && s.trust < 55) return find('capital-controversy');
      if (s.expectation - s.trust >= 18) return find('expectation-gap');
      if (s.risk >= 60) return find('tightrope');
      if (grade === 'C') return find('close-call');
      if (grade === 'A') return find('evidence-trust');
      return find('steady-hand');
    }

    function computeReport(game) {
      const stats = game.stats;
      const difficulty = getDifficulty(game);
      const thresholds = difficulty.thresholds;
      const flags = { ...game.flags };
      const insolvent = flags.bankrupt
        || flags.bridgeCount >= GAME.insolvency.bridges
        || (flags.highDebt && flags.bridgeCount >= GAME.insolvency.highDebtAndBridges);
      if (insolvent) flags.bankrupt = true;
      const financeBase = GAME.scoring.financeBase;
      const financeSpan = GAME.scoring.financeSpan;
      const financeFloor = GAME.scoring.financeFloor;
      const timeBase = GAME.scoring.timeBase;
      const timeSlope = GAME.scoring.timeSlope;
      const timeFloor = GAME.scoring.timeFloor;
      const startFunds = difficulty.startStats.funds;
      const financeScore = clamp(financeBase + (Math.max(stats.funds, 0) / startFunds) * financeSpan, financeFloor, 100);
      const timeScore = clamp(100 - Math.max(0, stats.months - timeBase) * timeSlope, timeFloor, 100);
      const valueByKey = {
        evidence: stats.evidence,
        talent: stats.talent,
        trust: stats.trust,
        expectation: stats.expectation,
        riskControl: 100 - stats.risk,
        value: stats.value,
        finance: financeScore,
        time: timeScore
      };
      const dims = GAME.scoreModel.map((dim) => ({
        ...dim,
        score: clamp(valueByKey[dim.key], 0, 100)
      }));
      const rawTotal = dims.reduce((sum, dim) => sum + (dim.score * dim.weight) / 100, 0);
      const total = Math.round(rawTotal);

      let grade = 'D';
      if (total >= thresholds.S && flags.approvalPath === 'standard' && flags.bridgeCount === 0) grade = 'S';
      else if (total >= thresholds.A) grade = 'A';
      else if (total >= thresholds.B) grade = 'B';
      else if (total >= thresholds.C) grade = 'C';

      const values = Object.fromEntries(dims.map((dim) => [dim.key, dim.score]));
      const items = [...game.history];
      const minItem = items.slice().sort((a, b) => a.choiceScore - b.choiceScore)[0];
      const maxItem = items.slice().sort((a, b) => b.choiceScore - a.choiceScore)[0];
      const focus = minItem && minItem.choiceScore < 0
        ? { mode: 'review', item: minItem }
        : { mode: 'highlight', item: maxItem };
      const pathTone = flags.approvalPath === 'standard'
        ? 'good'
        : flags.approvalPath === 'conditional'
          ? 'warn'
          : 'bad';
      const expertRequired = difficulty.id === 'expert';
      const routeMet = {
        evidence: stats.evidence >= 95 && stats.risk <= 15,
        patient: stats.trust >= 95 && stats.value >= 75,
        global: Boolean(flags.licensedOut)
      };
      const expertRoutes = (difficulty.clearRules && difficulty.clearRules.routes
        ? difficulty.clearRules.routes
        : []).map((route) => ({ ...route, met: Boolean(routeMet[route.id]) }));
      const expertBaseClear = !expertRequired
        || (grade !== 'D' && flags.approvalPath === 'standard' && flags.bridgeCount === 0);
      const expertAnyRoute = !expertRequired || expertRoutes.some((route) => route.met);
      const expertClear = !expertRequired
        || (expertBaseClear && expertAnyRoute && !flags.dataFabrication && !flags.bankrupt);
      let status = 'pass';
      if (flags.dataFabrication) status = 'disqualified';
      else if (flags.bankrupt) status = 'bankrupt';
      else if (grade === 'D') status = 'retry';
      if (status === 'pass' && expertRequired && !expertClear) status = 'retry';
      const passed = status === 'pass';
      const expert = {
        required: expertRequired,
        baseClear: expertBaseClear,
        anyRoute: expertAnyRoute,
        clear: expertClear,
        base: difficulty.clearRules ? difficulty.clearRules.base : null,
        routes: expertRoutes
      };
      const draftReport = {
        total,
        rawTotal,
        grade,
        status,
        expert,
        stats: { ...stats },
        flags: { ...flags, conditions: [...(flags.conditions || [])], sideQuests: [...(flags.sideQuests || [])] },
        values
      };
      const ending = selectEnding(draftReport);
      const sideQuestLog = items
        .filter((entry) => entry.type === 'sidequest')
        .map((entry) => {
          const quest = SIDE_QUESTS.find((item) => item.id === entry.questId);
          return {
            id: entry.questId,
            title: quest ? quest.title : entry.title,
            prompt: entry.prompt,
            optionTitle: entry.optionTitle,
            outcomeTitle: entry.outcomeTitle
          };
        });

      return {
        total,
        rawTotal,
        dims,
        grade,
        status,
        passed,
        expert,
        difficulty: {
          ...difficulty,
          thresholds: { ...difficulty.thresholds },
          startStats: { ...difficulty.startStats }
        },
        thresholds: { ...thresholds },
        passLine: thresholds.C,
        stats: { ...stats },
        flags: draftReport.flags,
        history: [...game.history],
        values,
        ending,
        sideQuestLog,
        focus,
        approvalLabel: GAME.approvalLabels[flags.approvalPath] || '未完成审评',
        pathTone,
        financeScore,
        timeScore
      };
    }

    function getUiStageIndex(game) {
      if (!game) return 0;
      if (game.phase === 'transition' || game.phase === 'transition-result') {
        return Math.min(STAGES.length - 1, game.stageIndex + 1);
      }
      return game.stageIndex;
    }

    return {
      STAT_KEYS,
      VITAL_KEYS,
      TOTAL_MAIN_STEPS,
      TOTAL_DECISIONS,
      clamp,
      round2,
      createGame,
      isValidGame,
      currentStage,
      currentStep,
      effectiveMonths,
      effectiveChance,
      getTalentInfo,
      chooseMain,
      chooseTransition,
      continueAfterResult,
      getTransitionView,
      managementOptions,
      computeReport,
      getDifficulty,
      getDifficultyConfig,
      getUiStageIndex,
      getSideQuestForBoundary: sideQuestForBoundary,
      selectEnding,
      pad2
    };
  }

  if (typeof window !== 'undefined' && window.PHARMA_QUEST) {
    window.PHARMA_ENGINE = createEngine(window.PHARMA_QUEST);
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = createEngine;
    module.exports.createEngine = createEngine;
  }
})();
