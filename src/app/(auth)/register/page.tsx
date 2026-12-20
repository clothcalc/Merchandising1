import Link from 'next/link';
import type { Metadata } from 'next';
import { RegisterForm } from './register-form';

export const metadata: Metadata = { title: 'Create account' };

export default function RegisterPage() {
  return (
    <div className="w-full max-w-[540px] py-4">
      <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Get started</p>
      <h1 className="mt-3 font-display text-[2.1rem] font-semibold leading-tight tracking-[-0.02em] text-ink">Create your GMMS account</h1>
      <p className="mt-3 max-w-[32rem] text-sm leading-6 text-muted">
        Set up a personal workspace in a minute, or create a company workspace with roles, departments and licence seats.
      </p>
      <div className="mt-8">
        <RegisterForm />
      </div>
      <p className="mt-7 border-t border-line pt-6 text-sm text-muted">
        Already have an account?{' '}
        <Link href="/login" className="font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 hover:text-accent">Sign in</Link>
      </p>
    </div>
  );
}
