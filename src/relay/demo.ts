import type { FakeAsk } from './fakeConversation';
import { FakeHost, FakeTransport, type FakeHostOptions } from './fakeTransport';
import type { FakeToolsOptions } from './fakeTools';
import type { RelayMessage, SessionSubagent } from './protocol';
import { TOOLS_HELLO, sampleTools } from './fakeToolsSample';

const STEP_MS = 60;

const HISTORY = [
  { role: 'user', content: [{ type: 'text', text: 'Where is the payment client configured?' }] },
  {
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: 'Search the config folder for the client.' },
      { type: 'text', text: 'In `src/payments/client.ts`; the keys come from `config/payments.toml`.' },
    ],
    stopReason: 'stop',
  },
];

export const DEMO_MACHINES = [
  { name: 'Workstation', address: 'workstation' },
  { name: 'Laptop', address: 'laptop:47471' },
];

const DEMO_HOST_MACHINES = [
  { name: 'Laptop', host: 'laptop', port: 47471, fingerprint: 'tailscale://laptop:47471' },
  { name: 'VPS', host: 'me@vps', port: 22, fingerprint: 'ssh://me@vps' },
  { name: 'Studio', host: '192.168.1.9', port: 47470, fingerprint: 'SHA256:q9Xb1fakefingerprint' },
];

export const DEMO_SHOWCASE = {
  id: 'ws-0',
  title: 'Plan the checkout redesign',
  cwd: '/home/me/shop',
  prompt: 'Plan the checkout redesign: one page instead of three steps. Show me the architecture and a rollout plan.',
};

const PAGE_BEFORE = `import { AddressStep } from './AddressStep';
import { PaymentStep } from './PaymentStep';
import { ReviewStep } from './ReviewStep';

export function CheckoutPage({ step }: { step: 1 | 2 | 3 }) {
  if (step === 1) return <AddressStep next="/checkout/2" />;
  if (step === 2) return <PaymentStep next="/checkout/3" />;
  return <ReviewStep />;
}
`;

const PAGE_AFTER = `import { AddressForm } from './AddressForm';
import { PaymentForm } from './PaymentForm';
import { OrderSummary } from './OrderSummary';

export function CheckoutPage() {
  return (
    <main className="checkout">
      <AddressForm />
      <PaymentForm />
      <OrderSummary sticky />
    </main>
  );
}
`;

const PAGE_EDIT_DIFF = [
  '-1 import { AddressStep } from \'./AddressStep\';',
  '-2 import { PaymentStep } from \'./PaymentStep\';',
  '-3 import { ReviewStep } from \'./ReviewStep\';',
  '+1 import { AddressForm } from \'./AddressForm\';',
  '+2 import { PaymentForm } from \'./PaymentForm\';',
  '+3 import { OrderSummary } from \'./OrderSummary\';',
  ' 4 ',
  '-5 export function CheckoutPage({ step }: { step: 1 | 2 | 3 }) {',
  '-6   if (step === 1) return <AddressStep next="/checkout/2" />;',
  '-7   if (step === 2) return <PaymentStep next="/checkout/3" />;',
  '-8   return <ReviewStep />;',
  '+5 export function CheckoutPage() {',
  '+6   return (',
  '+7     <main className="checkout">',
  '+8       <AddressForm />',
  '+9       <PaymentForm />',
  '+10      <OrderSummary sticky />',
  '+11    </main>',
  '+12  );',
  ' 13 }',
].join('\n');

const TEST_RUN = `
> shop@1.4.0 test
> jest checkout

PASS tests/checkout.test.ts
  one-page checkout
    ✓ shows address, payment and summary together (38 ms)
    ✓ keeps the summary in view while scrolling (12 ms)
    ✓ validates the card before placing the order (21 ms)

Test Suites: 1 passed, 1 total
Tests:       3 passed, 3 total
Time:        1.21 s
`;

const PLAN_START = [
  { title: 'Map the current checkout', status: 'in_progress' },
  { title: 'Draw the target architecture', status: 'pending' },
  { title: 'Merge the three steps into one page', status: 'pending' },
  { title: 'Run the checkout tests', status: 'pending' },
  { title: 'Roll out behind a flag', status: 'pending' },
];

const PLAN_NOW = [
  { title: 'Map the current checkout', status: 'done' },
  { title: 'Draw the target architecture', status: 'done' },
  { title: 'Merge the three steps into one page', status: 'done' },
  { title: 'Run the checkout tests', status: 'in_progress', note: '3 of 3 passing; e2e next' },
  { title: 'Roll out behind a flag', status: 'pending' },
];

