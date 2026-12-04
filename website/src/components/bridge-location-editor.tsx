"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { MapPin } from "lucide-react";
import { bridgeLocationFormSchema } from "@/app/schema/bridge-location";
import {
  BrowserLocationButton,
  useBrowserLocation,
} from "@/components/browser-location-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/trpc/react";

export function BridgeLocationEditor({
  bridgeId,
  latitude,
  longitude,
}: {
  bridgeId: string;
  latitude: number | null;
  longitude: number | null;
}) {
  const router = useRouter();
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<{ latitude: string; longitude: string }>();
  const browserLocation = useBrowserLocation((coordinates) => {
    setDraft(coordinates);
    setError(null);
  });
  const coordinates = draft ?? {
    latitude: latitude?.toString() ?? "",
    longitude: longitude?.toString() ?? "",
  };
  const updateLocation = api.bridge.updateLocation.useMutation({
    onSuccess() {
      setOpen(false);
      router.refresh();
    },
    onError() {
      setError("Could not save coordinates. Please try again.");
    },
  });
  const hasLocation = latitude !== null && longitude !== null;

  return (
    <details
      open={open}
      onToggle={(event) => {
        const isOpen = event.currentTarget.open;
        setOpen(isOpen);
        if (!isOpen) {
          browserLocation.cancelLocation();
          setDraft(undefined);
          setError(null);
        }
      }}
      className="rounded-xl border border-slate-200 p-3"
    >
      <summary className="cursor-pointer text-sm font-medium text-indigo-700">
        <span className="inline-flex items-center gap-2">
          <MapPin aria-hidden="true" className="size-4" />
          {hasLocation
            ? "Edit coordinates"
            : "Add coordinates for local weather"}
        </span>
      </summary>
      {open && (
        <form
          className="mt-3 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            const values = new FormData(event.currentTarget);
            const result = bridgeLocationFormSchema.safeParse({
              latitude: values.get("latitude"),
              longitude: values.get("longitude"),
            });
            if (!result.success) {
              setError(
                result.error.issues.map((issue) => issue.message).join(". "),
              );
              return;
            }
            browserLocation.cancelLocation();
            updateLocation.mutate({ bridgeId, ...result.data });
          }}
        >
          <p className="text-sm text-slate-600">
            Enter the bridge location in decimal degrees.
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(["latitude", "longitude"] as const).map((name) => (
              <div key={name} className="space-y-1">
                <Label htmlFor={`${id}-${name}`} className="capitalize">
                  {name}
                </Label>
                <Input
                  id={`${id}-${name}`}
                  name={name}
                  value={coordinates[name]}
                  onChange={(event) => {
                    browserLocation.cancelLocation();
                    setDraft({ ...coordinates, [name]: event.target.value });
                  }}
                  required
                />
              </div>
            ))}
          </div>
          <BrowserLocationButton
            location={browserLocation}
            disabled={updateLocation.isPending}
          />
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <Button type="submit" size="sm" disabled={updateLocation.isPending}>
            {updateLocation.isPending ? "Saving…" : "Save coordinates"}
          </Button>
        </form>
      )}
    </details>
  );
}
