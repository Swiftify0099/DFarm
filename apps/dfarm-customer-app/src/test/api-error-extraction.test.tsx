import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const mockStore: Record<string, string> = {};
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
const capturedInputs = new Map<string, (value: string) => void>();
const capturedButtons = new Map<string, () => unknown>();

jest.mock('react-native', () => {
  const React = require('react');
  const flatten = (style: any): Record<string, any> => {
    if (!style) return {};
    if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
    return typeof style === 'object' ? style : {};
  };

  const makeHost = (tag: string) =>
    React.forwardRef((props: any, _ref: any) => {
      const { children, style, testID, onPress, onChangeText, placeholder, ...rest } = props || {};
      const resolvedStyle = typeof style === 'function' ? style({ pressed: false }) : style;

      if (tag === 'rn-text-input' && typeof onChangeText === 'function') {
        capturedInputs.set(placeholder || testID || 'input', onChangeText);
      }

      return React.createElement(
        tag,
        {
          ...rest,
          style: undefined,
          'data-testid': testID,
          'data-style': JSON.stringify(flatten(resolvedStyle)),
        },
        typeof children === 'function' ? children({ pressed: false }) : children
      );
    });

  return {
    View: makeHost('rn-view'),
    Text: makeHost('rn-text'),
    TextInput: makeHost('rn-text-input'),
    Pressable: React.forwardRef((props: any, _ref: any) => {
      const { children, onPress, testID, disabled, style: _style, ...rest } = props || {};
      const renderedChildren = typeof children === 'function' ? children({ pressed: false }) : children;
      const collectText = (node: any): string => {
        if (typeof node === 'string' || typeof node === 'number') return String(node);
        if (Array.isArray(node)) return node.map(collectText).join(' ');
        if (React.isValidElement(node)) return collectText((node.props as any)?.children);
        return '';
      };
      const label = collectText(renderedChildren).trim();
      if (typeof onPress === 'function' && !disabled) {
        if (label) capturedButtons.set(label, onPress);
        if (testID) capturedButtons.set(testID, onPress);
      }
      return React.createElement('rn-pressable', { ...rest, 'data-testid': testID }, renderedChildren);
    }),
    ScrollView: makeHost('rn-scroll-view'),
    KeyboardAvoidingView: makeHost('rn-keyboard-avoiding-view'),
    ActivityIndicator: makeHost('rn-activity-indicator'),
    SafeAreaView: makeHost('rn-safe-area-view'),
    Platform: { OS: 'android', Version: '14', select: (obj: any) => obj?.android ?? obj?.default },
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
    G: makeSvg('svg-g'),
    Defs: makeSvg('svg-defs'),
    LinearGradient: makeSvg('svg-linear-gradient'),
    Stop: makeSvg('svg-stop'),
  };
});

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  return {
    SafeAreaView: (props: any) => React.createElement('rn-safe-area-view', props, props?.children),
  };
});

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack }),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { isDevice: true, expoConfig: { version: '1.0.0' } },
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

const mockValidateStaffInvite = jest.fn();
const mockRequestStaffInviteOtp = jest.fn();
const mockActivateStaffInvite = jest.fn();

jest.mock('../features/auth/unified/useUnifiedAuth', () => ({
  useUnifiedAuth: () => ({
    validateStaffInvite: mockValidateStaffInvite,
    requestStaffInviteOtp: mockRequestStaffInviteOtp,
    activateStaffInvite: mockActivateStaffInvite,
  }),
}));

import { extractApiErrorMessage } from '../utils/apiError';
import { normalizeApiClientError } from '../services/api-client';
import StaffInviteActivateScreen from '../app/(auth)/staff-invite-activate';
import { useCustomerLanguageStore } from '../features/i18n/useCustomerLanguage';

function renderHookAwareScreen(): string {
  return renderToStaticMarkup(React.createElement(StaffInviteActivateScreen));
}

