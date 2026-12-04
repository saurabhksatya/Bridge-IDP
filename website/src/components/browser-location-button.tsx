"use client";

import { LocateFixed } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

type CoordinateFields = { latitude: string; longitude: string };

type LocationStatus =
  | { kind: "idle" | "locating" | "filled" }
  | { kind: "error"; message: string };

export function useBrowserLocation(
  onLocation: (fields: CoordinateFields) => void,
) {
  const [status, setStatus] = useState<LocationStatus>({ kind: "idle" });
  const requestId = useRef(0);

  useEffect(() => {
    return () => {
      requestId.current += 1;
    };
  }, []);

  function cancelLocation() {
    requestId.current += 1;
    setStatus({ kind: "idle" });
  }

  function requestLocation() {
    if (!window.isSecureContext || !navigator.geolocation) {
      setStatus({
        kind: "error",
        message:
          "Browser location is unavailable on this page. Enter the coordinates manually.",
      });
      return;
    }

    const id = ++requestId.current;
    setStatus({ kind: "locating" });
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (id !== requestId.current) return;
        onLocation({
          latitude: coords.latitude.toFixed(6),
          longitude: coords.longitude.toFixed(6),
        });
        setStatus({ kind: "filled" });
      },
      (error) => {
        if (id !== requestId.current) return;
        const reason =
          error.code === error.PERMISSION_DENIED
            ? "Location access was blocked."
            : error.code === error.TIMEOUT
              ? "Finding your location took too long."
              : "Your current location is unavailable.";
        setStatus({
          kind: "error",
          message: `${reason} Try again or enter the coordinates manually.`,
        });
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 },
    );
  }

  return { status, requestLocation, cancelLocation };
}

export function BrowserLocationButton({
  location,
  disabled,
}: {
  location: ReturnType<typeof useBrowserLocation>;
  disabled?: boolean;
}) {
  const { status, requestLocation, cancelLocation } = location;
  const locating = status.kind === "locating";

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || locating}
          onClick={requestLocation}
        >
          <LocateFixed aria-hidden="true" className="size-4 text-indigo-600" />
          {locating ? "Finding location…" : "Use my location"}
        </Button>
        {locating && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={cancelLocation}
          >
            Cancel
          </Button>
        )}
      </div>
      <div
        role="status"
        className={status.kind === "idle" ? "sr-only" : "mt-2 text-sm"}
      >
        {locating && (
          <p className="text-slate-600">Allow location access if prompted.</p>
        )}
        {status.kind === "filled" && (
          <p className="text-slate-600">
            Check that these coordinates match the bridge before saving.
          </p>
        )}
        {status.kind === "error" && (
          <p className="text-red-700">{status.message}</p>
        )}
      </div>
    </div>
  );
}