const ARCHITECTURE = {
  id: 'shop-architecture',
  version: 1,
  kind: 'diagram',
  title: 'Shop architecture',
  spec: {
    direction: 'TB',
    groups: [
      { id: 'app', label: 'App', color: 'blue' },
      { id: 'data', label: 'Data', color: 'teal' },
    ],
    nodes: [
      { id: 'browser', label: 'Browser', kind: 'client', icon: 'globe' },
      { id: 'web', label: 'Storefront', kind: 'service', tech: 'React', group: 'app', icon: 'layout' },
      { id: 'api', label: 'Shop API', kind: 'service', tech: 'Node', group: 'app', icon: 'server' },
      { id: 'checkout', label: 'Checkout', kind: 'service', tech: 'Node', group: 'app', color: 'gold', icon: 'credit-card', status: 'changing' },
      { id: 'pay', label: 'Payment provider', kind: 'external', icon: 'landmark' },
      { id: 'db', label: 'Postgres', kind: 'database', group: 'data' },
      { id: 'cache', label: 'Redis', kind: 'cache', group: 'data' },
      { id: 'queue', label: 'Order queue', kind: 'queue', group: 'data' },
    ],
    edges: [
      { from: 'browser', to: 'web', label: 'HTTPS' },
      { from: 'web', to: 'api', label: 'REST' },
      { from: 'web', to: 'checkout', label: 'one page' },
      { from: 'checkout', to: 'pay', label: 'charge' },
      { from: 'api', to: 'db', style: 'sync' },
      { from: 'api', to: 'cache', style: 'async' },
      { from: 'checkout', to: 'queue', label: 'order placed', style: 'async' },
    ],
  },
};

const BOARD = {
  id: 'checkout-board',
  version: 1,
  kind: 'kanban',
  title: 'Checkout redesign',
  spec: {
    columns: [
      { id: 'backlog', label: 'Backlog' },
      { id: 'doing', label: 'In progress', limit: 2 },
      { id: 'review', label: 'Review' },
      { id: 'done', label: 'Done' },
    ],
    cards: [
      { id: 'c1', title: 'Saved addresses', column: 'backlog', tags: ['ux'] },
      { id: 'c2', title: 'Wallet payments', column: 'backlog', tags: ['payments'] },
      { id: 'c3', title: 'E2E tests for one page', column: 'doing', tags: ['tests'], description: 'Happy path and card errors' },
      { id: 'c4', title: 'Feature flag', column: 'doing', tags: ['release'] },
      { id: 'c5', title: 'Sticky order summary', column: 'review', tags: ['ui'] },
      { id: 'c6', title: 'Merge the three steps', column: 'done', tags: ['ui'] },
      { id: 'c7', title: 'Architecture sketch', column: 'done', tags: ['docs'] },
    ],
  },
};

const ROLLOUT = {
  id: 'rollout',
  version: 1,
  kind: 'timeline',
  title: 'Rollout',
  spec: {
    tasks: [
      { id: 'build', label: 'Build the page', start: '2027-01-04', end: '2027-01-08', progress: 100, group: 'Build' },
      { id: 'test', label: 'Tests and review', start: '2027-01-11', duration: 4, progress: 0.5, dependsOn: ['build'], group: 'Build' },
      { id: 'flag10', label: '10% of shoppers', start: '2027-01-18', duration: 5, dependsOn: 'test', group: 'Rollout' },
      { id: 'flag50', label: '50% of shoppers', start: '2027-01-25', duration: 5, dependsOn: 'flag10', group: 'Rollout' },
      { id: 'ship', label: 'Everyone', start: '2027-02-01', milestone: true, dependsOn: 'flag50', group: 'Rollout' },
    ],
  },
};

const PROVIDERS = {
  id: 'payment-providers',
  version: 1,
  kind: 'table',
  title: 'Payment providers',
  spec: {
    columns: [
      { key: 'name', label: 'Provider' },
      { key: 'fee', label: 'Fee %', type: 'number' },
      { key: 'payout', label: 'Payout days', type: 'number' },
      { key: 'wallets', label: 'Wallets' },
      { key: 'state', label: 'State', type: 'status' },
    ],
    rows: [
      { id: 'cardpay', cells: { name: 'CardPay', fee: 2.9, payout: 2, wallets: 'yes', state: 'live' } },
      { id: 'walletgo', cells: { name: 'WalletGo', fee: 2.5, payout: 3, wallets: 'yes', state: 'testing' } },
      { id: 'banklink', cells: { name: 'BankLink', fee: 1.2, payout: 5, wallets: 'no', state: 'planned' } },
    ],
    selectable: true,
  },
};

const CONVERSION = {
  id: 'conversion',
  version: 1,
  kind: 'chart',
  title: 'Checkout conversion',
  spec: {
    type: 'line',
    labels: ['W1', 'W2', 'W3', 'W4', 'W5', 'W6'],
    series: [
      { name: 'Three steps', values: [61, 60, 62, 59, 61, 60] },
      { name: 'One page (test group)', values: [63, 66, 68, 70, 71, 73] },
    ],
    unit: '%',
    xTitle: 'Week',
    yTitle: 'Orders / carts',
  },
};

