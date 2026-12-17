import { UserMenu } from "./user-menu";
import { AppBreadcrumb } from "./breadcrumb";
import Link from "next/link";
import { Bell } from "lucide-react";

export function Header({ email }: { email: string }) {
  return (
    <header className="flex h-14 items-center gap-4 border-b border-line bg-canvas px-5 md:px-7">
      <AppBreadcrumb />
      <Link href="/activity" aria-label="Activity" className="ml-auto text-muted hover:text-ink">
        <Bell className="h-4 w-4" />
      </Link>
      <UserMenu email={email} />
    </header>
  );
}
