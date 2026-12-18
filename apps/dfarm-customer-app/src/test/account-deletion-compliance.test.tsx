import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const mockStore: Record<string, string> = {};
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();

jest.mock('react-native', () => {
  const React = require('react');
  const flatten = (style: any): Record<string, any> => {
    if (!style) return {};
    if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
    return typeof style === 'object' ? style : {};
  };
  const makeHost = (tag: string) =>
    React.forwardRef((props: any, _ref: any) => {
      const { children, style, testID, ...rest } = props || {};
      const resolvedStyle = typeof style === 'function' ? style({ pressed: false }) : style;
      return React.createElement(
        tag,
        { ...rest, 'data-testid': testID, 'data-style': JSON.stringify(flatten(resolvedStyle)) },
        typeof children === 'function' ? children({ pressed: false }) : children
      );
    });
  return {
    View: makeHost('rn-view'),
    Text: makeHost('rn-text'),
    TextInput: makeHost('rn-text-input'),
    Pressable: makeHost('rn-pressable'),
    ScrollView: makeHost('rn-scroll-view'),
    ActivityIndicator: makeHost('rn-activity-indicator'),
    SafeAreaView: makeHost('rn-safe-area-view'),
    Platform: { OS: 'web', Version: '1.0', select: (obj: any) => obj?.web ?? obj?.default },
    StyleSheet: {
      create: <T extends Record<string, any>>(styles: T): T => styles,
      flatten,
      absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    },
  };
});

jest.mock('react-native-svg', () => {
  const React = require('react');
  const makeSvg = (tag: string) => (props: any) => React.createElement(tag, props, props?.children);
  return {
    __esModule: true,
    default: makeSvg('svg-root'),
    Svg: makeSvg('svg-root'),
    Path: makeSvg('svg-path'),
    Circle: makeSvg('svg-circle'),
    Rect: makeSvg('svg-rect'),
    Ellipse: makeSvg('svg-ellipse'),
    Line: makeSvg('svg-line'),
    Polyline: makeSvg('svg-polyline'),
    Polygon: makeSvg('svg-polygon'),
    G: makeSvg('svg-g'),
    Defs: makeSvg('svg-defs'),
    LinearGradient: makeSvg('svg-linear-gradient'),
    RadialGradient: makeSvg('svg-radial-gradient'),
    Stop: makeSvg('svg-stop'),
  };
});

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { isDevice: false, expoConfig: { version: '1.0.0' } },
}));

jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(async (k: string, v: string) => {
    mockStore[k] = v;
  }),
  getItemAsync: jest.fn(async (k: string) => mockStore[k] ?? null),
  deleteItemAsync: jest.fn(async (k: string) => {
    delete mockStore[k];
  }),
}));

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  return {
    SafeAreaView: (props: any) => React.createElement('rn-safe-area-view', props, props?.children),
  };
});

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack }),
}));

import {
  clearObservedMissingTranslationKeys,
  getObservedMissingTranslationKeys,
  useCustomerLanguageStore,
} from '../features/i18n/useCustomerLanguage';
import {
  PublicAccountDeletionPageView,
  PublicPrivacyPageView,
} from '../components/LegalPrivacyDeletionViews';

describe('G10.2.2 & G10.2.3 — Customer App Public Deletion & Privacy Views (EN/MR/KN Parity)', () => {
  beforeEach(() => {
    clearObservedMissingTranslationKeys();
    useCustomerLanguageStore.setState({ locale: 'en' });
  });

  it.each(['en', 'mr', 'kn'] as const)(
    'renders actionable external deletion & status controls with accurate SLA wording in %s without missing keys',
    (locale) => {
      useCustomerLanguageStore.getState().setLocale(locale);

      const deletionHtml = renderToStaticMarkup(React.createElement(PublicAccountDeletionPageView));
      expect(deletionHtml).toContain('d.farm.expart@gmail.com');
      expect(deletionHtml).toContain('/account-deletion');
      expect(deletionHtml).toContain('+9198XXXXXXXX');
      expect(deletionHtml).toContain('DEL-YYYYMMDD-XXXXXX');

      const privacyHtml = renderToStaticMarkup(React.createElement(PublicPrivacyPageView));
      expect(privacyHtml).toContain('d.farm.expart@gmail.com');
      expect(privacyHtml).toContain('/privacy');

      expect(getObservedMissingTranslationKeys()).toEqual([]);
    }
  );

  it('distinguishes Google Play reasonably quick period wording from internal 30-day DDFarm SLA target in English', () => {
    useCustomerLanguageStore.getState().setLocale('en');
    const html = renderToStaticMarkup(React.createElement(PublicAccountDeletionPageView));
    expect(html).toMatch(/reasonably quick period/i);
    expect(html).toMatch(/internal.*30.*day/i);
    expect(html).toContain('Submit Verified Deletion Request Without Reinstalling the App');
    expect(html).toContain('Check Existing Request Status');
    expect(html).toContain('Statutorily Retained Records');
  });
});
