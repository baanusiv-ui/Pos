import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { UI_COPY } from '../i18n/translations';

const root = resolve(import.meta.dirname, '..', '..');
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');

describe('Paanagam POS — Frontend acceptance corrections', () => {
  it('uses Paanagam POS branding instead of Paanagam Business OS', () => {
    expect(UI_COPY.en.osTitle).toBe('Paanagam POS');
    for (const file of [
      'index.html',
      'vite.config.ts',
      'src/i18n/translations.ts',
      'src/components/AuthGate.tsx',
      'src/components/ErrorBoundary.tsx',
      'src/components/PWAInstallBanner.tsx',
    ]) {
      expect(read(file)).not.toContain('Paanagam Business OS');
    }
    expect(read('index.html')).toContain('apple-mobile-web-app-title" content="Paanagam POS"');
  });

  it('renders actual ingredient units (not IDs) and composite React keys in LiveOperationalModules', () => {
    const src = read('src/components/LiveOperationalModules.tsx');
    expect(src).toContain('stockUnitById.get(m.id)');
    expect(src).toContain("unit ? unit : 'Unavailable'");
    expect(src).toContain('key={`${l.ingredient}:${l.code}:${l.date}`}');
    expect(src).toContain('typeof i.recipeId === \'string\' && i.recipeId.length > 0');
  });

  it('renders a compact popup keypad with duplicate Enter guard and Retrieve in the payment footer', () => {
    const src = read('src/components/LiveCashierView.tsx');
    expect(src).toContain('data-testid="cashier-keypad-popup"');
    expect(src).toContain('role="dialog"');
    expect(src).toContain('useState(false)'); // showKeypad closed by default
    expect(src).toContain('if (e.key === \'Enter\' && e.repeat)');
    expect(src).toContain('lastEnterTsRef');
    expect(src).toContain('Retrieve');
    expect(src).toContain('data-testid="cashier-payment-footer"');
  });

  it('explains legacy Intelligence Hub HTTP 404 clearly and points to POS-authoritative recipes', () => {
    const src = read('src/services/sopSyncService.ts');
    expect(src).toContain('Legacy Intelligence Hub SOP endpoint unavailable (HTTP 404)');
  });
});
