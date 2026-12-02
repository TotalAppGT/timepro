import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { z } from "zod";

const PLAN_MAP: Record<string, "BASIC" | "PRO" | "ENTERPRISE"> = {
  basico: "BASIC",
  pro: "PRO",
  empresarial: "ENTERPRISE",
};

// Alta automatica de empresa (Total Suite). Protegido por PROVISION_SECRET.
export async function POST(req: NextRequest) {
  const provisionSecret = process.env.PROVISION_SECRET;
  if (!provisionSecret || provisionSecret.length < 32 || req.headers.get("x-provision-secret") !== provisionSecret) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const b = await req.json().catch(() => ({} as any));
  const parsed = z.object({
    nombre: z.string().trim().min(2).max(120),
    admin_email: z.string().email().max(120),
    admin_password: z.string().min(8).max(72).regex(/[A-Z]/).regex(/[a-z]/).regex(/[0-9]/),
    slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80).optional(),
    plan: z.string().optional(),
  }).safeParse(b);
  if (!parsed.success) return NextResponse.json({ ok: false, error: "datos inválidos" }, { status: 400 });
  const { nombre, admin_email: adminEmail, admin_password: adminPassword } = parsed.data;
  const plan = PLAN_MAP[String(b.plan || "basico").toLowerCase()] || "BASIC";
  try {
    const email = adminEmail.toLowerCase();
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { email } });
      if (existing) throw new Error("admin_exists");
      const org = await tx.organization.create({
        data: { name: nombre, slug: parsed.data.slug || `t-${Date.now().toString(36)}`, plan, planCode: plan, subscriptionStatus: "ACTIVE" },
      });
      await tx.user.create({
        data: { organizationId: org.id, name: nombre, email, passwordHash: await bcrypt.hash(adminPassword, 12), role: "OWNER", isOwner: true, active: true },
      });
      return org;
    });
    return NextResponse.json({ ok: true, organization_id: result.id, slug: result.slug });
  } catch (e: any) {
    if (e?.message === "admin_exists") return NextResponse.json({ ok: false, error: "admin_exists" }, { status: 409 });
    return NextResponse.json({ ok: false, error: "error interno" }, { status: 500 });
  }
}