const ANSWER = [
  '## Plan',
  '',
  'The checkout becomes **one page**: address, payment and a sticky summary side by side.',
  '',
  '1. Merge the three steps into `CheckoutPage` (done, tests pass).',
  '2. Add end-to-end tests for card errors.',
  '3. Roll out behind a flag, 10% → 50% → everyone.',
  '',
  'The flag lives next to the page:',
  '',
  '```ts',
  '// src/checkout/flags.ts',
  "export const onePageCheckout = flag('checkout.one-page', { rollout: 0.1 });",
  '```',
  '',
  '> The test group converts about **10 points** better so far.',
].join('\n');

type Rec = Record<string, unknown>;

const call = (id: string, name: string, args: Rec) => ({ type: 'toolCall', id, name, arguments: args });
const result = (id: string, name: string, text: string, details: unknown = {}) => ({
  role: 'toolResult',
  toolCallId: id,
  toolName: name,
  content: [{ type: 'text', text }],
  isError: false,
  details,
});
const said = (content: Rec[], stopReason = 'toolUse') => ({ role: 'assistant', content, stopReason });
const text = (t: string) => ({ type: 'text', text: t });
const surface = (id: string, details: { id: string; kind: string; title: string }) => [
  said([call(id, 'gentle_ui', { action: 'show', id: details.id, kind: details.kind, title: details.title })]),
  result(id, 'gentle_ui', `Shown ${details.kind} "${details.title}"`, details),
];

const SHOWCASE_HISTORY: Rec[] = [
  { role: 'user', content: [text(DEMO_SHOWCASE.prompt)] },
  said([{ type: 'thinking', thinking: 'Read the current checkout, then plan the change.' }, text('Let me look at the current checkout first.'), call('d-1', 'read', { path: 'src/checkout/CheckoutPage.tsx' })]),
  result('d-1', 'read', PAGE_BEFORE),
  said([call('d-2', 'todo', { action: 'set' })]),
  result('d-2', 'todo', 'Plan set: 5 tasks', { gentleTodo: { tasks: PLAN_START } }),
  said([text('Three routes, one per step. Here is how the shop fits together today:')], 'stop'),
  ...surface('d-3', ARCHITECTURE),
  said([text('Now the page itself: one component with the three forms.'), call('d-4', 'edit', { path: 'src/checkout/CheckoutPage.tsx', oldText: PAGE_BEFORE, newText: PAGE_AFTER })]),
  result('d-4', 'edit', 'Successfully replaced text in src/checkout/CheckoutPage.tsx.', { diff: PAGE_EDIT_DIFF }),
  said([call('d-5', 'bash', { command: 'npm test -- checkout' })]),
  result('d-5', 'bash', TEST_RUN),
  said([call('d-6', 'todo', { action: 'update' })]),
  result('d-6', 'todo', 'Plan updated: 3 of 5 done', { gentleTodo: { tasks: PLAN_NOW } }),
  said([text('The work so far, as a board:')], 'stop'),
  ...surface('d-7', BOARD),
  ...surface('d-8', ROLLOUT),
  ...surface('d-9', PROVIDERS),
  ...surface('d-10', CONVERSION),
  said([text(ANSWER)], 'stop'),
];

const SHOP_README = `# Shop

A small web shop: storefront, cart and checkout.

## Develop

\`\`\`sh
npm install
npm test
\`\`\`
`;

const SUMMARY_AFTER = `export function orderTotal(lines: { price: number; qty: number }[], shipping = 0) {
  const items = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
  return items + shipping;
}
`;

const SHIPPING = `export function ShippingStep() {
  return <fieldset className="shipping">Standard or express</fieldset>;
}
`;

