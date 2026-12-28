/**
 * 药链闯关 · 数据、规则、难度与平衡自检（开发者用）
 *
 * 运行：
 *   node tools/verify.mjs
 *
 * 脚本不会修改游戏文件。它读取 js/data.js，并复用浏览器相同的
 * js/engine.js 规则进行结构、固定路线与 Monte Carlo 检查：
 *   - 7 关 / 9 个核心决策（每个 4 方案）/ 6 轮经营台 / 8 条隐藏支线 / 20 个结局
 *   - 3 档难度：轻松、标准、专家（专家隐藏数值影响，只有 3 条极限通关路线）
 *   - 固定路线：S 级患者路线、S 级金牌路线、关键试验失败、全面抢时间、
 *     专家 S 路线、专家未达极限线、数据失格
 *   - Monte Carlo：三档难度下的随机策略、“理性但短视”、“永远选第一项”与“最贵优先”策略
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dataSource = fs.readFileSync(path.join(root, 'js', 'data.js'), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(dataSource, sandbox, { filename: 'data.js' });
const PQ = sandbox.window.PHARMA_QUEST;
const createEngine = require(path.join(root, 'js', 'engine.js'));
const ENGINE = createEngine(PQ);
const { GAME, STAGES, MANAGEMENT, INTERLUDES, SIDE_QUESTS } = PQ;

const failures = [];
function check(condition, message) {
  if (!condition) failures.push(message);
}

const statusLabels = { pass: '通关', retry: '待复训', disqualified: '失格', bankrupt: '破产' };
const statusCounts = { pass: 0, retry: 0, disqualified: 0, bankrupt: 0 };
const endingCounts = {};
const sideQuestCounts = {};
function collectReport(report) {
  statusCounts[report.status] = (statusCounts[report.status] || 0) + 1;
  endingCounts[report.ending.id] = (endingCounts[report.ending.id] || 0) + 1;
  for (const id of report.flags.sideQuests) sideQuestCounts[id] = (sideQuestCounts[id] || 0) + 1;
}

/* ------------------------------ 结构检查 ------------------------------ */

const mainSteps = STAGES.flatMap((stage) => stage.steps);
check(STAGES.length === 7, '应有 7 个关卡');
check(mainSteps.length === 9, '应有 9 个核心决策');
check(mainSteps.every((step) => step.options.length === 4), '每个核心决策都应有 4 个方案');
check(INTERLUDES.length === 6, '应有 6 轮经营台');
check(INTERLUDES.every((interlude) => interlude.special), '每轮经营台都应有当轮特别项目');
check(MANAGEMENT.length === 4, '应有 4 个通用经营动作（含跳过）');
check(SIDE_QUESTS.length === 8, '应有 8 条隐藏支线');
check(SIDE_QUESTS.every((quest) => quest.options.length === 3), '每条隐藏支线都应有 3 个选项');
check(new Set(SIDE_QUESTS.map((quest) => quest.id)).size === SIDE_QUESTS.length, '隐藏支线 id 应唯一');
check(new Set(SIDE_QUESTS.map((quest) => quest.boundary)).size >= 6, '每个经营轮次都应有至少一条可触发的支线');
check(GAME.endings.length === 20, '应有 20 种结局');
check(GAME.endings.every((ending) => ending.id && ending.title && ending.line && ending.summary), '每个结局都需要完整文案');
for (const id of ['overseas-partner', 'bankruptcy', 'fabrication', 'talent-collapse']) {
  check(GAME.endings.some((ending) => ending.id === id), `缺少新结局 ${id}`);
}

const weightSum = GAME.scoreModel.reduce((sum, dim) => sum + dim.weight, 0);
check(GAME.scoreModel.length === 8, '应有 8 个评分维度');
check(Math.abs(weightSum - 100) < 1e-9, '评分权重之和应为 100');

