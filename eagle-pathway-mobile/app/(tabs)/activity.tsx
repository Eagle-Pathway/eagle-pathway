import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, CommonStyles } from '../../src/utils/theme';
import { BookingsScreen } from '../../src/screens/index';
import { TrackerScreen } from '../../src/screens/index';
import TutorEarningsScreen from '../../src/screens/tutors/TutorEarningsScreen';
import ServiceRequestScreen from '../service-request';
import { useAuthStore } from '../../src/store/authStore';
import { getUserRole } from '../../src/utils/role';

type Segment = 'bookings' | 'tracker' | 'pay';

const SEGMENTS: { key: Segment; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { key: 'bookings', label: 'Sessions', icon: 'calendar-outline' },
  { key: 'tracker', label: 'Tracker', icon: 'bar-chart-outline' },
  { key: 'pay', label: 'Pay', icon: 'card-outline' },
];

export default function ActivityScreen() {
  const { user } = useAuthStore();
  const role = getUserRole(user).toLowerCase();
  const isTutor = role === 'tutor';
  const isCompany = role === 'company';
  const [active, setActive] = useState<Segment>('bookings');

  if (isCompany) {
    return (
      <SafeAreaView style={CommonStyles.screenBg} edges={['top']}>
        <View style={{ flex: 1, justifyContent: 'center', padding: Spacing.xl, gap: 12 }}>
          <Text style={{ fontSize: Typography.xl, fontWeight: Typography.bold, color: Colors.text }}>
            Company Recruitment &amp; Activation
          </Text>
          <Text style={{ fontSize: Typography.sm, color: Colors.textSecondary, lineHeight: 20 }}>
            Manage your 999 ETB activation, tutoring vacancies, and tutor hires on the Eagle Pathway Web Portal.
          </Text>
          <TouchableOpacity
            style={{ backgroundColor: Colors.blue, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 18, alignItems: 'center', marginTop: 8 }}
            onPress={() => Linking.openURL('https://web.eaglespathway.com/company-vacancies').catch(() => {})}
            activeOpacity={0.85}
          >
            <Text style={{ color: Colors.white, fontWeight: Typography.bold, fontSize: Typography.sm }}>
              Manage Vacancies on Web
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // For tutors this tab is labelled "Earnings" — show payouts, not the student
  // Sessions/Tracker/Pay activity segments.
  if (isTutor) {
    return <TutorEarningsScreen />;
  }

  return (
    <View style={CommonStyles.flex1}>
      <SafeAreaView style={styles.segmentWrap} edges={['top']}>
        <Text style={styles.heading}>Activity</Text>
        <View style={styles.segment}>
          {SEGMENTS.map(s => (
            <TouchableOpacity
              key={s.key}
              style={[styles.segBtn, active === s.key && styles.segBtnActive]}
              onPress={() => setActive(s.key)}
              activeOpacity={0.8}
            >
              <Text style={[styles.segText, active === s.key && styles.segTextActive]}>
                <Ionicons
                  name={s.icon}
                  size={12}
                  color={active === s.key ? Colors.blueDark : 'rgba(255,255,255,0.7)'}
                />{' '}{s.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </SafeAreaView>

      <View style={CommonStyles.flex1}>
        {active === 'bookings' ? <BookingsScreen hideHeader /> :
         active === 'tracker' ? <TrackerScreen hideHeader /> :
         <ServiceRequestScreen hideHeader onSubmitSuccess={() => setActive('bookings')} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  segmentWrap: {
    backgroundColor: Colors.blueDark,
    paddingHorizontal: Spacing.xl,
    paddingBottom: Spacing.md,
  },
  heading: {
    fontSize: Typography['2xl'],
    fontWeight: Typography.bold,
    color: Colors.white,
    marginBottom: Spacing.md,
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 12,
    padding: 3,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 10,
  },
  segBtnActive: {
    backgroundColor: Colors.white,
  },
  segText: {
    fontSize: Typography.sm,
    fontWeight: Typography.semibold,
    color: 'rgba(255,255,255,0.7)',
  },
  segTextActive: {
    color: Colors.blueDark,
  },
});