const VALIDATION = `import type { CartLine } from '../cart/cart';

export interface Address {
  name: string;
  line1: string;
  line2?: string;
  city: string;
  postcode: string;
  country: string;
}

export interface Card {
  number: string;
  expiry: string;
  cvc: string;
}

export type FieldErrors<T> = Partial<Record<keyof T, string>>;

const POSTCODES: Record<string, RegExp> = {
  US: /^\\d{5}(-\\d{4})?$/,
  GB: /^[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[A-Z]{2}$/i,
  DE: /^\\d{5}$/,
  ES: /^\\d{5}$/,
  FR: /^\\d{5}$/,
  NL: /^\\d{4} ?[A-Z]{2}$/i,
  CA: /^[A-Z]\\d[A-Z] ?\\d[A-Z]\\d$/i,
};

const MAX_QTY = 20;

function blank(value: string | undefined): boolean {
  return !value || value.trim().length === 0;
}

export function validateAddress(address: Address): FieldErrors<Address> {
  const errors: FieldErrors<Address> = {};
  if (blank(address.name)) errors.name = 'Enter the name for the delivery';
  if (blank(address.line1)) errors.line1 = 'Enter the street and number';
  if (blank(address.city)) errors.city = 'Enter the city';
  if (blank(address.country)) {
    errors.country = 'Choose a country';
  } else if (!(address.country in POSTCODES)) {
    errors.country = 'We do not ship there yet';
  }
  const pattern = POSTCODES[address.country];
  if (blank(address.postcode)) {
    errors.postcode = 'Enter the postcode';
  } else if (pattern && !pattern.test(address.postcode.trim())) {
    errors.postcode = 'Check the postcode';
  }
  return errors;
}

export function luhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

export function parseExpiry(expiry: string): { month: number; year: number } | null {
  const match = /^(\\d{2})\\s*\\/\\s*(\\d{2})$/.exec(expiry.trim());
  if (!match) return null;
  const month = Number(match[1]);
  const year = 2000 + Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { month, year };
}

export function validateCard(card: Card, today = new Date()): FieldErrors<Card> {
  const errors: FieldErrors<Card> = {};
  const digits = card.number.replace(/[\\s-]/g, '');
  if (!/^\\d{12,19}$/.test(digits)) {
    errors.number = 'Enter the 12 to 19 digits on the card';
  } else if (!luhn(digits)) {
    errors.number = 'Check the card number';
  }
  const expiry = parseExpiry(card.expiry);
  if (!expiry) {
    errors.expiry = 'Use MM/YY';
  } else {
    const last = new Date(expiry.year, expiry.month, 0, 23, 59, 59);
    if (last < today) errors.expiry = 'This card has expired';
  }
  if (!/^\\d{3,4}$/.test(card.cvc.trim())) errors.cvc = 'Enter the 3 or 4 digits on the back';
  return errors;
}

export function validateCart(lines: readonly CartLine[]): string[] {
  const problems: string[] = [];
  if (lines.length === 0) problems.push('Your cart is empty');
  const seen = new Set<string>();
  for (const line of lines) {
    if (seen.has(line.sku)) problems.push('The same item appears twice: ' + line.sku);
    seen.add(line.sku);
    if (!Number.isInteger(line.qty) || line.qty < 1) {
      problems.push('Choose a quantity for ' + line.sku);
    } else if (line.qty > MAX_QTY) {
      problems.push('At most ' + MAX_QTY + ' of ' + line.sku + ' per order');
    }
    if (!(line.price >= 0)) problems.push('No price for ' + line.sku);
  }
  return problems;
}

export interface CheckoutForm {
  address: Address;
  card: Card;
  lines: readonly CartLine[];
}

export interface CheckoutErrors {
  address: FieldErrors<Address>;
  card: FieldErrors<Card>;
  cart: string[];
}

export function validateCheckout(form: CheckoutForm, today = new Date()): CheckoutErrors {
  return {
    address: validateAddress(form.address),
    card: validateCard(form.card, today),
    cart: validateCart(form.lines),
  };
}

export function canPlaceOrder(errors: CheckoutErrors): boolean {
  return (
    Object.keys(errors.address).length === 0 &&
    Object.keys(errors.card).length === 0 &&
    errors.cart.length === 0
  );
}
`;

const CHECKOUT_TEST = `import { render, screen } from '@testing-library/react';
import { CheckoutPage } from '../src/checkout/CheckoutPage';

test('shows address, payment and summary together', () => {
  render(<CheckoutPage />);
  expect(screen.getByRole('main')).toBeTruthy();
});
`;

const PAGE_DIFF = `diff --git a/src/checkout/CheckoutPage.tsx b/src/checkout/CheckoutPage.tsx
index 4f2a9c1..b81d3e7 100644
--- a/src/checkout/CheckoutPage.tsx
+++ b/src/checkout/CheckoutPage.tsx
@@ -1,9 +1,13 @@
-import { AddressStep } from './AddressStep';
-import { PaymentStep } from './PaymentStep';
-import { ReviewStep } from './ReviewStep';
+import { AddressForm } from './AddressForm';
+import { PaymentForm } from './PaymentForm';
+import { OrderSummary } from './OrderSummary';
 
-export function CheckoutPage({ step }: { step: 1 | 2 | 3 }) {
-  if (step === 1) return <AddressStep next="/checkout/2" />;
-  if (step === 2) return <PaymentStep next="/checkout/3" />;
-  return <ReviewStep />;
+export function CheckoutPage() {
+  return (
+    <main className="checkout">
+      <AddressForm />
+      <PaymentForm />
+      <OrderSummary sticky />
+    </main>
+  );
 }
`;

