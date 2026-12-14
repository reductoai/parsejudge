import { scaleLog } from "d3-scale";

export const priceAxis = (prices: readonly number[], left: number, right: number) => {
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const scale = scaleLog().domain([min, max]).range([left, right]);
  const ticks = [min];
  if (max !== min) {
    let previous = min;
    for (const price of scale.ticks()) {
      if (scale(price) - scale(previous) < 52 || right - scale(price) < 52) continue;
      ticks.push(price);
      previous = price;
    }
    ticks.push(max);
  }
  return { scale, ticks };
};
