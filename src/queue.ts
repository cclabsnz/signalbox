/**
 * Queueing maths.
 *
 * The board's central claim — that waiting grows slowly and then suddenly as a
 * shared step approaches capacity — used to be encoded as an invented exponent
 * (teams^1.35). It isn't an invention: it is what queues do, and the standard
 * results say so. This module is that maths, with nothing fitted to anything.
 *
 * Everything here is a function of three physical quantities a person can
 * argue with in their own units: how much work arrives, how long a step takes,
 * and how many of that step run in parallel.
 */

/**
 * Utilisation — the fraction of a step's capacity that arriving work consumes.
 *
 * Below 1 the step keeps up. At 1 it is saturated and the queue grows without
 * bound; the formulas below are undefined there, so callers get a value capped
 * just short of it.
 */
export const MAX_UTILISATION = 0.995;

export function utilisation(arrivalRate: number, serviceTime: number, servers: number): number {
  if (servers <= 0 || serviceTime <= 0 || arrivalRate <= 0) return 0;
  return Math.min(MAX_UTILISATION, (arrivalRate * serviceTime) / servers);
}

/**
 * Expected time waiting in queue, before service begins.
 *
 * Sakasegawa's approximation for M/M/c, which reduces to the exact M/M/1
 * result rho/(1-rho) * Ts when there is a single server. The rho/(1-rho) term
 * is the whole point: at 50% utilisation a change waits about one service
 * time, at 90% it waits nine, at 95% nineteen. That is the knee, and it comes
 * out of the maths rather than being drawn on.
 *
 * Returns the wait in whatever unit serviceTime is expressed in.
 */
export function expectedWait(arrivalRate: number, serviceTime: number, servers: number): number {
  const c = Math.max(1, Math.round(servers));
  const rho = utilisation(arrivalRate, serviceTime, c);
  if (rho <= 0) return 0;
  const exponent = Math.sqrt(2 * (c + 1)) - 1;
  return (Math.pow(rho, exponent) / (c * (1 - rho))) * serviceTime;
}

/** Wait plus the service itself — how long the step takes end to end. */
export function expectedTimeInSystem(arrivalRate: number, serviceTime: number, servers: number): number {
  return expectedWait(arrivalRate, serviceTime, servers) + serviceTime;
}

/**
 * Little's Law: the amount of work sitting in a queue is arrival rate times
 * wait. Used to express contention as changes-in-flight rather than a score.
 */
export function queueLength(arrivalRate: number, wait: number): number {
  return arrivalRate * wait;
}

/**
 * Pairwise communication paths across n teams — n(n-1)/2.
 *
 * Brooks's point in The Mythical Man-Month: adding people adds links faster
 * than it adds hands. Coordination is the one dimension that isn't a queue, and
 * this is the standard result for why it grows superlinearly.
 */
export function communicationPaths(n: number): number {
  const t = Math.max(0, Math.floor(n));
  return (t * (t - 1)) / 2;
}
