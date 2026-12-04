import { addBridgeSchema } from "@/app/schema/add-bridge";
import { bridgeLocationSchema } from "@/app/schema/bridge-location";
import { getCurrentWeather, getWeatherForReading } from "@/server/weather";
import { TRPCError } from "@trpc/server";
import { createTRPCRouter, protectedProcedure } from "../trpc";
import z from "zod";

// await prisma.$queryRaw`
//   SELECT *
//   FROM (
//     SELECT *, ROW_NUMBER() OVER (ORDER BY id) as rn
//     FROM "YourModelName"
//   ) AS subquery
//   WHERE rn % ${n} = 0;
// `;

export const bridgeRouter = createTRPCRouter({
  addBridge: protectedProcedure
    .input(addBridgeSchema)
    .mutation(async ({ ctx, input }) => {
      const { bridgeName, bridgeId, bridgeSecret, latitude, longitude } = input;

      const bridge = await ctx.db.bridge.findFirst({
        where: {
          id: bridgeId,
          secretKey: bridgeSecret,
        },
      });

      if (!bridge) throw new Error("Bridge not found");

      if (bridge.userId) throw new Error("Bridge already registered");

      await ctx.db.bridge.update({
        where: {
          id: bridgeId,
          userId: null,
          secretKey: bridgeSecret,
        },
        data: {
          name: bridgeName,
          userId: ctx.session.user.id,
          latitude,
          longitude,
        },
      });

      return {
        success: true,
      };
    }),

  updateLocation: protectedProcedure
    .input(bridgeLocationSchema.extend({ bridgeId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { bridgeId, ...location } = input;
      const { count } = await ctx.db.bridge.updateMany({
        where: { id: bridgeId, userId: ctx.session.user.id },
        data: location,
      });

      if (count === 0) throw new TRPCError({ code: "NOT_FOUND" });
      return location;
    }),

  currentWeather: protectedProcedure
    .input(
      bridgeLocationSchema.extend({
        at: z.number().int().positive().optional(),
      }),
    )
    .query(async ({ input }) => {
      try {
        return await (input.at === undefined
          ? getCurrentWeather(input)
          : getWeatherForReading(input, input.at));
      } catch {
        throw new TRPCError({
          code: "BAD_GATEWAY",
          message: "Weather is temporarily unavailable.",
        });
      }
    }),

  bridgeData: protectedProcedure
    .input(
      z.object({
        bridgeId: z.string(),
        timestamp: z.date(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const { bridgeId, timestamp } = input;
      const bridge = await ctx.db.bridge.findFirst({
        where: {
          id: bridgeId,
        },
      });

      if (!bridge) throw new Error("Bridge not found");

      if (bridge.userId !== ctx.session.user.id)
        throw new Error("Unauthorized");

      const records = await ctx.db.records.findMany({
        where: {
          bridgeId: bridgeId,
          createdAt: {
            gte: timestamp,
          },
        },
        orderBy: {
          createdAt: "asc",
        },
        select: {
          id: true,
          createdAt: true,
          weight: true,
          peakAccel: true,
          rmsAccel: true,
          frequency: true,
          status: true,
        },
        take: 1000,
      });

      return records.map((record) => ({
        ...record,
        createdAt: record.createdAt.toISOString(),
      }));
    }),

  getUserBridges: protectedProcedure.query(async ({ ctx }) => {
    const bridges = await ctx.db.bridge.findMany({
      where: {
        userId: ctx.session.user.id,
      },
      orderBy: {
        createdAt: "desc",
      },
    });
    return bridges;
  }),
});
