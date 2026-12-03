import { redirect } from 'next/navigation';
import { getRoleHomePath, getSession } from '@/lib/auth';

export default async function RootPage() {
  const session = await getSession();
  if (session) {
    redirect(getRoleHomePath(session.role));
  }
  redirect('/login');
}
