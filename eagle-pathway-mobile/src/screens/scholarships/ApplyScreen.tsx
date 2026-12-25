import React, { useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet,
  TextInput, Modal, Linking,
} from 'react-native';
import { toast } from '@/utils/toast';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Colors, Typography, Spacing, Radius, Shadow, CommonStyles } from '@/utils/theme';
import { Button, RateAppModal } from '@/components/common';
import { KeyboardAwareScreen } from '@/components/KeyboardAwareScreen';
import { useAuthStore } from '@/store/authStore';
import { useScholarshipStore } from '@/store/scholarshipStore';
import { useDocumentStore } from '@/store/documentStore';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import type { PackageTier, DocumentType } from '@/types';
import { showError } from '@/utils/errorHandler';
import { draftStore } from '@/services/draftStore';
import { validateCloudDocumentUrl } from '@eagle-pathway/shared';
import { rateAppService } from '@/utils/rateApp';

const TIER_NAMES: Record<PackageTier, string> = {
  basic: 'Basic Assistance',
  standard: 'Standard Full-Cycle',
  premium: 'Premium Elite',
};

export function ApplyScreen() {
  const { scholarshipId, packageTier } = useLocalSearchParams<{ scholarshipId: string; packageTier: PackageTier }>();
  const { user } = useAuthStore();
  const { scholarships, createApplication, reviewSOP, isReviewingSOP, generateMagicSOP, isGeneratingMagicSOP } = useScholarshipStore();
  const { loadDocuments, uploadDocument, documents } = useDocumentStore();
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<number>(1);
  const [sopContent, setSopContent] = useState('');

  // Google Drive Link Modal State
  const [docModalVisible, setDocModalVisible] = useState(false);
  const [activeDocType, setActiveDocType] = useState<DocumentType>('degree_certificate');
  const [activeDocLabel, setActiveDocLabel] = useState('Degree Certificate');
  const [cloudUrlInput, setCloudUrlInput] = useState('');
  const [submittingDoc, setSubmittingDoc] = useState(false);
  const [rateModalVisible, setRateModalVisible] = useState(false);

  const insets = useSafeAreaInsets();

  const handleGenerateStarter = async () => {
    if (!user) return;

    toast.info(
      'Inspirational Starter Outline',
      'Direct copying of AI-generated content for official submissions is not allowed. Use this profile-customized outline as motivation & structure to write in your own authentic voice.'
    );

    try {
      const schObj = (scholarships || []).find(s => s.id === scholarshipId) || {
        id: scholarshipId || 'general',
        name: 'Scholarship Application',
        organization: 'Target Institution',
        country: (user.target_countries && user.target_countries[0]) || 'Target Country',
        description: 'Academic program for high-achieving candidates.',
      };

      const draft = await generateMagicSOP(user, schObj as any);
      if (draft) {
        if (sopContent && sopContent.trim().length > 0) {
          setSopContent(prev => prev + '\n\n' + draft);
        } else {
          setSopContent(draft);
        }
        toast.success('Starter Inserted!', 'Profile-customized SOP outline added to your draft.');
      }
    } catch (e: any) {
      showError(e, 'Could Not Generate SOP');
    }
  };

  useEffect(() => {
    if (user) loadDocuments(user.id);
  }, [user?.id]);

  useEffect(() => {
    if (scholarshipId) {
      draftStore.getApplicationDraft(scholarshipId).then(draft => {
        if (draft && draft.sopContent) {
          setSopContent(draft.sopContent);
        }
      });
    }
  }, [scholarshipId]);

  useEffect(() => {
    if (scholarshipId && sopContent) {
      const timer = setTimeout(() => {
        draftStore.saveApplicationDraft(scholarshipId, {
          sopContent,
          packageTier,
        });
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [scholarshipId, sopContent, packageTier]);

  const STEPS = ['Info', 'Docs', 'SOP', 'Review'];

  const handleOpenDocModal = (docLabel: string) => {
    const typeMap: Record<string, DocumentType> = {
      'Degree Certificate': 'degree_certificate',
      'Official Transcript': 'transcript',
      'Passport Copy': 'passport',
      'IELTS Certificate': 'ielts_certificate',
      'CV / Resume': 'cv',
      'Reference Letter 1': 'reference_letter',
      'Reference Letter 2': 'reference_letter',
    };

    const docType = typeMap[docLabel] || 'other';
    const existing = documents.find(d => d.document_type === docType);

    setActiveDocType(docType);
    setActiveDocLabel(docLabel);
    setCloudUrlInput(existing?.cloud_url || existing?.file_url || '');
    setDocModalVisible(true);
  };

  const handleSaveDocModal = async () => {
    if (!user) return;
    const cleanUrl = cloudUrlInput.trim();

    if (!cleanUrl) {
      return toast.warning('Link Required', 'Please paste a valid Google Drive, OneDrive, or Dropbox shareable link.');
    }

    const validation = validateCloudDocumentUrl(cleanUrl);
    if (!validation.isValid) {
      return toast.warning('Invalid Document Link', validation.error || 'Please provide a secure https:// link from Google Drive, OneDrive, Dropbox, or iCloud.');
    }

    setSubmittingDoc(true);
    try {
      await uploadDocument({
        userId: user.id,
        documentType: activeDocType,
        cloudUrl: validation.sanitizedUrl || cleanUrl,
        fileName: activeDocLabel,
      });
      setDocModalVisible(false);
      toast.success('Link Saved!', `${activeDocLabel} cloud document attached.`);
      loadDocuments(user.id);
    } catch (e: any) {
      showError(e, 'Failed to Save');
    } finally {
      setSubmittingDoc(false);
    }
  };

  const handleSubmit = async () => {
    if (loading) return;
    if (!user || !scholarshipId || !packageTier) return;
    setLoading(true);
    try {
      await createApplication(
        user.id,
        scholarshipId,
        packageTier,
        sopContent
      );

      // Clear local draft upon submission
      draftStore.clearApplicationDraft(scholarshipId);

      toast.success('Application Submitted!', 'Your application is on its way to the review team.');

      await rateAppService.recordDelightAction();
      const shouldPrompt = await rateAppService.shouldPrompt();
      if (shouldPrompt) {
        setRateModalVisible(true);
      } else {
        router.replace({
          pathname: '/scholarship-detail',
          params: { scholarshipId, applied: 'true' },
        });
      }
    } catch (e: any) {
      showError(e, 'Application Submission Failed');
    } finally {
      setLoading(false);
    }
  };

  const requiredDocs = ['Degree Certificate', 'Official Transcript', 'Passport Copy', 'IELTS Certificate', 'CV / Resume', 'Reference Letter 1', 'Reference Letter 2'];

  const refLetterCount = documents.filter(d => d.document_type === 'reference_letter').length;
  const allDocsUploaded =
    (['degree_certificate', 'transcript', 'passport', 'ielts_certificate', 'cv'] as DocumentType[])
      .every(t => documents.some(d => d.document_type === t)) && refLetterCount >= 2;

  const handleContinue = async () => {
    if (step === 2 && !allDocsUploaded) {
      toast.warning('Documents Incomplete', 'Some credentials are missing. You can add them now, or continue and complete them later.');
    }
    setStep(s => s + 1);
  };

  const targetSch = (scholarships || []).find(s => s.id === scholarshipId);
  const packageLabel = packageTier ? (TIER_NAMES[packageTier] || packageTier) : 'Standard Full-Cycle';
  const targetCountries = Array.isArray(user?.target_countries) && user.target_countries.length > 0
    ? user.target_countries
    : ['Global'];
  const initials = (user?.full_name || user?.email || 'S')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() || '')
    .join('') || 'S';

  const typeMap: Record<string, DocumentType> = {
    'Degree Certificate': 'degree_certificate',
    'Official Transcript': 'transcript',
    'Passport Copy': 'passport',
    'IELTS Certificate': 'ielts_certificate',
    'CV / Resume': 'cv',
    'Reference Letter 1': 'reference_letter',
    'Reference Letter 2': 'reference_letter',
  };
  const isDocAttached = (docLabel: string) => {
    if (docLabel === 'Reference Letter 1') return refLetterCount >= 1;
    if (docLabel === 'Reference Letter 2') return refLetterCount >= 2;
    const mapped = typeMap[docLabel] || 'other';
    return documents.some(d => d.document_type === mapped);
  };
  const attachedDocsCount = requiredDocs.filter(isDocAttached).length;
  const sopWordCount = sopContent.trim() ? sopContent.trim().split(/\s+/).length : 0;

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
      {/* Top Header */}
      <View style={applyStyles.header}>
        <TouchableOpacity
          style={applyStyles.backBtn}
          onPress={() => step > 1 ? setStep(s => s - 1) : (router.canGoBack() ? router.back() : router.replace('/(tabs)/home'))}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={20} color={Colors.text} />
        </TouchableOpacity>
        <Text style={applyStyles.title}>Your Application</Text>
        <View style={applyStyles.stepCounterPill}>
          <Text style={applyStyles.stepCounterText}>Step {step} of 4</Text>
        </View>
      </View>

      {/* Context Strip + Stepper Tray */}
      <View style={applyStyles.topTray}>
        <View style={applyStyles.contextRow}>
          <View style={applyStyles.contextSchWrap}>
            <Ionicons name="school-outline" size={15} color={Colors.blue} />
            <Text style={applyStyles.contextSchName} numberOfLines={1}>
              {targetSch?.name || 'Scholarship Application'}
            </Text>
          </View>
          <View style={applyStyles.packagePill}>
            <Ionicons name="ribbon-outline" size={13} color={Colors.goldDark} />
            <Text style={applyStyles.packagePillText}>{packageLabel}</Text>
          </View>
        </View>

        <View style={applyStyles.stepsRow}>
          {STEPS.map((s, idx) => {
            const stepNum = idx + 1;
            const isDone = step > stepNum;
            const isActive = step === stepNum;
            return (
              <React.Fragment key={s}>
                <View style={applyStyles.stepItem}>
                  <View
                    style={[
                      applyStyles.stepCircle,
                      isDone ? applyStyles.stepDone : isActive ? applyStyles.stepActive : applyStyles.stepInactive,
                    ]}
                  >
                    {isDone ? (
                      <Ionicons name="checkmark" size={14} color={Colors.white} />
                    ) : (
                      <Text style={[applyStyles.stepNum, isActive && applyStyles.stepNumActive]}>
                        {stepNum}
                      </Text>
                    )}
                  </View>
                  <Text
                    style={[
                      applyStyles.stepLabel,
                      isDone && { color: Colors.blue, fontWeight: Typography.semibold },
                      isActive && { color: Colors.blueDark, fontWeight: Typography.bold },
                    ]}
                  >
                    {s}
                  </Text>
                </View>
                {idx < STEPS.length - 1 && (
                  <View style={[applyStyles.stepLine, isDone && { backgroundColor: Colors.blue }]} />
                )}
              </React.Fragment>
            );
          })}
        </View>
      </View>

      <KeyboardAwareScreen style={{ flex: 1 }}>
        {step === 1 && (
          <View style={applyStyles.stepBody}>
            {/* Applicant Profile Hero Card */}
            <View style={applyStyles.profileCard}>
              <View style={applyStyles.profileTopRow}>
                <View style={applyStyles.avatarCircle}>
                  <Text style={applyStyles.avatarInitials}>{initials}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={applyStyles.profileName} numberOfLines={1}>
                    {user?.full_name || 'Student Applicant'}
                  </Text>
                  <Text style={applyStyles.profileEmail} numberOfLines={1} ellipsizeMode="middle">
                    {user?.email || 'No email provided'}
                  </Text>
                </View>
                <TouchableOpacity
                  style={applyStyles.editProfileBtn}
                  onPress={() => router.push('/profile/edit')}
                  activeOpacity={0.75}
                >
                  <Ionicons name="create-outline" size={14} color={Colors.blue} />
                  <Text style={applyStyles.editProfileText}>Edit</Text>
                </TouchableOpacity>
              </View>

              <View style={applyStyles.profileDivider} />

              <View style={applyStyles.detailRow}>
                <View style={applyStyles.detailIconBox}>
                  <Ionicons name="call-outline" size={16} color={Colors.blue} />
                </View>
                <Text style={applyStyles.detailLabel}>Phone</Text>
                <Text style={applyStyles.detailValue}>{user?.phone || 'Not provided'}</Text>
              </View>

              <View style={applyStyles.detailRow}>
                <View style={applyStyles.detailIconBox}>
                  <Ionicons name="flag-outline" size={16} color={Colors.blue} />
                </View>
                <Text style={applyStyles.detailLabel}>Nationality</Text>
                <Text style={applyStyles.detailValue}>{(user as any)?.nationality || 'Ethiopian'}</Text>
              </View>

              <View style={applyStyles.countriesBlock}>
                <View style={applyStyles.countriesHeader}>
                  <View style={applyStyles.detailIconBox}>
                    <Ionicons name="globe-outline" size={16} color={Colors.blue} />
                  </View>
                  <Text style={applyStyles.detailLabel}>Target Countries</Text>
                </View>
                <View style={applyStyles.chipsWrap}>
                  {targetCountries.map((country, idx) => (
                    <View key={`${country}-${idx}`} style={applyStyles.countryChip}>
                      <Text style={applyStyles.countryChipText}>{country}</Text>
                    </View>
                  ))}
                </View>
              </View>
            </View>

            {/* Application Readiness Card */}
            <View style={applyStyles.readinessCard}>
              <View style={applyStyles.readinessHeader}>
                <Ionicons name="layers-outline" size={17} color={Colors.blueDark} />
                <Text style={applyStyles.readinessTitle}>Application Checklist</Text>
              </View>

              <View style={applyStyles.readinessRow}>
                <Ionicons name="checkmark-circle" size={18} color={Colors.green} />
                <Text style={applyStyles.readinessLabel}>Personal Information</Text>
                <View style={[applyStyles.statusChip, { backgroundColor: Colors.greenLight }]}>
                  <Text style={[applyStyles.statusChipText, { color: Colors.green }]}>Ready</Text>
                </View>
              </View>

              <View style={applyStyles.readinessRow}>
                <Ionicons
                  name={allDocsUploaded ? 'checkmark-circle' : 'folder-open-outline'}
                  size={18}
                  color={allDocsUploaded ? Colors.green : Colors.blue}
                />
                <Text style={applyStyles.readinessLabel}>Credential Links</Text>
                <View style={[applyStyles.statusChip, { backgroundColor: allDocsUploaded ? Colors.greenLight : Colors.blueLight }]}>
                  <Text style={[applyStyles.statusChipText, { color: allDocsUploaded ? Colors.green : Colors.blue }]}>
                    {attachedDocsCount} / {requiredDocs.length} attached
                  </Text>
                </View>
              </View>

              <View style={[applyStyles.readinessRow, { borderBottomWidth: 0, paddingBottom: 0 }]}>
                <Ionicons
                  name={sopWordCount >= 50 ? 'checkmark-circle' : 'document-text-outline'}
                  size={18}
                  color={sopWordCount >= 50 ? Colors.green : Colors.textSecondary}
                />
                <Text style={applyStyles.readinessLabel}>Statement of Purpose</Text>
                <View style={[applyStyles.statusChip, { backgroundColor: sopWordCount > 0 ? Colors.blueLight : Colors.grayLight }]}>
                  <Text style={[applyStyles.statusChipText, { color: sopWordCount > 0 ? Colors.blue : Colors.textSecondary }]}>
                    {sopWordCount > 0 ? `${sopWordCount} words` : 'Next step'}
                  </Text>
                </View>
              </View>
            </View>
          </View>
        )}

        {step === 2 && (
          <View style={applyStyles.stepBody}>
            {/* Progress Card */}
            <View style={applyStyles.docsProgressCard}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={applyStyles.docsProgressTitle}>Credential Links</Text>
                <Text style={applyStyles.docsProgressCount}>
                  {attachedDocsCount} of {requiredDocs.length} attached
                </Text>
              </View>
              <View style={applyStyles.progressTrack}>
                <View
                  style={[
                    applyStyles.progressFill,
                    { width: `${Math.round((attachedDocsCount / requiredDocs.length) * 100)}%` },
                  ]}
                />
              </View>
            </View>

            {/* Google Drive Submission Notice */}
            <View style={applyStyles.driveNotice}>
              <View style={applyStyles.driveNoticeIcon}>
                <Ionicons name="logo-google" size={20} color={Colors.blue} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={applyStyles.driveNoticeTitle}>Google Drive Document Submission</Text>
                <Text style={applyStyles.driveNoticeSub}>
                  Set access to "Anyone with the link can view" and paste your shareable links below.
                </Text>
              </View>
            </View>

            {requiredDocs.map(doc => {
              const uploaded = isDocAttached(doc);

              return (
                <TouchableOpacity
                  key={doc}
                  style={[applyStyles.docRow, !uploaded && applyStyles.docRowMissing]}
                  onPress={() => handleOpenDocModal(doc)}
                  activeOpacity={0.8}
                >
                  <View style={[applyStyles.docIcon, { backgroundColor: uploaded ? Colors.greenLight : Colors.blueLight }]}>
                    <Ionicons
                      name={uploaded ? 'checkmark-circle' : 'cloud-upload-outline'}
                      size={20}
                      color={uploaded ? Colors.green : Colors.blue}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={applyStyles.docName}>{doc}</Text>
                    <Text style={applyStyles.docMeta}>
                      {uploaded ? 'Link attached — tap to update' : 'Tap to paste Google Drive link'}
                    </Text>
                  </View>
                  <View style={[applyStyles.docBadge, uploaded ? applyStyles.docBadgeDone : applyStyles.docBadgeReq]}>
                    <Text style={[applyStyles.docBadgeText, { color: uploaded ? Colors.green : Colors.goldDark }]}>
                      {uploaded ? 'Attached' : 'Required'}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {step === 3 && (
          <View style={applyStyles.stepBody}>
            <View style={applyStyles.sopCard}>
              <View style={applyStyles.sopHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={applyStyles.sopTitle}>Statement of Purpose</Text>
                  <Text style={applyStyles.sopSub}>
                    Write your draft below or use AI Starter for a structured outline.
                  </Text>
                </View>
                <View style={applyStyles.wordBadge}>
                  <Text style={applyStyles.wordBadgeText}>{sopWordCount} words</Text>
                </View>
              </View>

              <TextInput
                style={applyStyles.sopInput}
                multiline
                placeholder="Start writing your statement of purpose here..."
                placeholderTextColor={Colors.textSecondary}
                value={sopContent}
                onChangeText={setSopContent}
                textAlignVertical="top"
              />

              <View style={{ flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.md }}>
                <Button
                  title="AI Starter"
                  variant="outline"
                  fullWidth={false}
                  onPress={handleGenerateStarter}
                  loading={isGeneratingMagicSOP}
                  style={{ flex: 1 }}
                />
                <Button
                  title="Get AI Feedback"
                  variant="outline"
                  fullWidth={false}
                  onPress={async () => {
                    if (!sopContent || sopContent.length < 50) {
                      toast.warning('Draft too short', 'Write at least 50 characters to review.');
                      return;
                    }
                    try {
                      const review = await reviewSOP(sopContent, scholarshipId);
                      if (review) {
                        toast.info(`Score: ${review.score}/100`, review.feedback);
                      }
                    } catch (e: any) {
                      showError(e, 'SOP Review Failed');
                    }
                  }}
                  loading={isReviewingSOP}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          </View>
        )}

        {step === 4 && (
          <View style={applyStyles.stepBody}>
            <View style={applyStyles.reviewHero}>
              <View style={applyStyles.reviewHeroIcon}>
                <Ionicons name="shield-checkmark" size={28} color={Colors.blue} />
              </View>
              <Text style={applyStyles.reviewHeroTitle}>Ready to Submit</Text>
              <Text style={applyStyles.reviewHeroSub}>
                Confirm your summary below. Our advisory team begins reviewing immediately upon submission.
              </Text>
            </View>

            {/* Application Summary Card */}
            <View style={applyStyles.summaryCard}>
              <Text style={applyStyles.summaryCardTitle}>Application Summary</Text>

              <View style={applyStyles.summaryRow}>
                <View style={applyStyles.summaryLabelRow}>
                  <Ionicons name="school-outline" size={16} color={Colors.blue} />
                  <Text style={applyStyles.summaryLabel}>Scholarship</Text>
                </View>
                <Text style={applyStyles.summaryValue} numberOfLines={2}>
                  {targetSch?.name || scholarshipId || 'Direct Program Application'}
                </Text>
              </View>

              <View style={applyStyles.summaryRow}>
                <View style={applyStyles.summaryLabelRow}>
                  <Ionicons name="ribbon-outline" size={16} color={Colors.goldDark} />
                  <Text style={applyStyles.summaryLabel}>Support Tier</Text>
                </View>
                <Text style={[applyStyles.summaryValue, { color: Colors.goldDark, fontWeight: Typography.bold }]}>
                  {packageLabel}
                </Text>
              </View>

              <View style={applyStyles.summaryRow}>
                <View style={applyStyles.summaryLabelRow}>
                  <Ionicons name="person-outline" size={16} color={Colors.blue} />
                  <Text style={applyStyles.summaryLabel}>Applicant</Text>
                </View>
                <Text style={applyStyles.summaryValue} numberOfLines={1}>
                  {user?.full_name || user?.email || 'Student'}
                </Text>
              </View>

              <View style={applyStyles.summaryRow}>
                <View style={applyStyles.summaryLabelRow}>
                  <Ionicons name="folder-open-outline" size={16} color={Colors.blue} />
                  <Text style={applyStyles.summaryLabel}>Documents</Text>
                </View>
                <Text style={applyStyles.summaryValue}>
                  {attachedDocsCount} / {requiredDocs.length} credential links
                </Text>
              </View>

              <View style={[applyStyles.summaryRow, { borderBottomWidth: 0, paddingBottom: 0 }]}>
                <View style={applyStyles.summaryLabelRow}>
                  <Ionicons name="document-text-outline" size={16} color={Colors.blue} />
                  <Text style={applyStyles.summaryLabel}>SOP Draft</Text>
                </View>
                <Text style={applyStyles.summaryValue}>
                  {sopWordCount > 0 ? `${sopWordCount} words` : 'Finalized with consultant'}
                </Text>
              </View>
            </View>

            {/* Reassurance Banner */}
            <View style={applyStyles.reassuranceBanner}>
              <Ionicons name="checkmark-circle" size={22} color={Colors.green} />
              <View style={{ flex: 1 }}>
                <Text style={applyStyles.reassuranceTitle}>Direct Consultant Assignment</Text>
                <Text style={applyStyles.reassuranceSub}>
                  An expert consultant will review your credentials and connect with you to guide your application cycle.
                </Text>
              </View>
            </View>
          </View>
        )}
      </KeyboardAwareScreen>

      {/* Google Drive Link Modal */}
      <Modal visible={docModalVisible} transparent animationType="slide">
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: Colors.white, borderTopLeftRadius: Radius['2xl'], borderTopRightRadius: Radius['2xl'], padding: Spacing.xl, paddingBottom: Math.max(insets.bottom + 16, Spacing.xl), maxHeight: '85%' }}>
            
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.md }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: '#eff6ff', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="logo-google" size={20} color={Colors.blue} />
                </View>
                <View>
                  <Text style={{ fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.text }}>{activeDocLabel}</Text>
                  <Text style={{ fontSize: 11, color: Colors.blue, fontWeight: '600' }}>Google Drive Link Submission</Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setDocModalVisible(false)} style={{ padding: 4 }}>
                <Ionicons name="close-circle" size={24} color={Colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Step-by-Step Instructions */}
            <View style={{ backgroundColor: '#f0f9ff', borderRadius: Radius.lg, padding: Spacing.md, borderWidth: 1, borderColor: '#bae6fd', marginBottom: Spacing.lg }}>
              <Text style={{ fontSize: 12, fontWeight: 'bold', color: '#0369a1', marginBottom: 6 }}>How to provide your link:</Text>
              <Text style={{ fontSize: 11, color: '#0c4a6e', marginBottom: 4 }}>1. Upload your <Text style={{ fontWeight: 'bold' }}>{activeDocLabel}</Text> (PDF / image) to Google Drive.</Text>
              <Text style={{ fontSize: 11, color: '#0c4a6e', marginBottom: 4 }}>2. In Google Drive, tap <Text style={{ fontWeight: 'bold' }}>Share</Text> → change access to <Text style={{ fontWeight: 'bold' }}>"Anyone with the link can view"</Text>.</Text>
              <Text style={{ fontSize: 11, color: '#0c4a6e' }}>3. Copy the link and paste it in the field below.</Text>
            </View>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: 'bold', color: Colors.text }}>
                Shareable Document Link:
              </Text>
              {cloudUrlInput.trim().length > 0 && (
                <View style={[
                  applyStyles.validationPill,
                  validateCloudDocumentUrl(cloudUrlInput.trim()).isValid ? applyStyles.pillValid : applyStyles.pillInvalid
                ]}>
                  <Ionicons 
                    name={validateCloudDocumentUrl(cloudUrlInput.trim()).isValid ? "checkmark-circle" : "alert-circle"} 
                    size={12} 
                    color={validateCloudDocumentUrl(cloudUrlInput.trim()).isValid ? Colors.green : Colors.orange} 
                  />
                  <Text style={[
                    applyStyles.validationPillText,
                    { color: validateCloudDocumentUrl(cloudUrlInput.trim()).isValid ? Colors.green : Colors.orange }
                  ]}>
                    {validateCloudDocumentUrl(cloudUrlInput.trim()).isValid 
                      ? `${validateCloudDocumentUrl(cloudUrlInput.trim()).providerLabel || 'Cloud Link'}` 
                      : 'Check Format'}
                  </Text>
                </View>
              )}
            </View>

            <View style={{ flexDirection: 'row', gap: Spacing.sm, alignItems: 'center', marginBottom: cloudUrlInput.trim() ? Spacing.sm : Spacing.xl }}>
              <TextInput
                value={cloudUrlInput}
                onChangeText={setCloudUrlInput}
                placeholder="https://drive.google.com/file/d/..."
                placeholderTextColor={Colors.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                style={[
                  { flex: 1, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, padding: Spacing.md, backgroundColor: '#f8fafc', fontSize: 13, color: Colors.text },
                  cloudUrlInput.trim().length > 0 && (
                    validateCloudDocumentUrl(cloudUrlInput.trim()).isValid 
                      ? { borderColor: Colors.green } 
                      : { borderColor: Colors.orange }
                  )
                ]}
              />
              <TouchableOpacity 
                onPress={async () => {
                  const clip = await Clipboard.getStringAsync();
                  if (clip && clip.startsWith('http')) {
                    setCloudUrlInput(clip.trim());
                    toast.success('Link Pasted!', 'URL pasted from clipboard.');
                  } else {
                    toast.warning('No Link in Clipboard', 'Please copy a valid document URL first.');
                  }
                }}
                style={{ backgroundColor: Colors.blueLight, borderWidth: 1, borderColor: '#bfdbfe', borderRadius: Radius.md, paddingHorizontal: Spacing.md, paddingVertical: 14 }}
              >
                <Ionicons name="clipboard-outline" size={18} color={Colors.blue} />
              </TouchableOpacity>
            </View>

            {/* Live Status Feedback & Test Link Button */}
            {cloudUrlInput.trim().length > 0 && (
              <View style={{ marginBottom: Spacing.lg }}>
                {validateCloudDocumentUrl(cloudUrlInput.trim()).isValid ? (
                  <View style={applyStyles.validFeedbackBox}>
                    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Ionicons name="checkmark-circle" size={16} color={Colors.green} />
                      <Text style={applyStyles.validFeedbackText}>
                        Valid {validateCloudDocumentUrl(cloudUrlInput.trim()).providerLabel} link
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={applyStyles.testLinkBtn}
                      onPress={() => {
                        const url = cloudUrlInput.trim();
                        Linking.openURL(url).catch(() => toast.error('Error', 'Could not open link. Check URL format.'));
                      }}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="open-outline" size={14} color={Colors.blue} />
                      <Text style={applyStyles.testLinkText}>Test Link</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={applyStyles.invalidFeedbackBox}>
                    <Ionicons name="information-circle" size={16} color={Colors.orange} />
                    <Text style={applyStyles.invalidFeedbackText}>
                      {validateCloudDocumentUrl(cloudUrlInput.trim()).error || 'Please enter a valid https:// shareable link.'}
                    </Text>
                  </View>
                )}
              </View>
            )}

            <Button
              title={submittingDoc ? 'Saving Link...' : 'Save Document Link'}
              variant="primary"
              onPress={handleSaveDocModal}
              loading={submittingDoc}
            />
          </View>
        </View>
      </Modal>

      <View style={[applyStyles.bottomBar, { paddingBottom: Math.max(insets.bottom, Spacing.lg) }]}>
        <Button title={step === 1 ? 'Cancel' : 'Back'} variant="secondary" onPress={() => step > 1 ? setStep(s => s - 1) : (router.canGoBack() ? router.back() : router.replace('/(tabs)/home'))} style={{ flex: 0.5 }} fullWidth={false} />
        <Button 
          title={step === 4 ? 'Submit Application' : 'Continue'} 
          variant="primary" 
          onPress={step < 4 ? handleContinue : handleSubmit} 
          loading={loading} 
          style={{ flex: 1 }} 
          fullWidth={false} 
        />
      </View>
      <RateAppModal
        visible={rateModalVisible}
        onClose={() => {
          setRateModalVisible(false);
          router.replace({
            pathname: '/scholarship-detail',
            params: { scholarshipId, applied: 'true' },
          });
        }}
        title="Application Submitted!"
        subtitle="Congratulations on taking this step! Please consider rating Eagle Pathway on Google Play — your review inspires other students to pursue their education dreams."
      />
    </SafeAreaView>
  );
}

const applyStyles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    backgroundColor: Colors.white,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backBtn: {
    width: 38,
    height: 38,
    backgroundColor: Colors.bg,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { flex: 1, fontSize: Typography.xl, fontWeight: Typography.bold, color: Colors.text },
  stepCounterPill: {
    backgroundColor: Colors.blueLight,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
  },
  stepCounterText: { fontSize: Typography.xs, fontWeight: Typography.bold, color: Colors.blue },
  topTray: {
    backgroundColor: Colors.white,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  contextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    backgroundColor: Colors.bg,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.md,
    paddingVertical: 9,
    marginBottom: Spacing.md,
  },
  contextSchWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  contextSchName: { flex: 1, fontSize: Typography.base, fontWeight: Typography.semibold, color: Colors.text },
  packagePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.goldLight,
    borderWidth: 1,
    borderColor: '#F3DFAA',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  packagePillText: { fontSize: Typography.xs, fontWeight: Typography.bold, color: Colors.goldDark },
  stepsRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.xs },
  stepItem: { alignItems: 'center', gap: 4 },
  stepCircle: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  stepDone: { backgroundColor: Colors.blue },
  stepActive: { backgroundColor: Colors.gold, borderWidth: 2, borderColor: '#E5C66F' },
  stepInactive: { backgroundColor: Colors.grayLight },
  stepNum: { fontSize: Typography.sm, fontWeight: Typography.bold, color: Colors.textSecondary },
  stepNumActive: { color: Colors.blueDark },
  stepLabel: { fontSize: 11, fontWeight: Typography.semibold, color: Colors.textSecondary, textAlign: 'center', width: 52 },
  stepLine: { flex: 1, height: 2.5, backgroundColor: Colors.border, marginBottom: 16, borderRadius: 2 },
  stepBody: { padding: Spacing.lg, gap: Spacing.md },
  profileCard: {
    backgroundColor: Colors.card,
    borderRadius: Radius['2xl'],
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Shadow.sm,
  },
  profileTopRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  avatarCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: Colors.blueLight,
    borderWidth: 1,
    borderColor: '#D6E4FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: { fontSize: Typography.xl, fontWeight: Typography.bold, color: Colors.blue },
  profileName: { fontSize: Typography.xl, fontWeight: Typography.bold, color: Colors.text },
  profileEmail: { fontSize: Typography.sm, color: Colors.textSecondary, marginTop: 2 },
  editProfileBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.blueLight,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.full,
  },
  editProfileText: { fontSize: Typography.xs, fontWeight: Typography.bold, color: Colors.blue },
  profileDivider: { height: 1, backgroundColor: Colors.border, marginVertical: Spacing.md },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    gap: Spacing.sm,
  },
  detailIconBox: {
    width: 28,
    height: 28,
    borderRadius: Radius.sm,
    backgroundColor: Colors.blueLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailLabel: { fontSize: Typography.base, color: Colors.textSecondary, fontWeight: Typography.medium },
  detailValue: { flex: 1, textAlign: 'right', fontSize: Typography.base, color: Colors.text, fontWeight: Typography.semibold },
  countriesBlock: { paddingTop: 12, gap: 10 },
  countriesHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  countryChip: {
    backgroundColor: Colors.blueLight,
    borderRadius: Radius.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#D6E4FF',
  },
  countryChipText: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: Colors.blue },
  readinessCard: {
    backgroundColor: Colors.card,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  readinessHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: Spacing.sm },
  readinessTitle: { fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.text },
  readinessRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  readinessLabel: { flex: 1, fontSize: Typography.base, fontWeight: Typography.medium, color: Colors.text },
  statusChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.full },
  statusChipText: { fontSize: Typography.xs, fontWeight: Typography.bold },
  docsProgressCard: {
    backgroundColor: Colors.card,
    borderRadius: Radius.xl,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  docsProgressTitle: { fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.text },
  docsProgressCount: { fontSize: Typography.sm, fontWeight: Typography.bold, color: Colors.blue },
  progressTrack: { height: 7, borderRadius: 4, backgroundColor: Colors.grayLight, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: Colors.blue, borderRadius: 4 },
  driveNotice: {
    backgroundColor: Colors.blueLight,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: '#D6E4FF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  driveNoticeIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driveNoticeTitle: { fontSize: Typography.sm, fontWeight: Typography.bold, color: Colors.blueDark },
  driveNoticeSub: { fontSize: Typography.xs, color: Colors.textSecondary, marginTop: 2, lineHeight: 16 },
  docRow: {
    backgroundColor: Colors.card,
    borderRadius: Radius.xl,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  docRowMissing: { borderColor: Colors.border },
  docIcon: { width: 38, height: 38, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  docName: { fontSize: Typography.base, fontWeight: Typography.semibold, color: Colors.text },
  docMeta: { fontSize: Typography.xs, color: Colors.textSecondary, marginTop: 2 },
  docBadge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: Radius.full },
  docBadgeDone: { backgroundColor: Colors.greenLight },
  docBadgeReq: { backgroundColor: Colors.goldLight },
  docBadgeText: { fontSize: Typography.xs, fontWeight: Typography.bold },
  sopCard: {
    backgroundColor: Colors.card,
    borderRadius: Radius['2xl'],
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Shadow.sm,
  },
  sopHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  sopTitle: { fontSize: Typography.xl, fontWeight: Typography.bold, color: Colors.text },
  sopSub: { fontSize: Typography.sm, color: Colors.textSecondary, marginTop: 3, lineHeight: 18 },
  wordBadge: {
    backgroundColor: Colors.blueLight,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
  },
  wordBadgeText: { fontSize: Typography.xs, fontWeight: Typography.bold, color: Colors.blue },
  sopInput: {
    minHeight: 240,
    backgroundColor: Colors.bg,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.border,
    marginTop: Spacing.md,
    fontSize: Typography.base,
    color: Colors.text,
    lineHeight: 20,
    textAlignVertical: 'top',
  },
  reviewHero: {
    alignItems: 'center',
    backgroundColor: Colors.card,
    borderRadius: Radius['2xl'],
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  reviewHeroIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.blueLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.sm,
  },
  reviewHeroTitle: { fontSize: Typography['2xl'], fontWeight: Typography.bold, color: Colors.text },
  reviewHeroSub: { fontSize: Typography.sm, color: Colors.textSecondary, textAlign: 'center', marginTop: 4, lineHeight: 18 },
  summaryCard: {
    backgroundColor: Colors.card,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  summaryCardTitle: { fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.text, marginBottom: Spacing.sm },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    gap: Spacing.md,
  },
  summaryLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  summaryLabel: { color: Colors.textSecondary, fontSize: Typography.sm, fontWeight: Typography.medium },
  summaryValue: { color: Colors.text, fontWeight: Typography.semibold, fontSize: Typography.sm, flex: 1, textAlign: 'right' },
  reassuranceBanner: {
    backgroundColor: Colors.greenLight,
    borderRadius: Radius.xl,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  reassuranceTitle: { fontSize: Typography.sm, fontWeight: Typography.bold, color: '#166534' },
  reassuranceSub: { fontSize: Typography.xs, color: '#166534', marginTop: 2, lineHeight: 16 },
  bottomBar: {
    padding: Spacing.lg,
    backgroundColor: Colors.card,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    flexDirection: 'row',
    gap: Spacing.sm,
    ...Shadow.md,
  },
  validationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  pillValid: { backgroundColor: '#ECFDF5' },
  pillInvalid: { backgroundColor: '#FFFBEB' },
  validationPillText: { fontSize: 11, fontWeight: Typography.bold },
  validFeedbackBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  validFeedbackText: { fontSize: 12, color: '#065F46', fontWeight: Typography.medium },
  testLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: Radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  testLinkText: { fontSize: 11, color: Colors.blue, fontWeight: Typography.bold },
  invalidFeedbackBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: Radius.md,
    padding: 10,
  },
  invalidFeedbackText: { fontSize: 12, color: '#92400E', flex: 1, lineHeight: 16 },
});
