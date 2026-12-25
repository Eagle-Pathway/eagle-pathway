import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  formatJobStartTime,
  getCompanyActivationMeta,
  getTutorJobShareUrl,
  isCompanyActive,
  type Company,
} from '@eagle-pathway/shared';
import { companyService, type CompanyVacancyRow } from '@/services/company';
import { useAuthStore } from '@/store/authStore';
import { Colors, CommonStyles, Radius, Spacing, Typography } from '@/utils/theme';
import { getErrorMessage, showError } from '@/utils/errorHandler';
import { toast } from '@/utils/toast';
import { getUserRole } from '@/utils/role';

const DEFAULT_SUBJECTS = [
  'All Subjects',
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
];

const EMPLOYMENT_TYPES = [
  { id: 'part_time', label: 'Part-Time' },
  { id: 'full_time', label: 'Full-Time' },
  { id: 'contract', label: 'Contract' },
  { id: 'per_session', label: 'Per Session' },
];

const WORK_MODES = ['In-person', 'Online', 'Hybrid'];

const GENDER_OPTIONS: { id: 'both' | 'female' | 'male'; label: string }[] = [
  { id: 'both', label: 'Any Gender' },
  { id: 'female', label: 'Female Only' },
  { id: 'male', label: 'Male Only' },
];

interface CompanyVacanciesScreenProps {
  hideBack?: boolean;
}

