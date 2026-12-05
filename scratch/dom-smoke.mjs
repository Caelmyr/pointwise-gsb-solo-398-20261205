import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const ids = ['chart','load','order','status','order-detail','delivery','reload-cargo','advance','wait','undo',
  'clock','diagram','clearance','log','refusal','refusal-summary','refusal-rows','reset','save','open',
  'duty-panel','packet-status','packet-detail','packet-reading','open-packet','permit-status','permit-detail',
  'adopt-centered','adopt-express','duty-handoff','download-csv','download-shift'];

function makeEl(id) {
  return {
    id, value:'', textContent:'', hidden:false, disabled:false, dataset:{},
    children:[],
    add(opt){ this.children.push(opt); },
    addEventListener(ev, fn){ (this._h = this._h || {})[ev] = fn; },
    click(){ this._h?.click?.(); },
    getContext(){ return new Proxy({}, {get:()=>()=>{}}); },
    getBoundingClientRect(){ return {width:800,height:260}; },
    insertRow(){ return {className:'', insertCell(){ return {textContent:''}; }}; },
    replaceChildren(){ this.children = []; },
  };
}
const els = Object.fromEntries(ids.map(id => [id, makeEl(id)]));
const store = new Map();
const sandbox = {
  document:{getElementById:id=>els[id], createElement:()=>makeEl('a')},
  localStorage:{getItem:k=>store.get(k)??null, setItem:(k,v)=>store.set(k,v)},
  Blob: class { constructor(parts){ this.parts=parts; } },
  URL:{createObjectURL:()=>'blob:x', revokeObjectURL(){}},
  console,
};
sandbox.window = sandbox;
sandbox.devicePixelRatio = 1;
sandbox.ResizeObserver = class { observe(){} };
sandbox.Option = class { constructor(label,value){ this.label=label; this.value=value; } };
vm.createContext(sandbox);

const imported = new Map();
async function load(spec) {
  if (imported.has(spec)) return imported.get(spec);
  const path = spec.startsWith('/workspace/') ? spec : '/workspace/src/' + spec.replace('./','');
  const code = readFileSync(path,'utf8').replaceAll("from './", "from '/workspace/src/");
  const mod = new vm.SourceTextModule(code, {context:sandbox, identifier:path});
  imported.set(spec, mod);
  await mod.link(async (s) => load(s));
  await mod.evaluate();
  return mod;
}
const app = readFileSync('/workspace/src/app.mjs','utf8').replaceAll("from './", "from '/workspace/src/");
const entry = new vm.SourceTextModule(app, {context:sandbox, identifier:'app.mjs'});
await entry.link(async (s) => load(s));
await entry.evaluate();

const fire = (id, ev, payload) => els[id]._h[ev]({target: els[id], ...payload});
const assert = (c,m) => { if(!c) throw new Error('FAIL: '+m); console.log('ok -', m); };

assert(els['packet-status'].textContent.includes('Sealed'), 'initial packet shown sealed');
assert(els['adopt-express'].disabled === true, 'express ticket locked while sealed');
assert(els['adopt-centered'].disabled === false, 'centered ticket available while sealed');

fire('adopt-centered','click');
assert(els['permit-status'].textContent.includes('valid'), 'centered permit committed');
fire('advance','click');
assert(els['status'].dataset.bad === 'true', 'advance before reload refused by ticket');
els['load'].value = '.GT';
fire('reload-cargo','click');
assert(els['clock'].textContent.includes('Turn 1'), 'reload consumed turn 1');
for (let i=0;i<7;i++) fire('advance','click');
assert(els['clock'].textContent.includes('Turn 8'), 'arrived turn 8');
assert(els['duty-handoff'].textContent.includes('Gear case slot 1'), 'handoff reports midship slot');
assert(els['packet-status'].textContent.includes('Sealed'), 'packet stayed sealed');

fire('download-csv','click'); fire('download-shift','click');
assert(true, 'CSV and shift downloads do not throw');

fire('save','click');
fire('reset','click');
assert(els['clock'].textContent.includes('Turn 0'), 'reset returns to turn 0');
fire('open','click');
assert(els['clock'].textContent.includes('Turn 8'), 'reopen restores turn 8');
assert(els['packet-status'].textContent.includes('Sealed'), 'reopen restores sealed packet');

fire('reset','click');
els['packet-reading'].value = '2.75';
fire('open-packet','click');
assert(els['packet-status'].textContent.includes('2.75'), 'opened reading 2.75 shown');
assert(els['open-packet'].disabled === true, 'packet cannot be opened again');
assert(els['clock'].textContent.includes('Turn 0'), 'opening did not advance boat clock');
fire('adopt-express','click');
assert(els['permit-status'].textContent.includes('valid'), 'express committed after real deep reading');
for (let i=0;i<7;i++) fire('advance','click');
assert(els['clock'].textContent.includes('Turn 7'), 'express arrives turn 7');
assert(els['duty-handoff'].dataset.state === 'accepted', 'express delivery accepted');

fire('reset','click');
els['packet-reading'].value = '2.25';
fire('open-packet','click');
fire('adopt-express','click');
assert(els['permit-status'].textContent === 'No committed ticket', 'no ticket committed on shallow read');
assert(els['status'].dataset.bad === 'true', 'shallow open surfaces grounding refusal notice');
assert(els['adopt-centered'].disabled === false, 'centered ticket still available after shallow read');

// arch route hides the duty panel controls
els['chart'].value = 'arch';
fire('chart','change');
assert(els['duty-panel'].dataset.active === 'false', 'duty panel inactive on Low Arch');
console.log('\nDOM smoke: all assertions passed');
