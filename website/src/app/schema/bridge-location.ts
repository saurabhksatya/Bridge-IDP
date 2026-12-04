import z from "zod";

export const bridgeLocationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

function coordinateInput(label: string, limit: number) {
  return z
    .string()
    .trim()
    .min(1, `Enter a ${label.toLowerCase()}`)
    .regex(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/, "Use decimal degrees")
    .transform(Number)
    .pipe(
      z
        .number()
        .min(-limit, `${label} must be at least −${limit}°`)
        .max(limit, `${label} cannot exceed ${limit}°`),
    );
}

export const bridgeLocationFormSchema = z.object({
  latitude: coordinateInput("Latitude", 90),
  longitude: coordinateInput("Longitude", 180),
});
