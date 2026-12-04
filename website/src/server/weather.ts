import type { bridgeLocationSchema } from "@/app/schema/bridge-location";
import { getWeatherWindow } from "@/lib/weather-window";
import z from "zod";

type Location = z.infer<typeof bridgeLocationSchema>;

const weatherFields = {
  temperature_2m: z.number(),
  relative_humidity_2m: z.number().min(0).max(100),
  rain: z.number().nonnegative(),
  wind_speed_10m: z.number().nonnegative(),
  wind_gusts_10m: z.number().nonnegative(),
  wind_direction_10m: z.number().min(0).max(360),
};
const fields = Object.keys(weatherFields).join(",");
const currentSchema = z.object({
  ...weatherFields,
  showers: z.number().nonnegative(),
  time: z.number().int().positive(),
  interval: z.number().int().positive(),
});
const seriesSchema = z.object({
  time: z.array(z.number().int().positive()),
  temperature_2m: z.array(z.number().nullable()),
  relative_humidity_2m: z.array(z.number().nullable()),
  rain: z.array(z.number().nullable()),
  showers: z.array(z.number().nullable()).optional(),
  wind_speed_10m: z.array(z.number().nullable()),
  wind_gusts_10m: z.array(z.number().nullable()),
  wind_direction_10m: z.array(z.number().nullable()),
});

const forecastUrl = "https://api.open-meteo.com/v1/forecast";
const archiveUrl = "https://archive-api.open-meteo.com/v1/archive";
const dayMs = 24 * 60 * 60_000;
const maxCacheEntries = 256;
const cache = new Map<string, { expiresAt: number; data: Promise<unknown> }>();

function weatherUrl(
  endpoint: string,
  location: Location,
  query: Record<string, string>,
) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams({
    latitude: location.latitude.toFixed(4),
    longitude: location.longitude.toFixed(4),
    timeformat: "unixtime",
    temperature_unit: "celsius",
    wind_speed_unit: "kmh",
    precipitation_unit: "mm",
    cell_selection: "nearest",
    ...query,
  }).toString();
  return url;
}

function fetchWeather(url: URL, revalidate: number) {
  const key = url.toString();
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && now < cached.expiresAt) return cached.data;

  const data = fetch(url, {
    signal: AbortSignal.timeout(6_000),
    next: { revalidate },
  }).then(async (response): Promise<unknown> => {
    if (!response.ok) throw new Error("Weather provider request failed");
    return response.json();
  });
  const entry = { expiresAt: now + revalidate * 1000, data };
  cache.delete(key);
  if (cache.size >= maxCacheEntries) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, entry);
  // Coalesce concurrent calls and give the provider a minute to recover after a failure.
  void data.catch(() => {
    entry.expiresAt = Date.now() + 60_000;
  });
  return data;
}

function weatherEstimate(current: z.infer<typeof currentSchema>) {
  return {
    modeledAt: current.time * 1000,
    intervalMinutes: current.interval / 60,
    temperature: current.temperature_2m,
    humidity: current.relative_humidity_2m,
    rainfall: current.rain + current.showers,
    windSpeed: current.wind_speed_10m,
    windGusts: current.wind_gusts_10m,
    windDirection: current.wind_direction_10m,
  };
}

export async function getCurrentWeather(location: Location) {
  const url = weatherUrl(forecastUrl, location, {
    current: `${fields},showers`,
  });
  const { current } = z
    .object({ current: currentSchema })
    .parse(await fetchWeather(url, 300));
  return weatherEstimate(current);
}

export async function getWeatherForReading(
  location: Location,
  timestamp: number,
) {
  const slot = getWeatherWindow(timestamp);
  if (slot > Date.now()) return null;

  // The hourly reanalysis archive may lag by several days.
  const archived = slot < Date.now() - 7 * dayMs;
  const dateTime = new Date(slot).toISOString();
  const date = dateTime.slice(0, 10);
  const minute = dateTime.slice(0, 16);
  const url = archived
    ? weatherUrl(archiveUrl, location, {
        hourly: fields,
        start_date: date,
        end_date: date,
      })
    : weatherUrl(forecastUrl, location, {
        minutely_15: `${fields},showers`,
        start_minutely_15: minute,
        end_minutely_15: minute,
      });

  const interval = archived ? 3600 : 900;
  const responseKey = archived ? "hourly" : "minutely_15";
  const response = z
    .object({ [responseKey]: seriesSchema })
    .parse(await fetchWeather(url, archived ? dayMs / 1000 : 900));
  const series = response[responseKey];
  if (!series) return null;

  const seconds = Math.floor(slot / 1000 / interval) * interval;
  const index = series.time.indexOf(seconds);
  if (index < 0) return null;

  const sample = currentSchema.safeParse({
    time: seconds,
    interval,
    temperature_2m: series.temperature_2m[index],
    relative_humidity_2m: series.relative_humidity_2m[index],
    rain: series.rain[index],
    showers: series.showers ? series.showers[index] : 0,
    wind_speed_10m: series.wind_speed_10m[index],
    wind_gusts_10m: series.wind_gusts_10m[index],
    wind_direction_10m: series.wind_direction_10m[index],
  });
  return sample.success ? weatherEstimate(sample.data) : null;
}
