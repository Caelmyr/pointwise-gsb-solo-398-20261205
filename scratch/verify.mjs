import {atBerth, move, replay} from '/workspace/src/voyage.mjs';
import {findChart, phase} from '/workspace/src/channel.mjs';
import {measure} from '/workspace/src/trim.mjs';

const sill = findChart('sill');
const adv = {type:'advance'}, wait={type:'wait'};

// drafts
for (const code of ['T.G','TG.','.GT','G.T']) {
  const m = measure(code);
  console.log(code, 'drafts', m.sections.map(s=>s.draft), 'tops', m.sections.map(s=>s.top));
}

// Fast: T.G straight, standard clock
let r = replay(sill, Array(7).fill(adv));
console.log('fast T.G straight: arrived turn', r.turn, 'load', r.load);
const hit3 = r.history[2].checks[2], hit4 = r.history[4].checks[0];
console.log('bow on sill turn3 depth', hit3.water.depth, 'draft', hit3.draft, '| stern turn4 depth', hit4.water.depth, 'draft', hit4.draft);

// centered plans: one reload then advances, no waits
for (const code of ['.GT','TG.']) {
  const s = replay(sill, [{type:'load',code}, ...Array(7).fill(adv)]);
  console.log('centered', code, 'arrived turn', s.turn, 'load', s.load, 'slot', s.load.indexOf('G'));
  const maxDraft = Math.max(...s.history.flatMap(e=>e.checks.filter(c=>c.water.kind==='sill').map(c=>c.draft)));
  const maxNeed  = Math.max(...s.history.flatMap(e=>e.checks.filter(c=>c.water.kind==='sill').map(c=>c.draft)));
  console.log('  max draft over sill crossings:', maxDraft, '(<=2.25 required)', maxNeed<=2.25);
}

// early clock simulation: depth 2.75 only at phase of turn t where (t+1)%4===3 => t%4===2
function earlyDepth(station, turn) {
  if (station !== 4) return 4;
  return (turn + 1) % 4 === 3 ? 2.75 : 2.25;
}
// walk T.G straight under early regime, check the move the real boat would attempt
let st = atBerth(sill);
for (let t=1; t<=4; t++) {
  const proposed = {position: st.position+1, turn: t, load: st.load};
  const profile = measure(st.load);
  const bad = profile.sections.map((sec,i)=>{
    const station = proposed.position + sec.offset;
    const depth = earlyDepth(station, t);
    return sec.draft > depth ? `sec${i}@${station} draft ${sec.draft} > ${depth}` : null;
  }).filter(Boolean);
  console.log('early regime attempt turn', t, '-> pos', proposed.position, bad.length?('REFUSED '+bad):'ok');
  if (!bad.length) st = proposed;
}
console.log('early clock: boat actually advanced to', st.position, 'clock stays at', st.turn);
