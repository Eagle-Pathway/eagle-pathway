import React, { useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, TextInput, Linking,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { toast } from '@/utils/toast';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Colors, Typography, Spacing, Radius, CommonStyles } from '@/utils/theme';
import { Button } from '@/components/common';
import { KeyboardAwareScreen } from '@/components/KeyboardAwareScreen';
import { scholarshipsService } from '@/services/scholarships';
import { useAuthStore } from '@/store/authStore';
import { useScholarshipStore } from '@/store/scholarshipStore';
import type { Scholarship } from '@/types';

export function MagicDraftScreen() {
  const { scholarshipId } = useLocalSearchParams<{ scholarshipId: string }>();
  const { user } = useAuthStore();
  const { generateMagicSOP, isGeneratingMagicSOP } = useScholarshipStore();
  const [scholarship, setScholarship] = useState<Scholarship | null>(null);
  const [draft, setDraft] = useState('');

  // Mode & Socratic Scaffold States
  const [mode, setMode] = useState<'co_writer' | 'instant'>('co_writer');
  const [hookNotes, setHookNotes] = useState('');
  const [academicNotes, setAcademicNotes] = useState('');
  const [institutionNotes, setInstitutionNotes] = useState('');
  const [impactNotes, setImpactNotes] = useState('');

  useEffect(() => {
    if (scholarshipId) {
      scholarshipsService.getScholarshipById(scholarshipId).then(setScholarship).catch(console.error);
    }
  }, [scholarshipId]);

  const handleGenerate = async () => {
    if (!user || !scholarship) return;
    const coWriteSections = mode === 'co_writer' ? {
      hookNotes,
      academicNotes,
      institutionNotes,
      impactNotes,
    } : undefined;
    const result = await generateMagicSOP(user, scholarship, coWriteSections);
    setDraft(result);
  };

  const handleCopy = async () => {
    if (!draft) return;
    try {
      await Clipboard.setStringAsync(draft);
      toast.success('Copied!', 'Draft copied to clipboard. You can now use it in your application.');
    } catch {
      toast.info('Notice', 'Could not copy draft to clipboard.');
    }
  };

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
      <View style={magicStyles.header}>
        <TouchableOpacity style={magicStyles.backBtn} onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/home'))} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={20} color={Colors.text} />
        </TouchableOpacity>
        <Text style={magicStyles.title} numberOfLines={1}>Eagle AI Magic Draft</Text>
        <View style={{ width: 38 }} />
      </View>

      <KeyboardAwareScreen contentContainerStyle={{ padding: Spacing.xl, paddingBottom: 140 }}>
        {!draft ? (
          <View>
            {/* Mode Switcher */}
            <View style={magicStyles.modeSwitcher}>
              <TouchableOpacity
                style={[magicStyles.modeTab, mode === 'co_writer' && magicStyles.modeTabActive]}
                onPress={() => setMode('co_writer')}
                activeOpacity={0.8}
              >
                <Ionicons name="book" size={14} color={mode === 'co_writer' ? Colors.blue : Colors.textSecondary} />
                <Text style={[magicStyles.modeTabText, mode === 'co_writer' && magicStyles.modeTabTextActive]}>
                  Guided Co-Writer
                </Text>
                <View style={magicStyles.recBadge}>
                  <Text style={magicStyles.recBadgeText}>REC</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={[magicStyles.modeTab, mode === 'instant' && magicStyles.modeTabActive]}
                onPress={() => setMode('instant')}
                activeOpacity={0.8}
              >
                <Ionicons name="flash" size={14} color={mode === 'instant' ? Colors.blue : Colors.textSecondary} />
                <Text style={[magicStyles.modeTabText, mode === 'instant' && magicStyles.modeTabTextActive]}>
                  Instant Draft
                </Text>
              </TouchableOpacity>
            </View>

            {mode === 'co_writer' ? (
              <View style={{ marginTop: Spacing.md }}>
                <Text style={magicStyles.coWriterHeading}>Socratic Co-Writing Scaffold</Text>
                <Text style={magicStyles.coWriterSub}>
                  Answer these 4 prompts in bullet points. The AI synthesizes your authentic thoughts into a committee-grade SOP without fabricating achievements.
                </Text>

                {/* Section 1 */}
                <View style={magicStyles.scaffoldCard}>
                  <Text style={magicStyles.scaffoldLabel}>1. The Intellectual Hook &amp; Problem</Text>
                  <Text style={magicStyles.scaffoldHint}>What specific real-world challenge or technical bottleneck sparked your research drive?</Text>
                  <TextInput
                    style={magicStyles.scaffoldInput}
                    multiline
                    placeholder="e.g. Observed severe agricultural supply chain losses during laboratory fieldwork..."
                    placeholderTextColor={Colors.textSecondary}
                    value={hookNotes}
                    onChangeText={setHookNotes}
                  />
                </View>

                {/* Section 2 */}
                <View style={magicStyles.scaffoldCard}>
                  <Text style={magicStyles.scaffoldLabel}>2. Academic Foundation &amp; Capstone</Text>
                  <Text style={magicStyles.scaffoldHint}>What undergraduate coursework, thesis findings, or quantifiable metrics prove your rigor?</Text>
                  <TextInput
                    style={magicStyles.scaffoldInput}
                    multiline
                    placeholder="e.g. Led senior capstone team developing sensor nodes; achieved 92% transmission uptime..."
                    placeholderTextColor={Colors.textSecondary}
                    value={academicNotes}
                    onChangeText={setAcademicNotes}
                  />
                </View>

                {/* Section 3 */}
                <View style={magicStyles.scaffoldCard}>
                  <Text style={magicStyles.scaffoldLabel}>3. Target University Synergy</Text>
                  <Text style={magicStyles.scaffoldHint}>Which specific research laboratory or professors at {scholarship?.name || 'the host university'} do you align with?</Text>
                  <TextInput
                    style={magicStyles.scaffoldInput}
                    multiline
                    placeholder="e.g. Eager to collaborate with faculty labs specializing in decentralized smart infrastructure..."
                    placeholderTextColor={Colors.textSecondary}
                    value={institutionNotes}
                    onChangeText={setInstitutionNotes}
                  />
                </View>

                {/* Section 4 */}
                <View style={magicStyles.scaffoldCard}>
                  <Text style={magicStyles.scaffoldLabel}>4. Knowledge Transfer to Ethiopia</Text>
                  <Text style={magicStyles.scaffoldHint}>What is your concrete 5-year post-graduation roadmap to bring value back to your community?</Text>
                  <TextInput
                    style={magicStyles.scaffoldInput}
                    multiline
                    placeholder="e.g. Return to establish localized technical training and partner with regional research centers..."
                    placeholderTextColor={Colors.textSecondary}
                    value={impactNotes}
                    onChangeText={setImpactNotes}
                  />
                </View>

                <Button 
                  title={isGeneratingMagicSOP ? 'Synthesizing Co-Written Draft...' : 'Synthesize Co-Written SOP'} 
                  variant='primary' 
                  onPress={handleGenerate} 
                  loading={isGeneratingMagicSOP}
                  style={{ width: '100%', marginTop: Spacing.lg }}
                />
              </View>
            ) : (
              <View style={magicStyles.emptyState}>
                <View style={magicStyles.aiCircle}>
                  <Ionicons name="sparkles" size={44} color={Colors.blue} />
                </View>
                <Text style={magicStyles.emptyTitle}>Ready to write your SOP?</Text>
                <Text style={magicStyles.emptySub}>
                  We will combine your profile summary, GPA ({user?.gpa || '3.5'}), and interests with the requirements of {scholarship?.name || 'this scholarship'} to create an instant outline.
                </Text>
                <Button 
                  title={isGeneratingMagicSOP ? 'Generating SOP...' : 'Generate My Draft Now'} 
                  variant='primary' 
                  onPress={handleGenerate} 
                  loading={isGeneratingMagicSOP}
                  style={{ width: '100%', marginTop: Spacing.xl }}
                />
              </View>
            )}
          </View>
        ) : (
          <View>
            <View style={magicStyles.draftHeader}>
              <Text style={magicStyles.draftLabel}>AI-Generated Statement of Purpose</Text>
              <TouchableOpacity onPress={handleCopy} activeOpacity={0.7} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Ionicons name="copy-outline" size={14} color={Colors.blue} />
                <Text style={{ color: Colors.blue, fontWeight: 'bold' }}>Copy All</Text>
              </TouchableOpacity>
            </View>
            <View style={magicStyles.draftCard}>
              <Text style={magicStyles.draftText}>{draft}</Text>
            </View>
            <View style={magicStyles.tipBox}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <Ionicons name="bulb-outline" size={16} color="#7a5c1e" />
                <Text style={magicStyles.tipTitle}>Tip for Success</Text>
              </View>
              <Text style={magicStyles.tipText}>
                This is an authentic draft structured from your inputs! We recommend polishing transitions in the SOP Editor before final submission.
              </Text>
            </View>

            {/* Official Admissions Consultant Escalation Bridge */}
            <View style={magicStyles.tutorBridgeCard}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <Ionicons name="ribbon" size={18} color={Colors.blue} />
                <Text style={magicStyles.tutorBridgeTitle}>1-on-1 Admissions Consultant Polish</Text>
              </View>
              <Text style={magicStyles.tutorBridgeSub}>
                Want our senior European admissions consulting team to conduct a line-by-line review and final polish of your Statement of Purpose before official submission? Contact us directly:
              </Text>

              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <TouchableOpacity
                  style={[magicStyles.tutorBridgeBtn, { backgroundColor: '#0284C7', flex: 1 }]}
                  onPress={() => Linking.openURL('https://t.me/Italy_premiumservice')}
                  activeOpacity={0.85}
                >
                  <Ionicons name="paper-plane" size={14} color={Colors.white} />
                  <Text style={magicStyles.tutorBridgeBtnText}>Telegram</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[magicStyles.tutorBridgeBtn, { backgroundColor: '#059669', flex: 1 }]}
                  onPress={() => Linking.openURL('https://wa.me/4915215828900?text=Hello%20Eagle%20Pathway%2C%20I%20would%20like%20to%20request%20a%201-on-1%20SOP%20Review%20for%20my%20application.')}
                  activeOpacity={0.85}
                >
                  <Ionicons name="logo-whatsapp" size={14} color={Colors.white} />
                  <Text style={magicStyles.tutorBridgeBtnText}>WhatsApp</Text>
                </TouchableOpacity>
              </View>

              <Text style={{ fontSize: 10, color: Colors.textSecondary, textAlign: 'center', marginTop: 6 }}>
                Telegram: @Italy_premiumservice · WhatsApp: +49 152 158 28900
              </Text>
            </View>

            <Button 
              title='Edit in SOP Editor' 
              variant='primary' 
              onPress={() => {
                if (scholarshipId) {
                  router.push({ pathname: '/scholarship/sop', params: { scholarshipName: scholarship?.name || '' } });
                } else {
                  router.push({ pathname: '/tracker' });
                }
              }} 
              style={{ marginTop: Spacing.md }}
            />
          </View>
        )}
      </KeyboardAwareScreen>
    </SafeAreaView>
  );
}

