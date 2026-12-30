import React from 'react';
import { StyleSheet } from 'react-native';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DFARM_COLORS } from '../../../design-system';
import { StaffAccessDeniedView } from '../../../components/StaffShellViews';
import { StaffModuleShellView } from '../../../components/StaffModuleShells';
import { DairyStoreMobileView } from '../../../components/modules/DairyStoreMobileView';
import { useAuth } from '../../../features/auth/useAuth';
import {
  canAccessStaffModule,
  getStaffModuleSpec,
} from '../../../features/auth/unified/permissions';
import { canAccessRouteGroup } from '../../../features/auth/unified/routeGuard';

export default function StaffGuardedModuleShellScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ moduleId?: string | string[] }>();
  const rawModuleId = Array.isArray(params.moduleId) ? params.moduleId[0] : params.moduleId;
  const { session } = useAuth();

  const spec = getStaffModuleSpec(rawModuleId);
  const permissions = session?.permissions;
  const isAuthorized =
    canAccessRouteGroup(session, '(staff)') &&
    Boolean(spec && canAccessStaffModule(permissions, spec.id));

  if (!spec || !isAuthorized) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <StaffAccessDeniedView
          missingContext={
            spec
              ? spec.requiredAnyPermissions.slice(0, 3).join(' · ')
              : String(rawModuleId || 'unknown')
          }
          onBackHome={() => router.replace('/(staff)' as any)}
        />
      </SafeAreaView>
    );
  }

  if (spec.id === 'reports') {
    return <Redirect href={'/(staff)/analytics' as any} />;
  }

  if (spec.id === 'support') {
    return <Redirect href={'/(staff)/support' as any} />;
  }

  if (spec.id === 'dairy-store') {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <DairyStoreMobileView />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StaffModuleShellView moduleId={spec.id} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DFARM_COLORS.ivory,
  },
});
