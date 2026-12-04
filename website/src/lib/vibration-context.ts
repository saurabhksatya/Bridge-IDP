import type { getCurrentWeather } from "@/server/weather";

export type CurrentWeather = Awaited<ReturnType<typeof getCurrentWeather>>;

export interface VibrationReading {
  createdAt: string | Date;
  rmsAccel?: number;
  weight: number;
}

export function getVibrationContext(
  reading: VibrationReading | null,
  weather: CurrentWeather | undefined,
) {
  const rms = reading?.rmsAccel;
  if (rms == null || !Number.isFinite(rms) || rms < 0) {
    return {
      level: "Awaiting vibration data",
      elevated: false,
      timing: null,
      factors: [],
    };
  }

  // Match the RMS bands used by the device ingestion service.
  const level =
    rms > 0.15
      ? "High vibration"
      : rms > 0.08
        ? "Elevated vibration"
        : "Below vibration alert threshold";
  const elevated = rms > 0.08;
  const factors: { title: string; detail: string }[] = [];
  let timing: string | null = null;

  if (elevated && reading) {
    const readingTime = new Date(reading.createdAt).getTime();
    if (!weather) {
      timing = "A weather estimate is needed to check for nearby wind or rain.";
    } else if (
      !Number.isFinite(readingTime) ||
      readingTime < weather.modeledAt ||
      readingTime >= weather.modeledAt + weather.intervalMinutes * 60_000
    ) {
      timing =
        "The weather estimate falls outside the matching time window for this reading.";
    } else {
      // FHWA describes rain–wind excitation in stay cables around 8–15 m/s.
      if (
        weather.rainfall > 0 &&
        weather.windSpeed >= 28.8 &&
        weather.windSpeed <= 54
      ) {
        factors.push({
          title: "Rain and wind on stay cables",
          detail: `Rain coincided with winds of ${weather.windSpeed} km/h. If this bridge has stay cables, water flowing along the cables can change how wind acts on them and amplify oscillation.`,
        });
      }

      // Display heuristic for investigating gusts, independent of sensor alerts.
      if (weather.windGusts >= 40) {
        factors.push({
          title: "Wind gusts",
          detail: `Estimated gusts reached ${weather.windGusts} km/h. Fluctuating wind loads can excite exposed parts of the bridge. Compare with wind measurements at the bridge if available.`,
        });
      }

      if (factors.length === 0) {
        factors.push({
          title: "Possible structural fault",
          detail:
            "Loose connections or worn bearings could contribute to the vibration. If elevated readings recur in calm conditions, have a qualified bridge inspector review them.",
        });
        timing =
          "The nearby weather estimate shows no clear wind or rain pattern associated with this reading.";
      }
    }

    if (reading.weight > 130) {
      factors.push({
        title: "Elevated load",
        detail: `The load sensor measured ${reading.weight.toFixed(1)} g at the same time. Moving loads can excite the deck. Compare the vibration spike with vehicle or load activity.`,
      });
    }
  }

  return { level, elevated, timing, factors };
}
