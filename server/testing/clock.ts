export interface Clock {
  now(): Date;
}
export const systemClock: Clock = { now: () => new Date() };
export function controlledClock(initial: string) {
  let time = new Date(initial).getTime();
  if (!Number.isFinite(time)) throw new Error('Invalid clock time');
  return {
    now: () => new Date(time),
    advance: (milliseconds: number) => {
      if (!Number.isFinite(milliseconds) || milliseconds < 0) throw new Error('Invalid advance');
      time += milliseconds;
    },
  };
}