export default function CompanyVacanciesScreen({ hideBack = false }: CompanyVacanciesScreenProps) {
  const { user } = useAuthStore();
  const insets = useSafeAreaInsets();
  const isCompany = getUserRole(user).toLowerCase() === 'company';

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [company, setCompany] = useState<Company | null>(null);
  const [vacancies, setVacancies] = useState<CompanyVacancyRow[]>([]);
  const [filter, setFilter] = useState<'all' | 'open' | 'paused' | 'submitted' | 'closed'>('all');

  const [modalVisible, setModalVisible] = useState(false);
  const [editingJob, setEditingJob] = useState<CompanyVacancyRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [customSubject, setCustomSubject] = useState('');
  const [formData, setFormData] = useState({
    vacancy_title: '',
    employment_type: 'part_time',
    positions_count: '1',
    place: 'Addis Ababa',
    grade: 'Grades 9–12',
    mode: 'Hybrid',
    subjects: [] as string[],
    session_hours: '2',
    days_per_week: '3',
    start_time: '4:00 PM',
    hourly_rate: '500',
    gender_preference: 'both' as 'both' | 'female' | 'male',
    application_deadline: '',
    notes: '',
  });

  const loadAll = useCallback(
    async (silent = false) => {
      if (!user?.id || !isCompany) {
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      else setRefreshing(true);

      try {
        const [comp, jobs] = await Promise.all([
          companyService.getMyCompany(user.id),
          companyService.getCompanyVacancies(user.id),
        ]);
        setCompany(comp);
        setVacancies(jobs);
      } catch (err) {
        showError(err, 'Unable to load company vacancies');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user?.id, isCompany]
  );

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  const openCreateModal = () => {
    setEditingJob(null);
    setModalError(null);
    setFormData({
      vacancy_title: '',
      employment_type: 'part_time',
      positions_count: '1',
      place: company?.city_location || 'Addis Ababa',
      grade: 'Grades 9–12',
      mode: 'Hybrid',
      subjects: [],
      session_hours: '2',
      days_per_week: '3',
      start_time: '4:00 PM',
      hourly_rate: '500',
      gender_preference: 'both',
      application_deadline: '',
      notes: '',
    });
    setCustomSubject('');
    setModalVisible(true);
  };

  const openEditModal = (job: CompanyVacancyRow) => {
    setEditingJob(job);
    setModalError(null);
    const gPref =
      job.gender_preference === 'female' || job.gender_preference === 'male'
        ? job.gender_preference
        : 'both';
    setFormData({
      vacancy_title: job.vacancy_title || '',
      employment_type: job.employment_type || 'part_time',
      positions_count: String(job.positions_count || 1),
      place: job.place || '',
      grade: job.grade || '',
      mode: job.mode || 'Hybrid',
      subjects: job.subjects || [],
      session_hours: String(job.session_hours || 2),
      days_per_week: String(job.days_per_week || 3),
      start_time: job.start_time || '4:00 PM',
      hourly_rate: String(job.hourly_rate || 500),
      gender_preference: gPref,
      application_deadline: job.application_deadline ? job.application_deadline.slice(0, 10) : '',
      notes: job.notes || '',
    });
    setCustomSubject('');
    setModalVisible(true);
  };

  const toggleSubject = (subject: string) => {
    setModalError(null);
    setFormData((prev) => ({
      ...prev,
      subjects: prev.subjects.includes(subject)
        ? prev.subjects.filter((s) => s !== subject)
        : [...prev.subjects, subject],
    }));
  };

  const addCustomSubject = () => {
    const clean = customSubject.trim();
    if (!clean) return;
    setModalError(null);
    if (!formData.subjects.includes(clean)) {
      setFormData((prev) => ({ ...prev, subjects: [...prev.subjects, clean] }));
    }
    setCustomSubject('');
  };

  const handleSave = async () => {
    setModalError(null);
    if (!user?.id || !company) {
      setModalError('Unable to verify your company profile. Please refresh and try again.');
      return;
    }

    const pendingCustom = customSubject.trim();
    const effectiveSubjects =
      pendingCustom && !formData.subjects.includes(pendingCustom)
        ? [...formData.subjects, pendingCustom]
        : formData.subjects;
    if (pendingCustom) {
      setFormData((prev) => ({ ...prev, subjects: effectiveSubjects }));
      setCustomSubject('');
    }

    setSaving(true);
    try {
      const result = await companyService.saveVacancy(
        user.id,
        company,
        {
          vacancy_title: formData.vacancy_title,
          employment_type: formData.employment_type,
          positions_count: formData.positions_count.trim()
            ? Number(formData.positions_count)
            : NaN,
          place: formData.place,
          grade: formData.grade,
          mode: formData.mode,
          subjects: effectiveSubjects,
          session_hours: formData.session_hours.trim()
            ? Number(formData.session_hours)
            : NaN,
          days_per_week: formData.days_per_week.trim()
            ? Number(formData.days_per_week)
            : NaN,
          start_time: formData.start_time,
          hourly_rate: formData.hourly_rate.trim()
            ? Number(formData.hourly_rate)
            : NaN,
          gender_preference: formData.gender_preference,
          application_deadline: formData.application_deadline || null,
          notes: formData.notes,
        },
        editingJob
      );

      setModalVisible(false);
      setModalError(null);
      toast.success(
        result.isEdit ? 'Vacancy Updated' : result.status === 'open' ? 'Vacancy Published!' : 'Vacancy Submitted',
        result.isEdit
          ? 'Your vacancy updates have been saved.'
          : result.status === 'open'
          ? 'Verified tutors are being notified.'
          : 'An administrator will review and publish it shortly.'
      );
      await loadAll(true);
    } catch (err) {
      console.error('Company saveVacancy error:', err);
      const msg = getErrorMessage(err);
      setModalError(msg);
      showError(err, 'Could not save vacancy');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (
    job: CompanyVacancyRow,
    nextStatus: 'paused' | 'open' | 'closed'
  ) => {
    try {
      await companyService.updateVacancyStatus(job.id, nextStatus, job.status);
      toast.success('Status Updated', `Vacancy moved to "${nextStatus}".`);
      await loadAll(true);
    } catch (err) {
      showError(err, 'Unable to update vacancy status');
    }
  };

  const handleShare = async (job: CompanyVacancyRow) => {
    const shareUrl = getTutorJobShareUrl(job.id);
    const title = job.vacancy_title || `${(job.subjects || []).join(', ')} Tutor Vacancy`;
    try {
      await Share.share({
        title,
        message: `${title} (${job.place} • ${job.hourly_rate} ETB/hr) — Apply on Eagle Pathway:\n${shareUrl}`,
        url: shareUrl,
      });
    } catch {
      // Ignore dismissed share sheet
    }
  };

  if (!isCompany) {
    return (
      <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
        <View style={s.centerCard}>
          <Ionicons name="briefcase-outline" size={40} color={Colors.textSecondary} />
          <Text style={s.centerTitle}>Company Account Required</Text>
          <TouchableOpacity style={s.primaryBtn} onPress={() => router.back()}>
            <Text style={s.primaryBtnText}>Go Back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const activeReady = isCompanyActive(company);
  const activation = getCompanyActivationMeta(company);
  const filteredVacancies = vacancies.filter((v) => {
    if (filter === 'all') return true;
    if (filter === 'closed') return v.status === 'closed' || v.status === 'hired';
    return v.status === filter;
  });

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={hideBack ? ['top'] : ['top', 'bottom']}>
      <View style={s.header}>
        {!hideBack && (
          <TouchableOpacity style={s.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={20} color={Colors.text} />
          </TouchableOpacity>
        )}
        <View style={{ flex: 1 }}>
          <Text style={s.headerTitle}>Company Vacancies</Text>
          <Text style={s.headerSub}>Publish openings &amp; hire verified tutors</Text>
        </View>
        <TouchableOpacity
          style={[s.newBtn, !activeReady && { opacity: 0.45 }]}
          onPress={() => {
            if (!activeReady) {
              toast.warning('Activation Required', activation.description);
              router.push('/company-activation');
              return;
            }
            openCreateModal();
          }}
        >
          <Ionicons name="add" size={18} color={Colors.white} />
          <Text style={s.newBtnText}>Post</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={s.loadingBox}>
          <ActivityIndicator size="large" color={Colors.blue} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[s.scrollContent, hideBack && { paddingBottom: 110 }]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadAll(true)}
              tintColor={Colors.blue}
            />
          }
        >
          {!activeReady && (
            <View style={s.gateCard}>
              <Text style={s.gateTitle}>{activation.label}</Text>
              <Text style={s.gateDesc}>{activation.description}</Text>
              <View style={s.gateActions}>
                <TouchableOpacity
                  style={s.gateBtnSecondary}
                  onPress={() => router.push('/company-profile')}
                >
                  <Text style={s.gateBtnSecondaryText}>Company Profile</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={s.gateBtnPrimary}
                  onPress={() => router.push('/company-activation')}
                >
                  <Text style={s.gateBtnPrimaryText}>999 ETB Activation</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Filter Pills */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filterRow}>
            {(['all', 'open', 'submitted', 'paused', 'closed'] as const).map((tab) => (
              <TouchableOpacity
                key={tab}
                style={[s.filterPill, filter === tab && s.filterPillActive]}
                onPress={() => setFilter(tab)}
              >
                <Text style={[s.filterText, filter === tab && s.filterTextActive]}>
                  {tab === 'submitted' ? 'Pending Review' : tab.toUpperCase()}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {filteredVacancies.length === 0 ? (
            <View style={s.emptyCard}>
              <Ionicons name="briefcase-outline" size={38} color={Colors.textSecondary} />
              <Text style={s.emptyTitle}>No Vacancies Yet</Text>
              <Text style={s.emptySub}>
                {activeReady
                  ? 'Tap + Post above to publish your first tutoring vacancy.'
                  : 'Complete your company profile and 999 ETB activation to start posting.'}
              </Text>
            </View>
          ) : (
            filteredVacancies.map((job) => {
              const positions = job.positions_count || 1;
              const hired = job.hired_count || 0;
              const applicantsCount = job.applicant_count || 0;
              return (
                <View key={job.id} style={s.jobCard}>
                  <View style={s.rowBetween}>
                    <View style={s.statusPill}>
                      <Text style={s.statusPillText}>
                        {job.status === 'submitted' ? 'PENDING REVIEW' : job.status.toUpperCase()}
                      </Text>
                    </View>
                    <Text style={s.seatsText}>
                      {hired} / {positions} Hired
                    </Text>
                  </View>

                  <Text style={s.jobTitle}>
                    {job.vacancy_title || `${(job.subjects || []).join(', ')} Tutor`}
                  </Text>
                  <Text style={s.jobMeta}>
                    {job.place} • {job.grade} • {job.mode || 'Hybrid'}
                  </Text>
                  <Text style={s.jobSchedule}>
                    {job.hourly_rate} ETB/hr • {job.days_per_week} days/wk • {job.session_hours} hrs •{' '}
                    {formatJobStartTime(job.start_time)}
                  </Text>

                  <View style={s.actionsGrid}>
                    <TouchableOpacity
                      style={s.applicantsBtn}
                      onPress={() =>
                        router.push({
                          pathname: '/company-applicants',
                          params: {
                            jobId: job.id,
                            title: job.vacancy_title || `${(job.subjects || []).join(', ')} Tutor`,
                            positions: String(positions),
                          },
                        })
                      }
                    >
                      <Ionicons name="people-outline" size={15} color={Colors.white} />
                      <Text style={s.applicantsBtnText}>
                        Applicants ({applicantsCount})
                      </Text>
                    </TouchableOpacity>

                    {job.status === 'open' && (
                      <TouchableOpacity style={s.iconActionBtn} onPress={() => handleShare(job)}>
                        <Ionicons name="share-social-outline" size={16} color={Colors.blue} />
                      </TouchableOpacity>
                    )}

                    {activeReady && (
                      <TouchableOpacity style={s.iconActionBtn} onPress={() => openEditModal(job)}>
                        <Ionicons name="create-outline" size={16} color={Colors.text} />
                      </TouchableOpacity>
                    )}

                    {job.status === 'open' && activeReady && (
                      <TouchableOpacity
                        style={s.iconActionBtn}
                        onPress={() => handleStatusChange(job, 'paused')}
                      >
                        <Ionicons name="pause-outline" size={16} color="#D97706" />
                      </TouchableOpacity>
                    )}

                    {activeReady &&
                      (job.status === 'paused' ||
                        ((job.status === 'closed' || job.status === 'hired') && hired < positions)) && (
                        <TouchableOpacity
                          style={s.iconActionBtn}
                          onPress={() => handleStatusChange(job, 'open')}
                        >
                          <Ionicons name="play-outline" size={16} color="#059669" />
                        </TouchableOpacity>
                      )}

                    {activeReady &&
                      (job.status === 'open' || job.status === 'paused' || job.status === 'submitted') && (
                        <TouchableOpacity
                          style={s.iconActionBtn}
                          onPress={() => handleStatusChange(job, 'closed')}
                        >
                          <Ionicons name="close-circle-outline" size={16} color={Colors.red} />
                        </TouchableOpacity>
                      )}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Create / Edit Vacancy Modal */}
      <Modal visible={modalVisible} animationType="slide" onRequestClose={() => setModalVisible(false)}>
        <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
          <View style={s.header}>
            <TouchableOpacity style={s.backBtn} onPress={() => setModalVisible(false)}>
              <Ionicons name="close" size={20} color={Colors.text} />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={s.headerTitle}>
                {editingJob ? 'Edit Vacancy' : 'Create Tutoring Vacancy'}
              </Text>
              <Text style={s.headerSub}>
                {company?.can_direct_publish
                  ? 'Publishes live immediately'
                  : 'Submits for Admin review before going live'}
              </Text>
            </View>
          </View>

          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          >
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={s.modalScroll}
              keyboardShouldPersistTaps="handled"
            >
            {modalError && (
              <View style={s.modalErrorBox}>
                <Ionicons name="alert-circle" size={18} color="#B91C1C" />
                <Text style={s.modalErrorText}>{modalError}</Text>
              </View>
            )}

            <Text style={s.label}>Vacancy Title *</Text>
            <TextInput
              style={s.input}
              value={formData.vacancy_title}
              onChangeText={(v) => {
                setModalError(null);
                setFormData((p) => ({ ...p, vacancy_title: v }));
              }}
              placeholder="e.g. High School Physics & SAT Math Tutor"
              placeholderTextColor={Colors.textSecondary}
            />

            <Text style={s.label}>Employment Type</Text>
            <View style={s.chipWrap}>
              {EMPLOYMENT_TYPES.map((t) => (
                <TouchableOpacity
                  key={t.id}
                  style={[s.chip, formData.employment_type === t.id && s.chipActive]}
                  onPress={() => setFormData((p) => ({ ...p, employment_type: t.id }))}
                >
                  <Text
                    style={[s.chipText, formData.employment_type === t.id && s.chipTextActive]}
                  >
                    {t.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={s.twoCol}>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Positions Count (1–50) *</Text>
                <TextInput
                  style={s.input}
                  value={formData.positions_count}
                  onChangeText={(v) => {
                    setModalError(null);
                    setFormData((p) => ({ ...p, positions_count: v }));
                  }}
                  placeholder="1"
                  placeholderTextColor={Colors.textSecondary}
                  keyboardType="numeric"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Hourly Rate (ETB) *</Text>
                <TextInput
                  style={s.input}
                  value={formData.hourly_rate}
                  onChangeText={(v) => {
                    setModalError(null);
                    setFormData((p) => ({ ...p, hourly_rate: v }));
                  }}
                  placeholder="500"
                  placeholderTextColor={Colors.textSecondary}
                  keyboardType="numeric"
                />
              </View>
            </View>

            <View style={s.twoCol}>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>City / Location *</Text>
                <TextInput
                  style={s.input}
                  value={formData.place}
                  onChangeText={(v) => {
                    setModalError(null);
                    setFormData((p) => ({ ...p, place: v }));
                  }}
                  placeholder="e.g. Bole, Addis Ababa"
                  placeholderTextColor={Colors.textSecondary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Grade / Level *</Text>
                <TextInput
                  style={s.input}
                  value={formData.grade}
                  onChangeText={(v) => {
                    setModalError(null);
                    setFormData((p) => ({ ...p, grade: v }));
                  }}
                  placeholder="e.g. Grades 9–12"
                  placeholderTextColor={Colors.textSecondary}
                />
              </View>
            </View>

            <Text style={s.label}>Teaching Mode</Text>
            <View style={s.chipWrap}>
              {WORK_MODES.map((m) => (
                <TouchableOpacity
                  key={m}
                  style={[s.chip, formData.mode === m && s.chipActive]}
                  onPress={() => setFormData((p) => ({ ...p, mode: m }))}
                >
                  <Text style={[s.chipText, formData.mode === m && s.chipTextActive]}>{m}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={s.label}>Tutor Gender Preference</Text>
            <View style={s.chipWrap}>
              {GENDER_OPTIONS.map((g) => (
                <TouchableOpacity
                  key={g.id}
                  style={[s.chip, formData.gender_preference === g.id && s.chipActive]}
                  onPress={() => setFormData((p) => ({ ...p, gender_preference: g.id }))}
                >
                  <Text style={[s.chipText, formData.gender_preference === g.id && s.chipTextActive]}>
                    {g.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={s.label}>Subjects Required *</Text>
            <View style={s.chipWrap}>
              {DEFAULT_SUBJECTS.map((subj) => {
                const selected = formData.subjects.includes(subj);
                return (
                  <TouchableOpacity
                    key={subj}
                    style={[s.chip, selected && s.chipActive]}
                    onPress={() => toggleSubject(subj)}
                  >
                    <Text style={[s.chipText, selected && s.chipTextActive]}>{subj}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={s.twoCol}>
              <TextInput
                style={[s.input, { flex: 1 }]}
                value={customSubject}
                onChangeText={(v) => {
                  setModalError(null);
                  setCustomSubject(v);
                }}
                onSubmitEditing={addCustomSubject}
                returnKeyType="done"
                placeholder="Add custom subject..."
                placeholderTextColor={Colors.textSecondary}
              />
              <TouchableOpacity style={s.addChipBtn} onPress={addCustomSubject}>
                <Text style={s.addChipBtnText}>Add</Text>
              </TouchableOpacity>
            </View>

            <View style={s.twoCol}>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Days / Week (1–7)</Text>
                <TextInput
                  style={s.input}
                  value={formData.days_per_week}
                  onChangeText={(v) => {
                    setModalError(null);
                    setFormData((p) => ({ ...p, days_per_week: v }));
                  }}
                  placeholder="3"
                  placeholderTextColor={Colors.textSecondary}
                  keyboardType="numeric"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Hours / Session (0.5–12)</Text>
                <TextInput
                  style={s.input}
                  value={formData.session_hours}
                  onChangeText={(v) => {
                    setModalError(null);
                    setFormData((p) => ({ ...p, session_hours: v }));
                  }}
                  placeholder="2"
                  placeholderTextColor={Colors.textSecondary}
                  keyboardType="numeric"
                />
              </View>
            </View>

            <View style={s.twoCol}>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Preferred Start Time</Text>
                <TextInput
                  style={s.input}
                  value={formData.start_time}
                  onChangeText={(v) => {
                    setModalError(null);
                    setFormData((p) => ({ ...p, start_time: v }));
                  }}
                  placeholder="e.g. 4:00 PM"
                  placeholderTextColor={Colors.textSecondary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Deadline (Optional)</Text>
                <TextInput
                  style={s.input}
                  value={formData.application_deadline}
                  onChangeText={(v) => {
                    setModalError(null);
                    setFormData((p) => ({ ...p, application_deadline: v }));
                  }}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={Colors.textSecondary}
                />
              </View>
            </View>

            <Text style={s.label}>Additional Notes / Qualifications</Text>
            <TextInput
              style={[s.input, s.textArea]}
              value={formData.notes}
              onChangeText={(v) => {
                setModalError(null);
                setFormData((p) => ({ ...p, notes: v }));
              }}
              multiline
              placeholder="Share syllabus details, requirements, or schedule preferences..."
              placeholderTextColor={Colors.textSecondary}
            />
            </ScrollView>
          </KeyboardAvoidingView>

          <View style={[s.modalFooter, { paddingBottom: Math.max(Spacing.md, insets.bottom + 8) }]}>
            {modalError && (
              <View style={[s.modalErrorBox, { marginBottom: 8 }]}>
                <Ionicons name="alert-circle" size={16} color="#B91C1C" />
                <Text style={s.modalErrorText}>{modalError}</Text>
              </View>
            )}
            <TouchableOpacity
              style={[s.saveBtn, { marginTop: 0 }, saving && { opacity: 0.7 }]}
              onPress={handleSave}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator size="small" color={Colors.white} />
              ) : (
                <Text style={s.saveBtnText}>
                  {editingJob
                    ? 'Save Vacancy Changes'
                    : company?.can_direct_publish
                    ? 'Publish Vacancy'
                    : 'Submit for Admin Approval'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Modal>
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
  headerTitle: { fontSize: Typography.lg, fontWeight: Typography.bold, color: Colors.text },
  headerSub: { fontSize: 11, color: Colors.textSecondary },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.blueDark,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: Radius.lg,
  },
  newBtnText: { color: Colors.white, fontWeight: Typography.bold, fontSize: 12 },
  loadingBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  centerCard: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.xl, gap: Spacing.md },
  centerTitle: { fontSize: Typography.lg, fontWeight: Typography.bold, color: Colors.text },
  primaryBtn: { backgroundColor: Colors.blue, paddingHorizontal: 20, paddingVertical: 12, borderRadius: Radius.lg },
  primaryBtnText: { color: Colors.white, fontWeight: Typography.bold, fontSize: Typography.sm },
  scrollContent: { padding: Spacing.lg, gap: Spacing.md, paddingBottom: 60 },
  gateCard: {
    backgroundColor: '#FFFBEB',
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: Spacing.lg,
    gap: 8,
  },
  gateTitle: { fontSize: Typography.sm, fontWeight: Typography.bold, color: '#92400E' },
  gateDesc: { fontSize: 12, color: '#78350F', lineHeight: 18 },
  gateActions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  gateBtnSecondary: {
    flex: 1,
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: Radius.lg,
    paddingVertical: 10,
    alignItems: 'center',
  },
  gateBtnSecondaryText: { fontSize: 12, fontWeight: Typography.bold, color: '#B45309' },
  gateBtnPrimary: {
    flex: 1,
    backgroundColor: Colors.blueDark,
    borderRadius: Radius.lg,
    paddingVertical: 10,
    alignItems: 'center',
  },
  gateBtnPrimaryText: { fontSize: 12, fontWeight: Typography.bold, color: Colors.white },
  filterRow: { gap: 8, paddingVertical: 2 },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  filterPillActive: { backgroundColor: Colors.blueDark, borderColor: Colors.blueDark },
  filterText: { fontSize: 11, fontWeight: Typography.bold, color: Colors.textSecondary },
  filterTextActive: { color: Colors.white },
  emptyCard: {
    backgroundColor: Colors.white,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing['2xl'],
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: { fontSize: Typography.base, fontWeight: Typography.bold, color: Colors.text },
  emptySub: { fontSize: 12, color: Colors.textSecondary, textAlign: 'center', lineHeight: 18 },
  jobCard: {
    backgroundColor: Colors.white,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    gap: 6,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  statusPill: { backgroundColor: '#EFF6FF', paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.full },
  statusPillText: { fontSize: 10, fontWeight: Typography.bold, color: Colors.blue },
  seatsText: { fontSize: 11, fontWeight: Typography.bold, color: Colors.textSecondary },
  jobTitle: { fontSize: Typography.base, fontWeight: Typography.bold, color: Colors.text, marginTop: 2 },
  jobMeta: { fontSize: 12, color: Colors.textSecondary },
  jobSchedule: { fontSize: 12, color: Colors.blueDark, fontWeight: Typography.semibold },
  actionsGrid: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  applicantsBtn: {
    flex: 1,
    backgroundColor: Colors.blue,
    borderRadius: Radius.lg,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  applicantsBtnText: { color: Colors.white, fontSize: 12, fontWeight: Typography.bold },
  iconActionBtn: {
    width: 38,
    height: 38,
    borderRadius: Radius.lg,
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalScroll: { padding: Spacing.lg, gap: 10, paddingBottom: 32 },
  modalFooter: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    backgroundColor: Colors.white,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  modalErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: Radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  modalErrorText: { flex: 1, fontSize: 12, fontWeight: Typography.semibold, color: '#991B1B' },
  label: { fontSize: 12, fontWeight: Typography.semibold, color: Colors.text, marginTop: 4 },
  input: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: Typography.sm,
    color: Colors.text,
  },
  textArea: { minHeight: 84, textAlignVertical: 'top' },
  twoCol: { flexDirection: 'row', gap: 10, alignItems: 'flex-end' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  chipActive: { backgroundColor: Colors.blue, borderColor: Colors.blue },
  chipText: { fontSize: 11, fontWeight: Typography.semibold, color: Colors.textSecondary },
  chipTextActive: { color: Colors.white },
  addChipBtn: {
    backgroundColor: Colors.blueDark,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: Radius.lg,
  },
  addChipBtnText: { color: Colors.white, fontWeight: Typography.bold, fontSize: 12 },
  saveBtn: {
    backgroundColor: Colors.blueDark,
    borderRadius: Radius.xl,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 8,
  },
  saveBtnText: { color: Colors.white, fontSize: Typography.sm, fontWeight: Typography.bold },
});
