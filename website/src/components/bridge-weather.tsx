"use client";

import {
  Activity,
  CloudSun,
  Droplet,
  RefreshCw,
  Thermometer,
  Umbrella,
  Wind,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  getVibrationContext,
  type CurrentWeather,
  type VibrationReading,
} from "@/lib/vibration-context";
import { getWeatherWindow } from "@/lib/weather-window";
import { api } from "@/trpc/react";

type Location = { latitude: number; longitude: number };

export function BridgeWeather({
  location,
  reading,
}: {
  location: Location | null;
  reading?: VibrationReading | null;
}) {
  const preview = reading === undefined;
  const readingTime = reading ? new Date(reading.createdAt).getTime() : NaN;
  const at = Number.isFinite(readingTime)
    ? getWeatherWindow(readingTime)
    : undefined;
  const enabled = location !== null && (preview || at !== undefined);
  const weather = api.bridge.currentWeather.useQuery(
    { ...(location ?? { latitude: 0, longitude: 0 }), at },
    {
      enabled,
      staleTime: preview ? 5 * 60_000 : Infinity,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      retry: false,
    },
  );
  const data = enabled ? weather.data : undefined;

  return (
    <div className="space-y-4">
      {location && (
        <section
          aria-label="Local weather"
          className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-slate-900"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <CloudSun aria-hidden="true" className="size-4 text-sky-700" />
              {preview ? "Current weather" : "Weather at latest reading"}
            </h3>
            <span className="text-xs text-slate-600 tabular-nums">
              {location.latitude.toFixed(4)}°, {location.longitude.toFixed(4)}°
            </span>
          </div>

          {!enabled && (
            <p className="text-sm text-slate-600">
              Waiting for a timestamped sensor reading.
            </p>
          )}
          {enabled && weather.isError && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p role="status" className="text-sm text-slate-700">
                {data
                  ? "Refresh failed. Showing the last estimate."
                  : "Weather is temporarily unavailable."}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={weather.isFetching}
                onClick={() => void weather.refetch()}
              >
                <RefreshCw aria-hidden="true" className="size-4" />
                Retry
              </Button>
            </div>
          )}
          {enabled && weather.isPending && (
            <p role="status" className="text-sm text-slate-600">
              Loading local weather…
            </p>
          )}
          {data === null && (
            <p role="status" className="text-sm text-slate-600">
              No weather estimate is available for this reading.
            </p>
          )}
          {data && <WeatherMetrics weather={data} />}
        </section>
      )}
      {reading !== undefined && (
        <VibrationContext reading={reading} weather={data ?? undefined} />
      )}
    </div>
  );
}

function WeatherMetrics({ weather }: { weather: CurrentWeather }) {
  const direction = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][
    Math.round(weather.windDirection / 45) % 8
  ];
  const metrics = [
    {
      label: "Temperature",
      value: `${weather.temperature} °C`,
      Icon: Thermometer,
    },
    { label: "Humidity", value: `${weather.humidity}%`, Icon: Droplet },
    {
      label: "Rain",
      value:
        weather.rainfall > 0
          ? `Rain · ${Number(weather.rainfall.toFixed(2))} mm`
          : "No rain",
      Icon: Umbrella,
    },
    {
      label: "Wind / gusts",
      value: `${weather.windSpeed} / ${weather.windGusts} km/h ${direction}`,
      Icon: Wind,
    },
  ];

  return (
    <>
      <dl className="grid grid-cols-2 gap-2">
        {metrics.map(({ label, value, Icon }) => (
          <div key={label} className="rounded-lg bg-white p-2.5">
            <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <Icon aria-hidden="true" className="size-3.5 text-sky-700" />
              {label}
            </dt>
            <dd className="mt-1 text-sm font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-slate-600">
        <a
          className="underline underline-offset-2"
          href="https://open-meteo.com/"
        >
          Open-Meteo
        </a>
        {" model estimate · "}
        <time dateTime={new Date(weather.modeledAt).toISOString()}>
          {new Date(weather.modeledAt)
            .toISOString()
            .slice(0, 16)
            .replace("T", " ")}{" "}
          UTC
        </time>
        {" · Rain over "}
        {weather.intervalMinutes} min
      </p>
    </>
  );
}

function VibrationContext({
  reading,
  weather,
}: {
  reading: VibrationReading | null;
  weather: CurrentWeather | undefined;
}) {
  const { level, elevated, timing, factors } = getVibrationContext(
    reading,
    weather,
  );

  return (
    <section
      aria-label="Vibration analysis"
      className="space-y-3 rounded-xl border border-slate-200 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Activity aria-hidden="true" className="size-4 text-indigo-600" />
          Vibration analysis
        </h3>
        <span
          className={`rounded-full px-2 py-1 text-xs font-medium ${elevated ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700"}`}
        >
          {level}
        </span>
      </div>
      {elevated && (
        <>
          <p className="text-sm text-slate-700">
            Latest reading crossed the monitor’s RMS vibration threshold.
          </p>
          {factors.length > 0 && (
            <ul
              aria-label="Possible contributing factors"
              className="space-y-2"
            >
              {factors.map(({ title, detail }) => (
                <li
                  key={title}
                  className="rounded-lg bg-slate-50 p-2.5 text-sm text-slate-700"
                >
                  <p className="font-semibold text-slate-900">{title}</p>
                  <p className="mt-1">{detail}</p>
                </li>
              ))}
            </ul>
          )}
          {timing && <p className="text-sm text-slate-700">{timing}</p>}
          <p className="text-xs text-slate-600">
            These readings can suggest possible contributors. Determining the
            cause requires on-site evidence.
          </p>
        </>
      )}
    </section>
  );
}
