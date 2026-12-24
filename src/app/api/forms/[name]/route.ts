import { NextResponse } from 'next/server';
import { runFormAction } from '@/lib/forms/form-actions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request, context: { params: Promise<{ name: string }> }) {
  const { name } = await context.params;
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { status: 'error', message: 'The form could not be read. Please try again.' },
      { status: 400 }
    );
  }

  const outcome = await runFormAction(name, formData);
  if (outcome.kind === 'redirect') {
    return NextResponse.json({ redirect: outcome.url }, { status: 200 });
  }
  return NextResponse.json(outcome.state, { status: 200 });
}