const SUMMARY_DIFF = `diff --git a/src/checkout/summary.ts b/src/checkout/summary.ts
index 91c0e2a..3d7f5b4 100644
--- a/src/checkout/summary.ts
+++ b/src/checkout/summary.ts
@@ -1,3 +1,4 @@
-export function orderTotal(lines: { price: number; qty: number }[]) {
-  return lines.reduce((sum, l) => sum + l.price * l.qty, 0);
+export function orderTotal(lines: { price: number; qty: number }[], shipping = 0) {
+  const items = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
+  return items + shipping;
 }
`;

const SHIPPING_DIFF = `diff --git a/src/checkout/ShippingStep.tsx b/src/checkout/ShippingStep.tsx
new file mode 100644
index 0000000..6a1f0c2
--- /dev/null
+++ b/src/checkout/ShippingStep.tsx
@@ -0,0 +1,3 @@
+export function ShippingStep() {
+  return <fieldset className="shipping">Standard or express</fieldset>;
+}
`;

const TEST_DIFF = `diff --git a/tests/checkout.test.ts b/tests/checkout.test.ts
new file mode 100644
index 0000000..c4e8a10
--- /dev/null
+++ b/tests/checkout.test.ts
${'@@ -0,0 +1,7 @@\n' + CHECKOUT_TEST.trimEnd().split('\n').map((l) => `+${l}`).join('\n')}
`;

function shopLog(now: number): string {
  const commits: [string, string, number][] = [
    ['b7c41e2d9a03f65c18e2a7b40d9f1c3e5a6b7c8d', 'Sticky order summary', 2 * 3600],
    ['a22fbdf680293fd31a1392768568bf4c724a38e1', 'Validate the card number', 26 * 3600],
    ['9c1e0b2d3f4a5b6c7d8e9f001122334455667788', 'Retry payments with backoff', 3 * 86400],
    ['7b3e2d1c0f9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c', 'Add the checkout form', 9 * 86400],
  ];
  return commits.map(([hash, subject, ago]) => `${hash}\0${hash.slice(0, 7)}\0me\0${Math.floor(now / 1000) - ago}\0${subject}\x1e\n`).join('');
}

const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const BOLD_PASS = '\x1b[1;42;30m PASS \x1b[0m';
const OFF = '\x1b[0m';

const GIT_STATUS = `On branch feature/one-page-checkout
Your branch is up to date with 'origin/feature/one-page-checkout'.

Changes to be committed:
  (use "git restore --staged <file>..." to unstage)
\t${GREEN}new file:   src/checkout/ShippingStep.tsx${OFF}

Changes not staged for commit:
  (use "git add <file>..." to update what will be committed)
\t${RED}modified:   src/checkout/CheckoutPage.tsx${OFF}
\t${RED}modified:   src/checkout/summary.ts${OFF}

Untracked files:
  (use "git add <file>..." to include in what will be committed)
\t${RED}tests/checkout.test.ts${OFF}

`;

const NPM_TEST = `
> shop@1.4.0 test
> jest

${BOLD_PASS} tests/cart.test.ts
${BOLD_PASS} tests/payments.test.ts
${BOLD_PASS} tests/checkout.test.ts

Test Suites: ${GREEN}3 passed${OFF}, 3 total
Tests:       ${GREEN}19 passed${OFF}, 19 total
Time:        1.84 s
Ran all test suites.
`;

const GIT_LOG = `${'\x1b[33m'}b7c41e2${OFF} Sticky order summary
${'\x1b[33m'}a22fbdf${OFF} Validate the card number
${'\x1b[33m'}9c1e0b2${OFF} Retry payments with backoff
${'\x1b[33m'}7b3e2d1${OFF} Add the checkout form
`;

