import { requireOwnerSession } from "@/lib/session";

// Раздел доступен только владельцу/администратору (см. lib/roles.ts).
export default async function OwnerOnlyLayout({ children }: { children: React.ReactNode }) {
  await requireOwnerSession("/reconciliation");
  return children;
}