const magicStyles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.xl, backgroundColor: Colors.card, borderBottomWidth: 1, borderBottomColor: Colors.border },
  backBtn: { width: 38, height: 38, backgroundColor: Colors.grayLight, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: Typography.xl, fontWeight: Typography.bold, color: Colors.text, textAlign: 'center' },
  emptyState: { alignItems: 'center', justifyContent: 'center', paddingTop: 40 },
  aiCircle: { width: 100, height: 100, borderRadius: 50, backgroundColor: Colors.blueLight, alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.xl },
  emptyTitle: { fontSize: Typography['3xl'], fontWeight: Typography.bold, color: Colors.text, textAlign: 'center' },
  emptySub: { fontSize: Typography.md, color: Colors.textSecondary, textAlign: 'center', marginTop: Spacing.md, lineHeight: 24 },
  draftHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.md },
  draftLabel: { fontSize: Typography.sm, fontWeight: Typography.bold, color: Colors.textSecondary, textTransform: 'uppercase' },
  draftCard: { backgroundColor: Colors.white, padding: Spacing.lg, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border },
  draftText: { fontSize: Typography.md, color: Colors.text, lineHeight: 24 },
  tipBox: { marginTop: Spacing.xl, backgroundColor: Colors.goldLight, padding: Spacing.md, borderRadius: Radius.lg, borderWidth: 1, borderColor: '#e8d5a0' },
  tipTitle: { fontWeight: 'bold', color: '#7a5c1e', marginBottom: 4 },
  tipText: { fontSize: 13, color: '#9a7230', lineHeight: 20 },
  modeSwitcher: { flexDirection: 'row', backgroundColor: Colors.grayLight, padding: 4, borderRadius: Radius.xl, marginBottom: Spacing.md },
  modeTab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: Radius.lg },
  modeTabActive: { backgroundColor: Colors.white, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.1, shadowRadius: 2, elevation: 1 },
  modeTabText: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: Colors.textSecondary },
  modeTabTextActive: { color: Colors.blue, fontWeight: Typography.bold },
  recBadge: { backgroundColor: '#DBEAFE', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4 },
  recBadgeText: { fontSize: 8, fontWeight: Typography.bold, color: Colors.blueDark },
  coWriterHeading: { fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.text, marginBottom: 4 },
  coWriterSub: { fontSize: Typography.xs, color: Colors.textSecondary, lineHeight: 18, marginBottom: Spacing.md },
  scaffoldCard: { backgroundColor: Colors.white, padding: Spacing.md, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border, marginBottom: Spacing.md },
  scaffoldLabel: { fontSize: Typography.sm, fontWeight: Typography.bold, color: Colors.blueDark, marginBottom: 2 },
  scaffoldHint: { fontSize: Typography.xs, color: Colors.textSecondary, marginBottom: Spacing.sm, lineHeight: 16 },
  scaffoldInput: { backgroundColor: Colors.bg, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, padding: Spacing.sm, fontSize: Typography.sm, color: Colors.text, minHeight: 65, textAlignVertical: 'top' },
  tutorBridgeCard: { backgroundColor: '#EFF6FF', borderRadius: Radius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: '#BFDBFE', marginTop: Spacing.xl },
  tutorBridgeTitle: { fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.blueDark },
  tutorBridgeSub: { fontSize: Typography.sm, color: Colors.textSecondary, lineHeight: 20, marginVertical: 6 },
  tutorBridgeBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: Colors.blue, paddingVertical: 10, borderRadius: Radius.lg },
  tutorBridgeBtnText: { color: Colors.white, fontSize: Typography.sm, fontWeight: Typography.bold },
});