function demoTools(now: number): FakeToolsOptions {
  const sample = sampleTools(now);
  return {
    ...sample,
    home: '/home/me',
    files: {
      '/home/me/notes.md': '# Notes\n\n- Try the one-page checkout with the test group\n- Write the 1.4 release notes\n',
      '/home/me/shop/README.md': SHOP_README,
      '/home/me/shop/.gitignore': 'node_modules\ndist\n',
      '/home/me/shop/package.json': '{\n  "name": "shop",\n  "version": "1.4.0",\n  "private": true,\n  "scripts": { "test": "jest" }\n}\n',
      '/home/me/shop/tsconfig.json': '{\n  "compilerOptions": { "strict": true, "jsx": "react-jsx" }\n}\n',
      '/home/me/shop/src/main.tsx': "import { createRoot } from 'react-dom/client';\nimport { App } from './App';\n\ncreateRoot(document.getElementById('root')!).render(<App />);\n",
      '/home/me/shop/src/App.tsx': "import { CheckoutPage } from './checkout/CheckoutPage';\n\nexport function App() {\n  return <CheckoutPage />;\n}\n",
      '/home/me/shop/src/checkout/CheckoutPage.tsx': PAGE_AFTER,
      '/home/me/shop/src/checkout/AddressForm.tsx': 'export function AddressForm() {\n  return <fieldset className="address" />;\n}\n',
      '/home/me/shop/src/checkout/PaymentForm.tsx': 'export function PaymentForm() {\n  return <fieldset className="payment" />;\n}\n',
      '/home/me/shop/src/checkout/OrderSummary.tsx': 'export function OrderSummary({ sticky }: { sticky?: boolean }) {\n  return <aside className={sticky ? "summary sticky" : "summary"} />;\n}\n',
      '/home/me/shop/src/checkout/ShippingStep.tsx': SHIPPING,
      '/home/me/shop/src/checkout/summary.ts': SUMMARY_AFTER,
      '/home/me/shop/src/checkout/validation.ts': VALIDATION,
      '/home/me/shop/src/cart/cart.ts': 'export interface CartLine {\n  sku: string;\n  price: number;\n  qty: number;\n}\n',
      '/home/me/shop/src/payments/client.ts': "export async function charge(amount: number) {\n  return { ok: true, amount };\n}\n",
      '/home/me/shop/tests/cart.test.ts': "test('adds a line', () => {\n  expect(1 + 1).toBe(2);\n});\n",
      '/home/me/shop/tests/payments.test.ts': "test('charges', () => {\n  expect(true).toBe(true);\n});\n",
      '/home/me/shop/tests/checkout.test.ts': CHECKOUT_TEST,
      '/home/me/docs/README.md': '# Docs\n\nGuides for the shop.\n',
      '/home/me/docs/guide/getting-started.md': '# Getting started\n\nInstall, run, and place a test order.\n',
      '/home/me/docs/guide/checkout.md': '# Checkout\n\nOne page: address, payment and summary.\n',
    },
    dirs: ['/home/me/blog', '/home/me/shop/node_modules'],
    ignored: ['/home/me/shop/node_modules'],
    repos: {
      '/home/me/shop': {
        status: 'A  src/checkout/ShippingStep.tsx\0 M src/checkout/CheckoutPage.tsx\0 M src/checkout/summary.ts\0?? tests/checkout.test.ts\0',
        branches: '*\0feature/one-page-checkout\0b7c41e2\0origin/feature/one-page-checkout\n \0main\0a22fbdf\0origin/main\n',
        log: shopLog(now),
        diffs: {
          'unstaged:src/checkout/CheckoutPage.tsx': PAGE_DIFF,
          'unstaged:src/checkout/summary.ts': SUMMARY_DIFF,
          'staged:src/checkout/ShippingStep.tsx': SHIPPING_DIFF,
          'untracked:tests/checkout.test.ts': TEST_DIFF,
        },
      },
      '/home/me/docs': { status: '', branches: '*\0main\0d41c0de\0origin/main\n', log: shopLog(now).split('\n').slice(2).join('\n') },
    },
    shell: {
      user: 'me',
      hostName: 'workstation',
      commands: {
        'git status': GIT_STATUS,
        'npm test': NPM_TEST,
        'npm test -- checkout': TEST_RUN,
        'git log --oneline': GIT_LOG,
      },
    },
    machines: DEMO_HOST_MACHINES,
  };
}

const OWN = 'Type something.';

const VALIDATION_ASKS: FakeAsk[] = [
  {
    id: 'demo-validation-1',
    method: 'select',
    title: 'When: When should the form check a field?',
    options: ['When it loses the focus', 'While typing', 'Only on submit', OWN],
    own: OWN,
    details: {
      number: 1,
      of: 2,
      descriptions: {
        'When it loses the focus': 'Errors show once the person is done with the field',
        'While typing': 'Immediate, and noisy on a half-written card number',
        'Only on submit': 'Quiet, but every error comes at once',
      },
      context: {
        happening: 'The checkout form accepts card numbers with letters, and the server refuses them later.',
        done: 'The rules for the address and the card are written and tested.',
        risk: 'Checking while typing marks a valid number as wrong until its last digit.',
        recommendation: 'When it loses the focus.',
      },
    },
  },
  {
    id: 'demo-validation-2',
    method: 'select',
    title: 'Postcode: What about countries without a known postcode format?',
    options: ['Accept any postcode', 'Refuse the country'],
    details: { number: 2, of: 2, descriptions: { 'Accept any postcode': 'The carrier checks it', 'Refuse the country': 'Fewer returns, fewer orders' } },
  },
];

const MIGRATION_ASK: FakeAsk = {
  id: 'demo-migration',
  method: 'confirm',
  title: 'Run the migration on staging?',
  message: 'npm run migrate -- --env staging\n\nIt adds the orders.currency column and fills 1,204,310 rows.',
};

