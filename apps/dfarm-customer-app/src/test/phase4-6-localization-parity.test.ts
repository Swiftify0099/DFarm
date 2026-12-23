import fs from 'fs';
import path from 'path';
import ts from 'typescript';

const mockSecureStore: Record<string, string> = {};

jest.mock('react-native', () => ({
  Platform: { OS: 'android', Version: '14' },
}));

jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(async (key: string, val: string) => {
    mockSecureStore[key] = val;
  }),
  getItemAsync: jest.fn(async (key: string) => mockSecureStore[key] ?? null),
  deleteItemAsync: jest.fn(async (key: string) => {
    delete mockSecureStore[key];
  }),
}));

import { secureStorage } from '../services/secure-storage';
import {
  clearObservedMissingTranslationKeys,
  getObservedMissingTranslationKeys,
  getTranslationDictionaries,
  hydrateCustomerLocale,
  translateMessage,
  useCustomerLanguageStore,
  type CustomerLocale,
  type TranslationKey,
} from '../features/i18n/useCustomerLanguage';
import {
  formatLocalizedCurrency,
  formatLocalizedDate,
  formatLocalizedDateTime,
  formatLocalizedDistance,
  formatLocalizedInteger,
  formatLocalizedMilkQuantity,
  formatLocalizedMonthYear,
  formatLocalizedNumber,
  formatLocalizedPercent,
  formatLocalizedRatePerUnit,
  formatLocalizedTime,
  formatLocalizedUnitLabel,
  getIntlLocaleTag,
  getIntlNumericLocaleTag,
  parseCertifiedMilkUnit,
} from '../features/i18n/formatters';

const ALLOW_NO_INDIC_SCRIPT_KEYS = new Set([
  'appBrandName',
  'farmerColFatSnfCol',
  'farmerLedgerCowBuffBasis',
]);

const EXPECTED_ALLOWED_LATIN_TOKENS = new Set([
  'DDFARM', 'DD', 'FARM', 'FAT', 'SNF', 'RFID', 'OTP', 'PDF', 'SMS', 'GPS', 'KYC',
  'UTR', 'UPI', 'IFSC', 'CSV', 'QR', 'API', 'BLE', 'BT', 'SLA', 'MPIN', 'KG', 'L',
  'YUNET', 'SFACE', 'INT', 'OPENCV', 'BLUETOOTH', 'PIN', 'ID', 'NFC', 'USB', 'WIFI',
  'ADMIN', 'MOBILE', 'AM', 'PM', 'AI', 'EN', 'MR', 'KN', 'DB', 'SYNC', 'UI', 'SIM', 'OS',
  'FPS', 'MS', 'FAQ', 'LANGUAGE', 'PRIMARY', 'SECONDARY', 'INVITE', 'CODE', 'SBIN',
  'SBI', 'ANDROID', 'IOS', 'YYYY', 'MM', 'COSINE', 'SIMILARITY', 'EKOMILK', 'RS', 'UART', 'GPIO',
]);

function extractPlaceholders(value: string): string[] {
  const matches = value.match(/\{[a-zA-Z0-9_]+\}/g) || [];
  return Array.from(new Set(matches)).sort();
}

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      if (name === 'test' || name === 'node_modules') continue;
      walkSourceFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

