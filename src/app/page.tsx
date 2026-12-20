import { redirect } from 'next/navigation';
import { getCurrentSession } from '@/lib/auth/next';

export default async function HomePage() {
  const session = await getCurrentSession();
  redirect(session ? '/workspaces' : '/login');
}
