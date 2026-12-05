import {assign} from './cargo.mjs';
import {cwMoment, cwStart} from './rail.mjs';

export function measure(code, cw = cwStart) {
  const items = assign(code);
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  const cargoMoment = items[2].weight - items[0].weight;
  // The counterweight mass is already inside the baseline draft; only its
  // lever arm adds a moment. Tail -1 / Mid 0 / Head +1 times rail factor 2.
  const railDistance = Number.isInteger(cw) ? cw : cwStart;
  const counterMoment = cwMoment(railDistance);
  const moment = cargoMoment + counterMoment;
  const centerDraft = 1 + total / 4;
  const sections = items.map((item, index) => {
    const offset = index - 1;
    const draft = centerDraft + offset * moment / 4;
    return {offset, item, draft, top: 3 - draft + item.rise};
  });
  return {total, cargoMoment, cw: railDistance, counterMoment, moment, centerDraft, sections};
}