describe('extractApiErrorMessage & StaffInviteActivateScreen object-error regression', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    capturedInputs.clear();
    capturedButtons.clear();
    useCustomerLanguageStore.setState({ locale: 'en' });
  });

  it('extracts string messages safely from structured { code, message } and legacy error payloads', () => {
    expect(
      extractApiErrorMessage(
        {
          response: {
            data: {
              success: false,
              error: { code: 'INVALID_TOKEN', message: 'Staff invitation link is invalid.' },
            },
          },
          message: 'Request failed with status code 404',
        },
        'Fallback error'
      )
    ).toBe('Staff invitation link is invalid.');

    expect(
      extractApiErrorMessage(
        {
          response: {
            data: {
              success: false,
              error: { code: 'ERR_WITHOUT_MESSAGE' },
            },
          },
        },
        'Fallback error'
      )
    ).toBe('Fallback error');

    expect(
      extractApiErrorMessage(
        {
          response: {
            data: {
              success: false,
              code: 'MISSING_TOKEN',
              error: 'Staff activation token is required.',
            },
          },
        },
        'Fallback error'
      )
    ).toBe('Staff activation token is required.');

    const normalizedWarmup = normalizeApiClientError({
      config: {
        url: '/staff/invitations/validate',
        baseURL: 'https://dfarm-backend.onrender.com/api/v1',
      },
      response: {
        status: 502,
        headers: {},
        data: { message: 'Bad Gateway' },
      },
    });
    expect(extractApiErrorMessage(normalizedWarmup, 'Fallback error')).toContain('waking up');
  });

  it('never passes { code, message } error objects into React Text children on StaffInviteActivateScreen', async () => {
    const stateValues: any[] = [];
    let stateCursor = 0;
    const realUseState = React.useState;
    const useStateSpy = jest.spyOn(React, 'useState').mockImplementation((initial?: any) => {
      const idx = stateCursor++;
      if (!(idx in stateValues)) {
        stateValues[idx] = typeof initial === 'function' ? initial() : initial;
      }
      const setter = (next: any) => {
        stateValues[idx] = typeof next === 'function' ? next(stateValues[idx]) : next;
      };
      return [stateValues[idx], setter] as any;
    });

    const rerender = () => {
      stateCursor = 0;
      return renderHookAwareScreen();
    };

    try {
      rerender();

      const setToken = Array.from(capturedInputs.values())[0];
      expect(setToken).toBeDefined();
      setToken!('invite-token-123');
      rerender();

      mockValidateStaffInvite.mockRejectedValueOnce({
        response: {
          status: 404,
          data: {
            success: false,
            error: {
              code: 'NOT_FOUND',
              message: 'Route GET /api/v1/staff/invitations/validate was not found on this server',
            },
          },
        },
      });

      await capturedButtons.get('Validate Invite')?.();
      const validateErrHtml = rerender();
      expect(validateErrHtml).toContain(
        'Route GET /api/v1/staff/invitations/validate was not found on this server'
      );

      mockValidateStaffInvite.mockResolvedValueOnce({
        invitationId: 'inv-1',
        organizationId: 'org-1',
        dairyName: 'Sahyadri Dairy',
        dairyCode: 'SAH',
        centerId: null,
        centerName: null,
        fullName: 'Ramesh Patil',
        role: 'COLLECTION_OPERATOR',
        maskedMobile: '+91 98*** ***10',
        expiresAt: '2026-12-30T00:00:00.000Z',
        status: 'PENDING',
      });

      await capturedButtons.get('Validate Invite')?.();
      const inviteHtml = rerender();
      expect(inviteHtml).toContain('Ramesh Patil');

      mockRequestStaffInviteOtp.mockRejectedValueOnce({
        response: {
          status: 429,
          data: {
            success: false,
            error: {
              code: 'RATE_LIMIT_EXCEEDED',
              message: 'Too many OTP requests. Try again later.',
            },
          },
        },
      });

      await capturedButtons.get('Send Verification OTP')?.();
      const otpSendErrHtml = rerender();
      expect(otpSendErrHtml).toContain('Too many OTP requests. Try again later.');

      mockRequestStaffInviteOtp.mockResolvedValueOnce({
        success: true,
        message: 'OTP sent',
      });
      await capturedButtons.get('Send Verification OTP')?.();
      rerender();

      const otpInputEntry = Array.from(capturedInputs.entries()).find(
        ([key]) => key === 'input' || !key.toLowerCase().includes('token')
      );
      expect(otpInputEntry).toBeDefined();
      otpInputEntry![1]('123456');
      rerender();

      mockActivateStaffInvite.mockRejectedValueOnce({
        response: {
          status: 400,
          data: {
            success: false,
            error: {
              code: 'UNKNOWN_STRUCTURED_ERR',
            },
          },
        },
      });

      await capturedButtons.get('Activate Staff Account')?.();
      const activateErrHtml = rerender();
      expect(activateErrHtml).toContain('Activation failed.');
    } finally {
      useStateSpy.mockImplementation(realUseState);
    }
  });
});
