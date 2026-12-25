import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, TextInput, ScrollView,
  TouchableOpacity, ActivityIndicator, Modal, Linking
} from 'react-native';
import { toast } from '@/utils/toast';
import { showError } from '@/utils/errorHandler';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, router } from 'expo-router';
import { Colors, Typography, Spacing, Radius, CommonStyles } from '@/utils/theme';
import { useScholarshipStore } from '@/store/scholarshipStore';
import { useAuthStore } from '@/store/authStore';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '@/components/common';
import { KeyboardAwareScreen } from '@/components/KeyboardAwareScreen';
import { draftStore } from '@/services/draftStore';

type AiInlineComment = {
  paragraph_index: number;
  quote: string;
  severity: 'strength' | 'suggestion' | 'critical';
  comment: string;
  hint_ladder?: {
    level1_socratic?: string;
    level2_starter?: string;
    level3_model?: string;
  };
  suggested_revision?: string;
};

type AiSopReport = {
  score: number;
  feedback: string;
  suggestions: string[];
  inline_comments?: AiInlineComment[];
  institution_mismatch?: {
    detected: boolean;
    selected_target: string;
    detected_in_text: string;
    warning: string | null;
  };
};

export default function SOPEditorScreen() {
  const insets = useSafeAreaInsets();
  const { applicationId, scholarshipName } = useLocalSearchParams<{ applicationId: string, scholarshipName: string }>();
  const { user } = useAuthStore();
  const { applications, updateSOP, reviewSOP, isReviewingSOP } = useScholarshipStore();
  
  const application = applications.find(a => a.id === applicationId);
  const [content, setContent] = useState(application?.sop_content || '');
  const [isSaving, setIsSaving] = useState(false);
  const [aiReport, setAiReport] = useState<AiSopReport | null>(null);
  const [showAiModal, setShowAiModal] = useState(false);
  const [revealedHints, setRevealedHints] = useState<Record<number, { level2?: boolean; level3?: boolean }>>({});

  const handleApplyRevision = (quote: string, revision: string) => {
    if (!quote || !revision) return;
    if (content.includes(quote)) {
      const updated = content.replace(quote, revision);
      setContent(updated);
      toast.success('Applied to Draft', 'Revision was dropped directly into your SOP.');
    } else {
      setContent(prev => prev.trim() + '\n\n' + revision);
      toast.info('Appended to Draft', 'Revision was added to your draft.');
    }
  };

  // Restore local unsaved SOP draft on mount
  useEffect(() => {
    let isMounted = true;
    const loadLocalDraft = async () => {
      const targetId = application?.scholarship_id || applicationId;
      if (!targetId) return;
      try {
        const localDraft = await draftStore.getSopDraft(targetId);
        if (localDraft && localDraft.trim() && isMounted) {
          if (!application?.sop_content || localDraft !== application.sop_content) {
            setContent(localDraft);
            toast.info('Draft Restored', 'Restored your unsaved local SOP draft.');
          }
        }
      } catch (err) {
        console.error('Failed to load local SOP draft:', err);
      }
    };
    loadLocalDraft();
    return () => { isMounted = false; };
  }, [application?.scholarship_id, applicationId]);

  // Auto-save local draft on content change
  useEffect(() => {
    const targetId = application?.scholarship_id || applicationId;
    if (targetId && content.trim()) {
      draftStore.saveSopDraft(targetId, content).catch(console.error);
    }
  }, [content, application?.scholarship_id, applicationId]);

  const wordCount = content.split(/\s+/).filter(w => w.length > 0).length;

  const handleSave = async () => {
    if (!applicationId) return;
    setIsSaving(true);
    try {
      await updateSOP(applicationId, content);
      const targetId = application?.scholarship_id || applicationId;
      if (targetId) {
        await draftStore.clearSopDraft(targetId).catch(console.error);
      }
      toast.success('Draft saved', 'Your SOP draft was saved successfully.');
    } catch (error) {
      showError(error, 'Save Failed');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAiReview = async () => {
    if (!content.trim()) return toast.warning('Empty SOP', 'Please write something before requesting a review.');
    try {
      const result = await reviewSOP(content, application?.scholarship_id, user?.id);
      setAiReport(result);
      setShowAiModal(true);
    } catch (error) {
      showError(error, 'AI Review Error');
    }
  };

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/home'))} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={20} color={Colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>SOP Editor</Text>
          <Text style={styles.headerSub} numberOfLines={1}>{scholarshipName || 'Your Application'}</Text>
        </View>
        <TouchableOpacity 
          style={[styles.saveBtn, isSaving && { opacity: 0.6 }]} 
          onPress={handleSave}
          disabled={isSaving}
        >
          {isSaving ? <ActivityIndicator size="small" color={Colors.blue} /> : <Text style={styles.saveText}>Save Draft</Text>}
        </TouchableOpacity>
      </View>

      <KeyboardAwareScreen contentContainerStyle={styles.scrollContent}>
        <View style={styles.editorWrap}>
          <View style={styles.toolbar}>
            <View style={styles.wordCountWrap}>
              <Text style={[styles.wordCount, wordCount < 500 && { color: Colors.orange }]}>
                {wordCount} words
              </Text>
              <Text style={styles.wordTarget}> (Target: 600-800)</Text>
            </View>
            <TouchableOpacity style={styles.aiButton} onPress={handleAiReview} disabled={isReviewingSOP}>
              {isReviewingSOP ? (
                <ActivityIndicator size="small" color={Colors.white} />
              ) : (
                <>
                  <Ionicons name="sparkles" size={16} color={Colors.white} />
                  <Text style={styles.aiBtnText}>AI Review</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          <TextInput
            style={styles.input}
            multiline
            placeholder="Introduce yourself, your academic background, and why you are the perfect candidate for this scholarship..."
            value={content}
            onChangeText={setContent}
            textAlignVertical="top"
            placeholderTextColor={Colors.textSecondary}
          />
        </View>
        
        <View style={styles.tipsBox}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
            <Ionicons name="bulb-outline" size={16} color={Colors.goldDark} />
            <Text style={styles.tipsTitle}>Eagle Advice</Text>
          </View>
          <Text style={styles.tipsText}>
            Focus on your "Why". Explain how this specific scholarship connects your past achievements to your future goals in Ethiopia.
          </Text>
        </View>
      </KeyboardAwareScreen>

      {/* AI Report Modal */}
      <Modal visible={showAiModal} transparent animationType="slide" onRequestClose={() => setShowAiModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { paddingBottom: Math.max(insets.bottom, Spacing.xl) }]}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="sparkles" size={18} color={Colors.gold} />
                <Text style={styles.modalTitle}>Eagle AI Audit</Text>
              </View>
              <TouchableOpacity onPress={() => setShowAiModal(false)}>
                <Ionicons name="close" size={20} color={Colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {/* Critical Target Institution Mismatch Alert */}
              {aiReport?.institution_mismatch?.detected && (
                <View style={styles.mismatchAlertCard}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                    <Ionicons name="warning" size={18} color="#991B1B" />
                    <Text style={styles.mismatchAlertTitle}>Target Institution Mismatch</Text>
                    <View style={styles.mismatchBadge}>
                      <Text style={styles.mismatchBadgeText}>Disqualification Risk</Text>
                    </View>
                  </View>
                  <Text style={styles.mismatchText}>
                    Selected target: <Text style={{ fontWeight: 'bold' }}>"{aiReport.institution_mismatch.selected_target}"</Text>
                    {'\n'}Statement addresses: <Text style={{ fontWeight: 'bold' }}>"{aiReport.institution_mismatch.detected_in_text}"</Text>
                  </Text>
                  <Text style={styles.mismatchSubText}>
                    Admissions boards immediately disqualify applications addressed to another university. Please align your target or text.
                  </Text>
                </View>
              )}

              <View style={styles.scoreCircleWrap}>
                <View style={[styles.scoreCircle, { borderColor: (aiReport?.score ?? 0) > 70 ? Colors.green : Colors.orange }]}>
                  <Text style={styles.scoreNum}>{aiReport?.score ?? 0}</Text>
                  <Text style={styles.scoreLabel}>Impact Score</Text>
                </View>
              </View>

              <Text style={styles.sectionHeading}>Overall Feedback</Text>
              <Text style={styles.feedbackText}>{aiReport?.feedback}</Text>

              {!!aiReport?.inline_comments?.length && (
                <>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: Spacing.md, marginBottom: 8 }}>
                    <Text style={styles.sectionHeading}>Socratic Hint Ladders</Text>
                    <View style={styles.pedagogicalBadge}>
                      <Text style={styles.pedagogicalBadgeText}>Anti-Crutch</Text>
                    </View>
                  </View>

                  {aiReport.inline_comments.map((comment, i) => {
                    const ladder = comment.hint_ladder;
                    const isLevel2Open = revealedHints[i]?.level2;
                    const isLevel3Open = revealedHints[i]?.level3;
                    const modelRevision = ladder?.level3_model || comment.suggested_revision;

                    return (
                      <View key={`${comment.paragraph_index}-${i}`} style={styles.inlineCommentCard}>
                        <View style={styles.inlineCommentHeader}>
                          <Text style={styles.inlineCommentLabel}>
                            Paragraph {comment.paragraph_index + 1}
                          </Text>
                          <Text style={[
                            styles.inlineSeverity,
                            comment.severity === 'critical' && styles.inlineSeverityCritical,
                            comment.severity === 'strength' && styles.inlineSeverityStrength,
                          ]}>
                            {comment.severity}
                          </Text>
                        </View>
                        {!!comment.quote && <Text style={styles.inlineQuote}>"{comment.quote}"</Text>}
                        <Text style={styles.inlineCommentText}>{comment.comment}</Text>

                        {/* Level 1: Socratic Inquiry */}
                        <View style={styles.socraticLevel1}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 3 }}>
                            <Ionicons name="help-circle" size={14} color={Colors.blue} />
                            <Text style={styles.socraticL1Title}>Level 1 · Socratic Reflection</Text>
                          </View>
                          <Text style={styles.socraticL1Text}>
                            {ladder?.level1_socratic || "What concrete metric, undergraduate project, or faculty module validates this claim?"}
                          </Text>
                        </View>

                        {/* Level 2: Structural Starter */}
                        {!isLevel2Open ? (
                          <TouchableOpacity
                            style={styles.revealHintBtn}
                            onPress={() => setRevealedHints(prev => ({ ...prev, [i]: { ...prev[i], level2: true } }))}
                            activeOpacity={0.7}
                          >
                            <Ionicons name="chevron-down" size={14} color={Colors.blue} />
                            <Text style={styles.revealHintBtnText}>Reveal Level 2 Hint · Sentence Starter</Text>
                          </TouchableOpacity>
                        ) : (
                          <View style={styles.socraticLevel2}>
                            <Text style={styles.socraticL2Title}>Level 2 · Structural Sentence Starter</Text>
                            <Text style={styles.socraticL2Text}>
                              {ladder?.level2_starter || "Framing template: 'During my capstone project in [Field], I developed [Project], resulting in...'"}
                            </Text>
                          </View>
                        )}

                        {/* Level 3: Model Revision */}
                        {!!modelRevision && (
                          !isLevel3Open ? (
                            <TouchableOpacity
                              style={styles.revealHintBtn}
                              onPress={() => setRevealedHints(prev => ({ ...prev, [i]: { ...prev[i], level3: true } }))}
                              activeOpacity={0.7}
                            >
                              <Ionicons name="chevron-down" size={14} color={Colors.textSecondary} />
                              <Text style={[styles.revealHintBtnText, { color: Colors.textSecondary }]}>
                                Reveal Level 3 · Model Rewrite (Drop-In)
                              </Text>
                            </TouchableOpacity>
                          ) : (
                            <View style={styles.revisionBox}>
                              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                                <Text style={styles.revisionLabel}>Level 3 · Committee Model Revision</Text>
                                <Text style={{ fontSize: 9, color: Colors.green, fontWeight: 'bold' }}>FULL SOLUTION</Text>
                              </View>
                              <Text style={styles.revisionText}>"{modelRevision}"</Text>
                              <TouchableOpacity
                                style={styles.applyRevisionBtn}
                                onPress={() => handleApplyRevision(comment.quote, modelRevision)}
                                activeOpacity={0.8}
                              >
                                <Ionicons name="sparkles" size={13} color={Colors.white} />
                                <Text style={styles.applyRevisionBtnText}>Apply Revision to Draft</Text>
                              </TouchableOpacity>
                            </View>
                          )
                        )}
                      </View>
                    );
                  })}
                </>
              )}

              <Text style={styles.sectionHeading}>Actionable Suggestions</Text>
              {aiReport?.suggestions?.map((s: string, i: number) => (
                <View key={i} style={styles.suggestionRow}>
                  <Text style={styles.bullet}>•</Text>
                  <Text style={styles.suggestionText}>{s}</Text>
                </View>
              ))}

              {/* Official Admissions Consultant Escalation Bridge */}
              <View style={styles.tutorBridgeCard}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                  <Ionicons name="ribbon" size={18} color={Colors.blue} />
                  <Text style={styles.tutorBridgeTitle}>1-on-1 Admissions Consultant Review</Text>
                </View>
                <Text style={styles.tutorBridgeSub}>
                  Want our dedicated European admissions consulting team to conduct a line-by-line review and final polish of your Statement of Purpose? Contact us directly:
                </Text>

                <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                  <TouchableOpacity
                    style={[styles.tutorBridgeBtn, { backgroundColor: '#0284C7', flex: 1 }]}
                    onPress={() => Linking.openURL('https://t.me/Italy_premiumservice')}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="paper-plane" size={14} color={Colors.white} />
                    <Text style={styles.tutorBridgeBtnText}>Telegram</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.tutorBridgeBtn, { backgroundColor: '#059669', flex: 1 }]}
                    onPress={() => Linking.openURL('https://wa.me/4915215828900?text=Hello%20Eagle%20Pathway%2C%20I%20would%20like%20to%20request%20a%201-on-1%20SOP%20Review%20for%20my%20application.')}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="logo-whatsapp" size={14} color={Colors.white} />
                    <Text style={styles.tutorBridgeBtnText}>WhatsApp</Text>
                  </TouchableOpacity>
                </View>

                <Text style={{ fontSize: 10, color: Colors.textSecondary, textAlign: 'center', marginTop: 6 }}>
                  Telegram: @Italy_premiumservice · WhatsApp: +49 152 158 28900
                </Text>
              </View>

              <TouchableOpacity 
                style={styles.closeModalBtn} 
                onPress={() => setShowAiModal(false)}
              >
                <Text style={styles.closeModalBtnText}>Got it, will improve!</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.xl,
    backgroundColor: Colors.white,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    gap: Spacing.md
  },
  headerTitle: { fontSize: Typography.xl, fontWeight: Typography.bold, color: Colors.text },
  headerSub: { fontSize: Typography.xs, color: Colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5 },
  backBtn: { width: 36, height: 36, backgroundColor: Colors.grayLight, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  saveBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: Colors.blueLight },
  saveText: { color: Colors.blue, fontWeight: Typography.bold, fontSize: 13 },
  scrollContent: { padding: Spacing.xl },
  editorWrap: {
    backgroundColor: Colors.white,
    borderRadius: Radius['2xl'],
    borderWidth: 1,
    borderColor: Colors.border,
    minHeight: 500,
    overflow: 'hidden'
  },
  toolbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.grayLight,
    backgroundColor: Colors.bg
  },
  wordCountWrap: { flexDirection: 'row', alignItems: 'center' },
  wordCount: { fontSize: 12, fontWeight: Typography.bold, color: Colors.text },
  wordTarget: { fontSize: 11, color: Colors.textSecondary },
  aiButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.blue,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full
  },
  aiBtnText: { color: Colors.white, fontWeight: Typography.bold, fontSize: 12 },
  input: {
    flex: 1,
    padding: Spacing.lg,
    fontSize: Typography.md,
    color: Colors.text,
    lineHeight: 24,
    minHeight: 400
  },
  tipsBox: {
    marginTop: Spacing.xl,
    padding: Spacing.lg,
    backgroundColor: Colors.goldLight,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: '#e8d5a0'
  },
  tipsTitle: { fontWeight: 'bold', color: '#7a5c1e', marginBottom: 4 },
  tipsText: { fontSize: 13, color: '#9a7230', lineHeight: 20 },
  
  // Modal Styles
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalContent: {
    backgroundColor: Colors.white,
    borderTopLeftRadius: Radius['3xl'],
    borderTopRightRadius: Radius['3xl'],
    padding: Spacing.xl,
    maxHeight: '85%'
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.xl },
  modalTitle: { fontSize: Typography['2xl'], fontWeight: Typography.bold, color: Colors.text },
  scoreCircleWrap: { alignItems: 'center', marginBottom: Spacing.xl },
  scoreCircle: {
    width: 100, height: 100,
    borderRadius: 50,
    borderWidth: 8,
    alignItems: 'center',
    justifyContent: 'center'
  },
  scoreNum: { fontSize: 32, fontWeight: Typography.bold, color: Colors.text },
  scoreLabel: { fontSize: 10, color: Colors.textSecondary, textTransform: 'uppercase' },
  mismatchAlertCard: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1.5,
    borderColor: '#FCA5A5',
    borderRadius: Radius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  mismatchAlertTitle: {
    fontSize: 11,
    fontWeight: Typography.bold,
    color: '#991B1B',
    textTransform: 'uppercase',
    flex: 1,
  },
  mismatchBadge: {
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.full,
  },
  mismatchBadgeText: {
    fontSize: 9,
    fontWeight: Typography.bold,
    color: '#991B1B',
    textTransform: 'uppercase',
  },
  mismatchText: {
    fontSize: Typography.xs,
    color: '#7F1D1D',
    lineHeight: 18,
    marginVertical: 4,
  },
  mismatchSubText: {
    fontSize: 10,
    color: '#991B1B',
    fontStyle: 'italic',
  },
  sectionHeading: { fontSize: Typography.sm, fontWeight: Typography.bold, color: Colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8, marginTop: Spacing.md },
  feedbackText: { fontSize: Typography.md, color: Colors.text, lineHeight: 24 },
  inlineCommentCard: {
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.bg,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  inlineCommentHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.sm, marginBottom: 6 },
  inlineCommentLabel: { fontSize: Typography.xs, fontWeight: Typography.bold, color: Colors.textSecondary, textTransform: 'uppercase' },
  inlineSeverity: { fontSize: 10, fontWeight: Typography.bold, color: Colors.blue, textTransform: 'uppercase' },
  inlineSeverityCritical: { color: Colors.red },
  inlineSeverityStrength: { color: Colors.green },
  inlineQuote: { fontSize: Typography.xs, color: Colors.textSecondary, fontStyle: 'italic', marginBottom: 6 },
  inlineCommentText: { fontSize: Typography.sm, color: Colors.text, lineHeight: 20 },
  revisionBox: { marginTop: Spacing.sm, padding: Spacing.sm, borderRadius: Radius.md, backgroundColor: Colors.white, borderWidth: 1, borderColor: Colors.border },
  revisionLabel: { fontSize: 10, color: Colors.textSecondary, fontWeight: Typography.bold, textTransform: 'uppercase', marginBottom: 4 },
  revisionText: { fontSize: Typography.sm, color: Colors.text, lineHeight: 20 },
  pedagogicalBadge: { backgroundColor: '#DBEAFE', paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.full },
  pedagogicalBadgeText: { fontSize: 9, fontWeight: Typography.bold, color: Colors.blueDark, textTransform: 'uppercase' },
  socraticLevel1: { backgroundColor: '#EFF6FF', borderRadius: Radius.md, padding: Spacing.sm, marginTop: Spacing.sm, borderWidth: 1, borderColor: '#BFDBFE' },
  socraticL1Title: { fontSize: 10, fontWeight: Typography.bold, color: Colors.blue, textTransform: 'uppercase' },
  socraticL1Text: { fontSize: Typography.xs, color: Colors.text, lineHeight: 18 },
  revealHintBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8, paddingVertical: 4 },
  revealHintBtnText: { fontSize: 11, fontWeight: Typography.semibold, color: Colors.blue },
  socraticLevel2: { backgroundColor: '#FEF3C7', borderRadius: Radius.md, padding: Spacing.sm, marginTop: Spacing.sm, borderWidth: 1, borderColor: '#FDE68A' },
  socraticL2Title: { fontSize: 10, fontWeight: Typography.bold, color: '#92400E', textTransform: 'uppercase', marginBottom: 2 },
  socraticL2Text: { fontSize: Typography.xs, color: '#78350F', fontStyle: 'italic', lineHeight: 18 },
  applyRevisionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: Colors.green, paddingVertical: 8, borderRadius: Radius.md, marginTop: 8 },
  applyRevisionBtnText: { color: Colors.white, fontSize: 11, fontWeight: Typography.bold },
  tutorBridgeCard: { backgroundColor: '#EFF6FF', borderRadius: Radius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: '#BFDBFE', marginTop: Spacing.xl },
  tutorBridgeTitle: { fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.blueDark },
  tutorBridgeSub: { fontSize: Typography.sm, color: Colors.textSecondary, lineHeight: 20, marginVertical: 6 },
  tutorBridgeBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: Colors.blue, paddingVertical: 10, borderRadius: Radius.lg },
  tutorBridgeBtnText: { color: Colors.white, fontSize: Typography.sm, fontWeight: Typography.bold },
  suggestionRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  bullet: { fontSize: 20, color: Colors.blue, lineHeight: 24 },
  suggestionText: { flex: 1, fontSize: 14, color: Colors.textSecondary, lineHeight: 22 },
  closeModalBtn: {
    backgroundColor: Colors.blue,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    alignItems: 'center',
    marginTop: Spacing['2xl'],
    marginBottom: Spacing.xl
  },
  closeModalBtnText: { color: Colors.white, fontWeight: Typography.bold, fontSize: Typography.base }
});
