import Link from 'next/link';
import type { Metadata } from 'next';
import { RegisterForm } from './register-form';

export const metadata: Metadata = { title: 'Create account' };

export default function RegisterPage() {
  return (
    <div className="w-full max-w-[620px] py-4">
      <div className="gmms-card rounded-2xl p-6 sm:p-9">
        <span className="block h-1 w-8 rounded-full bg-accent" aria-hidden="true" />
        <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.18em] text-faint">Get started</p>
        <h1 className="mt-2.5 font-display text-[2.1rem] font-semibold leading-tight tracking-[-0.02em] text-ink">Create your GMMS account</h1>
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
    </div>
  );
}