const NOTES_SO_FAR: Rec[] = [
  { role: 'user', content: [text('Write the release notes for 1.4 from the commits since 1.3.')] },
  said(
    [
      text(
        [
          '### 1.4, so far',
          '',
          '**Checkout**',
          '',
          '- The three steps are now **one page**, with the summary always in view.',
          '- The card number is checked as soon as its field is left.',
          '- Payments are tried again when the provider is busy.',
          '',
          '**Cart**',
          '',
          '- `orderTotal` adds the shipping cost.',
          '- The same item no longer appears twice.',
          '',
          '**Before you update**',
          '',
          '1. Run `npm run migrate` once.',
          '2. Turn on the `checkout.one-page` flag for a test group.',
          '3. Remove the links to `/checkout/2` and `/checkout/3`.',
          '',
          'I am grouping the rest by area. The list of thanks waits for the names of the new contributors.',
        ].join('\n'),
      ),
      call('n-1', 'read', { path: 'docs/CHANGELOG.md' }),
    ],
  ),
];

const NOTES_TASKS = [
  { title: 'List the commits since 1.3', status: 'done' },
  { title: 'Write the checkout section', status: 'done' },
  { title: 'Group the changes by area', status: 'in_progress', note: '14 of 32 commits' },
  { title: 'Thank the new contributors', status: 'blocked', note: 'their names, from the team' },
  { title: 'Publish the notes', status: 'pending' },
];

const NOTES_CREW: (Rec & SessionSubagent)[] = [
  {
    id: 'demo-agent-1',
    name: 'Writer',
    agent: 'gentle-ai-writer',
    state: 'finished',
    task: 'Draft the summary',
    needs: 'nothing',
    asked: 'Draft a summary of 1.4 in three sentences, for people who do not read code.',
    steps: [
      { text: 'Read docs/guide/checkout.md', state: 'done' },
      { text: 'Write docs/notes/summary.md', state: 'done' },
    ],
    said: 'The draft is in `docs/notes/summary.md`:\n\n> Paying now takes **one page** instead of three. Card errors show at once, and a busy provider no longer loses an order.',
  },
  {
    id: 'demo-agent-2',
    name: 'Reader',
    agent: 'gentle-ai-reader',
    state: 'running',
    task: 'Read the commits since 1.3',
    needs: 'nothing',
    asked: 'Read every commit since 1.3 and say what changed for the people who use the shop.',
    steps: [
      { text: 'Command git log --oneline v1.3..HEAD', state: 'done' },
      { text: 'Command git show 9c1e0b2', state: 'done' },
      { text: 'Read src/payments/client.ts', state: 'running' },
    ],
    cut: true,
    said: 'Half way: the payment client now waits longer between tries.',
  },
  {
    id: 'demo-agent-3',
    name: 'Reviewer',
    agent: 'gentle-ai-reviewer',
    state: 'waiting',
    task: 'Check the upgrade notes',
    needs: 'answer',
    question: 'Do the notes cover updating from 1.2, or only from 1.3?',
    asked: 'Follow the upgrade notes on a copy of the shop and say what is missing.',
    steps: [{ text: 'Read docs/guide/getting-started.md', state: 'done' }],
  },
  {
    id: 'demo-agent-4',
    name: 'Translator',
    agent: 'gentle-ai-translator',
    state: 'failed',
    task: 'Translate the notes to Spanish',
    needs: 'nothing',
    asked: 'Translate the notes to neutral Spanish.',
    steps: [
      { text: 'Read docs/notes/summary.md', state: 'done' },
      { text: 'Write docs/notes/summary.es.md', state: 'failed' },
    ],
    failure: 'The provider returned an error: overloaded, try again later',
  },
];

const PI_FILE = (id: string): string => `/home/me/.gs/sessions/demo_pi-${id}.jsonl`;
const demoSession = (id: string, name: string): RelayMessage => ({ session: `pi-${id}`, name });
const PAYMENTS = demoSession('ws-3', 'Refactor the payment client');
const SUITE = demoSession('lt-1', 'Run the integration suite');

const DEMO_CHAT: NonNullable<FakeHostOptions['chat']> = {
  everyMs: 7000,
  said: [
    ['ws-3', { from: {}, to: demoSession('ws-2', 'Write the release notes'), said: 'message', text: 'The client waits longer between tries now. Say it in the notes.' }],
    ['ws-2', { from: {}, to: PAYMENTS, said: 'message', text: 'Noted, it goes under Payments.' }],
    ['ws-2', { from: { subagent: 'demo-agent-2', name: 'Reader' }, to: {}, said: 'result', text: 'Three of the 38 commits touch payments.' }],
    ['ws-2', { from: {}, to: { subagent: 'demo-agent-2', name: 'Reader' }, said: 'task', text: 'Read those three again and quote them.' }],
    ['ws-3', { from: {}, to: SUITE, said: 'message', text: 'Can you run the payment tests again?' }],
    ['ws-2', { from: { subagent: 'demo-agent-3', name: 'Reviewer' }, to: {}, said: 'question', text: 'Do the notes cover updating from 1.2?' }],
    ['ws-3', { from: SUITE, to: {}, said: 'message', text: 'As soon as the provider lets me.' }],
    ['ws-2', { from: { subagent: 'demo-agent-4', name: 'Translator' }, to: {}, said: 'failure', text: 'The provider is overloaded, try again later.' }],
  ],
};

