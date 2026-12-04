export const weatherWindowMs = 15 * 60_000;

export function getWeatherWindow(timestamp: number) {
  return Math.floor(timestamp / weatherWindowMs) * weatherWindowMs;
}
