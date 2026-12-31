import React, { useEffect, useMemo, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayInput,
  DFARM_COLORS,
  DFARM_RADIUS,
} from '../../design-system';
import { OperationFeedbackBanner, useBusinessOnlineStatus } from '../BusinessOperationFeedback';
import { normalizeRoleKey } from '../../features/auth/unified/permissions';
import type { StaffModuleSession } from '../../features/dashboard/useStaffModuleData';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import {
  EKOMILK_KEYPAD_GPIO_MAP,
  EKOMILK_KEYPAD_KEYS,
  HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
  formatHundredths,
  parseFixedPointHundredths,
  sharedCollectionHardwareOrchestrator,
  type EkomilkCalibrationAuditEntry,
  type EkomilkCalibrationConfigSummary,
  type EkomilkKeypadKey,
} from '../../hardware/collectionHardwareService';
import { dairyBusinessService } from '../../services/dairy-business.service';
import { extractApiErrorMessage } from '../../utils/apiError';
import { moduleSharedStyles as s } from './moduleStyles';

const CALIBRATION_OWNER_ADMIN_ROLES = new Set([
  'SUPER_ADMIN',
  'PRIMARY_DAIRY_ADMIN',
  'DAIRY_OWNER',
  'DAIRY_ADMIN',
]);

export interface RegisteredMachineOption {
  id: string;
  deviceId: string;
  deviceName: string;
  centerId: string | null;
  status: string;
  firmwareVersion: string | null;
}

export interface EkomilkCalibrationSectionProps {
  session: StaffModuleSession | null;
  devices: RegisteredMachineOption[];
}

/**
 * Authorized Owner / Primary Dairy Admin EKOMILK machine calibration & keypad control panel.
 * Reuses the existing `sharedCollectionHardwareOrchestrator` BLE transport (no second BLE manager).
 * Strictly hidden and non-callable for farmer/customer and non-admin staff roles.
 */
