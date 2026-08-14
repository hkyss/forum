"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  createCategory,
  deleteCategory,
  moveCategory,
  setCategoryModerators,
  updateCategory
} from "@/lib/admin/categories";
import { getViewer } from "@/lib/permissions";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const ROLES = ["guest", "member", "moderator", "admin"] as const;

const categorySchema = z.object({
  name: z.string().min(2).max(80),
  slug: z.string().max(50).optional(),
  description: z.string().max(300).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i, "Цвет задаётся как #rrggbb")
    .or(z.literal(""))
    .optional(),
  parentId: z.string().uuid().nullable().optional(),
  mode: z.enum(["discussion", "qa"]).optional(),
  view: z.enum(["list", "gallery"]).optional(),
  minRoleRead: z.enum(ROLES).optional(),
  minRoleCreateTopic: z.enum(ROLES).optional(),
  minRoleReply: z.enum(ROLES).optional(),
  isArchived: z.boolean().optional()
});

export async function createCategoryAction(input: unknown): Promise<Result<{ id: string }>> {
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Некорректные данные" };
  }

  const result = await createCategory(await getViewer(), parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/admin/categories");
  revalidatePath("/", "layout");
  return { ok: true, id: result.value.id };
}

export async function updateCategoryAction(
  id: string,
  input: unknown
): Promise<Result<{ id: string }>> {
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Некорректные данные" };
  }

  const result = await updateCategory(await getViewer(), id, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/admin/categories");
  revalidatePath(`/admin/categories/${id}`);
  // Название и права категории видны в списках на каждой странице.
  revalidatePath("/", "layout");
  return { ok: true, id: result.value.id };
}

export async function moveCategoryAction(id: string, direction: "up" | "down"): Promise<Result> {
  const result = await moveCategory(await getViewer(), id, direction);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/admin/categories");
  revalidatePath("/");
  return { ok: true };
}

export async function deleteCategoryAction(id: string): Promise<Result> {
  const result = await deleteCategory(await getViewer(), id);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/admin/categories");
  revalidatePath("/", "layout");
  return { ok: true };
}

const moderatorsSchema = z.object({
  id: z.string().uuid(),
  usernames: z.array(z.string()).max(20)
});

export async function setCategoryModeratorsAction(
  input: unknown
): Promise<Result<{ assigned: string[] }>> {
  const parsed = moderatorsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Некорректные данные" };

  const result = await setCategoryModerators(
    await getViewer(),
    parsed.data.id,
    parsed.data.usernames
  );
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/admin/categories/${parsed.data.id}`);
  return { ok: true, assigned: result.value.assigned };
}
