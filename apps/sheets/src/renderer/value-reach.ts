/**
 * The highest and lowest of many numbers. `Math.max(...values)` hands every
 * value over as an argument, and past some hundred thousand of them there is no
 * room for that. Like it, these give an infinity when there is nothing.
 */
export function highestOf(values: Iterable<number>): number {
  let highest = -Infinity
  for (const value of values) if (value > highest) highest = value
  return highest
}

export function lowestOf(values: Iterable<number>): number {
  let lowest = Infinity
  for (const value of values) if (value < lowest) lowest = value
  return lowest
}
