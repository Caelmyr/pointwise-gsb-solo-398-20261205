import {assign} from './cargo.mjs';

export function measure(code) {
  const items = assign(code);
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  const moment = items[2].weight - items[0].weight;
  const centerDraft = 1 + total / 4;
  const sections = items.map((item, index) => {
    const offset = index - 1;
    const draft = centerDraft + offset * moment / 4;
    return {offset, item, draft, top:3 - draft + item.rise};
  });
  return {total, moment, centerDraft, sections};
}
