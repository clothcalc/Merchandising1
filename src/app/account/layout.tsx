import { requireCurrentSession } from '@/lib/auth/next';
import { WorkspaceHeader } from '@/components/app/workspace-header';

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const session = await requireCurrentSession('/account');
  return (
    <div className="min-h-screen">
      <WorkspaceHeader user={{ name: session.user.name, email: session.user.email }} />
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">{children}</main>
    </div>
  );
}