export const EkomilkCalibrationSection: React.FC<EkomilkCalibrationSectionProps> = ({
  session,
  devices,
}) => {
  const { t } = useCustomerTranslation();
  const { isOffline } = useBusinessOnlineStatus();
  const queryClient = useQueryClient();

  const normalizedRole = normalizeRoleKey(session?.role);
  const isOwnerOrAdmin =
    Boolean(session?.token) &&
    session?.actorType !== 'CUSTOMER' &&
    CALIBRATION_OWNER_ADMIN_ROLES.has(normalizedRole);

  const activeMachines = useMemo(() => {
    const filtered = devices.filter(
      (d) => d.status !== 'REVOKED' && d.status !== 'BLOCKED'
    );
    return [...filtered].sort((a, b) => {
      const aEsp = a.deviceId.toUpperCase().startsWith('DFARM-ESP32-') ? 1 : 0;
      const bEsp = b.deviceId.toUpperCase().startsWith('DFARM-ESP32-') ? 1 : 0;
      return bEsp - aEsp;
    });
  }, [devices]);

  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [hwSnap, setHwSnap] = useState(() =>
    sharedCollectionHardwareOrchestrator.getDiagnosticsSnapshot()
  );

  // Three distinct masked credential inputs — cleared immediately on submit, never persisted locally
  const [passcode1, setPasscode1] = useState('');
  const [passcode2, setPasscode2] = useState('');
  const [passcode3, setPasscode3] = useState('');
  const [devModeDisplayConfirmed, setDevModeDisplayConfirmed] = useState(false);
  const [devModeNote, setDevModeNote] = useState('');
  const [beforeValueText, setBeforeValueText] = useState('');
  const [adjustNote, setAdjustNote] = useState('');
  const [confirmAfterByAuditId, setConfirmAfterByAuditId] = useState<Record<string, string>>({});
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedDeviceId && activeMachines.length > 0) {
      setSelectedDeviceId(activeMachines[0]!.deviceId);
    } else if (
      selectedDeviceId &&
      activeMachines.length > 0 &&
      !activeMachines.some((m) => m.deviceId === selectedDeviceId)
    ) {
      setSelectedDeviceId(activeMachines[0]!.deviceId);
    }
  }, [activeMachines, selectedDeviceId]);

  useEffect(() => {
    if (!isOwnerOrAdmin) return;
    const unsub = sharedCollectionHardwareOrchestrator.subscribe(() => {
      setHwSnap(sharedCollectionHardwareOrchestrator.getDiagnosticsSnapshot());
    });
    const appStateSub = AppState?.addEventListener?.('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        sharedCollectionHardwareOrchestrator.handleAppBackground();
      }
    });
    return () => {
      unsub();
      appStateSub?.remove?.();
      setPasscode1('');
      setPasscode2('');
      setPasscode3('');
      sharedCollectionHardwareOrchestrator.handleAppBackground();
    };
  }, [isOwnerOrAdmin]);

  const configQuery = useQuery<EkomilkCalibrationConfigSummary>({
    queryKey: ['mobile-ekomilk-calib-config', session?.dairyId, selectedDeviceId],
    enabled: isOwnerOrAdmin && Boolean(selectedDeviceId) && !isOffline,
    staleTime: 10_000,
    queryFn: () => dairyBusinessService.getDeviceCalibrationConfig(selectedDeviceId),
  });

  const auditQuery = useQuery<EkomilkCalibrationAuditEntry[]>({
    queryKey: ['mobile-ekomilk-calib-audit', session?.dairyId, selectedDeviceId],
    enabled: isOwnerOrAdmin && Boolean(selectedDeviceId) && !isOffline,
    staleTime: 10_000,
    queryFn: () => dairyBusinessService.listDeviceCalibrationAudit(selectedDeviceId, 25),
  });

  const refreshData = () => {
    void queryClient.invalidateQueries({
      queryKey: ['mobile-ekomilk-calib-config', session?.dairyId, selectedDeviceId],
    });
    void queryClient.invalidateQueries({
      queryKey: ['mobile-ekomilk-calib-audit', session?.dairyId, selectedDeviceId],
    });
  };

  const savePasscodesMutation = useMutation({
    mutationFn: (slots: Array<{ slot: 1 | 2 | 3; value?: string; clear?: boolean }>) =>
      dairyBusinessService.updateDeviceCalibrationPasscodes(selectedDeviceId, {
        slots,
        firmwareVersion: hwSnap.esp32.firmwareVersion || undefined,
      }),
    onSuccess: () => {
      setPasscode1('');
      setPasscode2('');
      setPasscode3('');
      setBannerError(null);
      setBannerSuccess('Encrypted passcode slot(s) saved to server vault.');
      refreshData();
    },
    onError: (err: any) => {
      setPasscode1('');
      setPasscode2('');
      setPasscode3('');
      setBannerSuccess(null);
      setBannerError(extractApiErrorMessage(err, 'Failed to save passcodes.'));
    },
  });

  const devModeMutation = useMutation({
    mutationFn: (payload: {
      action: 'CONFIRM_ON' | 'CONFIRM_OFF' | 'CLEAR_CONFIRMATION';
      displayConfirmation?: boolean;
      note?: string;
    }) => dairyBusinessService.updateDeviceDeveloperMode(selectedDeviceId, payload),
    onSuccess: (res) => {
      setDevModeDisplayConfirmed(false);
      setDevModeNote('');
      setBannerError(null);
      setBannerSuccess(`Developer Mode state recorded: ${res.developerModeState}`);
      refreshData();
    },
    onError: (err: any) => {
      setBannerSuccess(null);
      setBannerError(extractApiErrorMessage(err, 'Failed to update Developer Mode status.'));
    },
  });

  const adjustmentMutation = useMutation({
    mutationFn: (deltaHundredths: 10 | -10) => {
      const before =
        beforeValueText.trim().length > 0 ? parseFixedPointHundredths(beforeValueText) : null;
      if (beforeValueText.trim().length > 0 && before === null) {
        throw new Error('Enter a fixed-point value with at most 2 decimals (e.g. 4.50).');
      }
      return dairyBusinessService.requestDeviceCalibrationAdjustment(selectedDeviceId, {
        deltaHundredths,
        beforeHundredths: before,
        channel: 'UNVERIFIED_OEM_CHANNEL',
        notes: adjustNote.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      setAdjustNote('');
      setBannerError(null);
      setBannerSuccess(
        `Adjustment ${res.auditEntry.deltaFormatted} logged as ${res.status} (pending display verification).`
      );
      refreshData();
    },
    onError: (err: any) => {
      setBannerSuccess(null);
      setBannerError(extractApiErrorMessage(err, 'Adjustment request rejected.'));
    },
  });

  const confirmAdjMutation = useMutation({
    mutationFn: (params: { auditId: string; afterHundredths: number }) =>
      dairyBusinessService.confirmDeviceCalibrationAdjustment(selectedDeviceId, params.auditId, {
        afterHundredths: params.afterHundredths,
        displayConfirmed: true,
      }),
    onSuccess: () => {
      setBannerError(null);
      setBannerSuccess('Analyzer display value confirmed in calibration audit.');
      refreshData();
    },
    onError: (err: any) => {
      setBannerSuccess(null);
      setBannerError(extractApiErrorMessage(err, 'Confirmation failed.'));
    },
  });

  const autoSequenceMutation = useMutation({
    mutationFn: () => dairyBusinessService.attemptDeviceAutoSequence(selectedDeviceId),
    onError: (err: any) => {
      setBannerSuccess(null);
      setBannerError(
        extractApiErrorMessage(
          err,
          `Blocked: ${HARDWARE_SEQUENCE_NOT_VERIFIED_CODE}`
        )
      );
      refreshData();
    },
  });

  if (!isOwnerOrAdmin) {
    return null;
  }

  const handleKeypadPress = async (key: EkomilkKeypadKey) => {
    setBannerSuccess(null);
    setBannerError(null);
    const result = await sharedCollectionHardwareOrchestrator.sendEkomilkKeypadCommand(key);
    if (selectedDeviceId && !isOffline) {
      void dairyBusinessService
        .recordDeviceKeypadAudit(selectedDeviceId, {
          commandId: result.commandId,
          keyName: key,
          outcome: result.status,
          firmwareVersion: hwSnap.esp32.firmwareVersion,
          note: result.error,
        })
        .then(() => refreshData())
        .catch(() => {});
    }
    if (result.ok) {
      setBannerSuccess(
        `KEY_ACK verified: ${key} (GPIO${EKOMILK_KEYPAD_GPIO_MAP[key]}) pulsed 250ms (#${result.commandId}).`
      );
    } else {
      setBannerError(
        `${result.status}: ${result.error || `No ACK received for ${key}.`}`
      );
    }
  };

  const handleSavePasscodes = () => {
    const slots: Array<{ slot: 1 | 2 | 3; value?: string }> = [];
    if (passcode1.trim().length > 0) slots.push({ slot: 1, value: passcode1 });
    if (passcode2.trim().length > 0) slots.push({ slot: 2, value: passcode2 });
    if (passcode3.trim().length > 0) slots.push({ slot: 3, value: passcode3 });
    if (slots.length === 0) {
      setBannerError('Enter at least one passcode field to update.');
      return;
    }
    savePasscodesMutation.mutate(slots);
  };

  const cfg = configQuery.data;
  const selectedMachine = activeMachines.find((m) => m.deviceId === selectedDeviceId) ?? null;

  return (
    <ClayCard variant="raised" style={s.sectionCard}>
      <View style={s.rowBetween}>
        <Text style={[s.sectionTitle, styles.titleFlex]}>{t('modCalibTitle')}</Text>
        <ClayBadge label={HARDWARE_SEQUENCE_NOT_VERIFIED_CODE} variant="brass" />
      </View>

      <Text style={s.hintBody}>{t('modCalibSafetyHint')}</Text>

      <OperationFeedbackBanner
        successMessage={bannerSuccess}
        errorMessage={bannerError}
        onDismiss={() => {
          setBannerSuccess(null);
          setBannerError(null);
        }}
      />

      {/* Registered Machine Selector */}
      {activeMachines.length > 0 ? (
        <View style={s.chipRow}>
          {activeMachines.slice(0, 6).map((m) => (
            <Pressable
              key={m.deviceId}
              onPress={() => setSelectedDeviceId(m.deviceId)}
              style={[s.pill, selectedDeviceId === m.deviceId && s.pillActive]}
            >
              <Text style={[s.pillText, selectedDeviceId === m.deviceId && s.pillTextActive]}>
                {m.deviceId}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={s.mutedBody}>{t('modHwNoDevicesFound')}</Text>
      )}

      {/* Connection & Firmware Status */}
      <View style={styles.infoBox}>
        <Text style={styles.infoText}>
          Machine: {selectedDeviceId || '—'} · FW:{' '}
          {hwSnap.esp32.firmwareVersion || cfg?.firmwareVersion || selectedMachine?.firmwareVersion || 'Unknown'}
        </Text>
        <Text style={styles.infoText}>
          BLE: {hwSnap.esp32.connectionState} · Keypad: {hwSnap.keypad.status}
          {hwSnap.keypad.activeKey ? ` (${hwSnap.keypad.activeKey})` : ''}
        </Text>
      </View>

      {/* Isolated GPIO Keypad Controls */}
      <View style={styles.groupBox}>
        <Text style={s.sectionTitle}>{t('modCalibKeypadHeading')}</Text>
        <View style={styles.keypadRow}>
          {EKOMILK_KEYPAD_KEYS.map((key) => (
            <View key={key} style={styles.keypadBtnWrap}>
              <ClayButton
                title={`${key}\nGPIO${EKOMILK_KEYPAD_GPIO_MAP[key]}`}
                variant="secondary"
                size="sm"
                disabled={
                  hwSnap.esp32.connectionState !== 'CONNECTED' || hwSnap.keypad.pending
                }
                onPress={() => void handleKeypadPress(key)}
              />
            </View>
          ))}
        </View>
      </View>

      {/* Developer Mode Display Confirmation */}
      <View style={styles.groupBox}>
        <View style={s.rowBetween}>
          <Text style={s.sectionTitle}>{t('modCalibDevModeHeading')}</Text>
          <ClayBadge
            label={cfg?.developerModeState || 'UNCONFIRMED'}
            variant={
              cfg?.developerModeState === 'OPERATOR_CONFIRMED_ON' ||
              cfg?.developerModeState === 'MACHINE_VERIFIED_ON'
                ? 'forest'
                : 'brass'
            }
          />
        </View>
        <Pressable
          onPress={() => setDevModeDisplayConfirmed((v) => !v)}
          style={styles.checkboxRow}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: devModeDisplayConfirmed }}
        >
          <View style={[styles.checkboxBox, devModeDisplayConfirmed && styles.checkboxChecked]} />
          <Text style={styles.checkboxLabel}>
            Analyzer LCD display visually confirms Developer Mode state
          </Text>
        </Pressable>
        <ClayInput
          label="Developer Mode Note"
          value={devModeNote}
          onChangeText={setDevModeNote}
          placeholder="Optional display note"
        />
        <View style={s.actionRow}>
          <ClayButton
            title="Confirm ON"
            size="sm"
            variant="primary"
            disabled={isOffline || !selectedDeviceId || !devModeDisplayConfirmed || devModeMutation.isPending}
            onPress={() =>
              devModeMutation.mutate({
                action: 'CONFIRM_ON',
                displayConfirmation: true,
                note: devModeNote,
              })
            }
          />
          <ClayButton
            title="Mark OFF"
            size="sm"
            variant="secondary"
            disabled={isOffline || !selectedDeviceId || devModeMutation.isPending}
            onPress={() =>
              devModeMutation.mutate({ action: 'CONFIRM_OFF', note: devModeNote })
            }
          />
          <ClayButton
            title="Auto Sequence (Gated)"
            size="sm"
            variant="outline"
            disabled={isOffline || !selectedDeviceId || autoSequenceMutation.isPending}
            onPress={() => autoSequenceMutation.mutate()}
          />
        </View>
      </View>

      {/* Three Masked Passcode Vault Inputs */}
      <View style={styles.groupBox}>
        <Text style={s.sectionTitle}>{t('modCalibPasscodesHeading')}</Text>
        {([1, 2, 3] as const).map((slot) => {
          const meta = cfg?.passcodes?.find((p) => p.slot === slot);
          const val = slot === 1 ? passcode1 : slot === 2 ? passcode2 : passcode3;
          const setter = slot === 1 ? setPasscode1 : slot === 2 ? setPasscode2 : setPasscode3;
          return (
            <View key={slot} style={styles.passcodeRow}>
              <ClayInput
                label={`Passcode ${slot} (${meta?.configured ? `${meta.maskedDisplay} saved` : 'unset'})`}
                value={val}
                onChangeText={setter}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                placeholder={meta?.configured ? 'Replace encrypted passcode' : `Enter Passcode ${slot}`}
              />
              {meta?.configured ? (
                <ClayButton
                  title={`Clear #${slot}`}
                  variant="outline"
                  size="sm"
                  disabled={isOffline || savePasscodesMutation.isPending}
                  onPress={() => savePasscodesMutation.mutate([{ slot, clear: true }])}
                />
              ) : null}
            </View>
          );
        })}
        <ClayButton
          title={savePasscodesMutation.isPending ? 'Encrypting...' : 'Save Encrypted Passcodes'}
          variant="primary"
          size="sm"
          disabled={isOffline || !selectedDeviceId || savePasscodesMutation.isPending}
          loading={savePasscodesMutation.isPending}
          onPress={handleSavePasscodes}
        />
      </View>

      {/* Fixed-Point ±0.10 Adjustments */}
      <View style={styles.groupBox}>
        <Text style={s.sectionTitle}>{t('modCalibAdjustHeading')}</Text>
        <Text style={styles.infoText}>
          Fixed-point hundredths only (channel unverified pending OEM menu verification). Does not modify raw readings or financial records.
        </Text>
        <ClayInput
          label="Observed Before Value (Optional, e.g. 4.50)"
          value={beforeValueText}
          onChangeText={setBeforeValueText}
          keyboardType="decimal-pad"
          placeholder="4.50"
        />
        <ClayInput
          label="Audit Note (Optional)"
          value={adjustNote}
          onChangeText={setAdjustNote}
          placeholder="Bench verification note"
        />
        <View style={s.actionRow}>
          <ClayButton
            title={`Request ${formatHundredths(10, { signed: true })}`}
            variant="secondary"
            size="sm"
            disabled={isOffline || !selectedDeviceId || adjustmentMutation.isPending}
            onPress={() => adjustmentMutation.mutate(10)}
          />
          <ClayButton
            title={`Request ${formatHundredths(-10, { signed: true })}`}
            variant="secondary"
            size="sm"
            disabled={isOffline || !selectedDeviceId || adjustmentMutation.isPending}
            onPress={() => adjustmentMutation.mutate(-10)}
          />
        </View>
      </View>

      {/* Recent Audit Entries */}
      <View style={styles.groupBox}>
        <Text style={s.sectionTitle}>{t('modCalibAuditHeading')}</Text>
        {(auditQuery.data || []).length === 0 ? (
          <Text style={s.mutedBody}>No calibration audit records yet.</Text>
        ) : (
          (auditQuery.data || []).slice(0, 8).map((entry) => (
            <View key={entry.id} style={styles.auditRow}>
              <Text style={styles.auditTitle}>
                {entry.eventType} · {entry.verificationStatus}
              </Text>
              <Text style={styles.infoText}>
                {entry.keypadKey ? `Key ${entry.keypadKey} ` : ''}
                {entry.deltaFormatted ? `Δ ${entry.deltaFormatted} ` : ''}
                {entry.beforeFormatted ? `${entry.beforeFormatted} → ${entry.targetFormatted ?? '—'} ` : ''}
                {entry.afterFormatted ? `Verified ${entry.afterFormatted}` : ''}
              </Text>
              {entry.eventType === 'CALIBRATION_ADJUSTMENT_REQUESTED' ? (
                <View style={s.actionRow}>
                  <ClayInput
                    label="After Value"
                    value={confirmAfterByAuditId[entry.id] || ''}
                    onChangeText={(txt) =>
                      setConfirmAfterByAuditId((prev) => ({ ...prev, [entry.id]: txt }))
                    }
                    placeholder="4.60"
                    keyboardType="decimal-pad"
                  />
                  <ClayButton
                    title="Confirm"
                    size="sm"
                    variant="secondary"
                    disabled={isOffline || confirmAdjMutation.isPending}
                    onPress={() => {
                      const val = parseFixedPointHundredths(confirmAfterByAuditId[entry.id] || '');
                      if (val === null) {
                        setBannerError('Enter a valid fixed-point displayed value (e.g. 4.60).');
                        return;
                      }
                      confirmAdjMutation.mutate({ auditId: entry.id, afterHundredths: val });
                    }}
                  />
                </View>
              ) : null}
            </View>
          ))
        )}
      </View>
    </ClayCard>
  );
};

const styles = StyleSheet.create({
  titleFlex: {
    flexShrink: 1,
  },
  infoBox: {
    backgroundColor: DFARM_COLORS.paperMuted,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    padding: 10,
    gap: 4,
  },
  infoText: {
    fontSize: 12,
    color: DFARM_COLORS.ink,
    lineHeight: 16,
  },
  groupBox: {
    padding: 12,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.paperMuted,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    gap: 8,
  },
  keypadRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  keypadBtnWrap: {
    minWidth: '46%',
    flex: 1,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  checkboxBox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.paper,
  },
  checkboxChecked: {
    backgroundColor: DFARM_COLORS.forest,
    borderColor: DFARM_COLORS.forest,
  },
  checkboxLabel: {
    fontSize: 12,
    color: DFARM_COLORS.ink,
    flexShrink: 1,
  },
  passcodeRow: {
    gap: 4,
  },
  auditRow: {
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.line,
    gap: 2,
  },
  auditTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
});
