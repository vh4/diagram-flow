import { eq } from "drizzle-orm";
import {
  aiUsageEvents,
  conversations,
  diagramVersions,
  diagrams,
  flowProposals,
  prdAiUsageEvents,
  prdConversations,
  prdDocumentVersions,
  prdDocuments,
  prdProjects,
  prdProposals,
  user as userTable,
  workspaces,
} from "@wb/db";
import { clerkClient } from "../clerk";
import { db } from "../db";
import { AppError } from "../lib/errors";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
}

const PROFILE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 500;
const LEGACY_DEMO_EMAIL = "jordan@workflowbuilder.demo";
const profileCache = new Map<string, { profile: AuthUser; expiresAt: number }>();

function isNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { status?: unknown; statusCode?: unknown };
  return candidate.status === 404 || candidate.statusCode === 404;
}

async function claimLegacyDemoData(
  legacyUserId: string,
  profile: AuthUser,
  emailVerified: boolean,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.insert(userTable).values({
      id: profile.id,
      name: profile.name,
      email: profile.email,
      emailVerified,
      image: profile.image,
    });
    await tx.update(workspaces).set({ ownerId: profile.id }).where(eq(workspaces.ownerId, legacyUserId));
    await tx.update(diagrams).set({ updatedBy: profile.id }).where(eq(diagrams.updatedBy, legacyUserId));
    await tx
      .update(diagramVersions)
      .set({ createdBy: profile.id })
      .where(eq(diagramVersions.createdBy, legacyUserId));
    await tx
      .update(conversations)
      .set({ createdBy: profile.id })
      .where(eq(conversations.createdBy, legacyUserId));
    await tx.update(flowProposals).set({ resolvedBy: profile.id }).where(eq(flowProposals.resolvedBy, legacyUserId));
    await tx.update(aiUsageEvents).set({ userId: profile.id }).where(eq(aiUsageEvents.userId, legacyUserId));
    await tx.update(prdProjects).set({ ownerId: profile.id }).where(eq(prdProjects.ownerId, legacyUserId));
    await tx
      .update(prdDocuments)
      .set({ updatedBy: profile.id })
      .where(eq(prdDocuments.updatedBy, legacyUserId));
    await tx
      .update(prdDocumentVersions)
      .set({ createdBy: profile.id })
      .where(eq(prdDocumentVersions.createdBy, legacyUserId));
    await tx
      .update(prdConversations)
      .set({ createdBy: profile.id })
      .where(eq(prdConversations.createdBy, legacyUserId));
    await tx.update(prdProposals).set({ resolvedBy: profile.id }).where(eq(prdProposals.resolvedBy, legacyUserId));
    await tx
      .update(prdAiUsageEvents)
      .set({ userId: profile.id })
      .where(eq(prdAiUsageEvents.userId, legacyUserId));
    await tx.delete(userTable).where(eq(userTable.id, legacyUserId));
  });
}

export async function resolveAuthUser(clerkUserId: string): Promise<AuthUser> {
  const now = Date.now();
  const cached = profileCache.get(clerkUserId);
  if (cached && cached.expiresAt > now) {
    return cached.profile;
  }

  if (!clerkClient) {
    throw new AppError("SERVICE_UNAVAILABLE", "Authentication is not configured.");
  }

  let clerkUser;
  try {
    clerkUser = await clerkClient.users.getUser(clerkUserId);
  } catch (error) {
    if (isNotFoundError(error)) {
      throw new AppError("UNAUTHENTICATED", "Sign in to continue.");
    }
    throw error;
  }

  const primaryEmail = clerkUser.primaryEmailAddress;
  const email = primaryEmail?.emailAddress ?? clerkUser.emailAddresses[0]?.emailAddress ?? `${clerkUserId}@users.noreply.clerk`;
  const name =
    [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ").trim() ||
    clerkUser.fullName ||
    clerkUser.username ||
    email.split("@")[0] ||
    "Member";
  const emailVerified =
    primaryEmail?.verification?.status === "verified" ||
    clerkUser.emailAddresses.some((address) => address.verification?.status === "verified");
  const image = clerkUser.imageUrl || null;

  const profile: AuthUser = { id: clerkUserId, name, email, image };

  const localUsers = await db.select({ id: userTable.id, email: userTable.email }).from(userTable);
  const existing = localUsers.find((row) => row.id === clerkUserId);
  if (existing) {
    await db
      .update(userTable)
      .set({ name, email, emailVerified, image, updatedAt: new Date() })
      .where(eq(userTable.id, clerkUserId));
  } else {
    const legacyDemo =
      localUsers.length === 1 && localUsers[0]!.email === LEGACY_DEMO_EMAIL ? localUsers[0]! : null;
    if (legacyDemo) {
      await claimLegacyDemoData(legacyDemo.id, profile, emailVerified);
    } else {
      await db
        .insert(userTable)
        .values({
          id: clerkUserId,
          name,
          email,
          emailVerified,
          image,
        })
        .onConflictDoUpdate({
          target: userTable.id,
          set: {
            name,
            email,
            emailVerified,
            image,
            updatedAt: new Date(),
          },
        });
    }
  }

  if (profileCache.size >= MAX_CACHE_ENTRIES) {
    profileCache.clear();
  }
  profileCache.set(clerkUserId, { profile, expiresAt: now + PROFILE_TTL_MS });
  return profile;
}
