export const config = {
  port: Number(process.env.PORT ?? 3001),
  orderExpiryMinutes: Number(process.env.ORDER_EXPIRY_MINUTES ?? 10),
  vatPercent: {
    GB: Number(process.env.VAT_GB_PERCENT ?? 20),
    IE: Number(process.env.VAT_IE_PERCENT ?? 23),
  },
  workerPollMs: 2_000,
  maxEmailAttempts: 5,
};