export function demoTransport(now = Date.now()): FakeTransport {
  const minutes = (n: number) => now - n * 60_000;
  const transport = new FakeTransport();
  const workstation = transport.addHost(
    'workstation',
    47471,
    new FakeHost({
      stepMs: STEP_MS,
      extras: true,
      hello: { ...TOOLS_HELLO, restartIfIdle: true },
      tools: demoTools(now),
      chat: DEMO_CHAT,
      sessions: [
        { id: DEMO_SHOWCASE.id, title: DEMO_SHOWCASE.title, cwd: DEMO_SHOWCASE.cwd, state: 'idle', since: minutes(1) },
        { id: 'ws-1', title: 'Fix the checkout form validation', cwd: '/home/me/shop', state: 'waiting', since: minutes(2) },
        {
          id: 'ws-2',
          sessionFile: PI_FILE('ws-2'),
          title: 'Write the release notes',
          cwd: '/home/me/docs',
          state: 'working',
          since: minutes(5),
          todo: { done: 2, doing: 1, blocked: 1, total: 5, rev: 3, now: 'Group the changes by area' },
          subagents: { shown: NOTES_CREW.filter(({ state }) => state !== 'finished').map(({ id, name, agent, state, task }) => ({ id, name, agent, state, task })), more: 1, rev: 4 },
        },
        { id: 'ws-3', sessionFile: PI_FILE('ws-3'), title: 'Refactor the payment client', cwd: '/home/me/shop', state: 'idle', since: minutes(42), failed: 'The model stopped answering: overloaded, try again later' },
        { id: 'ws-4', title: '', cwd: '/home/me/blog', state: 'idle', since: minutes(300), restored: true },
      ],
      folders: {
        '/home/me': [
          { name: 'shop', dir: true, repo: true },
          { name: 'docs', dir: true, repo: true },
          { name: 'blog', dir: true, repo: false },
          { name: 'notes.md', dir: false, repo: false },
        ],
        '/home/me/shop': [
          { name: 'src', dir: true, repo: false },
          { name: 'tests', dir: true, repo: false },
          { name: 'package.json', dir: false, repo: false },
        ],
      },
    }),
  );
  const laptop = transport.addHost(
    'laptop',
    47471,
    new FakeHost({
      stepMs: STEP_MS,
      extras: true,
      sessions: [
        { id: 'lt-1', sessionFile: PI_FILE('lt-1'), title: 'Run the integration suite', cwd: '/Users/me/api', state: 'error', since: minutes(12), error: 'Provider error: rate limited\nRetry later' },
        { id: 'lt-2', title: 'Approve the migration plan', cwd: '/Users/me/api', state: 'waiting', since: minutes(1) },
        { id: 'lt-3', title: 'Index the design tokens', cwd: '/Users/me/ui', state: 'working', since: minutes(3), todo: { done: 9, doing: 1, blocked: 1, total: 18, rev: 11, now: 'Match the spacing tokens' } },
        { id: 'lt-4', title: 'Tidy the old branches', cwd: '/Users/me/api', state: 'idle', since: minutes(600), hibernated: true },
      ],
    }),
  );
  workstation.conversation('ws-1').ask(...VALIDATION_ASKS.map((ask) => ({ ...ask, asked: minutes(2) })));
  laptop.conversation('lt-2').ask({ ...MIGRATION_ASK, asked: minutes(1) });
  workstation.conversation('ws-2').atWork(...NOTES_SO_FAR);
  workstation.told.set('ws-2', { todo: NOTES_TASKS, subagents: NOTES_CREW });
  const payments = workstation.conversation('ws-3');
  payments.earlier.push(...Array.from({ length: 30 }, (_, i) => [
    { role: 'user', content: [{ type: 'text', text: `Step ${i + 1}: move the next call to the new payment client` }] },
    { role: 'assistant', content: [{ type: 'text', text: `Call ${i + 1} of 30 goes through the new client now, and its tests pass.` }], stopReason: 'stop' },
  ]).flat());
  payments.messages.push({ role: 'compactionSummary', summary: 'Thirty calls moved to the new payment client.', tokensBefore: 182_000, timestamp: minutes(60) }, ...HISTORY);
  workstation.conversation(DEMO_SHOWCASE.id).messages.push(...SHOWCASE_HISTORY);
  workstation.tools.shell.spawn('/home/me/shop', ['git status', 'npm test']);
  return transport;
}
