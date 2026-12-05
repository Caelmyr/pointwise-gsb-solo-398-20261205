#!/usr/bin/env node
// Trim Dock 共享卸货位排班样例。
// 运行: node scripts/dock-sample.mjs
// 纯逻辑演示: 两条已有航次 (Low Arch / Low Sill) 共用一个卸货位,
// 码头收一单占两拍; 本脚本打印第七拍同到样例, 以及三种扰动后的重算结果。

import {
  arrange, reasonMessage, PRESETS, notableChecks,
  SERVICE_TURNS, BACKUP_TURNS,
} from '../src/dock.mjs';

const line = '─'.repeat(72);
const double = '═'.repeat(72);

function fmtWindow(reservation) {
  if (reservation?.start == null) return '无可行窗口（船迹未到港）';
  const dock = reservation.dock === 'main' ? '主码头' : '备用点';
  return `${dock} 第 ${reservation.start}–${reservation.end} 拍（占 ${reservation.duration} 拍，等待 ${reservation.waitBeats ?? 0} 拍）`;
}

function printTracks(result) {
  for (const [id, track] of result.tracks) {
    const name = id === 'sill' ? 'Low Sill 船（从 Low Sill 出）' : 'Low Arch 船（从 Low Arch 出）';
    if (!track.ok) {
      console.log(`  · ${name}: 出发拍 ${track.departure}，船迹被拒`);
      console.log(`    首次拒绝发生在全局第 ${track.failure.globalTurn} 拍: ${track.failure.reason}`);
      continue;
    }
    console.log(`  · ${name}: 载货码 ${track.startLoad}，出发拍 ${track.departure}，`
      + `本地 ${track.arrivalLocal} 拍走完 7 个前进拍，全局第 ${track.arrivalGlobal} 拍到港（卸货位 7）`);
    const crossings = notableChecks(track);
    const evidence = crossings.map(r => {
      const value = r.kind === 'arch'
        ? `${r.region}@${r.station} 顶高 ${r.top} / 净高 ${r.ceiling}`
        : `${r.region}@${r.station} 吃水 ${r.draft} / 水深 ${r.depth}（潮相 ${r.tide}）`;
      return `第${r.globalTurn}拍 ${value}${r.reason ? ` ✗ ${r.reason}` : ' ✓'}`;
    });
    for (const item of evidence) console.log(`      ${item}`);
  }
}

function printResult(title, controls, note = '') {
  const result = arrange(controls);
  console.log(`\n${double}`);
  console.log(`【${title}】${note ? `  (${note})` : ''}`);
  console.log(double);
  printTracks(result);

  console.log('  排班结果:');
  for (const outcome of result.outcomes) {
    const orderName = outcome.orderId === 'promise'
      ? '承诺单 promise（Low Sill，到货承诺第 9 拍，无槽位要求）'
      : '直卸单 stern（Low Arch，要求齿轮箱在艉槽 0，承诺第 10 拍）';
    console.log(`  ◆ ${orderName}`);
    console.log(`    实际到港: ${outcome.arrivalBeat == null ? '未到港' : `第 ${outcome.arrivalBeat} 拍`}；`
      + `当前货位直卸: ${outcome.slot.required ? (outcome.slot.directReady ? `是（${outcome.slot.slotName}=${outcome.slot.heldName}）` : `否（${outcome.slot.slotName}=${outcome.slot.heldName}）`) : '不要求'}`);
    console.log(`    安排: ${fmtWindow(outcome.reservation)}；预约复验: ${outcome.reservation?.verification?.verified ? '通过' : '未通过/未复验'}`);
    console.log(`    结论: ${outcome.delivered ? '✅ 可交（已复验卸货）' : '❌ 未安排交付'}`);
    for (const reason of outcome.reasons) {
      console.log(`      原因: ${reasonMessage(reason, 'zh')}`);
    }
    const diag = result.diagnoses.find(d => d.orderId === outcome.orderId);
    if (diag && diag.reasons.length && diag.code !== outcome.status) {
      for (const reason of diag.reasons) {
        if (!outcome.reasons.some(r => r.code === reason.code)) {
          console.log(`      结构诊断: ${reasonMessage(reason, 'zh')}`);
        }
      }
    }
  }

  if (result.ledger.length) {
    console.log('  转手记录（备用点二次搬运，明确留痕）:');
    for (const xfer of result.ledger) {
      console.log(`    · ${xfer.id} | 第 ${xfer.openedBeat}–${xfer.closedBeat} 拍 | 单 ${xfer.orderId} / 船 ${xfer.shipId} | 货物 ${xfer.cargo}`);
      console.log(`      ${xfer.fromPoint}  →  ${xfer.toPoint}`);
    }
  } else {
    console.log('  转手记录: 无（两单均未走备用点，或无有效搬运）');
  }

  console.log(`  汇总: 可交 ${result.delivered.length}/${result.outcomes.length} 单 —— ${result.delivered.join('、') || '无'}`);
  return result;
}

console.log('Trim Dock · 共用卸货位排班样例');
console.log(`规则: 主码头收一单固定占 ${SERVICE_TURNS} 拍；备用点二次搬运占 ${BACKUP_TURNS} 拍并生成转手记录；预约须按实际船迹复验后才算卸货。`);

printResult('样例：两船相同的第七拍到港', PRESETS.sample7.controls,
  'Low Sill 默认载货 T.G 直航 7 拍；Low Arch 以 G.T（齿轮箱在艉）起航，7 拍越过拱门');

printResult('扰动 1：换一艘的出发拍（Low Sill 改到第 1 拍出发）', PRESETS.shiftSill.controls,
  '全局潮时随出发拍平移，第 3 个前进拍在全局第 4 拍遇低潮');

printResult('扰动 2：堵住备用点', PRESETS.blockBackup.controls,
  '两单同到第 7 拍，主码头两单串行，第二单第 11 拍才完成');

printResult('扰动 3：缩短承诺（承诺单截止提前到第 8 拍）', PRESETS.shortenPromise.controls,
  '到港第 7 拍 + 固定两拍收单 = 最早第 9 拍卸完');

console.log(`\n${line}`);
console.log('其余可调项: 两船各自出发拍(0–24)、承诺截止拍、备用点开关、预约复验开关。');
console.log('交互界面: 启动静态站后打开 index.html 底部 “Shared dock scheduler” 面板。');
console.log('单元测试: node --test --test-reporter=tap');
