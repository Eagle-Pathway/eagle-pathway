import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import {
  COMPANY_LISTING_FEE_ETB,
  COMPANY_ORGANIZATION_TYPE_LABELS,
  getCompanyActivationMeta,
  getCompanyMissingFields,
  type Company,
  type CompanyOrganizationType,
} from '@eagle-pathway/shared';
import { KeyboardAwareScreen } from '@/components/KeyboardAwareScreen';
import { companyService } from '@/services/company';
import { scholarshipsService } from '@/services/scholarships';
import { useAuthStore } from '@/store/authStore';
import { Colors, CommonStyles, Radius, Spacing, Typography } from '@/utils/theme';
import { showError } from '@/utils/errorHandler';
import { toast } from '@/utils/toast';
import { getUserRole } from '@/utils/role';

const FOCUS_SUBJECT_OPTIONS = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'English',
  'Amharic',
  'SAT Prep',
  'IELTS / TOEFL',
  'ICT & Programming',
  'Economics',
  'All Primary Subjects',
  'All High School Subjects',
];

const ORG_TYPE_KEYS = Object.keys(COMPANY_ORGANIZATION_TYPE_LABELS) as CompanyOrganizationType[];

export default function CompanyProfileScreen() {
  const { user, loadProfile } = useAuthStore();
  const isCompany = getUserRole(user).toLowerCase() === 'company';

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [existingCompany, setExistingCompany] = useState<Company | null>(null);

  const [companyName, setCompanyName] = useState('');
  const [organizationType, setOrganizationType] = useState<CompanyOrganizationType>('tutoring_center');
  const [representativeName, setRepresentativeName] = useState('');
  const [representativeTitle, setRepresentativeTitle] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [telegramUsername, setTelegramUsername] = useState('');
  const [telegramChannelUrl, setTelegramChannelUrl] = useState('');
  const [cityLocation, setCityLocation] = useState('Addis Ababa');
  const [overview, setOverview] = useState('');
  const [focusSubjects, setFocusSubjects] = useState<string[]>([]);
  const [hasFormalRegistration, setHasFormalRegistration] = useState(false);
  const [tinNumber, setTinNumber] = useState('');
  const [businessLicenseUrl, setBusinessLicenseUrl] = useState<string | null>(null);
  const [tinCertificateUrl, setTinCertificateUrl] = useState<string | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user?.id || !isCompany) {
      setLoading(false);
      return;
    }
    try {
      const c = await companyService.getMyCompany(user.id);
      if (c) {
        setExistingCompany(c);
        setCompanyName(c.company_name || '');
        setOrganizationType(c.organization_type || 'tutoring_center');
        setRepresentativeName(c.representative_name || '');
        setRepresentativeTitle(c.representative_title || '');
        setContactPhone(c.contact_phone || '');
        setContactEmail(c.contact_email || '');
        setTelegramUsername(c.telegram_username || '');
        setTelegramChannelUrl(c.telegram_channel_url || '');
        setCityLocation(c.city_location || 'Addis Ababa');
        setOverview(c.overview || '');
        setFocusSubjects(c.focus_subjects || []);
        setHasFormalRegistration(Boolean(c.has_formal_registration));
        setTinNumber(c.tin_number || '');
        setBusinessLicenseUrl(c.business_license_url || null);
        setTinCertificateUrl(c.tin_certificate_url || null);
        setLogoUrl(c.logo_url || null);
      } else {
        setCompanyName(user.full_name || '');
        setContactPhone(user.phone || '');
        setContactEmail(user.email || '');
        setCityLocation(user.city || 'Addis Ababa');
      }
    } catch (err) {
      showError(err, 'Unable to load company profile');
    } finally {
      setLoading(false);
    }
  }, [user?.id, user?.full_name, user?.phone, user?.email, user?.city, isCompany]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const toggleSubject = (subject: string) => {
    setFocusSubjects((prev) =>
      prev.includes(subject) ? prev.filter((s) => s !== subject) : [...prev, subject]
    );
  };

  const handleUpload = async (target: 'logo' | 'business_license' | 'tin_certificate') => {
    if (!user?.id) return;
    try {
      let uri = '';
      let name = '';
      let size: number | undefined;

      if (target === 'logo') {
        const res = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.8,
        });
        if (res.canceled || !res.assets?.[0]) return;
        uri = res.assets[0].uri;
        name = res.assets[0].fileName || 'logo.jpg';
        size = res.assets[0].fileSize;
      } else {
        const res = await scholarshipsService.pickDocument();
        if (res.canceled || !res.assets?.[0]) return;
        uri = res.assets[0].uri;
        name = res.assets[0].name || `${target}.pdf`;
        size = res.assets[0].size;
      }

      setUploadingField(target);
      const uploaded = await companyService.uploadCompanyFile(user.id, target, uri, name, size);
      if (target === 'logo' && uploaded.publicUrl) {
        setLogoUrl(uploaded.publicUrl);
      } else if (target === 'business_license') {
        setBusinessLicenseUrl(uploaded.path);
      } else {
        setTinCertificateUrl(uploaded.path);
      }
      toast.success('Uploaded', 'Remember to tap Save Company Profile below to persist changes.');
    } catch (err) {
      showError(err, 'File upload failed');
    } finally {
      setUploadingField(null);
    }
  };

  const handleSave = async () => {
    if (!user?.id) return;
    setSaving(true);
    try {
      const saved = await companyService.upsertCompanyProfile(user.id, {
        company_name: companyName,
        organization_type: organizationType,
        representative_name: representativeName,
        representative_title: representativeTitle,
        contact_phone: contactPhone,
        contact_email: contactEmail,
        telegram_username: telegramUsername,
        telegram_channel_url: telegramChannelUrl,
        city_location: cityLocation,
        overview,
        focus_subjects: focusSubjects,
        logo_url: logoUrl,
        has_formal_registration: hasFormalRegistration,
        tin_number: tinNumber,
        business_license_url: businessLicenseUrl,
        tin_certificate_url: tinCertificateUrl,
      });

      const reTriggeredReview =
        existingCompany?.verification_status === 'approved' &&
        saved.verification_status === 'pending';
      setExistingCompany(saved);
      await loadProfile().catch(() => {});

      toast.success(
        'Profile Saved',
        reTriggeredReview
          ? 'Core details changed, so Admin re-review is queued (your 999 ETB payment remains paid).'
          : `Next step: pay ${COMPANY_LISTING_FEE_ETB} ETB and confirm on @eagle_tutorials_services.`
      );
    } catch (err) {
      showError(err, 'Could not save company profile');
    } finally {
      setSaving(false);
    }
  };

  if (!isCompany) {
    return (
      <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
        <View style={s.centerCard}>
          <Ionicons name="business-outline" size={40} color={Colors.textSecondary} />
          <Text style={s.centerTitle}>Company Account Required</Text>
          <TouchableOpacity style={s.primaryBtn} onPress={() => router.back()}>
            <Text style={s.primaryBtnText}>Go Back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (loading) {
    return (
      <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
        <View style={s.loadingBox}>
          <ActivityIndicator size="large" color={Colors.blue} />
        </View>
      </SafeAreaView>
    );
  }

  const missing = getCompanyMissingFields({
    company_name: companyName,
    organization_type: organizationType,
    representative_name: representativeName,
    contact_phone: contactPhone,
    contact_email: contactEmail,
    city_location: cityLocation,
    overview,
  });
  const activation = getCompanyActivationMeta(existingCompany);

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={20} color={Colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.headerTitle}>Company Profile</Text>
          <Text style={s.headerSub}>Organization onboarding &amp; identity</Text>
        </View>
        <TouchableOpacity
          style={s.activationPill}
          onPress={() => router.push('/company-activation')}
        >
          <Text style={s.activationPillText}>{COMPANY_LISTING_FEE_ETB} ETB Fee</Text>
        </TouchableOpacity>
      </View>

      <KeyboardAwareScreen contentContainerStyle={s.scrollContent}>
        {existingCompany && (
          <View style={s.statusCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="shield-checkmark-outline" size={18} color={Colors.blue} />
              <Text style={s.statusTitle}>{activation.label}</Text>
            </View>
            <Text style={s.statusSub}>
              Fee: {(existingCompany.listing_payment_status || 'unpaid').toUpperCase()} • Verification:{' '}
              {(existingCompany.verification_status || 'pending').toUpperCase()}
            </Text>
          </View>
        )}

        {existingCompany?.verification_status === 'approved' && (
          <View style={s.warnBox}>
            <Ionicons name="information-circle-outline" size={18} color="#B45309" />
            <Text style={s.warnText}>
              Editing organization name, type, representative name, phone, email, city/location, or TIN/license triggers Admin re-review, while your one-time 999 ETB payment remains paid.
            </Text>
          </View>
        )}

        {missing.length > 0 && (
          <View style={s.missingBox}>
            <Text style={s.missingText}>
              Required for Admin review: {missing.join(', ')}
            </Text>
          </View>
        )}

        {/* Logo Upload */}
        <View style={s.card}>
          <Text style={s.sectionTitle}>Organization Logo (Optional)</Text>
          <View style={s.logoRow}>
            {logoUrl ? (
              <Image source={{ uri: logoUrl }} style={s.logoImg} />
            ) : (
              <View style={s.logoPlaceholder}>
                <Ionicons name="business-outline" size={26} color={Colors.blue} />
              </View>
            )}
            <TouchableOpacity
              style={s.uploadBtn}
              onPress={() => handleUpload('logo')}
              disabled={uploadingField === 'logo'}
            >
              {uploadingField === 'logo' ? (
                <ActivityIndicator size="small" color={Colors.blue} />
              ) : (
                <>
                  <Ionicons name="cloud-upload-outline" size={16} color={Colors.blue} />
                  <Text style={s.uploadBtnText}>{logoUrl ? 'Replace Logo' : 'Upload Logo'}</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* Core Identity */}
        <View style={s.card}>
          <Text style={s.sectionTitle}>Organization Details</Text>

          <Text style={s.label}>Company / Agency Name *</Text>
          <TextInput
            style={s.input}
            value={companyName}
            onChangeText={setCompanyName}
            placeholder="e.g. Horizon Tutoring Center"
            placeholderTextColor={Colors.textSecondary}
          />

          <Text style={s.label}>Organization Type *</Text>
          <View style={s.chipWrap}>
            {ORG_TYPE_KEYS.map((key) => (
              <TouchableOpacity
                key={key}
                style={[s.chip, organizationType === key && s.chipActive]}
                onPress={() => setOrganizationType(key)}
              >
                <Text style={[s.chipText, organizationType === key && s.chipTextActive]}>
                  {COMPANY_ORGANIZATION_TYPE_LABELS[key]}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={s.label}>City / Location *</Text>
          <TextInput
            style={s.input}
            value={cityLocation}
            onChangeText={setCityLocation}
            placeholder="e.g. Bole, Addis Ababa"
            placeholderTextColor={Colors.textSecondary}
          />

          <Text style={s.label}>Organization Overview *</Text>
          <TextInput
            style={[s.input, s.textArea]}
            value={overview}
            onChangeText={setOverview}
            multiline
            placeholder="Describe your tutoring programs, age groups, and teaching approach..."
            placeholderTextColor={Colors.textSecondary}
          />
        </View>

        {/* Representative & Contact */}
        <View style={s.card}>
          <Text style={s.sectionTitle}>Representative &amp; Contact</Text>

          <Text style={s.label}>Representative Name *</Text>
          <TextInput
            style={s.input}
            value={representativeName}
            onChangeText={setRepresentativeName}
            placeholder="Full name of primary contact"
            placeholderTextColor={Colors.textSecondary}
          />

          <Text style={s.label}>Representative Title (Optional)</Text>
          <TextInput
            style={s.input}
            value={representativeTitle}
            onChangeText={setRepresentativeTitle}
            placeholder="e.g. Academic Director / Founder"
            placeholderTextColor={Colors.textSecondary}
          />

          <Text style={s.label}>Contact Phone *</Text>
          <TextInput
            style={s.input}
            value={contactPhone}
            onChangeText={setContactPhone}
            keyboardType="phone-pad"
            placeholder="09xxxxxxxx"
            placeholderTextColor={Colors.textSecondary}
          />

          <Text style={s.label}>Contact Email *</Text>
          <TextInput
            style={s.input}
            value={contactEmail}
            onChangeText={setContactEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            placeholder="agency@example.com"
            placeholderTextColor={Colors.textSecondary}
          />

          <Text style={s.label}>Telegram Username (Optional)</Text>
          <TextInput
            style={s.input}
            value={telegramUsername}
            onChangeText={setTelegramUsername}
            autoCapitalize="none"
            placeholder="@your_agency"
            placeholderTextColor={Colors.textSecondary}
          />

          <Text style={s.label}>Telegram Channel / Group Link (Optional)</Text>
          <TextInput
            style={s.input}
            value={telegramChannelUrl}
            onChangeText={setTelegramChannelUrl}
            autoCapitalize="none"
            placeholder="https://t.me/your_channel"
            placeholderTextColor={Colors.textSecondary}
          />
        </View>

        {/* Focus Subjects */}
        <View style={s.card}>
          <Text style={s.sectionTitle}>Focus Subjects (Optional)</Text>
          <View style={s.chipWrap}>
            {FOCUS_SUBJECT_OPTIONS.map((subj) => {
              const active = focusSubjects.includes(subj);
              return (
                <TouchableOpacity
                  key={subj}
                  style={[s.chip, active && s.chipActive]}
                  onPress={() => toggleSubject(subj)}
                >
                  <Text style={[s.chipText, active && s.chipTextActive]}>{subj}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Optional Formal Registration & Docs */}
        <View style={s.card}>
          <View style={s.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={s.sectionTitle}>Formal Registration Documents (Optional)</Text>
              <Text style={s.helperSub}>
                Independent Telegram tutoring agencies without formal licenses or TIN are welcome and verified manually by Admin.
              </Text>
            </View>
            <Switch
              value={hasFormalRegistration}
              onValueChange={setHasFormalRegistration}
              trackColor={{ false: '#CBD5E1', true: Colors.blue }}
            />
          </View>

          {hasFormalRegistration && (
            <View style={{ gap: 12, marginTop: 10 }}>
              <Text style={s.label}>TIN Number (Optional)</Text>
              <TextInput
                style={s.input}
                value={tinNumber}
                onChangeText={setTinNumber}
                placeholder="10-digit TIN number"
                placeholderTextColor={Colors.textSecondary}
              />

              <TouchableOpacity
                style={s.docUploadRow}
                onPress={() => handleUpload('business_license')}
                disabled={uploadingField === 'business_license'}
              >
                <Ionicons name="document-attach-outline" size={18} color={Colors.blue} />
                <Text style={s.docUploadText}>
                  {uploadingField === 'business_license'
                    ? 'Uploading Business License...'
                    : businessLicenseUrl
                    ? 'Business License Uploaded (Tap to replace)'
                    : 'Upload Business License (Optional, <= 5 MB)'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={s.docUploadRow}
                onPress={() => handleUpload('tin_certificate')}
                disabled={uploadingField === 'tin_certificate'}
              >
                <Ionicons name="document-attach-outline" size={18} color={Colors.blue} />
                <Text style={s.docUploadText}>
                  {uploadingField === 'tin_certificate'
                    ? 'Uploading TIN Certificate...'
                    : tinCertificateUrl
                    ? 'TIN Certificate Uploaded (Tap to replace)'
                    : 'Upload TIN Certificate (Optional, <= 5 MB)'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        <TouchableOpacity
          style={[s.saveBtn, saving && { opacity: 0.7 }]}
          onPress={handleSave}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator size="small" color={Colors.white} />
          ) : (
            <>
              <Ionicons name="save-outline" size={18} color={Colors.white} />
              <Text style={s.saveBtnText}>Save Company Profile</Text>
            </>
          )}
        </TouchableOpacity>
      </KeyboardAwareScreen>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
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
    borderRadius: 12,
    backgroundColor: Colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: Typography.lg,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  headerSub: {
    fontSize: 11,
    color: Colors.textSecondary,
  },
  activationPill: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.full,
  },
  activationPillText: {
    fontSize: 11,
    fontWeight: Typography.bold,
    color: Colors.blue,
  },
  scrollContent: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  loadingBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
    gap: Spacing.md,
  },
  centerTitle: {
    fontSize: Typography.lg,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  primaryBtn: {
    backgroundColor: Colors.blue,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: Radius.lg,
  },
  primaryBtnText: {
    color: Colors.white,
    fontWeight: Typography.bold,
    fontSize: Typography.sm,
  },
  statusCard: {
    backgroundColor: '#EFF6FF',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    padding: Spacing.md,
    gap: 4,
  },
  statusTitle: {
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
    color: Colors.blueDark,
  },
  statusSub: {
    fontSize: 11,
    color: Colors.textSecondary,
  },
  warnBox: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: Spacing.md,
  },
  warnText: {
    flex: 1,
    fontSize: 11,
    color: '#92400E',
    lineHeight: 16,
  },
  missingBox: {
    backgroundColor: '#FEF2F2',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: Spacing.md,
  },
  missingText: {
    fontSize: 12,
    color: '#991B1B',
    fontWeight: Typography.semibold,
  },
  card: {
    backgroundColor: Colors.white,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    gap: 8,
  },
  sectionTitle: {
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
    color: Colors.text,
    marginBottom: 4,
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  logoImg: {
    width: 60,
    height: 60,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  logoPlaceholder: {
    width: 60,
    height: 60,
    borderRadius: 16,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: Radius.lg,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  uploadBtnText: {
    fontSize: 12,
    fontWeight: Typography.bold,
    color: Colors.blue,
  },
  label: {
    fontSize: 12,
    fontWeight: Typography.semibold,
    color: Colors.text,
    marginTop: 4,
  },
  input: {
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: Typography.sm,
    color: Colors.text,
  },
  textArea: {
    minHeight: 96,
    textAlignVertical: 'top',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  chipActive: {
    backgroundColor: Colors.blue,
    borderColor: Colors.blue,
  },
  chipText: {
    fontSize: 11,
    fontWeight: Typography.semibold,
    color: Colors.textSecondary,
  },
  chipTextActive: {
    color: Colors.white,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  helperSub: {
    fontSize: 11,
    color: Colors.textSecondary,
    lineHeight: 16,
  },
  docUploadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.lg,
    padding: 12,
  },
  docUploadText: {
    flex: 1,
    fontSize: 12,
    fontWeight: Typography.semibold,
    color: Colors.blue,
  },
  saveBtn: {
    backgroundColor: Colors.blueDark,
    borderRadius: Radius.xl,
    paddingVertical: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  saveBtnText: {
    color: Colors.white,
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
  },
});
