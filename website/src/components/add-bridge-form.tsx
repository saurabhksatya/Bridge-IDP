"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { type z } from "zod";
import { MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { toast } from "sonner";
import { useState } from "react";
import { addBridgeFormSchema } from "@/app/schema/add-bridge";
import { bridgeLocationFormSchema } from "@/app/schema/bridge-location";
import { BridgeWeather } from "@/components/bridge-weather";
import {
  BrowserLocationButton,
  useBrowserLocation,
} from "@/components/browser-location-button";
import { api } from "@/trpc/react";

export function AddBridgeForm() {
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const addBridgeMutation = api.bridge.addBridge.useMutation({
    onSuccess() {
      toast.success("Bridge added successfully!");
      form.reset();
      setPreviewKey(null);
    },
    onError() {
      toast.error("Failed to add bridge. Please try again.");
    },
  });

  const form = useForm<z.input<typeof addBridgeFormSchema>>({
    resolver: zodResolver(addBridgeFormSchema, undefined, { raw: true }),
    defaultValues: {
      bridgeName: "",
      bridgeId: "",
      bridgeSecret: "",
      latitude: "",
      longitude: "",
    },
  });

  const browserLocation = useBrowserLocation((coordinates) => {
    setPreviewKey(null);
    form.setValue("latitude", coordinates.latitude, {
      shouldDirty: true,
      shouldValidate: true,
    });
    form.setValue("longitude", coordinates.longitude, {
      shouldDirty: true,
      shouldValidate: true,
    });
  });

  const [latitude, longitude] = form.watch(["latitude", "longitude"]);
  const location = bridgeLocationFormSchema.safeParse({ latitude, longitude });
  const locationKey = location.success ? JSON.stringify(location.data) : null;

  function previewWeather() {
    if (locationKey) {
      setPreviewKey(locationKey);
    } else {
      void form.trigger(["latitude", "longitude"], { shouldFocus: true });
    }
  }

  function onSubmit(data: z.input<typeof addBridgeFormSchema>) {
    browserLocation.cancelLocation();
    addBridgeMutation.mutate(addBridgeFormSchema.parse(data));
  }

  return (
    <Card className="m-4 w-full max-w-xl sm:m-8">
      <CardHeader className="text-center">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-lg bg-gradient-to-tr from-indigo-500 to-blue-500 shadow-lg">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-primary-foreground"
          >
            <path d="M12 2v20" />
            <path d="M2 12h20" />
          </svg>
        </div>
        <CardTitle className="text-xl font-semibold tracking-tight">
          Add New Bridge
        </CardTitle>
        <CardDescription className="text-muted-foreground">
          Enter your bridge credentials and location to start monitoring.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="flex flex-col gap-5"
          >
            <FormField
              control={form.control}
              name="bridgeName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Bridge Name</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Enter bridge name"
                      className="h-10"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="bridgeId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Bridge ID</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Enter bridge ID"
                      className="h-10"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="bridgeSecret"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Bridge Secret</FormLabel>
                  <FormControl>
                    <Input
                      type="text"
                      placeholder="Enter bridge secret"
                      className="h-10"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <fieldset className="space-y-3 rounded-xl border bg-slate-50/70 p-4">
              <legend className="flex items-center gap-2 px-1 text-sm font-semibold">
                <MapPin aria-hidden="true" className="size-4 text-indigo-600" />
                Bridge location
              </legend>
              <p className="text-sm text-slate-600">
                Coordinates in decimal degrees let Open-Meteo estimate weather
                near the bridge.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {(["latitude", "longitude"] as const).map((name) => (
                  <FormField
                    key={name}
                    control={form.control}
                    name={name}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="capitalize">{name}</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            onChange={(event) => {
                              browserLocation.cancelLocation();
                              field.onChange(event);
                            }}
                            className="h-10 bg-white"
                            placeholder={
                              name === "latitude" ? "19.0760" : "72.8777"
                            }
                          />
                        </FormControl>
                        <FormDescription>
                          {name === "latitude"
                            ? "−90° to 90°"
                            : "−180° to 180°"}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ))}
              </div>
              <BrowserLocationButton
                location={browserLocation}
                disabled={addBridgeMutation.isPending}
              />
              {location.success && previewKey === locationKey ? (
                <BridgeWeather location={location.data} />
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={previewWeather}
                >
                  Preview weather
                </Button>
              )}
            </fieldset>
            {addBridgeMutation.isError && (
              <p
                role="alert"
                className="w-full text-center text-sm font-semibold text-red-700"
              >
                Failed to add bridge. Check your credentials and try again.
              </p>
            )}
            <Button
              type="submit"
              size="lg"
              className="mt-1 w-full bg-gradient-to-tr from-indigo-500 to-blue-500 shadow-lg"
              disabled={addBridgeMutation.isPending}
            >
              {addBridgeMutation.isPending ? (
                <span className="flex items-center gap-2">
                  <svg
                    className="size-4 animate-spin"
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                    />
                  </svg>
                  Adding Bridge...
                </span>
              ) : (
                "Add Bridge"
              )}
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