describe('Phase 4.6 — Trilingual EN/MR/KN Dictionary Parity, Persistence & Localized Formatting', () => {
  beforeEach(() => {
    for (const key of Object.keys(mockSecureStore)) {
      delete mockSecureStore[key];
    }
    clearObservedMissingTranslationKeys();
    useCustomerLanguageStore.setState({ locale: 'en' });
  });

  it('maintains 100% EN/MR/KN key parity, zero duplicates, zero empty values, and exact placeholder parity', () => {
    const dictFile = path.resolve(__dirname, '../features/i18n/useCustomerLanguage.ts');
    const sourceText = fs.readFileSync(dictFile, 'utf8');
    const sf = ts.createSourceFile(dictFile, sourceText, ts.ScriptTarget.Latest, true);

    let messagesNode: ts.ObjectLiteralExpression | null = null;
    const findMessages = (node: ts.Node) => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === 'MESSAGES' &&
        node.initializer
      ) {
        let init = node.initializer;
        while (ts.isAsExpression(init) || ts.isSatisfiesExpression(init) || ts.isParenthesizedExpression(init)) {
          init = init.expression;
        }
        if (ts.isObjectLiteralExpression(init)) {
          messagesNode = init;
        }
      }
      ts.forEachChild(node, findMessages);
    };
    findMessages(sf);
    expect(messagesNode).not.toBeNull();

    const rawKeys: string[] = [];
    const seenKeys = new Set<string>();
    const duplicateKeys: string[] = [];
    for (const prop of (messagesNode as unknown as ts.ObjectLiteralExpression).properties) {
      if (!ts.isPropertyAssignment(prop)) continue;
      const key =
        ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)
          ? prop.name.text
          : prop.name.getText(sf);
      rawKeys.push(key);
      if (seenKeys.has(key)) duplicateKeys.push(key);
      seenKeys.add(key);
    }

    const dicts = getTranslationDictionaries();
    const dictKeys = Object.keys(dicts);

    expect(duplicateKeys).toEqual([]);
    expect(rawKeys.length).toBe(dictKeys.length);
    expect(dictKeys.length).toBeGreaterThanOrEqual(1030);

    const locales: CustomerLocale[] = ['en', 'mr', 'kn'];
    for (const key of dictKeys) {
      const entry = dicts[key as TranslationKey];
      expect(entry).toBeDefined();

      for (const loc of locales) {
        const text = entry[loc];
        expect(typeof text).toBe('string');
        expect(text.trim().length).toBeGreaterThan(0);
      }

      const enPlaceholders = extractPlaceholders(entry.en);
      const mrPlaceholders = extractPlaceholders(entry.mr);
      const knPlaceholders = extractPlaceholders(entry.kn);
      expect(mrPlaceholders).toEqual(enPlaceholders);
      expect(knPlaceholders).toEqual(enPlaceholders);

      if (enPlaceholders.length > 0) {
        const sampleParams: Record<string, string> = {};
        for (const token of enPlaceholders) {
          const cleanName = token.slice(1, -1);
          sampleParams[cleanName] = `VAL_${cleanName}`;
        }
        for (const loc of locales) {
          const interpolated = translateMessage(key as TranslationKey, loc, sampleParams);
          expect(interpolated).not.toMatch(/\{[a-zA-Z0-9_]+\}/);
        }
      }

      // Cross-script contamination checks & ordinary non-English checks
      expect(/[\u0C80-\u0CFF]/.test(entry.mr)).toBe(false);
      expect(/[\u0900-\u097F]/.test(entry.kn)).toBe(false);

      if (!ALLOW_NO_INDIC_SCRIPT_KEYS.has(key)) {
        expect(/[\u0900-\u097F]/.test(entry.mr)).toBe(true);
        expect(/[\u0C80-\u0CFF]/.test(entry.kn)).toBe(true);
      }

      // Verify any Latin words inside MR/KN are intentional technical tokens/acronyms only
      for (const locText of [entry.mr, entry.kn]) {
        const withoutPlaceholders = locText.replace(/\{[a-zA-Z0-9_]+\}/g, ' ');
        const latinTokens = withoutPlaceholders.match(/[A-Za-z]{2,}/g) || [];
        const unexpected = latinTokens.filter(
          (w) => !EXPECTED_ALLOWED_LATIN_TOKENS.has(w.toUpperCase())
        );
        expect(unexpected).toEqual([]);
      }
    }
  });

  it('verifies every t()/translateMessage() key referenced across source files exists in the dictionary', () => {
    const srcRoot = path.resolve(__dirname, '..');
    const files = walkSourceFiles(srcRoot);
    const dicts = getTranslationDictionaries() as Record<string, unknown>;
    const missingRefs: Array<{ file: string; key: string; line: number }> = [];

    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
      const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node)) {
          let fnName = '';
          if (ts.isIdentifier(node.expression)) fnName = node.expression.text;
          else if (ts.isPropertyAccessExpression(node.expression)) fnName = node.expression.name.text;
          if ((fnName === 't' || fnName === 'translateMessage') && node.arguments.length > 0) {
            const arg0 = node.arguments[0];
            if (ts.isStringLiteral(arg0) || ts.isNoSubstitutionTemplateLiteral(arg0)) {
              const key = arg0.text;
              if (!dicts[key]) {
                const pos = sf.getLineAndCharacterOfPosition(arg0.getStart(sf));
                missingRefs.push({
                  file: path.relative(srcRoot, file),
                  key,
                  line: pos.line + 1,
                });
              }
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }

    expect(missingRefs).toEqual([]);
  });

  it('observes missing translation keys deterministically in dev and never leaks raw internal keys in production', () => {
    const origDev = (globalThis as { __DEV__?: boolean }).__DEV__;
    try {
      clearObservedMissingTranslationKeys();
      (globalThis as { __DEV__?: boolean }).__DEV__ = false;
      const prodFallback = translateMessage('unregisteredMockKey' as TranslationKey, 'mr');
      expect(prodFallback).toBe('—');
      expect(getObservedMissingTranslationKeys()).toContain('unregisteredMockKey');

      clearObservedMissingTranslationKeys();
      expect(getObservedMissingTranslationKeys()).toEqual([]);

      (globalThis as { __DEV__?: boolean }).__DEV__ = true;
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const devFallback = translateMessage('anotherMissingKey' as TranslationKey, 'kn');
      expect(devFallback).toBe('—');
      expect(getObservedMissingTranslationKeys()).toContain('anotherMissingKey');
      expect(warnSpy).toHaveBeenCalledWith('[i18n] Missing translation key: anotherMissingKey');
      warnSpy.mockRestore();
    } finally {
      (globalThis as { __DEV__?: boolean }).__DEV__ = origDev;
      clearObservedMissingTranslationKeys();
    }
  });

  it('switches language immediately, persists offline across cold restart and logout, while keeping storage clean', async () => {
    expect(useCustomerLanguageStore.getState().locale).toBe('en');

    useCustomerLanguageStore.getState().setLocale('mr');
    expect(useCustomerLanguageStore.getState().locale).toBe('mr');
    await Promise.resolve();
    expect(mockSecureStore['ddfarm_preferred_locale']).toBe('mr');

    useCustomerLanguageStore.getState().toggleLocale();
    expect(useCustomerLanguageStore.getState().locale).toBe('kn');
    await Promise.resolve();
    expect(mockSecureStore['ddfarm_preferred_locale']).toBe('kn');

    // Simulate logout wiping auth session tokens — language & device credentials MUST persist
    mockSecureStore['dfarm_access_token'] = 'tok_123';
    mockSecureStore['ddfarm_personal_device_installation_id'] = 'inst_abc';
    await secureStorage.clearSession();
    expect(mockSecureStore['dfarm_access_token']).toBeUndefined();
    expect(mockSecureStore['ddfarm_preferred_locale']).toBe('kn');
    expect(mockSecureStore['ddfarm_personal_device_installation_id']).toBe('inst_abc');

    // Simulate fresh cold start in offline mode
    useCustomerLanguageStore.setState({ locale: 'en' });
    const restored = await hydrateCustomerLocale();
    expect(restored).toBe('kn');
    expect(useCustomerLanguageStore.getState().locale).toBe('kn');
  });

  it('formats EN (en-IN), MR (mr-IN), and KN (kn-IN) numbers, INR currency, negative balances, percentages, units, and dates safely', () => {
    expect(getIntlLocaleTag('en')).toBe('en-IN');
    expect(getIntlLocaleTag('mr')).toBe('mr-IN');
    expect(getIntlLocaleTag('kn')).toBe('kn-IN');

    expect(getIntlNumericLocaleTag('en')).toBe('en-IN');
    expect(getIntlNumericLocaleTag('mr')).toBe('mr-IN-u-nu-latn');
    expect(getIntlNumericLocaleTag('kn')).toBe('kn-IN-u-nu-latn');

    for (const loc of ['en', 'mr', 'kn'] as const) {
      expect(formatLocalizedNumber(124850.5, loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 })).toBe(
        '1,24,850.50'
      );
      expect(formatLocalizedInteger(28000, loc)).toBe('28,000');
      expect(formatLocalizedCurrency(124850.5, loc, { decimals: 2 })).toBe('₹1,24,850.50');
      expect(formatLocalizedCurrency(-1250.5, loc, { decimals: 2 })).toBe('-₹1,250.50');
      expect(formatLocalizedCurrency(1250.5, loc, { decimals: 2, showPlusSign: true })).toBe('+₹1,250.50');
      expect(formatLocalizedPercent(4.25, loc, 1)).toBe('4.3%');
      expect(formatLocalizedPercent(8.6, loc, 1)).toBe('8.6%');
    }

    // Strict certified unit formatting without KG <-> LITERS conversion
    expect(parseCertifiedMilkUnit('kg')).toBe('KG');
    expect(parseCertifiedMilkUnit('LITRES')).toBe('LITERS');
    expect(parseCertifiedMilkUnit('MIXED')).toBeNull();
    expect(parseCertifiedMilkUnit('UNITS')).toBeNull();
    expect(parseCertifiedMilkUnit(null)).toBeNull();

    expect(formatLocalizedUnitLabel('KG', 'en')).toBe('kg');
    expect(formatLocalizedUnitLabel('KG', 'mr')).toBe('किलो');
    expect(formatLocalizedUnitLabel('KG', 'kn')).toBe('ಕೆ.ಜಿ');
    expect(formatLocalizedUnitLabel('LITERS', 'en')).toBe('L');
    expect(formatLocalizedUnitLabel('LITERS', 'mr')).toBe('लि');
    expect(formatLocalizedUnitLabel('LITERS', 'kn')).toBe('ಲೀ');

    expect(formatLocalizedMilkQuantity(125.5, 'KG', 'en')).toBe('125.5 kg');
    expect(formatLocalizedMilkQuantity(125.5, 'KG', 'mr')).toBe('125.5 किलो');
    expect(formatLocalizedMilkQuantity(125.5, 'LITERS', 'kn')).toBe('125.5 ಲೀ');

    expect(formatLocalizedRatePerUnit(48.5, 'LITERS', 'en')).toBe('₹48.50/L');
    expect(formatLocalizedRatePerUnit(48.5, 'LITERS', 'mr')).toBe('₹48.50/लि');
    expect(formatLocalizedRatePerUnit(48.5, 'LITERS', 'kn')).toBe('₹48.50/ಲೀ');

    // Gate 4.3.1.2 mixed-unit and unknown-unit safeguards
    for (const loc of ['en', 'mr', 'kn'] as const) {
      expect(formatLocalizedMilkQuantity(500, 'MIXED', loc)).toBe('—');
      expect(formatLocalizedMilkQuantity(500, undefined, loc)).toBe('—');
      expect(formatLocalizedMilkQuantity(500, 'BOXES', loc)).toBe('—');
      expect(formatLocalizedRatePerUnit(48.5, 'MIXED', loc)).toBe('₹48.50');
    }

    // Distance, Date, Time, DateTime & MonthYear
    expect(formatLocalizedDistance(0.45, 'mr')).toBe('450 मी');
    expect(formatLocalizedDistance(2.4, 'kn')).toBe('2.4 ಕಿ.ಮೀ');

    const sampleIso = '2026-12-16T06:30:00.000Z';
    for (const loc of ['en', 'mr', 'kn'] as const) {
      const d = formatLocalizedDate(sampleIso, loc);
      const t = formatLocalizedTime(sampleIso, loc);
      const dt = formatLocalizedDateTime(sampleIso, loc);
      const my = formatLocalizedMonthYear(sampleIso, loc);
      expect(d.length).toBeGreaterThan(4);
      expect(d).not.toBe('—');
      expect(t.length).toBeGreaterThan(3);
      expect(t).not.toBe('—');
      expect(dt).toContain(d);
      expect(dt).toContain(t);
      expect(my.length).toBeGreaterThan(4);
      expect(formatLocalizedDate('not-a-date', loc)).toBe('—');
      expect(formatLocalizedTime(null, loc)).toBe('—');
    }
  });
});