const difficultyIds = GAME.difficultyOrder || [];
check(difficultyIds.length === 3 && difficultyIds.includes('easy') && difficultyIds.includes('standard') && difficultyIds.includes('expert'), '应有轻松/标准/专家三档难度');
for (const id of difficultyIds) {
  const difficulty = GAME.difficulties[id];
  check(Boolean(difficulty), `缺少难度 ${id}`);
  if (!difficulty) continue;
  check(difficulty.id === id && difficulty.name && difficulty.startStats, `难度 ${id} 信息不完整`);
  check(Number.isFinite(difficulty.startStats.funds) && difficulty.startStats.funds > 0, `难度 ${id} 起始资金无效`);
  for (const key of ['evidence', 'talent', 'expectation', 'trust', 'risk', 'value']) {
    check(Number.isFinite(difficulty.startStats[key]), `难度 ${id} 起始指标 ${key} 无效`);
  }
  check(difficulty.thresholds.C < difficulty.thresholds.B && difficulty.thresholds.B < difficulty.thresholds.A && difficulty.thresholds.A < difficulty.thresholds.S, `难度 ${id} 的评级阈值应逐级升高`);
}
check(GAME.difficulties.standard.thresholds.C === 72, '标准模式通关线应为 72');
check(GAME.difficulties.easy.showEffects === true && GAME.difficulties.standard.showEffects === true, '轻松/标准模式应显示数值影响');
check(GAME.difficulties.expert.showEffects === false, '专家模式应隐藏数值影响');
const expertRules = GAME.difficulties.expert.clearRules;
check(Boolean(expertRules) && expertRules.routes.length === 3, '专家模式应只保留 3 条极限通关路线');
check(expertRules && ['evidence', 'patient', 'global'].every((id) => expertRules.routes.some((route) => route.id === id)), '专家极限路线应包含证据驱动/患者驱动/全球授权');
check(GAME.insolvency && GAME.insolvency.bridges >= 2, '应定义破产保护相关规则');

const allStepIds = new Set();
const allOptionIds = new Set();
let trialSteps = 0;
for (const stage of STAGES) {
  for (const step of stage.steps) {
    check(!allStepIds.has(step.id), `重复的决策 id：${step.id}`);
    allStepIds.add(step.id);
    if (step.setsTrialReadout) trialSteps += 1;
    for (const option of step.options) {
      check(!allOptionIds.has(option.id), `重复的选项 id：${option.id}`);
      allOptionIds.add(option.id);
      for (const field of ['title', 'tag', 'summary', 'tradeoff', 'outcomeTitle', 'outcome']) {
        check(typeof option[field] === 'string' && option[field].trim().length > 0, `${option.id} 缺少 ${field}`);
      }
      check(Number.isFinite(option.cost) && option.cost >= 0, `${option.id} 成本无效`);
      check(Number.isFinite(option.months) && option.months >= 0, `${option.id} 周期无效`);
      if (typeof option.chance === 'number') {
        check(option.chance > 0 && option.chance < 1, `${option.id} 成功率应在 0 与 1 之间`);
        check(option.failOutcome && option.failTitle && option.failEffects, `${option.id} 缺少失败分支`);
      }
    }
  }
}
check(trialSteps === 1, '应有且只有 1 个带随机读出的关键试验');
check(STAGES[3].steps.length === 2, '临床试验关应有 2 个决策');
check(STAGES[6].steps.length === 2, '药物警戒关应有 2 个决策');

for (const action of MANAGEMENT) {
  for (const field of ['title', 'tag', 'summary', 'tradeoff', 'outcomeTitle', 'outcome']) {
    check(typeof action[field] === 'string' && action[field].trim().length > 0, `经营动作 ${action.id} 缺少 ${field}`);
  }
}
for (const interlude of INTERLUDES) {
  for (const field of ['title', 'subtitle', 'prompt', 'debriefTitle']) {
    check(typeof interlude[field] === 'string' && interlude[field].trim().length > 0, `经营台 ${interlude.boundary} 缺少 ${field}`);
  }
  check(Array.isArray(interlude.story) && interlude.story.length >= 2, `经营台 ${interlude.boundary} 情境不足`);
  check(Array.isArray(interlude.debrief) && interlude.debrief.length >= 2, `经营台 ${interlude.boundary} 手记不足`);
}
for (const quest of SIDE_QUESTS) {
  for (const field of ['title', 'subtitle', 'prompt', 'debriefTitle']) {
    check(typeof quest[field] === 'string' && quest[field].trim().length > 0, `支线 ${quest.id} 缺少 ${field}`);
  }
  check(Array.isArray(quest.story) && quest.story.length >= 2, `支线 ${quest.id} 情境不足`);
  check(Array.isArray(quest.debrief) && quest.debrief.length >= 2, `支线 ${quest.id} 手记不足`);
  for (const option of quest.options) {
    for (const field of ['title', 'tag', 'summary', 'tradeoff', 'outcomeTitle', 'outcome']) {
      check(typeof option[field] === 'string' && option[field].trim().length > 0, `${option.id} 缺少 ${field}`);
    }
    check(Number.isFinite(option.cost) && option.cost >= 0, `${option.id} 成本无效`);
    check(Number.isFinite(option.months) && option.months >= 0, `${option.id} 周期无效`);
  }
}

