import { createClerkClient } from "@clerk/backend";
import { clerkMiddleware } from "@clerk/express";
import { env } from "./env";

export const clerkClient = env.clerkConfigured
  ? createClerkClient({
      publishableKey: env.clerkPublishableKey,
      secretKey: env.clerkSecretKey,
    })
  : null;

export const clerkMiddlewareHandler = clerkClient
  ? clerkMiddleware({
      publishableKey: env.clerkPublishableKey,
      secretKey: env.clerkSecretKey,
      authorizedParties: [env.appOrigin],
      clerkClient,
    })
  : null;
