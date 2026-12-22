import { NextResponse } from 'next/server';
import { applyExpenseOps, isExpenseOp, type Expense, type ExpenseOp } from '@/lib/money';
import { readList, writeList, checkPassword } from '@/lib/kv';

/**
 * Subscriptions added from here rather than the form, each exactly once: the
 * first time the list is opened with the key after it ships. The ids done are
 * remembered, so one you delete later stays deleted, and nothing is added when
 * a subscription of the same name already exists.
 */
const SEEDS: Expense[] = [
  {
    id: 'wolt-plus',
    name: 'Wolt+',
    amount: 999,
    currency: 'EUR',
    cycle: 'monthly',
    anchor: '2027-01-15',
    category: 'food',
    status: 'active',
    url: 'https://wolt.com',
    notes: 'Wolt+ in Luxembourg. Saved €51.46 with it by 17 Dec 2026.',
  },
  {
    id: 'tec-express',
    name: 'TEC Express',
    // Price not known yet: edit it on the page.
    amount: 0,
    currency: 'EUR',
    cycle: 'yearly',
    anchor: '2027-03-28',
    category: 'transport',
    status: 'active',
    url: 'https://eshop.letec.be',
    notes: [
      '**MOBIB card:** 308602 1000 0280 6184 5',
      '- Card expires 23/02/2030',
      '- EXPRESS 12 months 18-24, valid 29/03/2026 to 28/03/2027',
      '- Renew at eshop.letec.be',
      '- Price not known yet, €0 is a placeholder',
    ].join('\n'),
  },
];
const SEEDED_KEY = 'money_expenses_seeded';

async function withSeeds(expenses: Expense[]): Promise<Expense[]> {
  const done = await readList<string>(SEEDED_KEY);
  const todo = SEEDS.filter((seed) => !done.includes(seed.id));
  if (todo.length === 0) return expenses;

  const has = (seed: Expense) =>
    expenses.some((e) => e.id === seed.id || e.name.trim().toLowerCase() === seed.name.toLowerCase());
  const ops: ExpenseOp[] = todo.filter((seed) => !has(seed)).map((seed) => ({ type: 'add', expense: seed }));
  const next = ops.length ? applyExpenseOps(expenses, ops) : expenses;
  if (ops.length) await writeList(KEY, next);
  await writeList(SEEDED_KEY, [...done, ...todo.map((seed) => seed.id)]);
  return next;
}

export const dynamic = 'force-dynamic';

const KEY = 'money_expenses';


/**
 * Unlike goals, none of this is public. What you pay, and from which card, is
 * only ever sent to a request carrying the admin key. Without it the answer is
 * a refusal, not an empty list, so nothing here is browsable.
 */
export async function GET(req: Request) {
  if (!checkPassword(req.headers.get('x-admin-key'))) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  try {
    const expenses = await withSeeds(await readList<Expense>(KEY));
    return NextResponse.json(expenses, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('Failed to read expenses:', err);
    return NextResponse.json({ error: 'READ_FAILED' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    // The key comes in the body from the page, or in the same header the
    // reading side uses, for a script or tool that keeps it out of the body.
    const key = typeof body?.password === 'string' && body.password ? body.password : req.headers.get('x-admin-key');
    if (!checkPassword(key)) {
      return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
    }
    if (!Array.isArray(body?.ops)) {
      return NextResponse.json({ error: 'BAD_REQUEST' }, { status: 400 });
    }

    const ops = (body.ops as unknown[]).filter(isExpenseOp) as ExpenseOp[];
    if (ops.length === 0) {
      return NextResponse.json({ error: 'NO_VALID_OPS' }, { status: 400 });
    }

    const next = applyExpenseOps(await readList<Expense>(KEY), ops);
    await writeList(KEY, next);
    return NextResponse.json({ success: true, expenses: next });
  } catch (err) {
    console.error('Failed to save expenses:', err);
    return NextResponse.json({ error: 'FAILED' }, { status: 500 });
  }
}