/* ------------------------------ 随机数与对局工具 ------------------------------ */

function mulberry32(seed) {
  let a = seed;
  return function next() {
    a += 0x6D2B79F5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quality(effects) {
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

const sideDefaults = {
  'patient-letter': 'sqp-a',
  whistleblower: 'sqw-a',
  'talent-letter': 'sqt-a',
  'overseas-inquiry': 'ovs-a',
  'rival-race': 'riv-a',
  'fabrication-temptation': 'fab-a',
  'cash-crisis': 'cash-a',
  'launch-backlash': 'back-a'
};

function finishFixedGame(game, trialSuccess, plan) {
  let guard = 0;
  const trialRng = () => (trialSuccess ? 0.001 : 0.999);
  while (guard < 100) {
    guard += 1;
    if (game.phase === 'decision') {
      const step = ENGINE.currentStep(game);
      const id = plan.main[step.id];
      if (!id) throw new Error(`固定路线缺少 ${step.id}`);
      if (!ENGINE.chooseMain(game, id, trialRng)) throw new Error(`无效的核心选项：${step.id}/${id}`);
    } else if (game.phase === 'result') {
      if (ENGINE.continueAfterResult(game).finished) return game;
    } else if (game.phase === 'transition') {
      const view = ENGINE.getTransitionView(game);
      let id;
      if (view.kind === 'sidequest') {
        id = (plan.side && plan.side[view.questId]) || sideDefaults[view.questId] || view.options[0].id;
      } else {
        id = (plan.mgmt && plan.mgmt[view.boundary]) || 'skip';
        if (!view.options.some((option) => option.id === id)) id = 'skip';
      }
      if (!ENGINE.chooseTransition(game, id)) throw new Error(`无效的过渡选项：${view.kind}/${view.boundary}/${id}`);
    } else if (game.phase === 'transition-result') {
      ENGINE.continueAfterResult(game);
    } else {
      throw new Error(`未知阶段：${game.phase}`);
    }
  }
  throw new Error('固定路线未能在 100 步内结束');
}

function simulateFixed(difficulty, plan, trialSuccess = true) {
  return ENGINE.computeReport(finishFixedGame(ENGINE.createGame(difficulty), trialSuccess, plan));
}

function smartMainChoice(game) {
  const step = ENGINE.currentStep(game);
  let best = step.options[0];
  let bestScore = -Infinity;
  for (const option of step.options) {
    let score;
    if (typeof option.chance === 'number') {
      const chance = ENGINE.effectiveChance(game, option.chance);
      const failed = option.failEffects || option.effects;
      const keys = new Set([...Object.keys(option.effects), ...Object.keys(failed)]);
      const expected = {};
      for (const key of keys) expected[key] = (option.effects[key] || 0) * chance + (failed[key] || 0) * (1 - chance);
      score = quality(expected);
    } else {
      score = quality(option.effects);
    }
    if (score > bestScore) {
      best = option;
      bestScore = score;
    }
  }
  return best;
}

function smartManagementChoice(game, boundary, options) {
  const get = (id) => options.find((option) => option.id === id);
  const stats = game.stats;
  if (get('finance') && stats.funds < 2.5) return get('finance');
  if (get('recruit') && stats.talent < 72 && stats.funds > 2.2) return get('recruit');
  if (get('patient') && stats.expectation < 75 && stats.funds > 1) return get('patient');
  if (boundary === 1 && get('special-1') && stats.funds > 1.8) return get('special-1');
  if (get('recruit') && stats.talent < 85 && stats.funds > 1.5) return get('recruit');
  return get('skip');
}

function bestQualityOption(options) {
  return options.reduce((best, candidate) => {
    const scoreOf = (item) => quality(item.effects) - (item.cost || 0) * 0.9 - (item.months || 0) * 0.04;
    return scoreOf(candidate) > scoreOf(best) ? candidate : best;
  }, options[0]);
}

function expensiveOption(options) {
  return options.reduce((best, candidate) => ((candidate.cost || 0) > (best.cost || 0) ? candidate : best), options[0]);
}

function playPolicy(difficulty, policy, choiceRng, trialRng) {
  const game = ENGINE.createGame(difficulty);
  let guard = 0;
  while (guard < 120) {
    guard += 1;
    if (game.phase === 'decision') {
      let option;
      if (policy === 'random') {
        const step = ENGINE.currentStep(game);
        option = step.options[Math.floor(choiceRng() * step.options.length)];
      } else if (policy === 'first') {
        option = ENGINE.currentStep(game).options[0];
      } else if (policy === 'expensive') {
        option = expensiveOption(ENGINE.currentStep(game).options);
      } else {
        option = smartMainChoice(game);
      }
      if (!ENGINE.chooseMain(game, option.id, trialRng)) throw new Error('策略选择了无效核心选项');
    } else if (game.phase === 'result') {
      if (ENGINE.continueAfterResult(game).finished) return game;
    } else if (game.phase === 'transition') {
      const view = ENGINE.getTransitionView(game);
      let option;
      if (policy === 'random') option = view.options[Math.floor(choiceRng() * view.options.length)];
      else if (policy === 'first') option = view.options[0];
      else if (policy === 'expensive') option = expensiveOption(view.options);
      else if (view.kind === 'sidequest') option = bestQualityOption(view.options);
      else option = smartManagementChoice(game, view.boundary, view.options);
      if (!ENGINE.chooseTransition(game, option.id)) throw new Error(`策略选择了无效过渡选项：${option.id}`);
    } else if (game.phase === 'transition-result') {
      ENGINE.continueAfterResult(game);
    } else {
      throw new Error(`未知阶段：${game.phase}`);
    }
  }
  throw new Error('策略对局未能在 120 步内结束');
}

function runPolicy(difficulty, policy, count, seed) {
  const choiceRng = mulberry32(seed);
  const trialRng = mulberry32(seed + 7777);
  const summary = {
    count,
    pass: 0,
    totalScore: 0,
    grades: { S: 0, A: 0, B: 0, C: 0, D: 0 },
    status: { pass: 0, retry: 0, disqualified: 0, bankrupt: 0 },
    passGrades: { S: 0, A: 0, B: 0, C: 0, D: 0 },
    max: 0
  };
  for (let i = 0; i < count; i += 1) {
    const report = ENGINE.computeReport(playPolicy(difficulty, policy, choiceRng, trialRng));
    collectReport(report);
    if (report.passed) summary.pass += 1;
    summary.totalScore += report.total;
    summary.max = Math.max(summary.max, report.total);
    summary.grades[report.grade] += 1;
    if (report.passed) summary.passGrades[report.grade] += 1;
    summary.status[report.status] += 1;
  }
  summary.passRate = summary.pass / count;
  summary.average = summary.totalScore / count;
  return summary;
}

function line(label, summary) {
  return `${label}（${summary.count} 局）：通关率 ${(summary.passRate * 100).toFixed(1)}%，平均分 ${summary.average.toFixed(1)}，最高 ${summary.max}；状态 ${JSON.stringify(summary.status)}`;
}

/* ------------------------------ 难度与固定路线 ------------------------------ */

const easyStart = ENGINE.createGame('easy');
const standardStart = ENGINE.createGame('standard');
const expertStart = ENGINE.createGame('expert');
check(easyStart.stats.funds === GAME.difficulties.easy.startStats.funds, '轻松模式起始资金应取自难度配置');
check(standardStart.stats.funds === 11, '标准模式起始资金应为 11 亿');
check(expertStart.stats.funds === 8.5, '专家模式起始资金应为 8.5 亿');
check(expertStart.difficulty === 'expert', '专家开局应保存难度');
check(ENGINE.getDifficulty(expertStart).showEffects === false, '专家模式的难度配置应隐藏数值影响');
check(ENGINE.isValidGame(expertStart) === true, 'v3 存档应有效');
check(ENGINE.isValidGame({ ...standardStart, version: 2 }) === false, '旧版存档应被拒绝');

const expertPlan = {
  main: {
    'target-1': 'target-b',
    'lead-1': 'lead-b',
    'preclinical-1': 'preclinical-a',
    'clinical-1': 'clinical-1d',
    'clinical-2': 'clinical-2d',
    'review-1': 'review-1a',
    'launch-1': 'launch-1b',
    'pv-1': 'pv-1d',
    'pv-2': 'pv-2d'
  },
  mgmt: { 0: 'patient', 1: 'patient', 3: 'patient', 5: 'finance' },
  side: { 'patient-letter': 'sqp-a', 'talent-letter': 'sqt-a' }
};

const goldPlan = {
  main: {
    'target-1': 'target-b',
    'lead-1': 'lead-b',
    'preclinical-1': 'preclinical-a',
    'clinical-1': 'clinical-1d',
    'clinical-2': 'clinical-2d',
    'review-1': 'review-1a',
    'launch-1': 'launch-1d',
    'pv-1': 'pv-1b',
    'pv-2': 'pv-2d'
  },
  mgmt: { 0: 'patient', 1: 'patient', 3: 'patient', 5: 'finance' },
  side: { 'patient-letter': 'sqp-a', 'talent-letter': 'sqt-a' }
};

const rushPlan = {
  main: {
    'target-1': 'target-a',
    'lead-1': 'lead-a',
    'preclinical-1': 'preclinical-c',
    'clinical-1': 'clinical-1b',
    'clinical-2': 'clinical-2b',
    'review-1': 'review-1b',
    'launch-1': 'launch-1c',
    'pv-1': 'pv-1a',
    'pv-2': 'pv-2b'
  },
  mgmt: { 0: 'recruit', 1: 'recruit', 2: 'skip', 3: 'skip', 4: 'skip', 5: 'skip' },
  side: {}
};

const expertTop = {
  main: {
    'target-1': 'target-b',
    'lead-1': 'lead-b',
    'preclinical-1': 'preclinical-a',
    'clinical-1': 'clinical-1d',
    'clinical-2': 'clinical-2a',
    'review-1': 'review-1a',
    'launch-1': 'launch-1b',
    'pv-1': 'pv-1b',
    'pv-2': 'pv-2d'
  },
  mgmt: { 0: 'special-0', 1: 'recruit', 2: 'finance', 3: 'patient', 5: 'patient' },
  side: { 'cash-crisis': 'cash-c' }
};

const fraudPlan = {
  ...expertPlan,
  side: { ...expertPlan.side, 'fabrication-temptation': 'fab-c' }
};

const standardS = simulateFixed('standard', expertPlan, true);
collectReport(standardS);
check(standardS.status === 'pass' && standardS.grade === 'S' && standardS.total === 89, `标准 S 路线预期 S/89，实际 ${standardS.status}/${standardS.grade}/${standardS.total}`);
check(standardS.ending.id === 'patient-guardian', `标准 S 路线预期结局 patient-guardian，实际 ${standardS.ending.id}`);
check(standardS.flags.approvalPath === 'standard' && standardS.flags.bridgeCount === 0, '标准 S 路线应标准获批且零过桥');
check(standardS.flags.sideQuests.includes('patient-letter') && standardS.flags.sideQuests.includes('talent-letter'), '标准 S 路线应触发患者来信与团队离职两条支线');
check(standardS.history.length === 15, '完整一局应有 15 个决策点');
console.log(`固定路线 A｜标准 S 患者路线：${standardS.grade} / ${standardS.total} / ${standardS.ending.title}`);

const standardGold = simulateFixed('standard', goldPlan, true);
collectReport(standardGold);
check(standardGold.status === 'pass' && standardGold.grade === 'S' && standardGold.total === 89, `标准金牌路线预期 S/89，实际 ${standardGold.status}/${standardGold.grade}/${standardGold.total}`);
check(standardGold.ending.id === 'gold-mah', `标准金牌路线预期结局 gold-mah，实际 ${standardGold.ending.id}`);
check(standardGold.flags.bridgeCount === 0, '标准金牌路线不应触发过桥融资');
console.log(`固定路线 B｜标准 S 金牌路线：${standardGold.grade} / ${standardGold.total} / ${standardGold.ending.title}`);

const standardFail = simulateFixed('standard', expertPlan, false);
collectReport(standardFail);
check(standardFail.status === 'pass' && standardFail.grade === 'B' && standardFail.total === 85, `标准试验失败路线预期 B/85，实际 ${standardFail.status}/${standardFail.grade}/${standardFail.total}`);
check(standardFail.flags.approvalPath === 'remediated' && standardFail.flags.bridgeCount === 1, '关键试验失败后应整改获批并触发一次过桥');
check(standardFail.flags.sideQuests.includes('fabrication-temptation'), '关键试验未达终点应触发数据完整性支线');
console.log(`固定路线 C｜关键试验未达终点：${standardFail.grade} / ${standardFail.total} / ${standardFail.ending.title} / ${standardFail.flags.sideQuests.join('、')}`);

for (const [success, expectedTotal, expectedEnding] of [[true, 47, 'trust-crisis'], [false, 42, 'trust-crisis']]) {
  const rush = simulateFixed('standard', rushPlan, success);
  collectReport(rush);
  check(rush.status === 'retry' && rush.grade === 'D' && rush.total === expectedTotal, `抢时间路线（试验${success ? '成功' : '失败'}）预期 D/${expectedTotal}，实际 ${rush.status}/${rush.grade}/${rush.total}`);
  check(rush.ending.id === expectedEnding, `抢时间路线预期结局 ${expectedEnding}，实际 ${rush.ending.id}`);
  check(rush.flags.sideQuests.includes('rival-race'), '抢时间路线应触发竞争对手支线');
  console.log(`固定路线 D｜全面抢时间（试验${success ? '成功' : '失败'}）：${rush.grade} / ${rush.total} / ${rush.ending.title} / 支线 ${rush.flags.sideQuests.join('、')}`);
}

const expertS = simulateFixed('expert', expertTop, true);
collectReport(expertS);
check(expertS.status === 'pass' && expertS.grade === 'S' && expertS.total === 83, `专家 S 路线预期通过 S/83，实际 ${expertS.status}/${expertS.grade}/${expertS.total}`);
check(expertS.ending.id === 'gold-mah', `专家 S 路线预期结局 gold-mah，实际 ${expertS.ending.id}`);
check(expertS.expert.required && expertS.expert.clear && expertS.expert.baseClear, '专家 S 路线应达成专家通关条件');
check(expertS.expert.routes.filter((route) => route.met).length >= 1, '专家 S 路线应至少达成一条极限路线');
console.log(`固定路线 E｜专家 S 路线：${expertS.grade} / ${expertS.total} / ${expertS.ending.title} / 达成路线 ${expertS.expert.routes.filter((route) => route.met).map((route) => route.name).join('、')}`);

const expertGateMiss = simulateFixed('expert', expertPlan, true);
collectReport(expertGateMiss);
check(expertGateMiss.status === 'retry' && expertGateMiss.grade === 'A' && expertGateMiss.total === 85, `专家未达极限线应记 A/85 且待复训，实际 ${expertGateMiss.status}/${expertGateMiss.grade}/${expertGateMiss.total}`);
check(expertGateMiss.ending.id === 'unfinished', `专家未达极限线应落到 unfinished，实际 ${expertGateMiss.ending.id}`);
check(expertGateMiss.expert.required && expertGateMiss.expert.clear === false, '未达专家极限线时 expert.clear 应为 false');
console.log(`固定路线 F｜标准 A 级路线遇到专家门槛：${expertGateMiss.status} / ${expertGateMiss.grade} / ${expertGateMiss.total} / ${expertGateMiss.ending.title}`);

const fraud = simulateFixed('standard', fraudPlan, false);
collectReport(fraud);
check(fraud.status === 'disqualified' && fraud.ending.id === 'fabrication', `数据造假路线应失格并落到 fabrication，实际 ${fraud.status}/${fraud.ending.id}`);
check(fraud.passed === false, '数据造假路线不得计为通关');
console.log(`固定路线 G｜数据造假：${fraud.status} / ${fraud.grade} / ${fraud.total} / ${fraud.ending.title} / 是否通关 ${fraud.passed}`);

/* ------------------------------ 平衡模拟 ------------------------------ */

const randomN = 20000;
const smartN = 4000;
const firstN = 1000;
const stats = {};
for (const difficulty of ['easy', 'standard', 'expert']) {
  stats[difficulty] = {
    random: runPolicy(difficulty, 'random', randomN, 20261228),
    smart: runPolicy(difficulty, 'smart', smartN, 99),
    first: runPolicy(difficulty, 'first', firstN, 4242)
  };
  console.log(line(`${difficulty} 随机`, stats[difficulty].random));
  console.log(line(`${difficulty} 理性短视`, stats[difficulty].smart));
  console.log(line(`${difficulty} 永远第一项`, stats[difficulty].first));
}
stats.standard.expensive = runPolicy('standard', 'expensive', 4000, 12345);
console.log(line('standard 最贵优先', stats.standard.expensive));

check(stats.easy.random.passRate >= 0.50 && stats.easy.random.passRate <= 0.70, `轻松模式随机通关率应在 50%–70%，实际 ${(stats.easy.random.passRate * 100).toFixed(1)}%`);
check(stats.standard.random.passRate >= 0.17 && stats.standard.random.passRate <= 0.30, `标准模式随机通关率应在 17%–30%，实际 ${(stats.standard.random.passRate * 100).toFixed(1)}%`);
check(stats.expert.random.passRate <= 0.005, `专家模式随机通关率应 ≤ 0.5%，实际 ${(stats.expert.random.passRate * 100).toFixed(2)}%`);
check(stats.standard.smart.passRate >= 0.95, `标准模式理性策略通关率应 ≥ 95%，实际 ${(stats.standard.smart.passRate * 100).toFixed(1)}%`);
check(stats.easy.smart.passRate >= 0.95, `轻松模式理性策略通关率应 ≥ 95%，实际 ${(stats.easy.smart.passRate * 100).toFixed(1)}%`);
check(stats.expert.smart.passRate <= 0.02, `专家模式理性策略通关率应 ≤ 2%，实际 ${(stats.expert.smart.passRate * 100).toFixed(1)}%`);
check(stats.standard.smart.passGrades.S === 0 && stats.standard.smart.passGrades.A === 0, '标准模式“理性但短视/成本不敏感”策略不应拿到 S 或 A');
check(stats.standard.expensive.passGrades.S === 0 && stats.standard.expensive.passGrades.A === 0, '标准模式“最贵优先”策略不应拿到 S 或 A');
check(stats.standard.expensive.passRate <= 0.95, `标准模式“最贵优先”策略不应稳定通关，实际 ${(stats.standard.expensive.passRate * 100).toFixed(1)}%`);

const coveredEndings = Object.keys(endingCounts);
const coveredQuests = Object.keys(sideQuestCounts);
const missingEndings = GAME.endings.map((ending) => ending.id).filter((id) => !coveredEndings.includes(id));
const missingQuests = SIDE_QUESTS.map((quest) => quest.id).filter((id) => !coveredQuests.includes(id));
check(missingEndings.length === 0, `应覆盖全部 20 个结局，缺少：${missingEndings.join('、') || '(无)'}`);
check(missingQuests.length === 0, `应覆盖全部 8 条隐藏支线，缺少：${missingQuests.join('、') || '(无)'}`);
check(Object.keys(statusCounts).length === 4 && Object.values(statusCounts).every((count) => count > 0), '模拟与固定路线应覆盖通关/待复训/失格/破产四种状态');

console.log(`\n结局覆盖：${coveredEndings.length} / ${GAME.endings.length} 种；隐藏支线覆盖：${coveredQuests.length} / ${SIDE_QUESTS.length} 条`);
console.log(`结局分布：${GAME.endings.map((ending) => `${ending.id}:${endingCounts[ending.id] || 0}`).join('，')}`);
console.log(`隐藏支线分布：${SIDE_QUESTS.map((quest) => `${quest.id}:${sideQuestCounts[quest.id] || 0}`).join('，')}`);
console.log(`状态覆盖：${Object.entries(statusCounts).map(([key, value]) => `${statusLabels[key] || key}:${value}`).join('，')}`);
console.log('专家模式：3 条极限通关路线为 证据驱动 / 患者驱动 / 全球授权；必须标准获批且零过桥。');

if (failures.length) {
  console.error(`\n✗ 自检失败 ${failures.length} 项：`);
  failures.forEach((message) => console.error(`  - ${message}`));
  process.exit(1);
}
console.log('\n✓ 结构、规则、难度、固定路线、平衡模拟与覆盖度全部通过。');
